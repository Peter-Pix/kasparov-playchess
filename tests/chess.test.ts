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

  it('maps difficulty levels and adaptive rating', () => {
    expect(levelStrength(1).skill).toBe(0);
    expect(levelStrength(10).skill).toBe(20);
    const next = updateAdaptiveRating(1000, 'win', 0.3, 0, 20);
    expect(next).toBeGreaterThan(1000);
    expect(next).toBeLessThanOrEqual(2400);
  });
});
