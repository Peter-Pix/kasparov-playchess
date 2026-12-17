'use client';

import type { Color } from '@/lib/types';
import { PIECE_NAMES_CS } from '@/lib/chess/utils';

const GLYPHS: Record<string, string> = {
  p: '♟',
  n: '♞',
  b: '♝',
  r: '♜',
  q: '♛',
};

interface PlayerStripProps {
  name: string;
  subtitle: string;
  color: Color;
  isTurn: boolean;
  isThinking?: boolean;
  captured: string[];
  materialAdvantage?: number;
  kind: 'player' | 'kasparov';
  difficulty?: string;
}

export function PlayerStrip({
  name,
  subtitle,
  color,
  isTurn,
  isThinking = false,
  captured,
  materialAdvantage = 0,
  kind,
  difficulty,
}: PlayerStripProps) {
  return (
    <div className={`player-strip ${isTurn ? 'is-turn' : ''} ${kind === 'kasparov' ? 'kasparov' : ''}`}>
      <div className={`player-avatar ${kind}`}>
        {kind === 'kasparov' ? (
          <>
            <span className="avatar-core">K</span>
            <span className="avatar-ring" />
          </>
        ) : (
          <span className="avatar-core">P</span>
        )}
      </div>

      <div className="player-meta">
        <div className="player-name-row">
          <span className="player-name">{name}</span>
          {kind === 'kasparov' ? <span className="player-badge">AI</span> : null}
          <span className={`color-chip ${color}`}>{color === 'w' ? 'BÍLÝ' : 'ČERNÝ'}</span>
        </div>
        <div className="player-sub">
          {isThinking ? (
            <span className="thinking-label">
              <span className="thinking-dots"><i /><i /><i /></span>
              přemýšlí
            </span>
          ) : isTurn ? (
            <span className="turn-label"><span className="turn-dot" /> na tahu</span>
          ) : (
            <span>{difficulty ?? subtitle}</span>
          )}
        </div>
      </div>

      <div className="captured-row" aria-label={captured.length ? `Sebrané figury: ${captured.map((piece) => PIECE_NAMES_CS[piece] ?? piece).join(', ')}` : 'Žádné sebrané figury'}>
        {captured.slice(-8).map((piece, index) => (
          <span className="captured-piece" key={`${piece}-${index}`} title={PIECE_NAMES_CS[piece] ?? piece}>
            {GLYPHS[piece] ?? '·'}
          </span>
        ))}
        {materialAdvantage > 0 ? <span className="material-plus">+{materialAdvantage}</span> : null}
      </div>
    </div>
  );
}
