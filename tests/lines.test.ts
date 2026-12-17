import { describe, expect, it } from 'vitest';
import { LINE_LIBRARY } from '@/lib/personality/lines';

describe('curated line library', () => {
  it('keeps every floating one-liner short enough', () => {
    for (const [category, entries] of Object.entries(LINE_LIBRARY)) {
      for (const entry of entries) {
        expect(entry.text.length, `${category}: ${entry.text}`).toBeLessThanOrEqual(72);
        expect(entry.text).not.toContain('\n');
      }
    }
  });

  it('uses unique ids', () => {
    const ids = Object.values(LINE_LIBRARY).flatMap((entries) => entries.map((entry) => entry.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
