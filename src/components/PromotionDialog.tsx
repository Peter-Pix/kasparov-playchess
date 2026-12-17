'use client';

import type { PromotionState } from '@/hooks/useKasparovGame';
import { Dialog } from '@/components/Dialog';

interface PromotionDialogProps {
  pending: PromotionState | null;
  onChoose: (piece: string) => void;
  onCancel: () => void;
}

const PROMOTIONS = [
  { piece: 'q', glyph: '♛', label: 'Dáma' },
  { piece: 'r', glyph: '♜', label: 'Věž' },
  { piece: 'b', glyph: '♝', label: 'Střelec' },
  { piece: 'n', glyph: '♞', label: 'Jezdec' },
];

export function PromotionDialog({ pending, onChoose, onCancel }: PromotionDialogProps) {
  return (
    <Dialog
      open={Boolean(pending)}
      title="Proměna pěšce"
      onClose={onCancel}
      className="promotion-dialog"
    >
      <p className="dialog-copy">Vyber figuru, na kterou pěšec povýší.</p>
      <div className="promotion-grid">
        {PROMOTIONS.map((promotion) => (
          <button
            key={promotion.piece}
            type="button"
            className="promotion-option"
            onClick={() => onChoose(promotion.piece)}
          >
            <span className="promotion-glyph">{promotion.glyph}</span>
            <span>{promotion.label}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
