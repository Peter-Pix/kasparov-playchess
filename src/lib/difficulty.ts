import type { DifficultyMode, GameOutcome, Settings, StyleProfile } from '@/lib/types';
import { clamp } from '@/lib/chess/utils';

export interface EngineStrength {
  skill: number;
  elo: number | null;
  movetime: number;
  label: string;
}

const LEVELS: EngineStrength[] = [
  { skill: 0, elo: null, movetime: 180, label: 'Začátečník' },
  { skill: 1, elo: null, movetime: 250, label: 'Nováček' },
  { skill: 3, elo: null, movetime: 320, label: 'Hobby' },
  { skill: 5, elo: 1000, movetime: 420, label: 'Solidní' },
  { skill: 8, elo: 1250, movetime: 520, label: 'Klubový' },
  { skill: 11, elo: 1500, movetime: 650, label: 'Ostřílený' },
  { skill: 14, elo: 1750, movetime: 780, label: 'Silný' },
  { skill: 16, elo: 2000, movetime: 950, label: 'Expert' },
  { skill: 18, elo: 2250, movetime: 1150, label: 'Mistr' },
  { skill: 20, elo: 2500, movetime: 1400, label: 'Kašparov' },
];

export function levelStrength(level: number): EngineStrength {
  return LEVELS[clamp(Math.round(level), 1, 10) - 1];
}

export function adaptiveStrength(rating: number): EngineStrength {
  const elo = clamp(Math.round(rating), 600, 2400);
  let skill: number;
  if (elo < 900) skill = 0;
  else if (elo < 1100) skill = 2;
  else if (elo < 1300) skill = 4;
  else if (elo < 1500) skill = 7;
  else if (elo < 1700) skill = 10;
  else if (elo < 1900) skill = 13;
  else if (elo < 2100) skill = 16;
  else if (elo < 2300) skill = 18;
  else skill = 20;
  return {
    skill,
    elo: elo >= 1320 ? elo : null,
    movetime: Math.round(260 + ((elo - 600) / 1800) * 1000),
    label: `Adaptivní ${elo}`,
  };
}

export function strengthForSettings(settings: Settings, style: StyleProfile): EngineStrength {
  if (settings.difficultyMode === 'adaptive') {
    return adaptiveStrength(style.adaptiveRating || 900);
  }
  return levelStrength(settings.difficulty);
}

export function difficultyLabel(settings: Settings, style: StyleProfile): string {
  if (settings.difficultyMode === 'adaptive') {
    return `Adaptivní · ${style.adaptiveRating || 900}`;
  }
  return levelStrength(settings.difficulty).label;
}

export function updateAdaptiveRating(
  current: number,
  outcome: GameOutcome,
  averageLossPawns: number,
  blunders: number,
  moves: number,
): number {
  let next = current || 900;
  if (outcome === 'win') next += 70;
  else if (outcome === 'draw') next += 20;
  else if (outcome === 'loss') next -= 55;

  if (moves >= 8) {
    if (averageLossPawns <= 0.35 && outcome !== 'loss') next += 25;
    if (averageLossPawns >= 1.4) next -= 30;
    if (blunders >= 2) next -= 20;
  }

  return clamp(Math.round(next / 10) * 10, 600, 2400);
}

export function ratingFromMoveLosses(losses: number[]): number {
  if (!losses.length) return 0;
  return losses.reduce((sum, loss) => sum + loss, 0) / losses.length;
}

export function difficultyModeLabel(mode: DifficultyMode): string {
  return mode === 'adaptive' ? 'Adaptivní' : 'Pevná';
}
