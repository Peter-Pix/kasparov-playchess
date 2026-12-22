'use client';

import type { GameAnalysis, MoveRecord } from '@/lib/types';
import { qualityLabelCs } from '@/lib/chess/utils';

interface ReplayMoveListProps {
  moves: MoveRecord[];
  analysis: GameAnalysis | null;
  selectedPly: number;
  onSelectPly: (ply: number) => void;
}

function qualityForPly(analysis: GameAnalysis | null, ply: number): MoveRecord['quality'] {
  return analysis?.moves[ply]?.quality;
}

export function ReplayMoveList({ moves, analysis, selectedPly, onSelectPly }: ReplayMoveListProps) {
  const pairs: Array<{ number: number; white?: { move: MoveRecord; ply: number }; black?: { move: MoveRecord; ply: number } }> = [];
  for (let index = 0; index < moves.length; index += 1) {
    const move = moves[index];
    const number = Math.floor(index / 2) + 1;
    let row = pairs[pairs.length - 1];
    if (!row || row.number !== number) {
      row = { number };
      pairs.push(row);
    }
    if (move.color === 'w') row.white = { move, ply: index };
    else row.black = { move, ply: index };
  }

  const renderMove = (entry: { move: MoveRecord; ply: number } | undefined) => {
    if (!entry) return <span className="replay-move empty">—</span>;
    const quality = qualityForPly(analysis, entry.ply);
    return (
      <button
        type="button"
        className={`replay-move ${quality ? `q-${quality}` : ''} ${selectedPly === entry.ply + 1 ? 'is-current' : ''}`}
        onClick={() => onSelectPly(entry.ply + 1)}
        title={quality ? `${entry.move.san} — ${qualityLabelCs(quality)}` : entry.move.san}
      >
        {entry.move.san}
      </button>
    );
  };

  return (
    <div className="replay-moves">
      <button
        type="button"
        className={`replay-move start ${selectedPly === 0 ? 'is-current' : ''}`}
        onClick={() => onSelectPly(0)}
      >
        Start
      </button>
      {pairs.map((pair) => (
        <div className="replay-move-row" key={pair.number}>
          <span className="replay-move-number">{pair.number}.</span>
          {renderMove(pair.white)}
          {renderMove(pair.black)}
        </div>
      ))}
    </div>
  );
}
