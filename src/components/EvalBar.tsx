'use client';

import type { Color, EvalScore } from '@/lib/types';
import { formatEval } from '@/lib/chess/utils';

interface EvalBarProps {
  evalScore: EvalScore | null;
  playerColor: Color;
  compact?: boolean;
}

function whiteShare(evalScore: EvalScore | null): number {
  if (!evalScore) return 50;
  const cp = evalScore.mate !== null ? (evalScore.mate > 0 ? 900 : -900) : evalScore.cp;
  const clamped = Math.max(-900, Math.min(900, cp));
  const share = 50 + 50 * (2 / (1 + Math.exp(-clamped / 260)) - 1);
  return Math.max(5, Math.min(95, share));
}

export function EvalBar({ evalScore, playerColor, compact = false }: EvalBarProps) {
  const share = whiteShare(evalScore);
  return (
    <div
      className={compact ? 'eval-bar compact' : 'eval-bar'}
      title={`Hodnocení: ${formatEval(evalScore, playerColor)}`}
      aria-label={`Hodnocení pozice ${formatEval(evalScore, playerColor)}`}
    >
      <div className="eval-black" />
      <div className="eval-white" style={{ height: `${share}%` }} />
      <div className="eval-mid" />
      <span className="eval-caption">{formatEval(evalScore, playerColor)}</span>
    </div>
  );
}
