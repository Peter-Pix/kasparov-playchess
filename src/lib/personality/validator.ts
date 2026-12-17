import type { ThreatFact } from '@/lib/types';
import { normalizeSpeechText, textSimilarity } from '@/lib/personality/speech-memory';

export interface AllowedFacts {
  squares: string[];
  moves: string[];
  threatPieces: string[];
  checkmate: boolean;
  mateThreat: boolean;
  hasThreats: boolean;
  /** Centipawns converted to pawns, from the player's perspective. */
  evalForPlayer: number;
  recentTexts: string[];
  historyMoves: string[];
}

export interface ValidationResult {
  ok: boolean;
  text: string;
  reason?: string;
}

const BANNED_PHRASES = [
  'jako ai',
  'jako umělá inteligence',
  'rád bych',
  'ráda bych',
  'doufám, že',
  'doufam, ze',
  'samozřejmě',
  'samozrejme',
  'určitě',
  'urcite',
  'pojďme',
  'pojdme',
  'skvělý nápad',
  'skvely napad',
  'jsem jen',
  'nemohu',
  'bohužel',
  'bohuzel',
];

const PIECE_WORDS: Array<{ pattern: RegExp; type: string }> = [
  { pattern: /\b(královn|královn|dám[auy]|dam[auy])\b/i, type: 'q' },
  { pattern: /\b(věž|vez|věže|veze)\b/i, type: 'r' },
  { pattern: /\b(střelec|strelec|střelc|strelc)\b/i, type: 'b' },
  { pattern: /\b(jezdec|jezdce|jezdci|kůň|kun)\b/i, type: 'n' },
  { pattern: /\b(pěšec|pesec|pěšce|pesce|pěšci|pesci)\b/i, type: 'p' },
  { pattern: /\b(král|kral|krále|krale)\b/i, type: 'k' },
];

const SAN_TOKEN =
  /\b(?:O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|[a-h]x[a-h][1-8](?:=[QRBN])?[+#]?|[a-h][1-8](?:=[QRBN])?[+#]?)\b/g;

export function cleanText(raw: string): string {
  return raw
    .replace(/\r/g, '')
    .replace(/[*_#>`]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim()
    .replace(/^["„“]|["„“]$/g, '')
    .trim();
}

export function extractSanTokens(text: string): string[] {
  return Array.from(text.matchAll(SAN_TOKEN), (match) => match[0]);
}

function normalizeSan(token: string): string {
  return token.replace(/[+#]$/, '');
}

function sanIsAllowed(token: string, allowedMoves: string[]): boolean {
  const normalized = normalizeSan(token);
  if (allowedMoves.some((move) => normalizeSan(move) === normalized)) return true;
  // Bare square like e4 is not a move claim; it is handled by square validation.
  if (/^[a-h][1-8]$/.test(normalized)) return true;
  return false;
}

function piecesInText(text: string): string[] {
  const found: string[] = [];
  for (const entry of PIECE_WORDS) {
    if (entry.pattern.test(text)) found.push(entry.type);
  }
  return found;
}

function mentionsWarning(text: string): boolean {
  return /hroz|bacha|pozor|vis[ií]|bere|vezme|přijdeš o|prijdes o|ztrát|ztrat|útoč|utoc|míří|miri|ohrož/i.test(text);
}

function commonChecks(text: string, allowed: AllowedFacts): string | null {
  const lower = text.toLowerCase();
  if (!text) return 'empty';
  if (/^mlc$/i.test(text.trim())) return 'silence-token';
  if (/^[\s.…!?-]+$/.test(text)) return 'punctuation-only';
  if (text.length > 700) return 'too-long';
  if (/\bhttps?:\/\/|www\./i.test(text)) return 'url';
  if (/```|<\/?[a-z][^>]*>/i.test(text)) return 'markup';
  if (BANNED_PHRASES.some((phrase) => lower.includes(phrase))) return 'ai-phrase';
  if (/\b[a-h][09]\b/i.test(text)) return 'invalid-square-rank';

  if (allowed.recentTexts.length) {
    const normalized = normalizeSpeechText(text);
    for (const recent of allowed.recentTexts) {
      if (normalizeSpeechText(recent) === normalized) return 'recent-exact';
      if (textSimilarity(text, recent) >= 0.84) return 'recent-near';
    }
  }

  for (const match of text.matchAll(/\b[a-h][1-8]\b/g)) {
    const square = match[0];
    if (!allowed.squares.length || !allowed.squares.includes(square)) return `unknown-square:${square}`;
  }

  for (const token of extractSanTokens(text)) {
    if (!sanIsAllowed(token, allowed.moves)) return `unknown-move:${token}`;
  }

  if (/(zat[ií]m|dosud|hr[aá]l|prob[eě]h|posledn[ií]|zahr[aá]l|tah byl|tahy byly|odehr[aá]l)/i.test(text)) {
    for (const token of extractSanTokens(text)) {
      const normalized = normalizeSan(token);
      if (/^[a-h][1-8]$/.test(normalized)) continue;
      if (!allowed.historyMoves.some((move) => normalizeSan(move) === normalized)) {
        return `invented-history:${token}`;
      }
    }
    for (const match of text.matchAll(/(?<!na |z |do |k |ve )\b[a-h][1-8]\b/gi)) {
      const square = match[0];
      if (!allowed.historyMoves.some((move) => normalizeSan(move) === square)) {
        return `invented-history:${square}`;
      }
    }
  }

  if (mentionsWarning(text)) {
    const pieces = piecesInText(text);
    if (pieces.some((piece) => !allowed.threatPieces.includes(piece))) return 'invented-threat-piece';
  }

  if (/\bmat\b|matu|matem/i.test(text) && !allowed.checkmate && !allowed.mateThreat) {
    return 'invented-mate';
  }

  if (
    /\b(máš|mas)\s+(navrch|vyhráno|vyhrano|lepší|lepsi)|\b(vyhraješ|vyhrajes)\b/i.test(text) &&
    allowed.evalForPlayer < 1
  ) {
    return 'invented-advantage';
  }
  if (
    /\b(jsi|seš|ses)\s+(v háji|v haji|v problémech|v problemech|prohrál|prohral)|\b(prohraješ|prohrajes)\b/i.test(text) &&
    allowed.evalForPlayer > -1
  ) {
    return 'invented-disadvantage';
  }

  return null;
}

export function validateComment(raw: string, allowed: AllowedFacts): ValidationResult {
  const text = cleanText(raw);
  const reason = commonChecks(text, allowed);
  if (reason) return { ok: false, text, reason };
  if (text.length > 72) return { ok: false, text, reason: 'comment-too-long' };
  if (text.includes('\n')) return { ok: false, text, reason: 'multiline' };

  const sentenceEnders = (text.match(/[.!?]/g) ?? []).length;
  if (sentenceEnders > 1) return { ok: false, text, reason: 'too-many-sentences' };
  if (text.length < 4) return { ok: false, text, reason: 'too-short' };

  return { ok: true, text };
}

export function validateChat(raw: string, allowed: AllowedFacts): ValidationResult {
  const text = cleanText(raw);
  const reason = commonChecks(text, allowed);
  if (reason) return { ok: false, text, reason };
  if (text.length > 700) return { ok: false, text, reason: 'chat-too-long' };
  if (text.length < 2) return { ok: false, text, reason: 'too-short' };
  return { ok: true, text };
}

export function allowedFactsFromThreats(
  threats: ThreatFact[],
  extraSquares: string[],
  moves: string[],
  checkmate = false,
  evalForPlayer = 0,
  recentTexts: string[] = [],
  historyMoves: string[] = [],
): AllowedFacts {
  return {
    squares: Array.from(new Set([...extraSquares, ...threats.flatMap((threat) => threat.squares)])),
    moves,
    threatPieces: Array.from(
      new Set(
        threats.flatMap((threat) => [
          threat.attacker.type,
          ...(threat.target ? [threat.target.type] : []),
          ...(threat.targets?.map((target) => target.type) ?? []),
        ]),
      ),
    ),
    checkmate,
    mateThreat: threats.some((threat) => threat.kind === 'mate'),
    hasThreats: threats.length > 0,
    evalForPlayer,
    recentTexts,
    historyMoves,
  };
}
