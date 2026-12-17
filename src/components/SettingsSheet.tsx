'use client';

import type { KasparovGame } from '@/hooks/useKasparovGame';
import type { Assistance } from '@/lib/types';
import { Dialog } from '@/components/Dialog';
import { RefreshIcon } from '@/components/Icons';

interface SettingsSheetProps {
  open: boolean;
  game: KasparovGame;
  onClose: () => void;
  onNewGame: () => void;
  onSetup: () => void;
}

const OPTIONS: Array<{ value: Assistance; label: string; hint: string }> = [
  { value: 'none', label: 'Bez rad', hint: 'Žádná varování ani nápověda.' },
  { value: 'occasional', label: 'Občas', hint: 'Jen vážné hrozby.' },
  { value: 'coach', label: 'Trenér', hint: 'Víc vysvětlení a zvýraznění.' },
];

export function SettingsSheet({ open, game, onClose, onNewGame, onSetup }: SettingsSheetProps) {
  return (
    <Dialog open={open} title="Nastavení partie" onClose={onClose} className="settings-dialog">
      <div className="settings-section">
        <div className="settings-row">
          <span>Obtížnost</span>
          <strong>{game.difficultyText}</strong>
        </div>
        <p className="settings-note">
          Síla Kašparova se mění mezi partiemi, ne během rozehrané hry.
        </p>
      </div>

      <div className="settings-section">
        <div className="settings-row">
          <span>Nápověda</span>
          <strong>{OPTIONS.find((option) => option.value === game.settings.assistance)?.label}</strong>
        </div>
        <div className="segmented three">
          {OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={game.settings.assistance === option.value ? 'active' : ''}
              onClick={() => game.setAssistance(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className="settings-note">
          {OPTIONS.find((option) => option.value === game.settings.assistance)?.hint}
        </p>
      </div>

      <div className="settings-section">
        <div className="settings-row">
          <span>Engine</span>
          <strong className={game.engineStatus === 'error' ? 'danger-text' : ''}>
            {game.engineStatus === 'ready'
              ? 'Stockfish 19 · WASM'
              : game.engineStatus === 'loading'
                ? 'načítá se'
                : 'offline'}
          </strong>
        </div>
        {game.engineError ? (
          <div className="engine-error-inline">
            <span>{game.engineError}</span>
            <button type="button" className="text-button" onClick={game.retryEngine}>
              <RefreshIcon />
              Zkusit znovu
            </button>
          </div>
        ) : null}
      </div>

      <div className="settings-actions">
        <button type="button" className="secondary-button" onClick={onSetup}>
          Změnit nastavení
        </button>
        <button type="button" className="primary-button" onClick={onNewGame}>
          Nová partie
        </button>
      </div>
    </Dialog>
  );
}
