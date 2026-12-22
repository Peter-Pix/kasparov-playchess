'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ArchivedGame, GameAnalysis } from '@/lib/types';
import {
  createArchivedGame,
  deleteArchivedGame,
  loadArchivedGames,
  saveArchivedAnalysis,
  upsertArchivedGame,
  type ArchiveSnapshot,
} from '@/lib/archive';

export interface GameArchive {
  hydrated: boolean;
  games: ArchivedGame[];
  latestId: string | null;
  saveGame: (snapshot: ArchiveSnapshot) => void;
  saveAnalysis: (id: string, analysis: GameAnalysis) => void;
  removeGame: (id: string) => void;
}

export function useGameArchive(): GameArchive {
  const [games, setGames] = useState<ArchivedGame[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setGames(loadArchivedGames());
    setHydrated(true);
  }, []);

  const saveGame = useCallback((snapshot: ArchiveSnapshot) => {
    const entry = createArchivedGame(snapshot);
    setGames(upsertArchivedGame(entry));
  }, []);

  const saveAnalysis = useCallback((id: string, analysis: GameAnalysis) => {
    setGames(saveArchivedAnalysis(id, analysis));
  }, []);

  const removeGame = useCallback((id: string) => {
    setGames(deleteArchivedGame(id));
  }, []);

  return {
    hydrated,
    games,
    latestId: games[0]?.id ?? null,
    saveGame,
    saveAnalysis,
    removeGame,
  };
}
