'use client';

import { useState } from 'react';
import type { Assistance, Settings, Stats } from '@/lib/types';
import { levelStrength } from '@/lib/difficulty';
import { ArrowRightIcon, ShieldIcon, SparkIcon, CrownIcon, HistoryIcon } from '@/components/Icons';

interface SetupScreenProps {
  initialSettings: Settings;
  stats: Stats;
  adaptiveRating: number;
  onStart: (settings: Settings) => void;
  onCancel?: () => void;
  onHistory?: () => void;
}

const ASSISTANCE_OPTIONS: Array<{ value: Assistance; label: string; hint: string }> = [
  { value: 'none', label: 'Bez rad', hint: 'Jen hra. Žádná varování.' },
  { value: 'occasional', label: 'Občas', hint: 'Upozorní na vážné hrozby.' },
  { value: 'coach', label: 'Trenér', hint: 'Víc rad, vysvětlení a nápadů.' },
];

export function SetupScreen({
  initialSettings,
  stats,
  adaptiveRating,
  onStart,
  onCancel,
  onHistory,
}: SetupScreenProps) {
  const [draft, setDraft] = useState<Settings>(initialSettings);
  const fixedStrength = levelStrength(draft.difficulty);

  const setColor = (color: 'w' | 'b' | 'random') => {
    if (color === 'random') setDraft((current) => ({ ...current, randomColor: true }));
    else setDraft((current) => ({ ...current, randomColor: false, playerColor: color }));
  };

  return (
    <main className="setup-page">
      <div className="setup-glow setup-glow-a" aria-hidden />
      <div className="setup-glow setup-glow-b" aria-hidden />

      <header className="setup-top">
        <div className="brand">
          <span className="brand-mark">K</span>
          <span className="brand-word">KAŠPAROV</span>
          <span className="brand-sub">PLAYCHESS</span>
        </div>
        <div className="setup-top-actions">
          {onHistory ? (
            <button className="text-button" type="button" onClick={onHistory}>
              <HistoryIcon />
              Historie
            </button>
          ) : null}
          {onCancel ? (
            <button className="text-button" type="button" onClick={onCancel}>
              Zpět do partie
            </button>
          ) : (
            <span className="setup-version">BETA · Stockfish · AI</span>
          )}
        </div>
      </header>

      <section className="setup-grid">
        <div className="setup-hero">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            ŠACHOVÝ SOUPEŘ
          </div>
          <h1>
            Kašparov
            <span className="hero-line" />
          </h1>
          <p className="setup-tagline">Šachový soupeř, který má co říct.</p>
          <p className="setup-copy">
            Hraje poctivě. Komentuje, když to stojí za to. Mlčí, když máš na práci tah.
            Žádný chatbot přilepený k šachovnici.
          </p>

          <div className="principles">
            <div className="principle">
              <ShieldIcon className="principle-icon" />
              <div>
                <strong>Šachová pravda první</strong>
                <span>Tahy a hrozby počítá Stockfish, ne jazykový model.</span>
              </div>
            </div>
            <div className="principle">
              <SparkIcon className="principle-icon" />
              <div>
                <strong>Osobní rival</strong>
                <span>Drzý, vtipný a schopný uznat chybu.</span>
              </div>
            </div>
            <div className="principle">
              <CrownIcon className="principle-icon" />
              <div>
                <strong>Ty určuješ tempo</strong>
                <span>Mlčení je součást hry. Klikni, když chceš slyšet víc.</span>
              </div>
            </div>
          </div>

          {stats.games > 0 ? (
            <div className="setup-stats">
              <span><strong>{stats.games}</strong> partií</span>
              <span><strong>{stats.wins}</strong> výher</span>
              <span><strong>{stats.draws}</strong> remíz</span>
              <span><strong>{stats.losses}</strong> proher</span>
            </div>
          ) : null}
        </div>

        <div className="setup-card">
          <div className="setup-card-head">
            <div>
              <div className="card-kicker">NOVÁ PARTIE</div>
              <h2>Nastav si to</h2>
            </div>
            <div className="setup-mini-board" aria-hidden>
              <span />
              <span />
              <span />
              <span />
              <b>♞</b>
            </div>
          </div>

          <div className="field">
            <div className="field-label">Hraješ</div>
            <div className="segmented three">
              <button
                type="button"
                className={!draft.randomColor && draft.playerColor === 'w' ? 'active' : ''}
                onClick={() => setColor('w')}
              >
                Bílý
              </button>
              <button
                type="button"
                className={!draft.randomColor && draft.playerColor === 'b' ? 'active' : ''}
                onClick={() => setColor('b')}
              >
                Černý
              </button>
              <button
                type="button"
                className={draft.randomColor ? 'active' : ''}
                onClick={() => setColor('random')}
              >
                Náhodně
              </button>
            </div>
          </div>

          <div className="field">
            <div className="field-label-row">
              <span className="field-label">Obtížnost</span>
              <span className="field-value">
                {draft.difficultyMode === 'adaptive'
                  ? `Adaptivní · ${adaptiveRating || 900}`
                  : `${fixedStrength.label} · ${draft.difficulty}/10`}
              </span>
            </div>
            <div className="segmented two compact">
              <button
                type="button"
                className={draft.difficultyMode === 'adaptive' ? 'active' : ''}
                onClick={() => setDraft((current) => ({ ...current, difficultyMode: 'adaptive' }))}
              >
                Adaptivní
              </button>
              <button
                type="button"
                className={draft.difficultyMode === 'fixed' ? 'active' : ''}
                onClick={() => setDraft((current) => ({ ...current, difficultyMode: 'fixed' }))}
              >
                Pevná
              </button>
            </div>
            <div className={draft.difficultyMode === 'adaptive' ? 'slider-wrap muted' : 'slider-wrap'}>
              <input
                type="range"
                min={1}
                max={10}
                step={1}
                value={draft.difficulty}
                disabled={draft.difficultyMode === 'adaptive'}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, difficulty: Number(event.target.value) }))
                }
                aria-label="Obtížnost 1 až 10"
              />
              <div className="slider-ends">
                <span>Začátečník</span>
                <span>Kašparov</span>
              </div>
            </div>
            <p className="field-hint">
              {draft.difficultyMode === 'adaptive'
                ? 'Kašparov sleduje tvé výsledky a sílu přizpůsobí až mezi partiemi.'
                : 'Pevná síla. Vhodné, když chceš měřit pokrok.'}
            </p>
          </div>

          <div className="field">
            <div className="field-label-row">
              <span className="field-label">Nápověda</span>
              <span className="field-value">{ASSISTANCE_OPTIONS.find((option) => option.value === draft.assistance)?.label}</span>
            </div>
            <div className="segmented three">
              {ASSISTANCE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={draft.assistance === option.value ? 'active' : ''}
                  onClick={() => setDraft((current) => ({ ...current, assistance: option.value }))}
                  title={option.hint}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="field-hint">
              {ASSISTANCE_OPTIONS.find((option) => option.value === draft.assistance)?.hint}
            </p>
          </div>

          <button
            className="start-button"
            type="button"
            onClick={() =>
              onStart({
                ...draft,
                adaptiveRating: adaptiveRating || draft.adaptiveRating,
              })
            }
          >
            <span>Začít partii</span>
            <ArrowRightIcon className="start-arrow" />
          </button>
          <p className="setup-footnote">
            Beta experiment. Žádný účet. Rozehraná partie zůstane v tomhle prohlížeči.
          </p>
        </div>
      </section>
    </main>
  );
}
