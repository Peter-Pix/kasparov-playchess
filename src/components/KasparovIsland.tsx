'use client';

import { useRef } from 'react';
import type { IslandState } from '@/hooks/useKasparovGame';
import { ChatIcon } from '@/components/Icons';

interface KasparovIslandProps {
  state: IslandState;
  onTap: () => void;
  onOpenChat: () => void;
}

const STATE_LABEL: Record<IslandState, string> = {
  idle: 'klid',
  thinking: 'přemýšlí',
  wants: 'chce mluvit',
  speaking: 'mluví',
  chat: 'chat',
};

export function KasparovIsland({ state, onTap, onOpenChat }: KasparovIslandProps) {
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startPoint = useRef<{ x: number; y: number } | null>(null);
  const longFired = useRef(false);
  const cancelled = useRef(false);

  const clearHold = () => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    startPoint.current = { x: event.clientX, y: event.clientY };
    longFired.current = false;
    cancelled.current = false;
    clearHold();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    holdTimer.current = setTimeout(() => {
      longFired.current = true;
      onOpenChat();
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(8);
      }
    }, 520);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!startPoint.current) return;
    const distance = Math.hypot(
      event.clientX - startPoint.current.x,
      event.clientY - startPoint.current.y,
    );
    if (distance > 12) {
      cancelled.current = true;
      clearHold();
      startPoint.current = null;
    }
  };

  const handlePointerUp = () => {
    const wasLong = longFired.current;
    const wasCancelled = cancelled.current;
    clearHold();
    startPoint.current = null;
    cancelled.current = false;
    if (!wasLong && !wasCancelled) onTap();
  };

  const handlePointerCancel = () => {
    cancelled.current = true;
    clearHold();
    startPoint.current = null;
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Enter' || event.key === ' ' || event.key.toLowerCase() === 'c') {
      event.preventDefault();
      onOpenChat();
    }
  };

  return (
    <div className={`island island-${state}`} data-state={state}>
      <button
        className="island-chat-button"
        type="button"
        onClick={onOpenChat}
        aria-label="Otevřít chat s Kašparovem"
        title="Otevřít chat"
      >
        <ChatIcon />
      </button>

      <button
        className="island-orb"
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={handleKeyDown}
        aria-label="Kašparov. Krátce klikni pro komentář, podrž pro chat."
        title="Klikni pro komentář · podrž pro chat"
      >
        <span className="orb-halo" aria-hidden />
        <span className="orb-ring" aria-hidden />
        <span className="orb-core" aria-hidden>
          K
        </span>
        <span className="orb-spark" aria-hidden />
      </button>

      <div className="island-caption">
        <span className="island-name">Kašparov</span>
        <span className="island-state">{STATE_LABEL[state]}</span>
      </div>
    </div>
  );
}
