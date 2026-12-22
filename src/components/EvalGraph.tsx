'use client';

import type { GameAnalysis } from '@/lib/types';
import { graphValue } from '@/lib/analysis';
import { formatEval } from '@/lib/chess/utils';

interface EvalGraphProps {
  analysis: GameAnalysis;
  playerColor: 'w' | 'b';
  selectedPly: number;
  onSelectPly: (ply: number) => void;
}

const WIDTH = 600;
const HEIGHT = 112;
const PAD_X = 10;
const MID_Y = 56;
const AMP_Y = 44;

function pointY(value: number): number {
  return MID_Y - (Math.max(-6, Math.min(6, value)) / 6) * AMP_Y;
}

export function EvalGraph({ analysis, playerColor, selectedPly, onSelectPly }: EvalGraphProps) {
  const positions = analysis.positions;
  if (positions.length < 2) return null;

  const pointX = (index: number) => PAD_X + (index / (positions.length - 1)) * (WIDTH - PAD_X * 2);
  const points = positions.map((position, index) => ({
    x: pointX(index),
    y: pointY(graphValue(position.evalScore)),
    position,
    index,
  }));
  const line = points.map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ');
  const area = `${PAD_X},${MID_Y} ${line} ${WIDTH - PAD_X},${MID_Y}`;
  const selected = points[Math.max(0, Math.min(points.length - 1, selectedPly))];
  const selectedMove = selectedPly > 0 ? analysis.moves[selectedPly - 1] : null;

  const selectFromPointer = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    onSelectPly(Math.round(ratio * (positions.length - 1)));
  };

  return (
    <div className="eval-graph">
      <div className="eval-graph-head">
        <span>PRŮBĚH HODNOCENÍ</span>
        <span>
          {selectedMove?.move.mate
            ? 'Mat'
            : formatEval(selected?.position.evalScore ?? null, playerColor)}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label="Graf hodnocení partie. Kliknutím se přesuneš na daný tah."
        onPointerDown={selectFromPointer}
      >
        <defs>
          <linearGradient id="evalFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d8a657" stopOpacity="0.22" />
            <stop offset="50%" stopColor="#d8a657" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#d97a6c" stopOpacity="0.16" />
          </linearGradient>
        </defs>
        <line x1={PAD_X} y1={MID_Y} x2={WIDTH - PAD_X} y2={MID_Y} className="eval-zero" />
        <line x1={PAD_X} y1={MID_Y - AMP_Y / 2} x2={WIDTH - PAD_X} y2={MID_Y - AMP_Y / 2} className="eval-grid" />
        <line x1={PAD_X} y1={MID_Y + AMP_Y / 2} x2={WIDTH - PAD_X} y2={MID_Y + AMP_Y / 2} className="eval-grid" />
        <polygon points={area} fill="url(#evalFill)" />
        <polyline points={line} className="eval-line" />
        {selected ? (
          <>
            <line
              x1={selected.x}
              y1={8}
              x2={selected.x}
              y2={HEIGHT - 8}
              className="eval-cursor"
            />
            <circle cx={selected.x} cy={selected.y} r="4.5" className="eval-dot selected" />
          </>
        ) : null}
        {points
          .filter((point) => point.index === 0 || point.index === points.length - 1)
          .map((point) => (
            <circle key={point.index} cx={point.x} cy={point.y} r="2.5" className="eval-dot" />
          ))}
      </svg>
      <div className="eval-graph-foot">
        <span>0</span>
        <span>{Math.ceil((positions.length - 1) / 2)}</span>
        <span>{positions.length - 1}</span>
      </div>
    </div>
  );
}
