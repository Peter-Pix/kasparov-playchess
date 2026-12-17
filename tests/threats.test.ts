import { describe, expect, it } from 'vitest';
import { findThreats } from '@/lib/chess/threats';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('findThreats', () => {
  it('returns no threat in the starting position', () => {
    expect(findThreats(START)).toEqual([]);
  });

  it('detects an undefended queen as a critical capture threat', () => {
    const fen = 'r3k3/8/8/8/8/8/8/Q3K3 w - - 0 1';
    const threats = findThreats(fen);
    const capture = threats.find((threat) => threat.kind === 'capture');
    expect(capture).toBeDefined();
    expect(capture?.attacker.type).toBe('r');
    expect(capture?.target?.type).toBe('q');
    expect(capture?.level).toBe(3);
    expect(capture?.text).toContain('věž');
    expect(capture?.text).toContain('dámu');
  });

  it('detects a knight fork against queen and rook', () => {
    const fen = 'k7/3Q3R/5n2/8/8/8/8/4K3 w - - 0 1';
    const threats = findThreats(fen);
    const fork = threats.find((threat) => threat.kind === 'fork');
    expect(fork).toBeDefined();
    expect(fork?.attacker.type).toBe('n');
    expect(fork?.level).toBe(3);
    expect(fork?.text).toContain('vidličí');
  });

  it('ignores threats when the king is in check', () => {
    const fen = '4k3/8/8/8/8/8/4r3/4K3 w - - 0 1';
    expect(findThreats(fen)).toEqual([]);
  });

  it('never reports a threat with a made-up square', () => {
    const fen = 'r3k3/8/8/8/8/8/8/Q3K3 w - - 0 1';
    for (const threat of findThreats(fen)) {
      for (const square of threat.squares) {
        expect(square).toMatch(/^[a-h][1-8]$/);
      }
    }
  });
});
