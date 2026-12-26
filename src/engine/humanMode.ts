import { Chess, type Move } from 'chess.js';
import type { EngineLine, PieceColor, SuggestedMove } from '../types/chess';
import { getMaterialBalance, scoreToEffectiveCp } from './evaluation';
import { getBookMovesForPosition } from './openingBook';

const PIECE_VALUE: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);
const EXTENDED_CENTER = new Set(['c3', 'd3', 'e3', 'f3', 'c4', 'f4', 'c5', 'f5', 'c6', 'd6', 'e6', 'f6']);

/**
 * Deterministic hash from position + ELO so ELO-limited suggestions remain steady
 * on a given position instead of flickering randomly on every depth tick.
 */
function deterministicNoise(seedStr: string): number {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Map uint32 to [-1, 1]
  return ((h >>> 0) / 0xffffffff) * 2 - 1;
}

/**
 * Recommended Stockfish search depth for Standard Engine Mode based on ELO.
 */
export function getEngineSearchConfig(elo: number, humanMode: boolean): {
  depth: number;
  multiPv: number;
  useLimitStrength: boolean;
  uciElo: number;
} {
  if (humanMode) {
    // Human mode inspects a wide pool of legal candidates so the Human Reranker
    // can surface realistic human choices at every ELO tier.
    const depth =
      elo >= 2600 ? 14 :
      elo >= 2200 ? 12 :
      elo >= 1800 ? 11 :
      elo >= 1400 ? 9 :
      elo >= 1000 ? 7 :
      5;
    return {
      depth,
      multiPv: 12,
      useLimitStrength: false,
      uciElo: Math.max(1320, Math.min(3190, elo)),
    };
  }

  // Standard Engine Mode
  if (elo >= 3200) {
    return { depth: 16, multiPv: 3, useLimitStrength: false, uciElo: 3190 };
  }
  if (elo >= 2600) {
    return { depth: 15, multiPv: 4, useLimitStrength: true, uciElo: Math.min(3190, elo) };
  }
  if (elo >= 2000) {
    return { depth: 13, multiPv: 6, useLimitStrength: true, uciElo: elo };
  }
  if (elo >= 1320) {
    const depth = Math.round(7 + ((elo - 1320) / 680) * 5); // 7..12
    return { depth, multiPv: 8, useLimitStrength: true, uciElo: elo };
  }

  // Below Stockfish's UCI_Elo floor (1320): use shallow tactical horizon + wide MultiPV
  const depth = Math.max(2, Math.round(2 + ((elo - 400) / 920) * 4)); // 2..6
  return { depth, multiPv: 12, useLimitStrength: false, uciElo: 1320 };
}

/**
 * Selects Top 3 moves for Standard Engine Mode, faithfully reflecting the configured ELO.
 */
export function selectEngineSuggestions(
  lines: EngineLine[],
  fen: string,
  elo: number,
  stockfishBestMoveUci?: string | null
): SuggestedMove[] {
  if (lines.length === 0) return [];

  const chess = new Chess(fen);
  const turn = chess.turn() as PieceColor;
  const sign = turn === 'w' ? 1 : -1;

  // Sort strictly by engine eval from side-to-move's perspective
  const sorted = [...lines].sort(
    (a, b) => scoreToEffectiveCp(b.score) * sign - scoreToEffectiveCp(a.score) * sign
  );

  // Max strength or high GM: pure Stockfish Top 3
  if (elo >= 2800) {
    return sorted.slice(0, 3).map((line, idx) => toSuggestedMove(line, (idx + 1) as 1 | 2 | 3));
  }

  const bestMoverCp = scoreToEffectiveCp(sorted[0].score) * sign;

  // Target centipawn noise envelope calibrated to ELO:
  // 2400 -> ~25 cp, 1800 -> ~90 cp, 1200 -> ~210 cp, 600 -> ~420 cp
  const normalizedWeakness = Math.max(0, Math.min(1, (2800 - elo) / 2400));
  const noiseScale = Math.pow(normalizedWeakness, 1.55) * 460;
  const maxPenalty = 70 + Math.pow(normalizedWeakness, 1.45) * 650;

  const scored = sorted.map((line) => {
    const moverCp = scoreToEffectiveCp(line.score) * sign;
    const cpLoss = Math.max(0, bestMoverCp - moverCp);

    // Avoid suggesting blatant immediate mate blunders unless ELO is very low
    const isBlunderMate =
      line.score.mate !== null &&
      line.score.mate * sign < 0 &&
      !(sorted[0].score.mate !== null && sorted[0].score.mate * sign < 0);

    const seed = `${fen.split(' ').slice(0, 4).join(' ')}|${Math.round(elo / 50)}|${line.uci}`;
    const jitter = deterministicNoise(seed) * noiseScale;

    // If Stockfish's native UCI_Elo selected this move, give it a clear priority boost
    const uciEloBonus =
      stockfishBestMoveUci && line.uci === stockfishBestMoveUci && elo >= 1320 ? 110 : 0;

    // Penalize moves way outside the ELO's realistic error window
    const excessLoss = Math.max(0, cpLoss - maxPenalty) * 2.2;
    const mateGuard = isBlunderMate && elo >= 850 ? -900 : 0;

    const effectiveScore = moverCp + jitter + uciEloBonus - excessLoss + mateGuard;
    return { line, effectiveScore };
  });

  scored.sort((a, b) => b.effectiveScore - a.effectiveScore);

  // Pick the 3 ELO-calibrated candidates, then sort those 3 strictly by displayed evaluation
  // so #1 Best is always >= #2 >= #3 in Engine Mode (never contradicting the shown eval badge).
  const picked = scored.slice(0, 3).map((entry) => entry.line);
  picked.sort(
    (a, b) => scoreToEffectiveCp(b.score) * sign - scoreToEffectiveCp(a.score) * sign
  );

  return picked.map((line, idx) => toSuggestedMove(line, (idx + 1) as 1 | 2 | 3));
}

interface HumanCandidateEval {
  line: EngineLine;
  humanScore: number;
  tag: string;
  isBook: boolean;
}

/**
 * Selects Top 3 HUMAN-LIKE moves calibrated to the selected ELO.
 * Blends Stockfish's MultiPV evaluations with real human chess psychology:
 * opening repertoire, natural piece development, castling, recaptures,
 * active threats, practical trades when ahead, and penalizing obscure engine-only quirks.
 */
export function selectHumanSuggestions(
  lines: EngineLine[],
  fen: string,
  elo: number,
  lastOpponentCaptureSquare?: string | null
): SuggestedMove[] {
  if (lines.length === 0) return [];

  const chess = new Chess(fen);
  const turn = chess.turn() as PieceColor;
  const sign = turn === 'w' ? 1 : -1;
  const fullMoveNumber = chess.moveNumber();
  const legalMoves = chess.moves({ verbose: true });
  const moveByUci = new Map<string, Move>();
  for (const m of legalMoves) {
    moveByUci.set(`${m.from}${m.to}${m.promotion ?? ''}`, m);
  }

  const bookMoves = getBookMovesForPosition(fen);
  const bookMap = new Map(bookMoves.map((b) => [b.uci, b]));

  const material = getMaterialBalance(fen);
  const moverMaterialAdv = turn === 'w' ? material.diff : -material.diff;
  const isOpening = fullMoveNumber <= 12;
  const isEndgame = material.whiteMaterial + material.blackMaterial <= 26;

  // Sort to find objective best score for reference
  const sortedByEngine = [...lines].sort(
    (a, b) => scoreToEffectiveCp(b.score) * sign - scoreToEffectiveCp(a.score) * sign
  );
  const bestMoverCp = scoreToEffectiveCp(sortedByEngine[0].score) * sign;

  // ELO determines how tightly human choices track engine accuracy vs pure intuition:
  // 2600+ Human: tight accuracy penalty (0.95x cpLoss), human heuristics break close ties
  // 1500 Human: moderate accuracy weight (0.48x cpLoss), strong human principle preference
  // 700 Human: light accuracy weight (0.20x cpLoss), strong intuitive/direct-move bias
  const skillFactor = Math.max(0, Math.min(1, (elo - 400) / 2400)); // 0 at 400, 1 at 2800+
  const cpLossWeight = 0.16 + Math.pow(skillFactor, 1.35) * 0.88; // 0.16 .. 1.04
  const intuitionScale = 1.35 - skillFactor * 0.65; // stronger intuitive bias at lower/mid ELO

  const candidates: HumanCandidateEval[] = sortedByEngine.map((line) => {
    const move = moveByUci.get(line.uci);
    const moverCp = scoreToEffectiveCp(line.score) * sign;
    const cpLoss = Math.max(0, bestMoverCp - moverCp);

    let intuitionBonus = 0;
    let bestReasonScore = -Infinity;
    let bestTag = 'Human Instinct';
    let isBook = false;

    const recordTag = (tag: string, points: number) => {
      intuitionBonus += points;
      if (points > bestReasonScore) {
        bestReasonScore = points;
        bestTag = tag;
      }
    };

    // 1. Real Human Opening Book
    const book = bookMap.get(line.uci);
    if (book) {
      let eloFit = 1.0;
      if (book.minElo && elo < book.minElo) eloFit = 0.55;
      if (book.maxElo && elo > book.maxElo) eloFit = 0.45;
      const bookPoints = (48 + book.weight * 0.85) * eloFit;
      isBook = true;
      recordTag('Book Theory', bookPoints);
    }

    if (move) {
      const piece = move.piece;
      const fromRank = Number(move.from[1]);
      const toRank = Number(move.to[1]);
      const homeRank = turn === 'w' ? 1 : 8;
      const isCastles = move.san === 'O-O' || move.san === 'O-O-O';
      const isCapture = Boolean(move.captured);
      const isCheck = move.san.includes('+') || move.san.includes('#');
      const isMate = move.san.includes('#');

      // Immediate checkmate in 1 is spotted by virtually every human
      if (isMate) {
        recordTag('Checkmate', 320);
      }

      // 2. Castling (huge human instinct for King Safety!)
      if (isCastles) {
        recordTag('King Safety', move.san === 'O-O' ? 92 : 68);
      }

      // 3. Instinctive Recapture on the square opponent just captured
      if (isCapture && lastOpponentCaptureSquare && move.to === lastOpponentCaptureSquare) {
        recordTag('Recapture', 96);
      } else if (isCapture) {
        const capVal = PIECE_VALUE[move.captured ?? 'p'] ?? 1;
        const ownVal = PIECE_VALUE[piece] ?? 1;
        if (capVal >= ownVal) {
          // Safe / winning / equal trade
          const simplifyBonus = moverMaterialAdv >= 2 ? 42 : 0;
          if (simplifyBonus > 0 && capVal >= 3) {
            recordTag('Solid Trade', 48 + simplifyBonus);
          } else {
            recordTag('Clear Capture', 38 + Math.min(35, (capVal - ownVal) * 14));
          }
        } else if (elo < 1500 && cpLoss < 30) {
          // Subtle material sacrifice: harder for lower-rated humans to spot!
          intuitionBonus -= 48 * (1 - skillFactor);
        }
      }

      // 4. Natural Opening Development (knights & bishops off the back rank toward center)
      if (isOpening && (piece === 'n' || piece === 'b') && fromRank === homeRank && toRank !== homeRank) {
        const goodSquare = EXTENDED_CENTER.has(move.to) || CENTER_SQUARES.has(move.to);
        const edgeKnight = piece === 'n' && (move.to[0] === 'a' || move.to[0] === 'h');
        if (!edgeKnight) {
          recordTag('Natural Dev', goodSquare ? 78 : 54);
        } else {
          // "A knight on the rim is dim" — humans avoid Na3/Nh3 unless forced
          intuitionBonus -= 32;
        }
      }

      // 5. Central Pawn Control
      if (piece === 'p' && CENTER_SQUARES.has(move.to)) {
        recordTag('Center Control', isOpening ? 74 : 44);
      } else if (piece === 'p' && (move.to[0] === 'c' || move.to[0] === 'f') && (toRank === 4 || toRank === 5)) {
        recordTag('Pawn Break', 28);
      }

      // 6. Checks & Forcing Moves (humans gravitate toward visible checks)
      if (isCheck && !isMate) {
        const checkAttraction = 34 + (1 - skillFactor) * 32;
        recordTag('Direct Check', checkAttraction);
      }

      // 7. Rook to Open / Central Files (classic human strategic habit)
      if (piece === 'r' && (move.to[0] === 'd' || move.to[0] === 'e' || move.to[0] === 'c')) {
        recordTag('Active Rook', 34);
      }

      // 8. Endgame King Activation & Passed Pawn Push
      if (isEndgame && piece === 'k' && (toRank >= 3 && toRank <= 6)) {
        recordTag('King Activity', 48);
      }
      if (isEndgame && piece === 'p') {
        const advanced = turn === 'w' ? toRank >= 6 : toRank <= 3;
        if (advanced) recordTag('Push Pawn', 56);
      }

      // 9. Penalize "Computer-Only" Unintuitive Moves (quiet edge nudges, passive retreats, awkward king moves)
      if (!isCapture && !isCheck && !isEndgame) {
        const isEdgePawn = piece === 'p' && (move.from[0] === 'a' || move.from[0] === 'h');
        if (isEdgePawn && fullMoveNumber <= 16) {
          intuitionBonus -= 46;
        }
        // Moving King in opening/middlegame without castling (e.g. Kf1, Ke2)
        if (piece === 'k' && !isCastles) {
          intuitionBonus -= 58;
        }
        // Retreating a minor piece all the way back to the home rank without being forced
        if ((piece === 'n' || piece === 'b') && toRank === homeRank && fromRank !== homeRank) {
          intuitionBonus -= 44;
        }
        // Early Queen wandering at high ELO is discouraged, at low ELO slightly more plausible
        if (isOpening && piece === 'q' && fullMoveNumber <= 6) {
          intuitionBonus += elo < 1000 ? 18 : -28;
        }
      }

      // 10. Forward aggressive moves feel more natural than mysterious sideways/backward shuffles
      const forwardDelta = turn === 'w' ? toRank - fromRank : fromRank - toRank;
      if (forwardDelta > 0 && piece !== 'k') {
        intuitionBonus += 10;
      } else if (forwardDelta < 0 && !isCapture && !isCheck && !isEndgame) {
        intuitionBonus -= 14;
      }

      // If no specific tag stood out, give a helpful contextual label
      if (bestReasonScore <= 15) {
        if (forwardDelta > 0 && !isCapture) bestTag = 'Practical Plan';
        else if (cpLoss <= 15) bestTag = 'Natural Choice';
        else bestTag = 'Human Instinct';
      }
    }

    // Subtle ELO-calibrated human variability so 800-ELO human mode differs meaningfully from 1800-ELO
    const seed = `human|${fen.split(' ').slice(0, 4).join(' ')}|${Math.round(elo / 50)}|${line.uci}`;
    const styleNoise = deterministicNoise(seed) * (1 - skillFactor) * 48;

    // Guard against suggesting mate-in-1 blunders in mid/high ELO Human Mode
    const walksIntoMate =
      line.score.mate !== null &&
      line.score.mate * sign < 0 &&
      Math.abs(line.score.mate) <= 2 &&
      !(sortedByEngine[0].score.mate !== null && sortedByEngine[0].score.mate * sign < 0);
    const matePenalty = walksIntoMate && elo >= 900 ? -600 : 0;

    // Combined Human Utility Score
    const cappedCpLoss = Math.min(cpLoss, 900);
    const humanScore =
      1000 -
      cappedCpLoss * cpLossWeight +
      intuitionBonus * intuitionScale +
      styleNoise +
      matePenalty;

    return {
      line,
      humanScore,
      tag: bestTag,
      isBook,
    };
  });

  candidates.sort((a, b) => b.humanScore - a.humanScore);

  const top3 = candidates.slice(0, 3);

  // Convert top-3 scores into intuitive relative Human Likelihood % (summing nicely across top choices)
  const temp = 55 + (1 - skillFactor) * 45;
  const maxScore = top3[0]?.humanScore ?? 0;
  const exps = top3.map((c) => Math.exp((c.humanScore - maxScore) / temp));
  const sumExp = exps.reduce((a, b) => a + b, 0) || 1;
  // Reserve a small tail for "other moves" so percentages feel realistic (e.g., 46%, 29%, 17%)
  const topPoolShare = top3.length === 1 ? 100 : top3.length === 2 ? 96 : 92;

  return top3.map((entry, idx) => {
    const likelihood = Math.max(5, Math.round((exps[idx] / sumExp) * topPoolShare));
    return {
      ...toSuggestedMove(entry.line, (idx + 1) as 1 | 2 | 3),
      humanTag: entry.tag,
      humanLikelihood: likelihood,
      isBook: entry.isBook,
    };
  });
}

function toSuggestedMove(line: EngineLine, rank: 1 | 2 | 3): SuggestedMove {
  return {
    rank,
    uci: line.uci,
    san: line.san,
    from: line.from,
    to: line.to,
    promotion: line.promotion,
    pvSan: line.pvSan,
    score: line.score,
    depth: line.depth,
  };
}
