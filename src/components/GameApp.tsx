'use client';

import { useEffect, useRef, useState } from 'react';
import { useKasparovGame } from '@/hooks/useKasparovGame';
import { useGameArchive } from '@/hooks/useGameArchive';
import { GameScreen } from '@/components/GameScreen';
import { GameArchivePanel } from '@/components/GameArchivePanel';
import { SetupScreen } from '@/components/SetupScreen';
import { archiveIdForSnapshot } from '@/lib/archive';

export function GameApp() {
  const game = useKasparovGame();
  const archive = useGameArchive();
  const [showSetup, setShowSetup] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyInitialId, setHistoryInitialId] = useState<string | null>(null);
  const archivedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!game.hydrated || game.status !== 'over' || !game.result || !game.moves.length) return;
    if (game.result.reason === 'aborted') return;
    const snapshot = {
      playerColor: game.playerColor,
      settings: game.settings,
      result: game.result,
      moves: game.moves,
      finalFen: game.fen,
    };
    const id = archiveIdForSnapshot(snapshot);
    if (archivedRef.current === id) return;
    archivedRef.current = id;
    archive.saveGame(snapshot);
  }, [
    archive.saveGame,
    game.fen,
    game.hydrated,
    game.moves,
    game.playerColor,
    game.result,
    game.settings,
    game.status,
  ]);

  const openHistory = (gameId?: string | null) => {
    setHistoryInitialId(gameId ?? null);
    setHistoryOpen(true);
  };

  const currentArchiveId =
    game.result && game.moves.length
      ? archiveIdForSnapshot({
          playerColor: game.playerColor,
          settings: game.settings,
          result: game.result,
          moves: game.moves,
          finalFen: game.fen,
        })
      : null;

  useEffect(() => {
    const update = () => {
      const board = Math.max(360, Math.min(640, window.innerHeight - 250));
      document.documentElement.style.setProperty('--board-max', `${board}px`);
    };
    update();
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
    };
  }, []);

  if (!game.hydrated) {
    return (
      <main className="splash" aria-busy="true">
        <div className="splash-orb" />
        <div className="splash-word">KAŠPAROV</div>
        <div className="splash-note">Připravuji šachovnici…</div>
      </main>
    );
  }

  const screen =
    game.status === 'setup' || showSetup ? (
      <SetupScreen
        initialSettings={game.settings}
        stats={game.stats}
        adaptiveRating={game.style.adaptiveRating}
        onStart={(settings) => {
          game.startGame({ settings });
          setShowSetup(false);
        }}
        onCancel={game.status === 'setup' ? undefined : () => setShowSetup(false)}
        onHistory={() => openHistory()}
      />
    ) : (
      <GameScreen
        game={game}
        onSetup={() => setShowSetup(true)}
        onHistory={() => openHistory()}
        onAnalyze={currentArchiveId ? () => openHistory(currentArchiveId) : undefined}
      />
    );

  return (
    <>
      {screen}
      <GameArchivePanel
        open={historyOpen}
        games={archive.games}
        initialGameId={historyInitialId}
        onClose={() => {
          setHistoryOpen(false);
          setHistoryInitialId(null);
        }}
        onSaveAnalysis={archive.saveAnalysis}
      />
    </>
  );
}
