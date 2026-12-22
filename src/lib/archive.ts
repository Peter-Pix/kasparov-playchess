import type {
  ArchivedGame,
  Color,
  GameAnalysis,
  GameResult,
  MoveRecord,
  Settings,
} from '@/lib/types';
import { DEFAULT_SETTINGS } from '@/lib/storage';

const ARCHIVE_KEY = 'kasparov-playchess-history-v1';
const MAX_ARCHIVED_GAMES = 50;

export interface ArchiveSnapshot {
  playerColor: Color;
  settings: Settings;
  result: GameResult;
  moves: MoveRecord[];
  finalFen: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sanitizeSettings(value: unknown): Settings {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const playerColor = record.playerColor === 'b' ? 'b' : 'w';
  const assistance =
    record.assistance === 'none' || record.assistance === 'coach' ? record.assistance : 'occasional';
  const difficultyMode = record.difficultyMode === 'fixed' ? 'fixed' : 'adaptive';
  return {
    playerColor,
    randomColor: Boolean(record.randomColor),
    difficulty: clamp(Number(record.difficulty) || DEFAULT_SETTINGS.difficulty, 1, 10),
    difficultyMode,
    assistance,
    adaptiveRating: clamp(Number(record.adaptiveRating) || 900, 600, 2400),
  };
}

function isMoveRecord(value: unknown): value is MoveRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.san === 'string' &&
    typeof record.uci === 'string' &&
    (record.color === 'w' || record.color === 'b') &&
    typeof record.from === 'string' &&
    typeof record.to === 'string' &&
    typeof record.at === 'number'
  );
}

function isGameResult(value: unknown): value is GameResult {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    (record.outcome === 'win' ||
      record.outcome === 'loss' ||
      record.outcome === 'draw' ||
      record.outcome === 'aborted') &&
    typeof record.reason === 'string'
  );
}

function sanitizeAnalysis(value: unknown): GameAnalysis | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Partial<GameAnalysis>;
  if (record.version !== 1 || !Array.isArray(record.positions) || !Array.isArray(record.moves)) {
    return null;
  }
  if (!record.summary || typeof record.summary !== 'object') return null;
  const summary = record.summary as { player?: unknown; opponent?: unknown };
  if (
    !summary.player ||
    typeof summary.player !== 'object' ||
    !summary.opponent ||
    typeof summary.opponent !== 'object'
  ) {
    return null;
  }
  const positions = record.positions.filter(
    (position) =>
      position &&
      typeof position === 'object' &&
      typeof position.fen === 'string' &&
      typeof position.ply === 'number',
  );
  const moves = record.moves.filter(
    (move) => move && typeof move === 'object' && isMoveRecord(move.move),
  );
  if (!moves.length) return null;
  return {
    version: 1,
    analyzedAt: Number(record.analyzedAt) || Date.now(),
    depth: Number(record.depth) || 10,
    positions,
    moves,
    summary: record.summary,
    complete: Boolean(record.complete),
  };
}

function sanitizeArchivedGame(value: unknown): ArchivedGame | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'string' || !Array.isArray(record.moves)) return null;
  if (!isGameResult(record.result)) return null;
  const moves = record.moves.filter(isMoveRecord);
  if (!moves.length) return null;
  const playerColor = record.playerColor === 'b' ? 'b' : 'w';
  return {
    id: record.id,
    createdAt: Number(record.createdAt) || moves[0].at,
    finishedAt: Number(record.finishedAt) || moves[moves.length - 1].at,
    playerColor,
    settings: sanitizeSettings(record.settings),
    result: record.result,
    moves,
    finalFen: typeof record.finalFen === 'string' ? record.finalFen : '',
    analysis: sanitizeAnalysis(record.analysis),
  };
}

export function archiveIdForSnapshot(snapshot: ArchiveSnapshot): string {
  const first = snapshot.moves[0]?.at ?? Date.now();
  const last = snapshot.moves[snapshot.moves.length - 1]?.at ?? first;
  return `game-${first}-${last}-${snapshot.result.outcome}-${snapshot.moves.length}`;
}

export function createArchivedGame(snapshot: ArchiveSnapshot): ArchivedGame {
  const first = snapshot.moves[0]?.at ?? Date.now();
  const last = snapshot.moves[snapshot.moves.length - 1]?.at ?? first;
  return {
    id: archiveIdForSnapshot(snapshot),
    createdAt: first,
    finishedAt: last,
    playerColor: snapshot.playerColor,
    settings: sanitizeSettings(snapshot.settings),
    result: snapshot.result,
    moves: snapshot.moves,
    finalFen: snapshot.finalFen,
    analysis: null,
  };
}

export function loadArchivedGames(): ArchivedGame[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(ARCHIVE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeArchivedGame)
      .filter((game): game is ArchivedGame => Boolean(game))
      .sort((a, b) => b.finishedAt - a.finishedAt)
      .slice(0, MAX_ARCHIVED_GAMES);
  } catch {
    return [];
  }
}

function persistArchivedGames(games: ArchivedGame[]): ArchivedGame[] {
  const next = [...games]
    .sort((a, b) => b.finishedAt - a.finishedAt)
    .slice(0, MAX_ARCHIVED_GAMES);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ARCHIVE_KEY, JSON.stringify(next));
    } catch {
      // History is a nice-to-have; never block the game on storage failure.
    }
  }
  return next;
}

export function upsertArchivedGame(game: ArchivedGame): ArchivedGame[] {
  const current = loadArchivedGames();
  const existing = current.find((entry) => entry.id === game.id);
  const merged: ArchivedGame = existing
    ? {
        ...existing,
        ...game,
        analysis: game.analysis ?? existing.analysis ?? null,
      }
    : game;
  return persistArchivedGames([merged, ...current.filter((entry) => entry.id !== game.id)]);
}

export function saveArchivedAnalysis(id: string, analysis: GameAnalysis): ArchivedGame[] {
  const current = loadArchivedGames();
  const next = current.map((game) => (game.id === id ? { ...game, analysis } : game));
  return persistArchivedGames(next);
}

export function deleteArchivedGame(id: string): ArchivedGame[] {
  return persistArchivedGames(loadArchivedGames().filter((game) => game.id !== id));
}

export function clearArchive(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ARCHIVE_KEY);
  } catch {
    // ignore
  }
}
