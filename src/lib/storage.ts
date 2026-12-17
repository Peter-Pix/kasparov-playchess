import { Chess } from 'chess.js';
import type {
  ChatMessage,
  EvalScore,
  GameResult,
  MoveRecord,
  PersistedGame,
  Settings,
  Stats,
  StyleProfile,
} from '@/lib/types';
import type { SpeechMemoryEntry, SpeechMemoryKind } from '@/lib/personality/speech-memory';

const STORAGE_KEY = 'kasparov-playchess-v1';
const MAX_CHAT = 80;

export const DEFAULT_SETTINGS: Settings = {
  playerColor: 'w',
  randomColor: false,
  difficulty: 4,
  difficultyMode: 'adaptive',
  assistance: 'occasional',
  adaptiveRating: 900,
};

export const DEFAULT_STATS: Stats = {
  games: 0,
  wins: 0,
  losses: 0,
  draws: 0,
  blunders: 0,
  moves: 0,
  totalThinkMs: 0,
  bestWinStreak: 0,
  winStreak: 0,
};

export const DEFAULT_STYLE: StyleProfile = {
  moveSamples: [],
  blunders: 0,
  moves: 0,
  recentResults: [],
  adaptiveRating: 900,
};

function isChatMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    (record.role === 'user' || record.role === 'assistant' || record.role === 'system') &&
    typeof record.text === 'string' &&
    typeof record.at === 'number'
  );
}

function isMoveRecord(value: unknown): value is MoveRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record.san === 'string' && typeof record.uci === 'string' && typeof record.at === 'number';
}

function sanitizeSettings(value: unknown): Settings {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const color = record.playerColor === 'b' ? 'b' : 'w';
  const assistance =
    record.assistance === 'none' || record.assistance === 'coach' ? record.assistance : 'occasional';
  const difficultyMode = record.difficultyMode === 'fixed' ? 'fixed' : 'adaptive';
  return {
    playerColor: color,
    randomColor: Boolean(record.randomColor),
    difficulty: Math.min(10, Math.max(1, Number(record.difficulty) || 4)),
    difficultyMode,
    assistance,
    adaptiveRating: Math.min(2400, Math.max(600, Number(record.adaptiveRating) || 900)),
  };
}

function sanitizeStats(value: unknown): Stats {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const number = (key: keyof Stats) => Math.max(0, Number(record[key]) || 0);
  return {
    games: number('games'),
    wins: number('wins'),
    losses: number('losses'),
    draws: number('draws'),
    blunders: number('blunders'),
    moves: number('moves'),
    totalThinkMs: number('totalThinkMs'),
    bestWinStreak: number('bestWinStreak'),
    winStreak: number('winStreak'),
  };
}

function sanitizeStyle(value: unknown): StyleProfile {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const samples = Array.isArray(record.moveSamples)
    ? record.moveSamples.map(Number).filter((value) => Number.isFinite(value) && value > 0).slice(-12)
    : [];
  const results = Array.isArray(record.recentResults)
    ? record.recentResults.filter(
        (value) => value === 'win' || value === 'loss' || value === 'draw' || value === 'aborted',
      )
    : [];
  return {
    moveSamples: samples,
    blunders: Math.max(0, Number(record.blunders) || 0),
    moves: Math.max(0, Number(record.moves) || 0),
    recentResults: results.slice(-20) as StyleProfile['recentResults'],
    adaptiveRating: Math.min(2400, Math.max(600, Number(record.adaptiveRating) || 900)),
  };
}

function sanitizeSpeechMemory(value: unknown): SpeechMemoryEntry[] {
  if (!Array.isArray(value)) return [];
  const kinds = new Set<SpeechMemoryKind>([
    'curated',
    'llm',
    'warning',
    'hint',
    'result',
    'start',
    'system',
  ]);
  return value
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
    .map((entry) => ({
      text: typeof entry.text === 'string' ? entry.text.trim() : '',
      category: typeof entry.category === 'string' ? entry.category : undefined,
      kind: kinds.has(entry.kind as SpeechMemoryKind)
        ? (entry.kind as SpeechMemoryKind)
        : 'curated',
      at: Number(entry.at) || 0,
    }))
    .filter((entry) => entry.text && entry.at > 0)
    .slice(-50);
}

export function loadState(): PersistedGame | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedGame>;
    if (parsed.version !== 1) return null;
    if (typeof parsed.fen !== 'string') return null;
    new Chess(parsed.fen);
    const phase = parsed.phase === 'playing' || parsed.phase === 'over' ? parsed.phase : 'setup';
    const moves = Array.isArray(parsed.moves) ? parsed.moves.filter(isMoveRecord) : [];
    const chat = Array.isArray(parsed.chat) ? parsed.chat.filter(isChatMessage).slice(-MAX_CHAT) : [];
    const settings = sanitizeSettings(parsed.settings);
    const stats = sanitizeStats(parsed.stats);
    const style = sanitizeStyle(parsed.style);
    return {
      version: 1,
      phase,
      fen: parsed.fen,
      moves,
      playerColor: parsed.playerColor === 'b' ? 'b' : 'w',
      settings,
      result: (parsed.result as GameResult | null) ?? null,
      chat,
      stats,
      style,
      evalScore: (parsed.evalScore as EvalScore | null) ?? null,
      speechMemory: sanitizeSpeechMemory(parsed.speechMemory),
      savedAt: Number(parsed.savedAt) || Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveState(state: PersistedGame): void {
  if (typeof window === 'undefined') return;
  try {
    const compact: PersistedGame = {
      ...state,
      chat: state.chat.slice(-MAX_CHAT),
      savedAt: Date.now(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Storage may be full or blocked. The game continues in memory.
  }
}

export function clearState(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function newGameSnapshot(
  fen: string,
  playerColor: Settings['playerColor'],
  settings: Settings,
  stats: Stats,
  style: StyleProfile,
  chat: ChatMessage[],
): PersistedGame {
  return {
    version: 1,
    phase: 'playing',
    fen,
    moves: [],
    playerColor,
    settings,
    result: null,
    chat,
    stats,
    style,
    evalScore: null,
    speechMemory: [],
    savedAt: Date.now(),
  };
}
