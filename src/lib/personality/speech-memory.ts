export type SpeechMemoryKind = 'curated' | 'llm' | 'warning' | 'hint' | 'result' | 'start' | 'system';

export interface SpeechMemoryEntry {
  text: string;
  category?: string;
  kind: SpeechMemoryKind;
  at: number;
}

export interface SpeechMemoryCheck {
  ok: boolean;
  reason?: 'exact-repeat' | 'near-repeat' | 'recent-variant';
  similarity: number;
  closest?: SpeechMemoryEntry;
}

const STOPWORDS = new Set([
  'a', 'se', 'na', 'to', 'je', 'ze', 'v', 's', 'z', 'do', 'mi', 'ti', 'ty', 'ja',
  'me', 'mam', 'si', 'u', 'o', 'i', 'k', 'pro', 'jak', 'co', 'tak', 'ale', 'nebo',
  'ani', 'uz', 'jsi', 'bys', 'by', 'byl', 'byla', 'bylo', 'ten', 'ta', 'vse', 'vsak',
  'tam', 'tu', 'tady', 'jako', 'proste', 'jen', 'uz', 'pak', 'ted', 'teda',
]);

export function normalizeSpeechText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function words(text: string): string[] {
  return normalizeSpeechText(text)
    .split(' ')
    .filter((word) => word.length > 2 && !STOPWORDS.has(word));
}

function jaccard(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let intersection = 0;
  for (const word of setA) {
    if (setB.has(word)) intersection += 1;
  }
  return intersection / (setA.size + setB.size - intersection);
}

function bigrams(text: string): Set<string> {
  const compact = normalizeSpeechText(text).replace(/\s/g, '');
  const result = new Set<string>();
  for (let index = 0; index < compact.length - 1; index += 1) {
    result.add(compact.slice(index, index + 2));
  }
  return result;
}

function dice(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const gram of a) {
    if (b.has(gram)) intersection += 1;
  }
  return (2 * intersection) / (a.size + b.size);
}

/** 0 = different, 1 = same. Works on short Czech one-liners. */
export function textSimilarity(a: string, b: string): number {
  const normalizedA = normalizeSpeechText(a);
  const normalizedB = normalizeSpeechText(b);
  if (!normalizedA || !normalizedB) return 0;
  if (normalizedA === normalizedB) return 1;
  const wordSimilarity = jaccard(words(a), words(b));
  const charSimilarity = dice(bigrams(a), bigrams(b));
  return Math.max(0, Math.min(1, 0.58 * wordSimilarity + 0.42 * charSimilarity));
}

export function isNearDuplicate(text: string, recentTexts: string[], threshold = 0.55): boolean {
  const normalized = normalizeSpeechText(text);
  if (!normalized) return true;
  return recentTexts.some((recent) => {
    const other = normalizeSpeechText(recent);
    if (!other) return false;
    return other === normalized || textSimilarity(text, recent) >= threshold;
  });
}

export interface SpeechMemoryOptions {
  capacity?: number;
  maxAgeMs?: number;
}

/**
 * A rolling speech buffer. The newest 50 utterances are remembered; the 51st
 * pushes the oldest one out. Exact repeats are blocked while an utterance is
 * in the buffer; close paraphrases get progressively shorter time windows.
 */
export class SpeechMemory {
  private items: SpeechMemoryEntry[] = [];
  private readonly capacity: number;
  private readonly maxAgeMs: number;

  constructor(entries: SpeechMemoryEntry[] = [], options: SpeechMemoryOptions = {}) {
    this.capacity = options.capacity ?? 50;
    this.maxAgeMs = options.maxAgeMs ?? 90 * 60_000;
    const now = Date.now();
    for (const entry of entries) {
      if (!entry || typeof entry.text !== 'string' || !entry.text.trim()) continue;
      if (!Number.isFinite(entry.at)) continue;
      this.items.push({
        text: entry.text.trim(),
        category: entry.category,
        kind: entry.kind ?? 'curated',
        at: entry.at,
      });
    }
    this.items.sort((a, b) => a.at - b.at);
    this.prune(now);
  }

  private prune(now: number): void {
    this.items = this.items
      .filter((entry) => now - entry.at <= this.maxAgeMs)
      .slice(-this.capacity);
  }

  recent(now = Date.now()): SpeechMemoryEntry[] {
    this.prune(now);
    return this.items;
  }

  snapshot(): SpeechMemoryEntry[] {
    return this.items.map((entry) => ({ ...entry }));
  }

  remember(
    text: string,
    meta: { category?: string; kind?: SpeechMemoryKind; at?: number } = {},
  ): SpeechMemoryEntry | null {
    const clean = text.trim();
    if (!clean) return null;
    const at = meta.at ?? Date.now();
    const normalized = normalizeSpeechText(clean);
    this.items = this.items.filter((entry) => normalizeSpeechText(entry.text) !== normalized);
    const entry: SpeechMemoryEntry = {
      text: clean,
      category: meta.category,
      kind: meta.kind ?? 'curated',
      at,
    };
    this.items.push(entry);
    this.prune(at);
    return { ...entry };
  }

  check(
    text: string,
    options: { now?: number; category?: string } = {},
  ): SpeechMemoryCheck {
    const now = options.now ?? Date.now();
    const items = this.recent(now);
    const normalized = normalizeSpeechText(text);
    let bestSimilarity = 0;
    let closest: SpeechMemoryEntry | undefined;

    for (let index = 0; index < items.length; index += 1) {
      const entry = items[index];
      const entryNormalized = normalizeSpeechText(entry.text);
      const similarity =
        entryNormalized === normalized ? 1 : textSimilarity(text, entry.text);
      if (similarity > bestSimilarity) {
        bestSimilarity = similarity;
        closest = entry;
      }
      if (entryNormalized === normalized) {
        return { ok: false, reason: 'exact-repeat', similarity: 1, closest: entry };
      }

      const age = now - entry.at;
      const slotsFromEnd = items.length - 1 - index;
      if (similarity >= 0.84 && (age < 30 * 60_000 || slotsFromEnd < 25)) {
        return { ok: false, reason: 'near-repeat', similarity, closest: entry };
      }
      if (similarity >= 0.55 && age < 8 * 60_000) {
        return { ok: false, reason: 'recent-variant', similarity, closest: entry };
      }
    }

    return { ok: true, similarity: bestSimilarity, closest };
  }

  recentTexts(limit = 25, now = Date.now()): string[] {
    return this.recent(now).slice(-limit).map((entry) => entry.text);
  }

  categoryCount(category: string, window = 8, now = Date.now()): number {
    return this.recent(now)
      .filter((entry) => entry.category === category)
      .slice(-window).length;
  }
}
