'use client';

import { useEffect, useState } from 'react';
import { useKasparovGame } from '@/hooks/useKasparovGame';
import { GameScreen } from '@/components/GameScreen';
import { SetupScreen } from '@/components/SetupScreen';

export function GameApp() {
  const game = useKasparovGame();
  const [showSetup, setShowSetup] = useState(false);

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

  if (game.status === 'setup' || showSetup) {
    return (
      <SetupScreen
        initialSettings={game.settings}
        stats={game.stats}
        adaptiveRating={game.style.adaptiveRating}
        onStart={(settings) => {
          game.startGame({ settings });
          setShowSetup(false);
        }}
        onCancel={game.status === 'setup' ? undefined : () => setShowSetup(false)}
      />
    );
  }

  return <GameScreen game={game} onSetup={() => setShowSetup(true)} />;
}
