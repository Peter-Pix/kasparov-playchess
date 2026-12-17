import { describe, expect, it } from 'vitest';
import { TempoTracker } from '@/lib/personality/scheduler';

describe('TempoTracker', () => {
  it('adapts to a fast player and detects a sudden long think', () => {
    const tempo = new TempoTracker();
    for (let i = 0; i < 8; i += 1) tempo.push(4000);
    expect(tempo.classify(4200)).toBe('fast');
    expect(tempo.classify(9000)).toBe('slow');
    expect(tempo.classify(50000)).toBe('stalled');
  });

  it('does not treat a slow player’s normal time as a crisis', () => {
    const tempo = new TempoTracker();
    for (let i = 0; i < 8; i += 1) tempo.push(30000);
    expect(tempo.classify(31000)).toBe('normal');
    expect(tempo.classify(45000)).toBe('slow');
  });

  it('keeps a bounded rolling window', () => {
    const tempo = new TempoTracker();
    for (let i = 0; i < 20; i += 1) tempo.push(1000 + i * 100);
    expect(tempo.count).toBe(12);
    expect(tempo.snapshot()).toHaveLength(12);
  });
});
