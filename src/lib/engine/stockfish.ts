import type { EngineSearchResult } from '@/lib/types';
import {
  extractMessage,
  isReadyOk,
  isUciOk,
  parseBestMove,
  parseInfoLine,
  type UciInfo,
} from '@/lib/engine/uci';
import { uciMoveToSan } from '@/lib/chess/utils';

export interface SearchRequest {
  fen: string;
  movetime?: number;
  depth?: number;
  skill?: number;
  elo?: number;
  multiPv?: number;
  timeoutMs?: number;
}

interface PendingSearch {
  request: SearchRequest;
  resolve: (result: EngineSearchResult) => void;
  reject: (error: Error) => void;
  lastInfo: UciInfo | null;
  timer: ReturnType<typeof setTimeout> | null;
}

const ENGINE_URL = '/engine/stockfish-19-lite-single.js';

export class StockfishEngine {
  private worker: Worker | null = null;
  private initialized = false;
  private initializing: Promise<void> | null = null;
  private initResolve: (() => void) | null = null;
  private initReject: ((error: Error) => void) | null = null;
  private readyResolve: (() => void) | null = null;
  private pending: PendingSearch | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private disposed = false;

  async init(): Promise<void> {
    if (this.initialized) return;
    if (this.initializing) return this.initializing;

    this.initializing = new Promise<void>((resolve, reject) => {
      try {
        this.worker = new Worker(ENGINE_URL);
      } catch (error) {
        this.initializing = null;
        reject(error instanceof Error ? error : new Error('Worker se nepodařilo spustit.'));
        return;
      }

      this.initResolve = resolve;
      this.initReject = reject;
      this.worker.onmessage = (event) => this.handleMessage(extractMessage(event.data));
      this.worker.onerror = (event) => {
        const error = new Error(event.message || 'Stockfish worker selhal.');
        this.failAll(error);
      };

      const timer = setTimeout(() => {
        if (!this.initialized) {
          this.failAll(new Error('Stockfish se nenačetl včas.'));
        }
      }, 12000);

      const finish = () => clearTimeout(timer);
      const originalResolve = this.initResolve;
      this.initResolve = () => {
        finish();
        originalResolve?.();
      };
      const originalReject = this.initReject;
      this.initReject = (error) => {
        finish();
        originalReject?.(error);
      };

      this.send('uci');
    });

    return this.initializing;
  }

  private send(command: string): void {
    this.worker?.postMessage(command);
  }

  private handleMessage(line: string): void {
    if (isUciOk(line)) {
      this.send('setoption name Hash value 32');
      this.send('setoption name Threads value 1');
      this.send('isready');
      return;
    }

    if (isReadyOk(line)) {
      if (!this.initialized) {
        this.initialized = true;
        this.initResolve?.();
      }
      this.readyResolve?.();
      this.readyResolve = null;
      return;
    }

    const info = parseInfoLine(line);
    if (info && this.pending) {
      if (!this.pending.lastInfo || info.depth >= this.pending.lastInfo.depth) {
        this.pending.lastInfo = info;
      }
      return;
    }

    const bestMove = parseBestMove(line);
    if (bestMove !== null || line.trim().startsWith('bestmove')) {
      const pending = this.pending;
      if (!pending) return;
      this.pending = null;
      if (pending.timer) clearTimeout(pending.timer);
      const uci = bestMove;
      pending.resolve({
        bestMoveUci: uci,
        bestMoveSan: uci ? uciMoveToSan(pending.request.fen, uci) : null,
        score: pending.lastInfo?.score ?? null,
        depth: pending.lastInfo?.depth ?? 0,
        pv: pending.lastInfo?.pv ?? [],
      });
    }
  }

  private async setOptions(request: SearchRequest): Promise<void> {
    const skill = request.skill ?? 20;
    this.send(`setoption name Skill Level value ${Math.max(0, Math.min(20, skill))}`);

    if (request.elo && request.elo > 1320) {
      this.send('setoption name UCI_LimitStrength value true');
      this.send(`setoption name UCI_Elo value ${Math.max(1320, Math.min(2800, Math.round(request.elo)))}`);
    } else {
      this.send('setoption name UCI_LimitStrength value false');
    }

    if (request.multiPv && request.multiPv > 1) {
      this.send(`setoption name MultiPV value ${request.multiPv}`);
    } else {
      this.send('setoption name MultiPV value 1');
    }
    this.send('setoption name Ponder value false');

    await new Promise<void>((resolve) => {
      this.readyResolve = resolve;
      this.send('isready');
    });
  }

  private async runSearch(request: SearchRequest): Promise<EngineSearchResult> {
    if (this.disposed) throw new Error('Engine je ukončený.');
    await this.init();
    await this.setOptions(request);

    return new Promise<EngineSearchResult>((resolve, reject) => {
      const timeoutMs = request.timeoutMs ?? 15000;
      const timer = setTimeout(() => {
        this.send('stop');
        this.pending = null;
        reject(new Error('Stockfish neodpověděl včas.'));
      }, timeoutMs);

      this.pending = { request, resolve, reject, lastInfo: null, timer };
      this.send(`position fen ${request.fen}`);
      if (request.depth) {
        this.send(`go depth ${request.depth}`);
      } else {
        this.send(`go movetime ${request.movetime ?? 700}`);
      }
    });
  }

  async search(request: SearchRequest): Promise<EngineSearchResult> {
    const run = this.chain.then(() => this.runSearch(request));
    this.chain = run.catch(() => undefined);
    return run;
  }

  private failAll(error: Error): void {
    if (this.pending) {
      if (this.pending.timer) clearTimeout(this.pending.timer);
      this.pending.reject(error);
      this.pending = null;
    }
    if (!this.initialized) {
      this.initReject?.(error);
      this.initializing = null;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.failAll(new Error('Engine byl ukončen.'));
    this.worker?.terminate();
    this.worker = null;
    this.initialized = false;
    this.initializing = null;
  }
}

export const ENGINE_ASSET = ENGINE_URL;
