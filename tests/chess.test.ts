import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import {
  evalToWhite,
  material,
  phaseOf,
  resultForPlayer,
  resultFromChess,
  uciMoveToSan,
} from '@/lib/chess/utils';
import { qualityFromEvalChange } from '@/lib/chess/events';
import { buildFactSheet } from '@/lib/chess/facts';
import { levelStrength, updateAdaptiveRating } from '@/lib/difficulty';

describe('chess utilities', () => {
  it('detects checkmate and maps it to the player', () => {
    const chess = new Chess();
    chess.move('f3');
    chess.move('e5');
    chess.move('g4');
    chess.move('Qh4#');
    const result = resultFromChess(chess);
    expect(result?.reason).toBe('checkmate');
    expect(result?.outcome).toBe('loss');
    expect(resultForPlayer(result, 'w')?.outcome).toBe('loss');
    expect(resultForPlayer(result, 'b')?.outcome).toBe('win');
  });

  it('supports castling, en passant, stalemate and insufficient material', () => {
    const castling = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    const castleMove = castling.move({ from: 'e1', to: 'g1' });
    expect(castleMove.san).toBe('O-O');
    expect(castleMove.isKingsideCastle()).toBe(true);
    expect(castling.get('g1')?.type).toBe('k');
    expect(castling.get('f1')?.type).toBe('r');

    const ep = new Chess();
    ep.move('e4');
    ep.move('a6');
    ep.move('e5');
    ep.move('d5');
    const epMove = ep.move({ from: 'e5', to: 'd6' });
    expect(epMove.isEnPassant()).toBe(true);
    expect(ep.get('d5')).toBeUndefined();

    const stalemate = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
    expect(stalemate.isStalemate()).toBe(true);
    expect(resultFromChess(stalemate)?.outcome).toBe('draw');

    const bareKings = new Chess('8/8/8/8/8/8/8/K6k w - - 0 1');
    expect(bareKings.isInsufficientMaterial()).toBe(true);
    expect(resultFromChess(bareKings)?.reason).toBe('insufficient-material');
  });

  it('computes material and phase', () => {
    const chess = new Chess();
    expect(material(chess.fen()).diff).toBe(0);
    expect(phaseOf(chess)).toBe('opening');
  });

  it('converts UCI to SAN', () => {
    const fen = new Chess().fen();
    expect(uciMoveToSan(fen, 'e2e4')).toBe('e4');
    expect(uciMoveToSan(fen, 'e2e5')).toBeNull();
  });

  it('converts evaluation to White perspective', () => {
    expect(evalToWhite({ type: 'cp', value: 40 }, 'w')).toEqual({ cp: 40, mate: null });
    expect(evalToWhite({ type: 'cp', value: 40 }, 'b')).toEqual({ cp: -40, mate: null });
    expect(evalToWhite({ type: 'mate', value: 2 }, 'b').mate).toBe(-2);
  });

  it('classifies move quality from evaluation change', () => {
    expect(qualityFromEvalChange({ cp: 0, mate: null, depth: 10 }, { cp: -300, mate: null, depth: 10 }, 'w').quality).toBe('blunder');
    expect(qualityFromEvalChange({ cp: 0, mate: null, depth: 10 }, { cp: 120, mate: null, depth: 10 }, 'w').quality).toBe('good');
  });

  it('builds facts without pretending there is a threat', () => {
    const facts = buildFactSheet({ fen: new Chess().fen(), playerColor: 'w' });
    expect(facts.threats).toEqual([]);
    expect(facts.legalMovesSan).toContain('e4');
    expect(facts.phase).toBe('opening');
  });

  it('does not turn the opponent’s move into advice during the opponent’s turn', () => {
    const facts = buildFactSheet({
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      playerColor: 'w',
      bestMoveSan: 'e4',
    });
    expect(facts.turn).toBe('b');
    expect(facts.playerColor).toBe('w');
    expect(facts.threats).toEqual([]);
    expect(facts.bestMoveSan).toBeNull();
    expect(facts.inCheck).toBe(false);
  });

  it('maps difficulty levels and adaptive rating', () => {
    expect(levelStrength(1).skill).toBe(0);
    expect(levelStrength(10).skill).toBe(20);
    const next = updateAdaptiveRating(1000, 'win', 0.3, 0, 20);
    expect(next).toBeGreaterThan(1000);
    expect(next).toBeLessThanOrEqual(2400);
  });
});
