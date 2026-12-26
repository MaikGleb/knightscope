import { Chess } from 'chess.js';
import type { EvalScore, PieceColor, WdlStats } from '../types/chess';

/**
 * Lichess empirically calibrated win-probability formula (cp from White's perspective).
 * Maps centipawns cleanly onto [0, 100], where 0 cp = 50.0%.
 */
export function cpToWinProbWhite(cp: number): number {
  const clamped = Math.max(-2000, Math.min(2000, cp));
  const raw = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
  return Math.max(0.5, Math.min(99.5, raw));
}

/**
 * Converts a Stockfish mate score (positive = White mates, negative = Black mates)
 * into White winning probability (0..100).
 */
export function mateToWinProbWhite(mate: number): number {
  if (mate > 0) return 100;
  if (mate < 0) return 0;
  return 50;
}

/**
 * Builds an EvalScore normalized to White's perspective from UCI turn-relative numbers.
 */
export function createEvalScore(
  turn: PieceColor,
  rawCp: number | null,
  rawMate: number | null,
  rawWdl?: { win: number; draw: number; loss: number }
): EvalScore {
  const sign = turn === 'w' ? 1 : -1;

  let wdl: WdlStats | undefined;
  if (rawWdl) {
    wdl =
      turn === 'w'
        ? { win: rawWdl.win, draw: rawWdl.draw, loss: rawWdl.loss }
        : { win: rawWdl.loss, draw: rawWdl.draw, loss: rawWdl.win };
  }

  if (rawMate !== null) {
    const mate = rawMate * sign;
    return {
      cp: null,
      mate,
      winProbWhite: mateToWinProbWhite(mate),
      wdl,
    };
  }

  const cp = (rawCp ?? 0) * sign;
  return {
    cp,
    mate: null,
    winProbWhite: cpToWinProbWhite(cp),
    wdl,
  };
}

/**
 * Convert an EvalScore to an effective centipawn number (White's perspective) for comparisons.
 */
export function scoreToEffectiveCp(score: EvalScore): number {
  if (score.mate !== null) {
    return score.mate > 0 ? 10000 - Math.min(99, score.mate) * 10 : -10000 + Math.min(99, Math.abs(score.mate)) * 10;
  }
  return score.cp ?? 0;
}

/**
 * Returns expected winning probability (0..100) from the given player's perspective.
 */
export function winProbForColor(score: EvalScore, color: PieceColor): number {
  return color === 'w' ? score.winProbWhite : 100 - score.winProbWhite;
}

/**
 * Human-readable evaluation string like "+1.4", "-0.3", "0.0", "M3", "-M2".
 */
export function formatEvalShort(score: EvalScore): string {
  if (score.mate !== null) {
    if (score.mate === 0) return '#';
    return score.mate > 0 ? `M${score.mate}` : `-M${Math.abs(score.mate)}`;
  }
  const cp = score.cp ?? 0;
  const roundedTenths = Math.sign(cp) * Math.round(Math.abs(cp) / 10);
  if (roundedTenths === 0) return '0.0';
  const pawns = roundedTenths / 10;
  const sign = pawns > 0 ? '+' : '';
  return `${sign}${pawns.toFixed(1)}`;
}

/**
 * Converts a sequence of UCI moves starting from `fen` into clean SAN notation.
 */
export function pvUciToSan(fen: string, pvUci: string[], maxPlies = 6): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  const limit = Math.min(pvUci.length, maxPlies);

  for (let i = 0; i < limit; i++) {
    const uci = pvUci[i];
    if (!uci || uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    try {
      const moved = chess.move({ from, to, promotion });
      if (!moved) break;
      out.push(moved.san);
    } catch {
      break;
    }
  }
  return out;
}

/**
 * Computes material counts & captured pieces from a FEN string.
 */
const START_COUNTS: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const PIECE_VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };

export interface MaterialBalance {
  whiteMaterial: number;
  blackMaterial: number;
  diff: number; // positive = White up
  capturedByWhite: string[]; // black pieces captured by White, sorted high-to-low
  capturedByBlack: string[]; // white pieces captured by Black, sorted high-to-low
}

export function getMaterialBalance(fen: string): MaterialBalance {
  const chess = new Chess(fen);
  const board = chess.board();
  const whiteCount: Record<string, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 };
  const blackCount: Record<string, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 };

  let whiteMaterial = 0;
  let blackMaterial = 0;

  for (const row of board) {
    for (const sq of row) {
      if (!sq || sq.type === 'k') continue;
      if (sq.color === 'w') {
        whiteCount[sq.type] = (whiteCount[sq.type] ?? 0) + 1;
        whiteMaterial += PIECE_VALUES[sq.type] ?? 0;
      } else {
        blackCount[sq.type] = (blackCount[sq.type] ?? 0) + 1;
        blackMaterial += PIECE_VALUES[sq.type] ?? 0;
      }
    }
  }

  const order = ['q', 'r', 'b', 'n', 'p'];
  const capturedByWhite: string[] = [];
  const capturedByBlack: string[] = [];

  for (const type of order) {
    const missingBlack = Math.max(0, START_COUNTS[type] - (blackCount[type] ?? 0));
    for (let i = 0; i < missingBlack; i++) capturedByWhite.push(type);

    const missingWhite = Math.max(0, START_COUNTS[type] - (whiteCount[type] ?? 0));
    for (let i = 0; i < missingWhite; i++) capturedByBlack.push(type);
  }

  return {
    whiteMaterial,
    blackMaterial,
    diff: whiteMaterial - blackMaterial,
    capturedByWhite,
    capturedByBlack,
  };
}

/**
 * Strips move counters from a FEN to produce a stable position key (board + turn + castling + ep).
 */
export function positionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

export function getEloCategory(elo: number): string {
  if (elo >= 3200) return 'Maximum (Stockfish 19)';
  if (elo >= 2700) return 'Super Grandmaster';
  if (elo >= 2450) return 'Grandmaster';
  if (elo >= 2200) return 'Master';
  if (elo >= 1950) return 'Expert';
  if (elo >= 1700) return 'Advanced Club';
  if (elo >= 1450) return 'Intermediate';
  if (elo >= 1200) return 'Club Player';
  if (elo >= 950) return 'Casual';
  if (elo >= 700) return 'Novice';
  return 'Beginner';
}
