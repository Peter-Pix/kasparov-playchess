import { Chess, type Move } from 'chess.js';
import type {
  Color,
  EvalScore,
  GamePhase,
  GameResult,
  MoveQuality,
  MoveRecord,
  PieceFact,
} from '@/lib/types';

export const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

export const PIECE_NAMES_CS: Record<string, string> = {
  p: 'pěšec',
  n: 'jezdec',
  b: 'střelec',
  r: 'věž',
  q: 'dáma',
  k: 'král',
};

/** Czech accusative: "vidím jezdce". */
export const PIECE_ACCUSATIVE_CS: Record<string, string> = {
  p: 'pěšce',
  n: 'jezdce',
  b: 'střelce',
  r: 'věž',
  q: 'dámu',
  k: 'krále',
};

/** Czech genitive: "ztráta jezdce". */
export const PIECE_GENITIVE_CS: Record<string, string> = {
  p: 'pěšce',
  n: 'jezdce',
  b: 'střelce',
  r: 'věže',
  q: 'dámy',
  k: 'krále',
};

export const PIECE_NAMES_EN: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

export function capitalize(value: string): string {
  return value.length ? value[0].toUpperCase() + value.slice(1) : value;
}

export function pieceLabel(type: string, form: 'nominative' | 'accusative' | 'genitive' = 'nominative'): string {
  const map =
    form === 'accusative'
      ? PIECE_ACCUSATIVE_CS
      : form === 'genitive'
        ? PIECE_GENITIVE_CS
        : PIECE_NAMES_CS;
  return map[type] ?? type;
}

export function opposite(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

export function colorNameCs(color: Color): string {
  return color === 'w' ? 'bílý' : 'černý';
}

export function material(fen: string): { white: number; black: number; diff: number } {
  const chess = new Chess(fen);
  let white = 0;
  let black = 0;
  for (const row of chess.board()) {
    for (const piece of row) {
      if (!piece) continue;
      const value = PIECE_VALUES[piece.type] ?? 0;
      if (piece.color === 'w') white += value;
      else black += value;
    }
  }
  return { white, black, diff: white - black };
}

export function materialDifference(fen: string, color: Color): number {
  const m = material(fen);
  return color === 'w' ? m.diff : -m.diff;
}

export function phaseOf(chess: Chess): GamePhase {
  const board = chess.board().flat().filter(Boolean);
  const nonPawnMaterial = board.reduce((sum, piece) => {
    if (!piece || piece.type === 'p' || piece.type === 'k') return sum;
    return sum + (PIECE_VALUES[piece.type] ?? 0);
  }, 0);
  const queens = board.filter((piece) => piece?.type === 'q').length;
  const fullMoves = Number(chess.fen().split(' ')[5] ?? 1);

  if (nonPawnMaterial <= 14 || queens === 0) return 'endgame';
  if (fullMoves <= 10 && nonPawnMaterial >= 30) return 'opening';
  return 'middlegame';
}

export function moveRecordFromMove(move: Move, at = Date.now(), thinkingMs?: number): MoveRecord {
  return {
    san: move.san,
    uci: `${move.from}${move.to}${move.promotion ?? ''}`,
    color: move.color as Color,
    from: move.from,
    to: move.to,
    piece: move.piece,
    captured: move.captured,
    promotion: move.promotion,
    check: move.san.includes('+') || move.san.includes('#'),
    mate: move.san.includes('#'),
    castling: move.isKingsideCastle() || move.isQueensideCastle(),
    thinkingMs,
    at,
  };
}

export function resultFromChess(chess: Chess): GameResult | null {
  if (chess.isCheckmate()) {
    return {
      outcome: chess.turn() === 'w' ? 'loss' : 'win',
      reason: 'checkmate',
      winner: chess.turn() === 'w' ? 'b' : 'w',
    };
  }
  if (chess.isStalemate()) {
    return { outcome: 'draw', reason: 'stalemate', winner: null };
  }
  if (chess.isInsufficientMaterial()) {
    return { outcome: 'draw', reason: 'insufficient-material', winner: null };
  }
  if (chess.isThreefoldRepetition()) {
    return { outcome: 'draw', reason: 'threefold-repetition', winner: null };
  }
  if (chess.isDraw()) {
    return { outcome: 'draw', reason: 'fifty-move-rule', winner: null };
  }
  return null;
}

export function resultForPlayer(result: GameResult | null, playerColor: Color): GameResult | null {
  if (!result) return null;
  if (result.outcome === 'draw' || result.outcome === 'aborted') return result;
  return {
    ...result,
    outcome: result.winner === playerColor ? 'win' : 'loss',
  };
}

export function evalToWhite(
  score: { type: 'cp' | 'mate'; value: number } | null,
  turn: Color,
): { cp: number; mate: number | null } {
  if (!score) return { cp: 0, mate: null };
  const sign = turn === 'w' ? 1 : -1;
  if (score.type === 'mate') {
    const mate = score.value * sign;
    return { cp: mate > 0 ? 10000 - Math.abs(mate) * 10 : -10000 + Math.abs(mate) * 10, mate };
  }
  return { cp: score.value * sign, mate: null };
}

export function evalFromWhiteForPlayer(ev: EvalScore | null, playerColor: Color): number {
  if (!ev) return 0;
  const cp = ev.mate !== null ? (ev.mate > 0 ? 9000 : -9000) : ev.cp;
  return playerColor === 'w' ? cp : -cp;
}

export function formatEval(ev: EvalScore | null, playerColor: Color): string {
  if (!ev) return '—';
  if (ev.mate !== null) {
    const mateForPlayer = playerColor === 'w' ? ev.mate : -ev.mate;
    if (mateForPlayer > 0) return `Mat za ${Math.abs(mateForPlayer)}`;
    if (mateForPlayer < 0) return `Mat za ${Math.abs(mateForPlayer)} proti tobě`;
    return 'Mat';
  }
  const cpForPlayer = playerColor === 'w' ? ev.cp : -ev.cp;
  const pawns = Math.abs(cpForPlayer) / 100;
  if (pawns < 0.2) return 'Vyrovnané';
  const sign = cpForPlayer > 0 ? '+' : '−';
  return `${sign}${pawns.toFixed(1)}`;
}

export function evalDescription(ev: EvalScore | null, playerColor: Color): string {
  if (!ev) return 'Pozici ještě nemám spočítanou.';
  if (ev.mate !== null) {
    const mateForPlayer = playerColor === 'w' ? ev.mate : -ev.mate;
    if (mateForPlayer > 0) return `Máš mat v ${Math.abs(mateForPlayer)} tazích.`;
    if (mateForPlayer < 0) return `Hrozí mat v ${Math.abs(mateForPlayer)} tazích.`;
    return 'Na šachovnici je mat.';
  }
  const cp = playerColor === 'w' ? ev.cp : -ev.cp;
  const pawns = cp / 100;
  if (Math.abs(pawns) < 0.25) return 'Pozice je vyrovnaná.';
  if (pawns >= 2) return 'Máš jasně navrch.';
  if (pawns >= 0.7) return 'Máš lepší pozici.';
  if (pawns > 0.25) return 'Máš malou výhodu.';
  if (pawns <= -2) return 'Jsi v problémech.';
  if (pawns <= -0.7) return 'Soupeř má lepší pozici.';
  return 'Soupeř má malou výhodu.';
}

export function qualityFromLoss(lossPawns: number): MoveQuality {
  if (lossPawns >= 2.4) return 'blunder';
  if (lossPawns >= 1.2) return 'mistake';
  if (lossPawns >= 0.55) return 'inaccuracy';
  return 'neutral';
}

export function qualityFromGain(gainPawns: number): MoveQuality {
  if (gainPawns >= 2.2) return 'brilliant';
  if (gainPawns >= 0.9) return 'good';
  if (gainPawns <= -2.4) return 'blunder';
  if (gainPawns <= -1.2) return 'mistake';
  if (gainPawns <= -0.55) return 'inaccuracy';
  return 'neutral';
}

export function qualityLabelCs(quality: MoveQuality): string {
  switch (quality) {
    case 'brilliant':
      return 'výborný tah';
    case 'good':
      return 'dobrý tah';
    case 'inaccuracy':
      return 'nepřesnost';
    case 'mistake':
      return 'chyba';
    case 'blunder':
      return 'hrubka';
    default:
      return 'běžný tah';
  }
}

export function pieceFact(type: string, square: string): PieceFact {
  return { type, square, value: PIECE_VALUES[type] ?? 0 };
}

export function boardSquares(): string[] {
  const files = 'abcdefgh';
  const squares: string[] = [];
  for (const rank of [8, 7, 6, 5, 4, 3, 2, 1]) {
    for (const file of files) squares.push(`${file}${rank}`);
  }
  return squares;
}

export function isSquare(value: string): boolean {
  return /^[a-h][1-8]$/.test(value);
}

export function uciMoveToSan(fen: string, uci: string): string | null {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return null;
  try {
    const chess = new Chess(fen);
    const move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4] : undefined,
    });
    return move?.san ?? null;
  } catch {
    return null;
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function resultLabelCs(result: GameResult | null): string {
  if (!result) return '';
  if (result.outcome === 'win') return 'Vyhrál jsi';
  if (result.outcome === 'loss') return 'Kašparov vyhrál';
  if (result.outcome === 'draw') return 'Remíza';
  return 'Partie ukončena';
}

export function resultReasonCs(result: GameResult | null): string {
  if (!result) return '';
  switch (result.reason) {
    case 'checkmate':
      return 'Mat';
    case 'resignation':
      return 'Vzdání';
    case 'stalemate':
      return 'Pat';
    case 'insufficient-material':
      return 'Málo materiálu';
    case 'threefold-repetition':
      return 'Trojí opakování pozice';
    case 'fifty-move-rule':
      return 'Padesát tahů bez braní';
    default:
      return '';
  }
}
