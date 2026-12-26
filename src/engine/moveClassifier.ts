import { Chess, type Square } from 'chess.js';
import type {
  EvalScore,
  HistoryNode,
  MoveClassification,
  MoveRating,
  PieceColor,
  PositionTruth,
} from '../types/chess';
import { formatEvalShort, winProbForColor } from './evaluation';
import { isBookMove } from './openingBook';

const PIECE_VAL: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

/**
 * Checks whether the played move leaves a piece (value >= 3) genuinely en prise
 * (sacrificed for lesser or no immediate material) after the move is made.
 * Used to detect authentic Chess.com-style "Brilliant !!" sacrifices.
 */
function isMaterialSacrifice(
  fenBefore: string,
  fenAfter: string,
  playedUci: string,
  moverColor: PieceColor
): boolean {
  const before = new Chess(fenBefore);
  const from = playedUci.slice(0, 2) as Square;
  const to = playedUci.slice(2, 4) as Square;

  const movingPiece = before.get(from);
  if (!movingPiece) return false;

  const movingVal = PIECE_VAL[movingPiece.type] ?? 0;
  // Pawns rarely count as brilliant sacrifices unless very rare; focus on minor/major pieces (N, B, R, Q)
  if (movingVal < 3 || movingPiece.type === 'k') return false;

  const targetBefore = before.get(to);
  const capturedVal = targetBefore ? (PIECE_VAL[targetBefore.type] ?? 0) : 0;

  // Immediate gain >= moving piece value is just a favorable/equal capture, not a sacrifice
  if (capturedVal >= movingVal) return false;

  // Check if opponent has a legal capture on the destination square (`to`)
  const after = new Chess(fenAfter);
  const oppCapturesOnTo = after
    .moves({ verbose: true })
    .filter((m) => m.to === to && Boolean(m.captured));

  if (oppCapturesOnTo.length === 0) return false;

  // Find the lowest-value opponent attacker that can legally take our piece
  let lowestAttackerVal = Infinity;
  for (const cap of oppCapturesOnTo) {
    const v = PIECE_VAL[cap.piece] ?? 9;
    if (v < lowestAttackerVal) lowestAttackerVal = v;
  }

  // Case A: Opponent can capture our piece with a strictly cheaper piece (e.g., pawn takes knight/bishop/rook/queen)
  if (lowestAttackerVal < movingVal) {
    return true;
  }

  // Case B: Our piece moved onto an attacked square with zero friendly defenders (pure hanging sacrifice like Bxf7+, Rxe6)
  // Check if after the cheapest opponent capture, we can legally recapture on `to`.
  const cheapestCap = oppCapturesOnTo.reduce((best, cur) =>
    (PIECE_VAL[cur.piece] ?? 9) < (PIECE_VAL[best.piece] ?? 9) ? cur : best
  );
  after.move(cheapestCap);
  const ourRecaptures = after
    .moves({ verbose: true })
    .filter((m) => m.to === to && Boolean(m.captured));

  // If we cannot recapture (or even if we took a pawn with a piece and left it undefended)
  if (ourRecaptures.length === 0) {
    // Make sure mover wasn't just forced out of check by losing a piece
    if (before.inCheck() && capturedVal === 0) return false;
    return true;
  }

  // Check if the net immediate trade loses at least 2 points of material (e.g. Exchange sacrifice or Queen sac)
  // mover lost `movingVal`, took `capturedVal`, opponent lost `cheapestCap.piece`
  const netImmediateGain = capturedVal + (PIECE_VAL[cheapestCap.piece] ?? 0) - movingVal;
  if (netImmediateGain <= -2 && moverColor === movingPiece.color) {
    return true;
  }

  return false;
}

export interface ClassifyMoveInput {
  fenBefore: string;
  fenAfter: string;
  playedUci: string;
  playedSan: string;
  moverColor: PieceColor;
  ply: number;
  truthBefore: PositionTruth;
  scoreAfter: EvalScore;
  preliminary?: boolean;
}

/**
 * Classifies a played chess move using Chess.com's Expected Points Model + contextual heuristics
 * (Book, Forced, Brilliant, Great, Best, Excellent, Good, Inaccuracy, Mistake, Miss, Blunder).
 */
export function classifyMove(input: ClassifyMoveInput): MoveRating {
  const {
    fenBefore,
    fenAfter,
    playedUci,
    playedSan,
    moverColor,
    ply,
    truthBefore,
    scoreAfter,
    preliminary = false,
  } = input;

  const winBefore = winProbForColor(truthBefore.score, moverColor);
  const winAfter = winProbForColor(scoreAfter, moverColor);
  // Expected Points Lost in [0, 1]
  const epLost = Math.max(0, (winBefore - winAfter) / 100);

  const bestMoveSan = truthBefore.bestMoveSan ?? undefined;
  const bestMoveUci = truthBefore.bestMoveUci ?? undefined;
  const isEngineBest = bestMoveUci === playedUci;
  const evalBeforeStr = formatEvalShort(truthBefore.score);

  const afterChess = new Chess(fenAfter);
  const deliveredCheckmate = afterChess.isCheckmate();

  // 1. Forced move (only 1 legal move existed)
  if (truthBefore.legalMoveCount === 1) {
    return {
      classification: 'forced',
      expectedPointsLost: 0,
      winProbBefore: winBefore,
      winProbAfter: winAfter,
      bestMoveSan,
      bestMoveUci,
      reason: `${playedSan} is the only legal move.`,
      preliminary,
    };
  }

  // 2. Book move (in curated opening theory, early game, and not a blunder)
  if (ply <= 20) {
    const book = isBookMove(fenBefore, playedUci);
    if (book && epLost <= 0.08) {
      return {
        classification: 'book',
        expectedPointsLost: epLost,
        winProbBefore: winBefore,
        winProbAfter: winAfter,
        bestMoveSan,
        bestMoveUci,
        reason: `${book.openingName} — established opening theory.`,
        preliminary: false,
      };
    }
  }

  // 3. Delivering Checkmate is always Best (or Brilliant if it was a sacrifice? Wait: direct mate in 1 is Best)
  if (deliveredCheckmate) {
    return {
      classification: 'best',
      expectedPointsLost: 0,
      winProbBefore: winBefore,
      winProbAfter: 100,
      bestMoveSan: playedSan,
      bestMoveUci: playedUci,
      reason: `Checkmate! ${playedSan} ends the game.`,
      preliminary: false,
    };
  }

  // 4. Brilliant (!!): Strong move (best or near-best) involving a real material sacrifice
  //    Must not be played in a completely hopeless (<22%) or already trivially won (>90%) position
  if (
    (isEngineBest || epLost <= 0.022) &&
    winBefore >= 22 &&
    winBefore <= 90 &&
    winAfter >= 48 &&
    isMaterialSacrifice(fenBefore, fenAfter, playedUci, moverColor)
  ) {
    return {
      classification: 'brilliant',
      expectedPointsLost: epLost,
      winProbBefore: winBefore,
      winProbAfter: winAfter,
      bestMoveSan,
      bestMoveUci,
      reason: `Brilliant sacrifice! ${playedSan} gives up material for a decisive edge.`,
      preliminary,
    };
  }

  // 5. Great (!): Only good move in a critical position (2nd best move is dramatically worse)
  if ((isEngineBest || epLost <= 0.015) && truthBefore.secondBestScore) {
    const secondWin = winProbForColor(truthBefore.secondBestScore, moverColor);
    const gap = winBefore - secondWin; // percentage points
    if (gap >= 16 && winAfter >= 35 && winBefore <= 92) {
      return {
        classification: 'great',
        expectedPointsLost: epLost,
        winProbBefore: winBefore,
        winProbAfter: winAfter,
        bestMoveSan,
        bestMoveUci,
        reason: `Great find! ${playedSan} was the only critical move to keep control.`,
        preliminary,
      };
    }
  }

  // 6. Best (★): Exact engine top move or virtually zero expected points lost
  if (isEngineBest || epLost <= 0.005) {
    return {
      classification: 'best',
      expectedPointsLost: epLost,
      winProbBefore: winBefore,
      winProbAfter: winAfter,
      bestMoveSan: playedSan,
      bestMoveUci: playedUci,
      reason: `${playedSan} is the strongest move in this position.`,
      preliminary,
    };
  }

  // 7. Standard Expected Points thresholds (Chess.com V2 Expected Points Model)
  // Check for "Miss" (✕): Missed a winning tactic / forced mate / big advantage, yet didn't blunder into a lost position
  const hadForcedMate =
    truthBefore.score.mate !== null &&
    (moverColor === 'w' ? truthBefore.score.mate > 0 : truthBefore.score.mate < 0);
  const stillHasMate =
    scoreAfter.mate !== null &&
    (moverColor === 'w' ? scoreAfter.mate > 0 : scoreAfter.mate < 0);

  if (hadForcedMate && !stillHasMate && winAfter >= 45) {
    return {
      classification: 'miss',
      expectedPointsLost: epLost,
      winProbBefore: winBefore,
      winProbAfter: winAfter,
      bestMoveSan,
      bestMoveUci,
      reason: bestMoveSan
        ? `Missed a forced checkmate — ${bestMoveSan} led to mate.`
        : `Missed a forced checkmate sequence.`,
      preliminary,
    };
  }

  if (winBefore >= 68 && epLost >= 0.14 && epLost < 0.36 && winAfter >= 44) {
    return {
      classification: 'miss',
      expectedPointsLost: epLost,
      winProbBefore: winBefore,
      winProbAfter: winAfter,
      bestMoveSan,
      bestMoveUci,
      reason: bestMoveSan
        ? `Missed a winning opportunity — ${bestMoveSan} (${evalBeforeStr}) was much stronger.`
        : `Missed a strong tactical opportunity.`,
      preliminary,
    };
  }

  // Check if mover walked straight into forced mate against them -> always Blunder
  const allowedMateAgainst =
    scoreAfter.mate !== null &&
    (moverColor === 'w' ? scoreAfter.mate < 0 : scoreAfter.mate > 0);
  const alreadyGettingMated =
    truthBefore.score.mate !== null &&
    (moverColor === 'w' ? truthBefore.score.mate < 0 : truthBefore.score.mate > 0);

  if (allowedMateAgainst && !alreadyGettingMated) {
    return {
      classification: 'blunder',
      expectedPointsLost: Math.max(epLost, 0.45),
      winProbBefore: winBefore,
      winProbAfter: winAfter,
      bestMoveSan,
      bestMoveUci,
      reason: bestMoveSan
        ? `${playedSan} allows a forced checkmate! Best was ${bestMoveSan}.`
        : `${playedSan} allows a forced checkmate!`,
      preliminary,
    };
  }

  let classification: MoveClassification;
  let reason: string;

  if (epLost <= 0.02) {
    classification = 'excellent';
    reason = bestMoveSan
      ? `${playedSan} is nearly as strong as ${bestMoveSan}.`
      : `${playedSan} is an excellent move.`;
  } else if (epLost <= 0.05) {
    classification = 'good';
    reason = bestMoveSan
      ? `Solid move, though ${bestMoveSan} was slightly more precise.`
      : `A solid, playable move.`;
  } else if (epLost <= 0.10) {
    classification = 'inaccuracy';
    reason = bestMoveSan
      ? `Inaccuracy — ${bestMoveSan} (${evalBeforeStr}) kept a better position.`
      : `A slight slip that eases pressure.`;
  } else if (epLost <= 0.20) {
    classification = 'mistake';
    reason = bestMoveSan
      ? `Mistake — ${bestMoveSan} (${evalBeforeStr}) was significantly stronger.`
      : `A clear mistake that loses ground.`;
  } else {
    classification = 'blunder';
    reason = bestMoveSan
      ? `Blunder! ${bestMoveSan} (${evalBeforeStr}) avoided major damage.`
      : `A decisive blunder that swings the game.`;
  }

  return {
    classification,
    expectedPointsLost: epLost,
    winProbBefore: winBefore,
    winProbAfter: winAfter,
    bestMoveSan,
    bestMoveUci,
    reason,
    preliminary,
  };
}

/**
 * Computes Chess.com/Lichess-style per-side accuracy percentage (0..100)
 * from the rated moves in the history.
 */
export function computeSideAccuracy(history: HistoryNode[], color: PieceColor): number | null {
  const scores: number[] = [];

  for (const node of history) {
    if (node.ply === 0 || node.color !== color || !node.rating) continue;
    const { classification, expectedPointsLost } = node.rating;
    if (classification === 'book' || classification === 'forced') {
      scores.push(100);
      continue;
    }
    const winPercentLost = expectedPointsLost * 100;
    const moveAcc = 103.1668 * Math.exp(-0.04354 * winPercentLost) - 3.1669;
    scores.push(Math.max(0, Math.min(100, moveAcc)));
  }

  if (scores.length === 0) return null;
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  return Math.round(avg * 10) / 10;
}
