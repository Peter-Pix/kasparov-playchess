import { describe, expect, it } from 'vitest';
import { allowedFactsFromThreats, validateChat, validateComment } from '@/lib/personality/validator';
import type { ThreatFact } from '@/lib/types';

const threat: ThreatFact = {
  key: 'capture:a8a1:q',
  kind: 'capture',
  level: 3,
  attacker: { type: 'r', square: 'a8', value: 5 },
  target: { type: 'q', square: 'a1', value: 9 },
  gain: 9,
  defended: false,
  text: 'Bacha, věž na a8 ti vezme dámu.',
  squares: ['a8', 'a1'],
};

const allowed = allowedFactsFromThreats([threat], ['e4'], ['Nf3', 'e4'], false);

describe('comment validator', () => {
  it('accepts a short factual comment', () => {
    expect(validateComment('Bacha, věž na a8 ti vezme dámu.', allowed).ok).toBe(true);
  });

  it('rejects more than one sentence', () => {
    const result = validateComment('Dobrý tah. Ale stejně prohraješ.', allowed);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('too-many-sentences');
  });

  it('rejects a made-up square', () => {
    const result = validateComment('Bacha na věž na h6.', allowed);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/unknown-square/);
  });

  it('rejects a made-up move', () => {
    const result = validateComment('Zahraj Qh5.', allowed);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/unknown-move/);
  });

  it('rejects an invented threat piece', () => {
    const result = validateComment('Bacha, jezdec ti bere dámu.', allowed);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('invented-threat-piece');
  });

  it('rejects corporate AI phrasing', () => {
    const result = validateComment('Samozřejmě ti rád pomohu.', allowed);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('ai-phrase');
  });

  it('allows a longer chat answer', () => {
    const chatAllowed = { ...allowed, squares: ['a8', 'a1', 'e4'] };
    const result = validateChat('Bacha, věž na a8 ti vezme dámu. Zahraj e4 a kryj pole.', chatAllowed);
    expect(result.ok).toBe(true);
  });

  it('rejects an invented mate claim', () => {
    const result = validateComment('Hrozí mat na e4.', allowed);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('invented-mate');
  });

  it('rejects the silence token and punctuation-only output', () => {
    expect(validateComment('MLC', allowed).reason).toBe('silence-token');
    expect(validateComment('…', allowed).reason).toBe('punctuation-only');
  });

  it('rejects a claimed advantage that the evaluation does not support', () => {
    const balanced = allowedFactsFromThreats([], [], [], false, 0.2);
    expect(validateComment('Máš navrch.', balanced).reason).toBe('invented-advantage');
    const winning = allowedFactsFromThreats([], [], [], false, 1.5);
    expect(validateComment('Máš navrch.', winning).ok).toBe(true);
  });

  it('rejects a move presented as played when it is only legal', () => {
    const historySafe = {
      ...allowedFactsFromThreats([], [], ['e4', 'e5'], false, 0, [], ['e4']),
      squares: ['e4', 'e5'],
    };
    const invented = validateChat('Zatím jen klasické e4 e5.', historySafe);
    expect(invented.ok).toBe(false);
    expect(invented.reason).toBe('invented-history:e5');
    expect(validateChat('Zahraj e5.', historySafe).ok).toBe(true);
  });
});
