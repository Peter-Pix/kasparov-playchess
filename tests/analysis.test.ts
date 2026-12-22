import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { analyzeGame, fenAtPly } from '@/lib/analysis';
import type { StockfishEngine } from '@/lib/engine/stockfish';
import type { ArchivedGame, MoveRecord } from '@/lib/types';

function record(san: string, uci: string, color: 'w' | 'b', at: number): MoveRecord {
  return {
    san,
    uci,
    color,
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    piece: 'p',
    check: san.includes('+') || san.includes('#'),
    mate: san.includes('#'),
    castling: false,
    at,
  };
}

function foolsMateGame(): ArchivedGame {
  return {
    id: 'test-game',
    createdAt: 1,
    finishedAt: 4,
    playerColor: 'w',
    settings: {
      playerColor: 'w',
      randomColor: false,
      difficulty: 4,
      difficultyMode: 'fixed',
      assistance: 'occasional',
      adaptiveRating: 900,
    },
    result: { outcome: 'loss', reason: 'checkmate', winner: 'b' },
    moves: [
      record('f3', 'f2f3', 'w', 1),
      record('e5', 'e7e5', 'b', 2),
      record('g4', 'g2g4', 'w', 3),
      record('Qh4#', 'd8h4', 'b', 4),
    ],
    finalFen: '',
  };
}

function fakeEngine(game: ArchivedGame): StockfishEngine {
  const chess = new Chess();
  const whiteCp = [20, -100, -50, -350];
  const bestMoves = ['e4', 'e2e4', 'Nf3', 'g1f3', 'Qh4', 'd8h4'];
  const positionMap = new Map<string, { cp: number; best: string }>();
  whiteCp.forEach((cp, index) => {
    positionMap.set(chess.fen(), { cp, best: bestMoves[index * 2] ?? 'e4' });
    if (index < game.moves.length) {
      const move = game.moves[index];
      chess.move({ from: move.from, to: move.to, promotion: move.promotion });
    }
  });

  return {
    search: async ({ fen }: { fen: string }) => {
      const found = positionMap.get(fen) ?? { cp: 0, best: 'e4' };
      const turn = new Chess(fen).turn();
      const scoreForSide = turn === 'w' ? found.cp : -found.cp;
      return {
        bestMoveUci: found.best,
        bestMoveSan: found.best === 'e4' ? 'e4' : found.best === 'Nf3' ? 'Nf3' : found.best === 'Qh4' ? 'Qh4' : null,
        score: { type: 'cp' as const, value: scoreForSide },
        depth: 10,
        pv: [],
      };
    },
  } as unknown as StockfishEngine;
}

describe('analyzeGame', () => {
  it('classifies blunders and provides a replay explanation', async () => {
    const game = foolsMateGame();
    const analysis = await analyzeGame(game, fakeEngine(game), { depth: 8 });

    expect(analysis.moves).toHaveLength(4);
    expect(analysis.positions).toHaveLength(5);
    expect(analysis.complete).toBe(true);
    expect(analysis.moves[0].quality).toBe('mistake');
    expect(analysis.moves[2].lossPawns).toBeGreaterThan(2);
    expect(analysis.moves[3].explanation.toLowerCase()).toContain('mat');
    expect(analysis.summary.player.moves).toBe(2);
    expect(analysis.summary.player.blunders).toBeGreaterThanOrEqual(1);
  });

  it('rebuilds positions for replay', () => {
    const game = foolsMateGame();
    expect(fenAtPly(game, 0)).toBe(new Chess().fen());
    expect(fenAtPly(game, 2)).not.toBe(fenAtPly(game, 0));
    expect(fenAtPly(game, 99)).toBe(fenAtPly(game, game.moves.length));
  });
});
