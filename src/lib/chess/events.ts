import type {
  Assistance,
  Color,
  EvalScore,
  GameEvent,
  GameResult,
  MoveQuality,
  MoveRecord,
  ThreatFact,
} from '@/lib/types';
import { PIECE_VALUES, pieceLabel, qualityLabelCs } from '@/lib/chess/utils';

let sequence = 0;

function eventId(prefix: string): string {
  sequence += 1;
  return `${prefix}:${Date.now().toString(36)}:${sequence}`;
}

function makeEvent(
  type: GameEvent['type'],
  side: Color,
  importance: number,
  extra: Partial<GameEvent> = {},
): GameEvent {
  return {
    id: eventId(type),
    type,
    side,
    importance,
    createdAt: Date.now(),
    ...extra,
  };
}

export function qualityFromEvalChange(
  evalBefore: EvalScore | null,
  evalAfter: EvalScore | null,
  mover: Color,
): { quality: MoveQuality; deltaPawns: number } {
  if (!evalBefore || !evalAfter) return { quality: 'neutral', deltaPawns: 0 };
  const beforeWhite = evalBefore.mate !== null ? (evalBefore.mate > 0 ? 90 : -90) : evalBefore.cp / 100;
  const afterWhite = evalAfter.mate !== null ? (evalAfter.mate > 0 ? 90 : -90) : evalAfter.cp / 100;
  const sign = mover === 'w' ? 1 : -1;
  const delta = (afterWhite - beforeWhite) * sign;

  let quality: MoveQuality = 'neutral';
  if (delta <= -2.4) quality = 'blunder';
  else if (delta <= -1.2) quality = 'mistake';
  else if (delta <= -0.55) quality = 'inaccuracy';
  else if (delta >= 2.2) quality = 'brilliant';
  else if (delta >= 0.9) quality = 'good';

  return { quality, deltaPawns: delta };
}

export function buildQualityEvent(
  move: MoveRecord,
  evalBefore: EvalScore | null,
  evalAfter: EvalScore | null,
  playerColor: Color,
): GameEvent | null {
  const { quality, deltaPawns } = qualityFromEvalChange(evalBefore, evalAfter, move.color);
  if (quality === 'neutral') return null;
  const isPlayer = move.color === playerColor;
  const type: GameEvent['type'] =
    quality === 'blunder'
      ? isPlayer
        ? 'player_blunder'
        : 'ai_blunder'
      : quality === 'mistake' || quality === 'inaccuracy'
        ? isPlayer
          ? 'player_mistake'
          : 'ai_mistake'
        : isPlayer
          ? 'player_strong'
          : 'ai_strong';

  const importance =
    quality === 'blunder' ? 88 : quality === 'brilliant' ? 84 : quality === 'mistake' ? 72 : quality === 'good' ? 56 : 45;

  return makeEvent(type, move.color, importance, {
    move: { ...move, quality },
    quality,
    fact: `${move.san} — ${qualityLabelCs(quality)}${deltaPawns ? ` (${deltaPawns > 0 ? '+' : ''}${deltaPawns.toFixed(1)})` : ''}.`,
  });
}

export function buildMoveEvents(
  move: MoveRecord,
  fenAfter: string,
  playerColor: Color,
  result: GameResult | null,
): GameEvent[] {
  const events: GameEvent[] = [];
  const isPlayer = move.color === playerColor;

  if (result?.outcome === 'win' || result?.outcome === 'loss' || result?.outcome === 'draw') {
    const type: GameEvent['type'] = result.reason === 'checkmate' ? 'checkmate' : 'draw';
    events.push(
      makeEvent(type, move.color, 100, {
        move,
        fact:
          result.outcome === 'draw'
            ? 'Remíza.'
            : `${isPlayer ? 'Dal jsi' : 'Dostal jsi'} mat.`,
      }),
    );
  } else if (move.check) {
    events.push(makeEvent('check', move.color, 58, { move, fact: `${move.san} — šach.` }));
  }

  if (move.captured) {
    const value = PIECE_VALUES[move.captured] ?? 0;
    events.push(
      makeEvent('capture', move.color, value >= 5 ? 76 : value >= 3 ? 58 : 42, {
        move,
        fact: `${move.san}: ${isPlayer ? 'bereš' : 'bere'} ${pieceLabel(move.captured, 'accusative')}.`,
      }),
    );
  }
  if (move.promotion) {
    events.push(makeEvent('promotion', move.color, 68, { move, fact: `${move.san} — proměna.` }));
  }
  if (move.castling) {
    events.push(makeEvent('castle', move.color, 34, { move, fact: `${move.san} — rošáda.` }));
  }

  events.push(makeEvent('move', move.color, 18, { move }));
  return events;
}

export function buildThreatEvents(
  threats: ThreatFact[],
  assistance: Assistance,
  playerColor: Color,
): GameEvent[] {
  if (assistance === 'none') return [];
  const allowed = assistance === 'coach' ? threats : threats.filter((threat) => threat.level >= 2);
  return allowed.slice(0, 2).map((threat) =>
    makeEvent('threat', playerColor, threat.level === 3 ? 97 : threat.level === 2 ? 74 : 48, {
      threat,
      fact: threat.text,
    }),
  );
}

export function buildGameOverEvents(result: GameResult | null, playerColor: Color): GameEvent[] {
  if (!result) return [];
  if (result.reason === 'resignation') {
    return [
      makeEvent('resign', playerColor, 100, {
        fact: result.outcome === 'win' ? 'Soupeř se vzdal.' : 'Vzdal jsi partii.',
      }),
    ];
  }
  if (result.outcome === 'draw') {
    return [makeEvent('draw', playerColor, 92, { fact: 'Remíza.' })];
  }
  return [
    makeEvent('checkmate', result.winner ?? playerColor, 100, {
      fact: result.outcome === 'win' ? 'Mat. Partie skončila.' : 'Dostal jsi mat.',
    }),
  ];
}

export function buildLongThinkEvent(elapsedMs: number, playerColor: Color, severity: 'long' | 'very-long'): GameEvent {
  return makeEvent('long_think', playerColor, severity === 'very-long' ? 62 : 46, {
    fact:
      severity === 'very-long'
        ? `Přemýšlíš už ${Math.round(elapsedMs / 1000)} sekund.`
        : `Na tah ti to trvá ${Math.round(elapsedMs / 1000)} sekund.`,
  });
}

export function buildIdleTapEvent(playerColor: Color): GameEvent {
  return makeEvent('idle_tap', playerColor, 40);
}

export function mergeEvents(events: GameEvent[]): GameEvent[] {
  return [...events].sort((a, b) => b.importance - a.importance);
}
