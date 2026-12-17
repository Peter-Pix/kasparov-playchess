import { Chess } from 'chess.js';
import type { Color, EvalScore, FactSheet, GamePhase } from '@/lib/types';
import { findThreats } from '@/lib/chess/threats';
import {
  evalDescription,
  material,
  opposite,
  phaseOf,
  pieceLabel,
} from '@/lib/chess/utils';

export interface BuildFactsInput {
  fen: string;
  playerColor: Color;
  moves?: string[];
  evalScore?: EvalScore | null;
  bestMoveSan?: string | null;
}

export function buildFactSheet(input: BuildFactsInput): FactSheet {
  const chess = new Chess(input.fen);
  const turn = chess.turn() as Color;
  const playerColor = input.playerColor || turn;
  const playerToMove = turn === playerColor;
  const legalMoves = chess.moves();
  const threats = playerToMove ? findThreats(input.fen) : [];
  const materialState = material(input.fen);

  let bestMoveSan = input.bestMoveSan ?? null;
  if (bestMoveSan && !legalMoves.includes(bestMoveSan)) bestMoveSan = null;
  if (!playerToMove) bestMoveSan = null;

  const phase: GamePhase = phaseOf(chess);
  const evalScore = input.evalScore ?? null;
  const evalText = evalDescription(evalScore, playerColor);

  return {
    fen: input.fen,
    turn,
    playerColor,
    phase,
    material: materialState,
    moveNumber: Number(chess.fen().split(' ')[5] ?? 1),
    lastMoves: (input.moves ?? []).slice(-10),
    legalMovesSan: playerToMove ? legalMoves : [],
    threats,
    evalScore,
    evalText,
    bestMoveSan,
    kingSafe: !playerToMove || (!chess.inCheck() && !threats.some((threat) => threat.kind === 'mate')),
    inCheck: playerToMove && chess.inCheck(),
  };
}

export function phaseLabelCs(phase: GamePhase): string {
  if (phase === 'opening') return 'zahájení';
  if (phase === 'endgame') return 'koncovka';
  return 'střední hra';
}

export function materialLabelCs(facts: FactSheet): string {
  const diff = facts.material.diff;
  if (diff === 0) return 'materiál je vyrovnaný';
  const side = diff > 0 ? 'bílý' : 'černý';
  return `${side} má navrch o ${Math.abs(diff)} ${Math.abs(diff) === 1 ? 'bod' : Math.abs(diff) < 5 ? 'body' : 'bodů'}`;
}

export function factLines(facts: FactSheet): string[] {
  const lines: string[] = [];
  lines.push(`Fáze: ${phaseLabelCs(facts.phase)}.`);
  lines.push(`${materialLabelCs(facts)}.`);
  const sideToMove = facts.turn === 'w' ? 'bílý' : 'černý';
  lines.push(`Na tahu je ${sideToMove}.`);
  if (facts.turn !== facts.playerColor) {
    lines.push('Hráč právě dokončil tah. Na tahu je soupeř. Neříkej hráči, že má na výběr, a nedávej mu konkrétní tah, dokud soupeř nedohraje.');
  }
  if (facts.inCheck) lines.push('Král je právě v šachu.');
  lines.push(`Hodnocení: ${facts.evalText}`);
  if (facts.lastMoves.length) lines.push(`Poslední tahy: ${facts.lastMoves.join(' ')}.`);
  if (facts.bestMoveSan) lines.push(`Engine doporučuje tah ${facts.bestMoveSan}.`);
  if (facts.inCheck) {
    lines.push('Bezprostřední hrozba: král je v šachu, musíš krýt krále.');
    return lines;
  }
  if (facts.threats.length) {
    for (const threat of facts.threats.slice(0, 2)) lines.push(`Skutečná hrozba: ${threat.text}`);
  } else {
    lines.push('Žádná bezprostřední taktická hrozba.');
  }
  return lines;
}

export function threatSummaryCs(facts: FactSheet): string {
  if (facts.turn !== facts.playerColor) {
    return 'Soupeř je právě na tahu. Hrozby vyhodnotím po jeho tahu.';
  }
  if (!facts.threats.length) return 'Žádná konkrétní hrozba tam není.';
  return facts.threats
    .slice(0, 2)
    .map((threat) => threat.text)
    .join(' ');
}

export function fallbackChatAnswer(facts: FactSheet, question: string): string {
  const q = question.toLowerCase();
  if (facts.turn !== facts.playerColor && /jak|mohl|měl|mel|nejlep|radu|rada|táhnout|tahnout/.test(q)) {
    return 'Teď je na tahu soupeř. Počkej, až dokončí tah, a pak ti poradím.';
  }
  if (facts.inCheck) {
    return 'Jsi v šachu. Musíš krýt krále, všechno ostatní počká.';
  }
  if (/proč|proc/.test(q) && /tah|jezd|střel|strelec|věž|vez|dám|dam|pěš|pes/.test(q)) {
    if (facts.lastMoves.length) {
      const last = facts.lastMoves[facts.lastMoves.length - 1];
      return `Poslední tah byl ${last}. Víc ti k němu neřeknu bez konkrétní varianty, ale engine držel tuhle pozici jako nejlepší.`;
    }
    return 'K tomu tahu nemám dost kontextu.';
  }
  if (/hroz|nebezpe|pozor|bacha/.test(q)) {
    return threatSummaryCs(facts);
  }
  if (/jak|mohl|měl|mel|nejlep|radu|rada|tip/.test(q)) {
    if (facts.bestMoveSan) {
      return `Zkus ${facts.bestMoveSan}. Podle enginu je to nejlepší tah v pozici. ${facts.evalText}`;
    }
    return `${facts.evalText} Konkrétní tah ti řeknu, až budu mít hotovou analýzu.`;
  }
  if (/taktik|vidli|vazb|odtaž|odtaz|mat/.test(q)) {
    return 'Taktika stojí na dvou věcech: najdi všechny šachy, braní a hrozby. Pak se ptej, co soupeř neuhlídá.';
  }
  if (/pozic|stav|myslíš|myslis|hodnot/.test(q)) {
    return `${facts.evalText} ${materialLabelCs(facts)}. ${threatSummaryCs(facts)}`;
  }
  return `${facts.evalText} ${threatSummaryCs(facts)}`;
}

export function sideLabelCs(color: Color): string {
  return color === 'w' ? 'bílý' : 'černý';
}

export function enemyLabelCs(color: Color): string {
  return sideLabelCs(opposite(color));
}

export function pieceListCs(types: string[]): string {
  return types.map((type) => pieceLabel(type)).join(', ');
}
