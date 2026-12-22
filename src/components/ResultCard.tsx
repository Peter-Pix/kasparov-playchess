'use client';

import type { GameResult, MoveRecord } from '@/lib/types';
import { resultLabelCs, resultReasonCs } from '@/lib/chess/utils';
import { ArrowRightIcon, HistoryIcon, PlusIcon } from '@/components/Icons';

interface ResultCardProps {
  result: GameResult;
  moves: MoveRecord[];
  onRematch: () => void;
  onSetup: () => void;
  onDismiss: () => void;
  onAnalyze?: () => void;
}

export function ResultCard({ result, moves, onRematch, onSetup, onDismiss, onAnalyze }: ResultCardProps) {
  const playerMoves = moves.filter((move) => move.quality);
  const blunders = playerMoves.filter((move) => move.quality === 'blunder').length;
  const timedMoves = moves.filter((move) => (move.thinkingMs ?? 0) > 0);
  const averageThink = timedMoves.length
    ? Math.round(
        timedMoves.reduce((sum, move) => sum + (move.thinkingMs ?? 0), 0) /
          timedMoves.length /
          1000,
      )
    : 0;

  return (
    <div className="result-backdrop">
      <div className={`result-card ${result.outcome}`} role="dialog" aria-modal="true" aria-label="Konec partie">
        <div className="result-eyebrow">KONEC PARTIE</div>
        <h2>{resultLabelCs(result)}</h2>
        <p className="result-reason">{resultReasonCs(result)}</p>

        <div className="result-stats">
          <div>
            <span>Tahů</span>
            <strong>{moves.length}</strong>
          </div>
          <div>
            <span>Hrubky</span>
            <strong>{blunders}</strong>
          </div>
          <div>
            <span>Ø přemýšlení</span>
            <strong>{averageThink}s</strong>
          </div>
        </div>

        <div className="result-actions">
          <button type="button" className="primary-button" onClick={onRematch}>
            <PlusIcon />
            Odveta
          </button>
          <button type="button" className="secondary-button" onClick={onSetup}>
            Nastavení
          </button>
        </div>
        <div className="result-links">
          {onAnalyze ? (
            <button type="button" className="result-dismiss result-analyze" onClick={onAnalyze}>
              <HistoryIcon />
              Analyzovat partii
            </button>
          ) : null}
          <button type="button" className="result-dismiss" onClick={onDismiss}>
            Prohlédnout pozici
            <ArrowRightIcon />
          </button>
        </div>
      </div>
    </div>
  );
}
