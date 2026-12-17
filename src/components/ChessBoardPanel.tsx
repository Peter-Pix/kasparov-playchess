'use client';

import type { CSSProperties } from 'react';
import { Chessboard } from 'react-chessboard';
import { Chess } from 'chess.js';
import type { Color, HintState, MoveRecord } from '@/lib/types';

interface ChessBoardPanelProps {
  fen: string;
  orientation: 'white' | 'black';
  playerColor: Color;
  selected: string | null;
  legalTargets: string[];
  lastMove: MoveRecord | null;
  checkSquare: string | null;
  threatHighlight: string | null;
  hint: HintState | null;
  interactive: boolean;
  canDragPiece: (args: { piece: { pieceType: string }; square: string | null }) => boolean;
  onPieceDrop: (args: { sourceSquare: string; targetSquare: string | null }) => boolean;
  onSquareClick: (square: string) => void;
}

export function ChessBoardPanel({
  fen,
  orientation,
  playerColor,
  selected,
  legalTargets,
  lastMove,
  checkSquare,
  threatHighlight,
  hint,
  interactive,
  canDragPiece,
  onPieceDrop,
  onSquareClick,
}: ChessBoardPanelProps) {
  let chess: Chess | null = null;
  try {
    chess = new Chess(fen);
  } catch {
    chess = null;
  }

  const styles: Record<string, CSSProperties> = {};
  const addStyle = (square: string, style: CSSProperties) => {
    styles[square] = { ...(styles[square] ?? {}), ...style };
  };

  if (lastMove) {
    const color = 'rgba(216, 166, 87, 0.17)';
    addStyle(lastMove.from, { backgroundColor: color });
    addStyle(lastMove.to, { backgroundColor: 'rgba(216, 166, 87, 0.23)' });
  }

  if (checkSquare) {
    addStyle(checkSquare, {
      backgroundImage:
        'radial-gradient(circle, rgba(200, 66, 58, 0.58) 0%, rgba(200, 66, 58, 0.22) 52%, transparent 68%)',
    });
  }

  for (const square of legalTargets) {
    const target = chess?.get(square as never);
    if (target) {
      addStyle(square, {
        boxShadow: 'inset 0 0 0 3px rgba(224, 178, 106, 0.72)',
        backgroundColor: 'rgba(216, 166, 87, 0.08)',
      });
    } else {
      addStyle(square, {
        backgroundImage: 'radial-gradient(circle, rgba(236, 201, 145, 0.62) 0 16%, transparent 18%)',
      });
    }
  }

  if (selected) {
    addStyle(selected, {
      boxShadow: 'inset 0 0 0 2px rgba(245, 212, 158, 0.96)',
      backgroundColor: 'rgba(216, 166, 87, 0.2)',
    });
  }

  if (threatHighlight) {
    addStyle(threatHighlight, {
      boxShadow: 'inset 0 0 0 2px rgba(217, 122, 108, 0.92), 0 0 18px rgba(217, 122, 108, 0.25)',
    });
  }

  if (hint) {
    addStyle(hint.from, { boxShadow: 'inset 0 0 0 2px rgba(216, 166, 87, 0.95)' });
    addStyle(hint.to, {
      boxShadow: 'inset 0 0 0 2px rgba(216, 166, 87, 0.95)',
      backgroundColor: 'rgba(216, 166, 87, 0.18)',
    });
  }

  const arrows = hint
    ? [{ startSquare: hint.from, endSquare: hint.to, color: 'rgba(232, 190, 124, 0.9)' }]
    : [];

  return (
    <div className="board-frame">
      <Chessboard
        options={{
          position: fen,
          boardOrientation: orientation,
          allowDragging: interactive,
          animationDurationInMs: 180,
          showAnimations: true,
          showNotation: true,
          allowDrawingArrows: false,
          arrows,
          onPieceDrop: ({ sourceSquare, targetSquare }) =>
            onPieceDrop({ sourceSquare, targetSquare }),
          onSquareClick: ({ square }) => onSquareClick(square),
          canDragPiece: ({ piece, square }) => canDragPiece({ piece, square }),
          squareStyles: styles,
          darkSquareStyle: { backgroundColor: '#7d5f48' },
          lightSquareStyle: { backgroundColor: '#dfc8a8' },
          darkSquareNotationStyle: { color: 'rgba(241, 230, 210, 0.42)' },
          lightSquareNotationStyle: { color: 'rgba(50, 38, 29, 0.42)' },
          alphaNotationStyle: { fontSize: '9px', fontWeight: 600 },
          numericNotationStyle: { fontSize: '9px', fontWeight: 600 },
          boardStyle: {
            borderRadius: '7px',
            overflow: 'hidden',
            boxShadow: '0 24px 60px rgba(0,0,0,0.36)',
          },
          draggingPieceStyle: {
            transform: 'scale(1.08)',
            filter: 'drop-shadow(0 14px 18px rgba(0,0,0,0.4))',
          },
        }}
      />
    </div>
  );
}
