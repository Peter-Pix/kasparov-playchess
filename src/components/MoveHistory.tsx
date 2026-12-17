'use client';

import type { MoveRecord } from '@/lib/types';

interface MoveHistoryProps {
  moves: MoveRecord[];
  compact?: boolean;
}

function qualityClass(move?: MoveRecord): string {
  if (!move?.quality) return '';
  return `q-${move.quality}`;
}

export function MoveHistory({ moves, compact = false }: MoveHistoryProps) {
  const pairs: Array<{ number: number; white?: MoveRecord; black?: MoveRecord }> = [];
  for (let index = 0; index < moves.length; index += 2) {
    const first = moves[index];
    const second = moves[index + 1];
    pairs.push({
      number: first?.color === 'w' ? Math.floor(index / 2) + 1 : Math.floor(index / 2) + 1,
      white: first?.color === 'w' ? first : undefined,
      black: first?.color === 'b' ? first : second?.color === 'b' ? second : undefined,
    });
  }

  if (!moves.length) {
    return (
      <div className={compact ? 'move-history empty compact' : 'move-history empty'}>
        <span>Zatím žádné tahy.</span>
        <span className="move-history-hint">První tah je na tobě.</span>
      </div>
    );
  }

  return (
    <div className={compact ? 'move-history compact' : 'move-history'}>
      <div className="move-table">
        {pairs.map((pair) => (
          <div className="move-row" key={pair.number}>
            <span className="move-number">{pair.number}.</span>
            <span className={`move-san ${qualityClass(pair.white)}`}>{pair.white?.san ?? '—'}</span>
            <span className={`move-san ${qualityClass(pair.black)}`}>{pair.black?.san ?? ''}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
