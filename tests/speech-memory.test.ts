import { describe, expect, it } from 'vitest';
import {
  SpeechMemory,
  isNearDuplicate,
  normalizeSpeechText,
  textSimilarity,
} from '@/lib/personality/speech-memory';
import { LINE_LIBRARY, pickFreshLine, pickLineAvoiding } from '@/lib/personality/lines';
import { allowedFactsFromThreats, validateComment } from '@/lib/personality/validator';

describe('speech memory', () => {
  it('normalizes Czech text and recognizes exact repeats', () => {
    expect(normalizeSpeechText('Tohle bolelo. V dobrým!')).toBe('tohle bolelo v dobrym');
    const memory = new SpeechMemory();
    memory.remember('Tohle bolelo. V dobrým.', { kind: 'curated', category: 'playerStrong' });
    const check = memory.check('Tohle bolelo, v dobrým!');
    expect(check.ok).toBe(false);
    expect(check.reason).toBe('exact-repeat');
  });

  it('blocks close paraphrases for a while, but not a different line', () => {
    const memory = new SpeechMemory();
    memory.remember('Tohle bolelo. V dobrým.', { kind: 'curated', category: 'playerStrong' });
    const close = memory.check('Tohle bolelo, ale v dobrém.');
    expect(close.ok).toBe(false);
    const different = memory.check('Pěkně. Začínám tě respektovat.');
    expect(different.ok).toBe(true);
  });

  it('keeps a 50-slot rolling window', () => {
    const memory = new SpeechMemory();
    for (let index = 0; index < 50; index += 1) {
      memory.remember(`unikátní hláška ${index}`, { kind: 'curated' });
    }
    expect(memory.recent()).toHaveLength(50);
    const oldest = memory.recent()[0].text;
    memory.remember('nová hláška po padesáti', { kind: 'curated' });
    expect(memory.recent()).toHaveLength(50);
    expect(memory.recent().some((entry) => entry.text === oldest)).toBe(false);
  });

  it('compares similarity without diacritics', () => {
    expect(textSimilarity('Dobrý tah.', 'Dobrý tah!')).toBe(1);
    expect(textSimilarity('Dobrý tah.', 'Bacha na dámu.')).toBeLessThan(0.5);
    expect(isNearDuplicate('Tohle bolelo. V dobrým.', ['Tohle bolelo, ale v dobrém.'])).toBe(true);
  });

  it('never picks a line already in the buffer if fresh candidates exist', () => {
    const memory = new SpeechMemory();
    const used = LINE_LIBRARY.idle[0];
    memory.remember(used.text, { kind: 'curated', category: 'idle' });
    const picked = pickFreshLine(
      'idle',
      () => 0.2,
      memory,
      { tempo: 'normal', playerStyle: 'neutral', chatty: false },
      Date.now(),
    );
    expect(picked).not.toBeNull();
    expect(picked?.entry.text).not.toBe(used.text);
  });

  it('falls silent when the whole category is in the buffer', () => {
    const memory = new SpeechMemory();
    for (const entry of LINE_LIBRARY.castle) {
      memory.remember(entry.text, { kind: 'curated', category: 'castle' });
    }
    const picked = pickFreshLine(
      'castle',
      () => 0.2,
      memory,
      { tempo: 'normal', playerStyle: 'neutral', chatty: false },
      Date.now(),
    );
    expect(picked).toBeNull();
  });

  it('server-side validator rejects a repeat from the client buffer', () => {
    const allowed = allowedFactsFromThreats([], [], [], false, 0, [
      'Tohle bolelo. V dobrým.',
    ]);
    const result = validateComment('Tohle bolelo, v dobrým!', allowed);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('recent-exact');
  });

  it('server fallback returns null when every line in a category is recent', () => {
    const recent = LINE_LIBRARY.castle.map((entry) => entry.text);
    expect(pickLineAvoiding('castle', recent)).toBeNull();
    const fresh = pickLineAvoiding('castle', [LINE_LIBRARY.castle[0].text]);
    expect(fresh).not.toBeNull();
    expect(fresh?.text).not.toBe(LINE_LIBRARY.castle[0].text);
  });
});
