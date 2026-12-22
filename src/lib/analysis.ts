import { Chess } from 'chess.js';
import type { StockfishEngine } from '@/lib/engine/stockfish';
import { qualityFromEvalChange } from '@/lib/chess/events';
import {
  evalToWhite,
  formatEval,
} from '@/lib/chess/utils';
import type {
  AnalyzedMove,
  AnalyzedPosition,
  AnalysisSummary,
  ArchivedGame,
  Color,
  EvalScore,
  GameAnalysis,
  GameResult,
  MoveQuality,
  MoveRecord,
  SideAnalysis,
} from '@/lib/types';

export const ANALYSIS_DEPTH = 10;
const SEARCH_TIMEOUT_MS = 4500;

export interface AnalyzeGameOptions {
  depth?: number;
  timeoutMs?: number;
  onProgress?: (done: number, total: number) => void;
  shouldStop?: () => boolean;
}

export class AnalysisCancelledError extends Error {
  constructor() {
    super('Analýza byla přerušena.');
    this.name = 'AnalysisCancelledError';
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeSan(san: string | null | undefined): string {
  return (san ?? '').replace(/[+#]$/, '');
}

function evalPawns(score: EvalScore | null): number {
  if (!score) return 0;
  if (score.mate !== null) return score.mate > 0 ? 90 : -90;
  return score.cp / 100;
}

function evalForMover(score: EvalScore | null, color: Color): number {
  const white = evalPawns(score);
  return color === 'w' ? white : -white;
}

function terminalEval(chess: Chess): EvalScore {
  if (chess.isCheckmate()) {
    const whiteIsMated = chess.turn() === 'w';
    return {
      cp: whiteIsMated ? -10000 : 10000,
      mate: whiteIsMated ? -1 : 1,
      depth: 0,
      bestMoveSan: null,
      bestMoveUci: null,
      pv: [],
    };
  }
  return {
    cp: 0,
    mate: null,
    depth: 0,
    bestMoveSan: null,
    bestMoveUci: null,
    pv: [],
  };
}

function accuracyFromAcpl(acpl: number): number {
  if (!Number.isFinite(acpl)) return 0;
  return Math.round(clamp(100 - acpl * 10, 0, 100) * 10) / 10;
}

function sideStats(color: Color, moves: AnalyzedMove[]): SideAnalysis {
  const own = moves.filter((entry) => entry.move.color === color);
  const losses = own.map((entry) => entry.lossPawns).filter((loss) => Number.isFinite(loss));
  const acpl = losses.length ? losses.reduce((sum, loss) => sum + loss, 0) / losses.length : 0;
  const count = (quality: MoveQuality) => own.filter((entry) => entry.quality === quality).length;
  return {
    accuracy: accuracyFromAcpl(acpl),
    acpl: Math.round(acpl * 100) / 100,
    moves: own.length,
    bestMoves: own.filter((entry) => entry.isBest).length,
    goodMoves: count('good') + count('brilliant'),
    inaccuracies: count('inaccuracy'),
    mistakes: count('mistake'),
    blunders: count('blunder'),
  };
}

function explainMove(entry: AnalyzedMove, playerColor: Color): string {
  const parts: string[] = [];
  const isPlayer = entry.move.color === playerColor;
  const actor = isPlayer ? 'Tvůj tah' : 'Kašparovův tah';

  if (entry.move.mate) parts.push(`${entry.move.san} je mat.`);
  else if (entry.move.check) parts.push(`${entry.move.san} dává šach.`);
  else parts.push(`${actor}: ${entry.move.san}.`);

  if (entry.move.captured) {
    parts.push(isPlayer ? 'Bereš figuru.' : 'Kašparov bere figuru.');
  }

  if (entry.quality === 'blunder') {
    if (entry.evalAfter?.mate !== null && entry.evalAfter?.mate !== undefined) {
      parts.push(
        `Hrubka. Tah otevřel cestu k matu.${
          entry.bestMoveSan ? ` Stockfish doporučoval ${entry.bestMoveSan}.` : ''
        }`,
      );
    } else {
      parts.push(
        `Hrubka. Tah ztratil ${entry.lossPawns.toFixed(1)} pěšce.${
          entry.bestMoveSan ? ` Stockfish doporučoval ${entry.bestMoveSan}.` : ''
        }`,
      );
    }
  } else if (entry.quality === 'mistake') {
    parts.push(
      `Chyba. Ztráta ${entry.lossPawns.toFixed(1)} pěšce.${
        entry.bestMoveSan ? ` Přesnější bylo ${entry.bestMoveSan}.` : ''
      }`,
    );
  } else if (entry.quality === 'inaccuracy') {
    parts.push(
      `Nepřesnost. Ztráta ${entry.lossPawns.toFixed(1)} pěšce.${
        entry.bestMoveSan ? ` Engine viděl ${entry.bestMoveSan}.` : ''
      }`,
    );
  } else if (entry.isBest) {
    parts.push('Stockfish s tímhle tahem souhlasí.');
  } else if (entry.quality === 'brilliant' || entry.quality === 'good') {
    parts.push(
      `Dobrý tah. Pozice se zlepšila.${
        entry.bestMoveSan && entry.bestMoveSan !== entry.move.san
          ? ` Engine nabízel i ${entry.bestMoveSan}.`
          : ''
      }`,
    );
  } else if (entry.bestMoveSan && entry.bestMoveSan !== entry.move.san && entry.lossPawns >= 0.3) {
    parts.push(`Přesnější bylo ${entry.bestMoveSan}.`);
  }

  if (entry.move.mate) {
    // The move itself ended the game; "mate in 1" would be misleading.
  } else if (entry.evalAfter) {
    parts.push(`Po tahu: ${formatEval(entry.evalAfter, playerColor)}.`);
  } else {
    parts.push('Pozici se nepodařilo ohodnotit.');
  }

  return parts.join(' ');
}

function buildSummary(
  playerColor: Color,
  moves: AnalyzedMove[],
  depth: number,
  result: GameResult,
): AnalysisSummary {
  const player = sideStats(playerColor, moves);
  const opponent = sideStats(playerColor === 'w' ? 'b' : 'w', moves);
  const withLoss = moves.filter((entry) => entry.lossPawns > 0);
  const sorted = [...withLoss].sort((a, b) => b.lossPawns - a.lossPawns);
  const biggest = sorted[0] ?? null;
  const keyMoments = sorted
    .filter((entry) => entry.lossPawns >= 0.55)
    .slice(0, 3)
    .map((entry) => entry.ply);

  const verdictParts: string[] = [];
  if (player.accuracy >= 90 && result.outcome !== 'loss') verdictParts.push('Velmi čistý výkon.');
  else if (player.accuracy >= 90) {
    verdictParts.push('Engine nenašel jednu velkou chybu, ale partii jsi prohrál.');
  } else if (player.accuracy >= 80) verdictParts.push('Solidní partie.');
  else if (player.accuracy >= 65) verdictParts.push('Průměrný výkon s několika slabšími momenty.');
  else verdictParts.push('Tahle partie byla hlavně o chybách.');

  if (player.blunders) {
    verdictParts.push(
      `${player.blunders} ${player.blunders === 1 ? 'hrubka' : player.blunders < 5 ? 'hrubky' : 'hrubek'}.`,
    );
  }
  if (biggest) {
    const leadsToMate = biggest.evalAfter?.mate !== null && biggest.evalAfter?.mate !== undefined;
    verdictParts.push(
      leadsToMate
        ? `Největší obrat přišel po tahu ${biggest.move.san} a vedl k matu.`
        : `Největší ztráta přišla v tahu ${biggest.move.san} (${biggest.lossPawns.toFixed(1)} pěšce).`,
    );
  } else {
    verdictParts.push('Bez výrazné chyby, kterou by engine potrestal.');
  }
  if (opponent.accuracy < 50 && opponent.moves >= 3) {
    verdictParts.push('Soupeř hodně chyboval, takže tvoje přesnost je trochu nadhodnocená.');
  }
  verdictParts.push(
    `Přesnost ${player.accuracy.toFixed(1)} %, průměrná ztráta ${player.acpl.toFixed(2)} pěšce na tah.`,
  );

  return {
    depth,
    player,
    opponent,
    biggestSwing: biggest
      ? {
          ply: biggest.ply,
          san: biggest.move.san,
          color: biggest.move.color,
          lossPawns: biggest.lossPawns,
        }
      : null,
    keyMoments,
    verdict: verdictParts.join(' '),
  };
}

function buildPositionFens(game: ArchivedGame): { fens: string[]; moves: MoveRecord[] } {
  const chess = new Chess();
  const fens: string[] = [chess.fen()];
  const moves: MoveRecord[] = [];
  for (const move of game.moves) {
    try {
      chess.move({ from: move.from, to: move.to, promotion: move.promotion });
    } catch {
      break;
    }
    fens.push(chess.fen());
    moves.push(move);
  }
  return { fens, moves };
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function analyzeGame(
  game: ArchivedGame,
  engine: StockfishEngine,
  options: AnalyzeGameOptions = {},
): Promise<GameAnalysis> {
  const depth = options.depth ?? ANALYSIS_DEPTH;
  const timeoutMs = options.timeoutMs ?? SEARCH_TIMEOUT_MS;
  const { fens, moves } = buildPositionFens(game);
  if (!moves.length) throw new Error('Partie neobsahuje žádné tahy.');

  const positions: AnalyzedPosition[] = [];
  let complete = true;
  let successful = 0;

  for (let index = 0; index < fens.length; index += 1) {
    if (options.shouldStop?.()) throw new AnalysisCancelledError();
    const fen = fens[index];
    const chess = new Chess(fen);
    const isTerminal = chess.isGameOver();
    let evalScore: EvalScore | null = null;
    let bestMoveSan: string | null = null;
    let bestMoveUci: string | null = null;
    let pv: string[] = [];

    if (isTerminal) {
      evalScore = terminalEval(chess);
      successful += 1;
    } else {
      try {
        const search = await engine.search({
          fen,
          depth,
          skill: 20,
          timeoutMs,
        });
        const white = evalToWhite(search.score, chess.turn() as Color);
        evalScore = {
          cp: white.cp,
          mate: white.mate,
          depth: search.depth,
          bestMoveSan: search.bestMoveSan,
          bestMoveUci: search.bestMoveUci,
          pv: search.pv,
        };
        bestMoveSan = search.bestMoveSan;
        bestMoveUci = search.bestMoveUci;
        pv = search.pv;
        successful += 1;
      } catch {
        complete = false;
      }
    }

    positions.push({
      ply: index,
      fen,
      evalScore,
      bestMoveSan,
      bestMoveUci,
      pv,
    });
    options.onProgress?.(index + 1, fens.length);
    await yieldToUi();
  }

  if (!successful) {
    throw new Error('Stockfish nevrátil žádné hodnocení. Zkus to znovu.');
  }

  const analyzedMoves: AnalyzedMove[] = moves.map((move, index) => {
    const before = positions[index];
    const after = positions[index + 1];
    const { quality, deltaPawns } = qualityFromEvalChange(
      before?.evalScore ?? null,
      after?.evalScore ?? null,
      move.color,
    );
    const lossPawns = Math.min(10, Math.max(0, -deltaPawns));
    const isBest =
      Boolean(before?.bestMoveSan) &&
      normalizeSan(before?.bestMoveSan) === normalizeSan(move.san);
    const entry: AnalyzedMove = {
      ply: index,
      move,
      fenBefore: before?.fen ?? fens[index],
      fenAfter: after?.fen ?? fens[index + 1],
      evalBefore: before?.evalScore ?? null,
      evalAfter: after?.evalScore ?? null,
      quality,
      lossPawns,
      isBest,
      bestMoveSan: before?.bestMoveSan ?? null,
      bestMoveUci: before?.bestMoveUci ?? null,
      pv: before?.pv ?? [],
      explanation: '',
    };
    entry.explanation = explainMove(entry, game.playerColor);
    return entry;
  });

  return {
    version: 1,
    analyzedAt: Date.now(),
    depth,
    positions,
    moves: analyzedMoves,
    summary: buildSummary(game.playerColor, analyzedMoves, depth, game.result),
    complete: complete && positions.every((position) => position.evalScore !== null),
  };
}

export function evalAtPly(analysis: GameAnalysis | null, ply: number): EvalScore | null {
  if (!analysis) return null;
  if (ply <= 0) return analysis.positions[0]?.evalScore ?? null;
  return analysis.moves[ply - 1]?.evalAfter ?? analysis.positions[ply]?.evalScore ?? null;
}

export function fenAtPly(game: ArchivedGame, ply: number): string {
  const chess = new Chess();
  const limit = Math.max(0, Math.min(ply, game.moves.length));
  for (let index = 0; index < limit; index += 1) {
    const move = game.moves[index];
    try {
      chess.move({ from: move.from, to: move.to, promotion: move.promotion });
    } catch {
      break;
    }
  }
  return chess.fen();
}

export function graphValue(score: EvalScore | null): number {
  if (!score) return 0;
  if (score.mate !== null) return score.mate > 0 ? 6 : -6;
  return clamp(score.cp / 100, -6, 6);
}
