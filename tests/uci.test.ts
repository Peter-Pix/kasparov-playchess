import { describe, expect, it } from 'vitest';
import { parseBestMove, parseInfoLine } from '@/lib/engine/uci';

describe('UCI parsing', () => {
  it('parses cp evaluation and principal variation', () => {
    const info = parseInfoLine('info depth 12 seldepth 16 multipv 1 score cp -34 nodes 1200 nps 50000 pv e2e4 e7e5 g1f3');
    expect(info).toEqual({
      depth: 12,
      seldepth: 16,
      multipv: 1,
      score: { type: 'cp', value: -34 },
      nodes: 1200,
      nps: 50000,
      pv: ['e2e4', 'e7e5', 'g1f3'],
    });
  });

  it('parses mate scores', () => {
    const info = parseInfoLine('info depth 8 score mate 3 pv h5f7');
    expect(info?.score).toEqual({ type: 'mate', value: 3 });
  });

  it('parses bestmove and none', () => {
    expect(parseBestMove('bestmove e2e4 ponder e7e5')).toBe('e2e4');
    expect(parseBestMove('bestmove (none)')).toBeNull();
    expect(parseBestMove('info depth 1')).toBeNull();
  });
});
