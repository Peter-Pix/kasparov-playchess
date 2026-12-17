import { Chess, type Move, type Square } from 'chess.js';
import type { Color, PieceFact, ThreatFact } from '@/lib/types';
import {
  PIECE_VALUES,
  capitalize,
  pieceFact,
  pieceLabel,
  opposite,
} from '@/lib/chess/utils';

interface ThreatCandidate extends ThreatFact {
  sortGain: number;
}

function withTurn(fen: string, turn: Color): string {
  const parts = fen.split(' ');
  parts[1] = turn;
  // En passant rights belong to the real side to move; a probe must not invent them.
  parts[3] = '-';
  return parts.join(' ');
}

function attackerName(type: string): string {
  return pieceLabel(type);
}

function targetName(type: string): string {
  return pieceLabel(type, 'accusative');
}

function captureText(attacker: PieceFact, target: PieceFact): string {
  return `Bacha, ${attackerName(attacker.type)} na ${attacker.square} ti vezme ${targetName(target.type)}.`;
}

function mateText(attacker: PieceFact): string {
  return `Hrozí mat. ${capitalize(attackerName(attacker.type))} na ${attacker.square} to dokončí.`;
}

function forkText(attacker: PieceFact, targets: PieceFact[]): string {
  const names = targets
    .slice(0, 2)
    .map((target) => targetName(target.type))
    .join(' a ');
  return `${capitalize(attackerName(attacker.type))} na ${attacker.square} vidličí ${names}.`;
}

function forkThreatText(attacker: PieceFact, targets: PieceFact[]): string {
  const names = targets
    .slice(0, 2)
    .map((target) => targetName(target.type))
    .join(' a ');
  return `Hrozí ${attackerName(attacker.type)} na ${attacker.square} — vidlička na ${names}.`;
}

function legalRecaptureValue(after: Chess, square: Square, defender: Color): number | null {
  const recaptures = after
    .moves({ verbose: true })
    .filter((move) => move.to === square && move.color === defender);
  if (!recaptures.length) return null;
  return Math.min(...recaptures.map((move) => PIECE_VALUES[move.piece] ?? 0));
}

function collectForkTargets(
  after: Chess,
  fromSquare: Square,
  opponent: Color,
  playerColor: Color,
): PieceFact[] {
  const targets: PieceFact[] = [];
  for (const row of after.board()) {
    for (const piece of row) {
      if (!piece || piece.color !== playerColor) continue;
      if (piece.type === 'k' || piece.type === 'p') continue;
      // Find the square of this piece.
      const squares = after.findPiece(piece);
      for (const square of squares) {
        if (after.attackers(square, opponent).includes(fromSquare)) {
          targets.push(pieceFact(piece.type, square));
        }
      }
    }
  }
  return targets;
}

function collectStaticForks(
  probe: Chess,
  opponent: Color,
  playerColor: Color,
  seen: Set<string>,
  candidates: ThreatCandidate[],
): void {
  for (const row of probe.board()) {
    for (const piece of row) {
      if (!piece || piece.color !== opponent) continue;
      if (piece.type === 'p' || piece.type === 'k') continue;
      const attackerSquares = probe.findPiece(piece);
      for (const attackerSquare of attackerSquares) {
        const targets: PieceFact[] = [];
        for (const targetRow of probe.board()) {
          for (const target of targetRow) {
            if (!target || target.color !== playerColor) continue;
            if (target.type === 'p' || target.type === 'k') continue;
            const targetSquares = probe.findPiece(target);
            for (const targetSquare of targetSquares) {
              if (probe.attackers(targetSquare, opponent).includes(attackerSquare)) {
                targets.push(pieceFact(target.type, targetSquare));
              }
            }
          }
        }
        const uniqueTargets = Array.from(
          new Map(targets.map((target) => [target.square, target])).values(),
        );
        if (uniqueTargets.length < 2) continue;

        const total = uniqueTargets.reduce((sum, target) => sum + target.value, 0);
        const attackerValue = PIECE_VALUES[piece.type] ?? 0;
        if (total < 5 || total <= attackerValue) continue;

        // A pinned piece that cannot legally capture anything is not a threat.
        const legalCaptures = probe
          .moves({ square: attackerSquare, verbose: true })
          .filter((move) => uniqueTargets.some((target) => target.square === move.to));
        if (!legalCaptures.length) continue;

        const key = `fork:${attackerSquare}:${uniqueTargets.map((target) => target.square).sort().join('')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const gain = total - attackerValue;
        const level: 1 | 2 | 3 = total >= 9 ? 3 : total >= 5 ? 2 : 1;
        const attacker = pieceFact(piece.type, attackerSquare);
        candidates.push({
          key,
          kind: 'fork',
          level,
          attacker,
          target: uniqueTargets[0] ?? null,
          targets: uniqueTargets.slice(0, 3),
          gain,
          defended: false,
          text: forkText(attacker, uniqueTargets),
          squares: [attackerSquare, ...uniqueTargets.map((target) => target.square)],
          sortGain: gain,
        });
      }
    }
  }
}

/**
 * Finds real, immediately available threats the opponent has against the
 * side to move. Everything here is derived from legal moves and attack maps;
 * no LLM is involved. This is the source of truth for Kašparov's warnings.
 */
export function findThreats(fen: string, limit = 3): ThreatFact[] {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return [];
  }
  if (chess.isGameOver()) return [];
  // When the side to move is in check, the opponent cannot be "to move" in a
  // legal null-turn position; check evasion is reported by the check event.
  if (chess.inCheck()) return [];

  const playerColor = chess.turn();
  const opponent = opposite(playerColor);
  let probe: Chess;
  try {
    probe = new Chess(withTurn(fen, opponent));
  } catch {
    return [];
  }

  const candidates: ThreatCandidate[] = [];
  const seen = new Set<string>();

  for (const move of probe.moves({ verbose: true }) as Move[]) {
    const after = new Chess(withTurn(fen, opponent));
    let played: Move | null = null;
    try {
      played = after.move({ from: move.from, to: move.to, promotion: move.promotion });
    } catch {
      continue;
    }
    if (!played) continue;

    if (after.isCheckmate()) {
      const attacker = pieceFact(played.piece, played.from);
      const key = `mate:${played.from}${played.to}`;
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push({
          key,
          kind: 'mate',
          level: 3,
          attacker,
          target: null,
          gain: 100,
          defended: false,
          text: mateText(attacker),
          squares: [played.from, played.to, after.findPiece({ type: 'k', color: playerColor })[0] ?? played.to],
          sortGain: 1000,
        });
      }
      continue;
    }

    if (played.captured) {
      const capturedValue = PIECE_VALUES[played.captured] ?? 0;
      const attackedSquare = played.to as Square;
      const defended = after.isAttacked(attackedSquare, playerColor);
      const recaptureValue = legalRecaptureValue(after, attackedSquare, playerColor);
      const exchangeCost = defended && recaptureValue !== null ? recaptureValue : 0;
      const gain = capturedValue - exchangeCost;
      const attacker = pieceFact(played.piece, played.from);
      const target = pieceFact(played.captured, played.to);

      if (gain >= 2) {
        const key = `capture:${played.from}${played.to}:${played.captured}`;
        if (!seen.has(key)) {
          seen.add(key);
          const level: 1 | 2 | 3 = gain >= 5 ? 3 : gain >= 2.5 ? 2 : 1;
          candidates.push({
            key,
            kind: 'capture',
            level,
            attacker,
            target,
            gain,
            defended,
            text: captureText(attacker, target),
            squares: [played.from, played.to],
            sortGain: gain,
          });
        }
      }
    }

    // A fork is relevant if the moved piece attacks at least two valuable
    // player pieces and the attacker is cheaper than what it attacks.
    const forkTargets = collectForkTargets(after, played.to as Square, opponent, playerColor);
    if (forkTargets.length >= 2) {
      const uniqueTargets = Array.from(
        new Map(forkTargets.map((target) => [target.square, target])).values(),
      );
      const total = uniqueTargets.reduce((sum, target) => sum + target.value, 0);
      const attackerValue = PIECE_VALUES[played.piece] ?? 0;
      if (total >= 5 && total > attackerValue) {
        const key = `fork:${played.to}:${uniqueTargets.map((target) => target.square).sort().join('')}`;
        if (!seen.has(key)) {
          seen.add(key);
          const gain = total - attackerValue;
          const level: 1 | 2 | 3 = total >= 9 ? 3 : total >= 5 ? 2 : 1;
          const attacker = pieceFact(played.piece, played.to);
          candidates.push({
            key,
            kind: 'fork',
            level,
            attacker,
            target: uniqueTargets[0] ?? null,
            targets: uniqueTargets.slice(0, 3),
            gain,
            defended: false,
            text: forkThreatText(attacker, uniqueTargets),
            squares: [played.to, ...uniqueTargets.map((target) => target.square)],
            sortGain: gain,
          });
        }
      }
    }
  }

  collectStaticForks(probe, opponent, playerColor, seen, candidates);

  return candidates
    .sort((a, b) => b.level - a.level || b.sortGain - a.sortGain)
    .slice(0, limit)
    .map(({ sortGain: _sortGain, ...threat }) => threat);
}

export function highestThreat(threats: ThreatFact[]): ThreatFact | null {
  return threats[0] ?? null;
}

export function threatForAssistance(
  threats: ThreatFact[],
  assistance: 'none' | 'occasional' | 'coach',
): ThreatFact | null {
  if (assistance === 'none') return null;
  const top = threats[0];
  if (!top) return null;
  if (assistance === 'occasional' && top.level < 2) return null;
  return top;
}
