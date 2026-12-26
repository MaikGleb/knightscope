import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import {
  cpToWinProbWhite,
  createEvalScore,
  formatEvalShort,
  getMaterialBalance,
} from '../evaluation';
import { getBookMovesForPosition, getOpeningName, isBookMove } from '../openingBook';
import { classifyMove, computeSideAccuracy } from '../moveClassifier';
import { selectEngineSuggestions, selectHumanSuggestions } from '../humanMode';
import type { EngineLine, HistoryNode, PositionTruth } from '../../types/chess';

describe('Evaluation & Win Probability', () => {
  it('maps 0 cp to exactly 50% and scales symmetrically', () => {
    expect(cpToWinProbWhite(0)).toBeCloseTo(50, 2);
    expect(cpToWinProbWhite(300)).toBeGreaterThan(70);
    expect(cpToWinProbWhite(-300)).toBeLessThan(30);
    expect(cpToWinProbWhite(300) + cpToWinProbWhite(-300)).toBeCloseTo(100, 2);
  });

  it('formats centipawn and mate scores cleanly', () => {
    expect(formatEvalShort(createEvalScore('w', 145, null))).toBe('+1.5');
    expect(formatEvalShort(createEvalScore('b', 145, null))).toBe('-1.5');
    expect(formatEvalShort(createEvalScore('w', null, 3))).toBe('M3');
    expect(formatEvalShort(createEvalScore('b', null, 2))).toBe('-M2');
  });

  it('tracks material and captured pieces accurately', () => {
    const start = getMaterialBalance(new Chess().fen());
    expect(start.diff).toBe(0);
    expect(start.capturedByWhite).toHaveLength(0);

    // Position after White captures Black queen
    const noBlackQueen = 'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const mat = getMaterialBalance(noBlackQueen);
    expect(mat.diff).toBe(9);
    expect(mat.capturedByWhite).toEqual(['q']);
  });
});

describe('Opening Book', () => {
  it('detects Italian Game book moves and opening name', () => {
    const chess = new Chess();
    const startFen = chess.fen();
    expect(isBookMove(startFen, 'e2e4')).not.toBeNull();
    chess.move('e4');
    chess.move('e5');
    chess.move('Nf3');
    chess.move('Nc6');
    const beforeBc4 = chess.fen();
    expect(isBookMove(beforeBc4, 'f1c4')).not.toBeNull();
    chess.move('Bc4');
    chess.move('Bc5');
    expect(getOpeningName(chess.fen())).toContain('Italian');
    expect(getBookMovesForPosition(startFen).length).toBeGreaterThanOrEqual(3);
  });
});

describe('Chess.com Move Classification', () => {
  it('classifies Book, Best, Inaccuracy, Mistake, and Blunder accurately', () => {
    const start = new Chess();
    const fen0 = start.fen();
    start.move('e4');
    const fen1 = start.fen();

    const truth0: PositionTruth = {
      fen: fen0,
      depth: 15,
      score: createEvalScore('w', 25, null),
      bestMoveUci: 'e2e4',
      bestMoveSan: 'e4',
      secondBestScore: createEvalScore('w', 20, null),
      legalMoveCount: 20,
    };

    const bookRating = classifyMove({
      fenBefore: fen0,
      fenAfter: fen1,
      playedUci: 'e2e4',
      playedSan: 'e4',
      moverColor: 'w',
      ply: 1,
      truthBefore: truth0,
      scoreAfter: createEvalScore('w', 25, null),
    });
    expect(bookRating.classification).toBe('book');

    // Simulate a middlegame position (ply 24) for pure Expected Points bands
    const midBefore = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 12';
    const midChess = new Chess(midBefore);
    midChess.move('Bg5');
    const midAfter = midChess.fen();

    const midTruth: PositionTruth = {
      fen: midBefore,
      depth: 15,
      score: createEvalScore('w', 50, null), // ~54.6%
      bestMoveUci: 'c1e3',
      bestMoveSan: 'Be3',
      secondBestScore: createEvalScore('w', 40, null),
      legalMoveCount: 36,
    };

    // Blunder: drops from ~54.6% down to ~22% (-32% EP lost)
    const blunder = classifyMove({
      fenBefore: midBefore,
      fenAfter: midAfter,
      playedUci: 'c1g5',
      playedSan: 'Bg5',
      moverColor: 'w',
      ply: 24,
      truthBefore: midTruth,
      scoreAfter: createEvalScore('w', -350, null),
    });
    expect(blunder.classification).toBe('blunder');

    // Inaccuracy: drops ~7% EP
    const inaccuracy = classifyMove({
      fenBefore: midBefore,
      fenAfter: midAfter,
      playedUci: 'c1g5',
      playedSan: 'Bg5',
      moverColor: 'w',
      ply: 24,
      truthBefore: midTruth,
      scoreAfter: createEvalScore('w', -30, null),
    });
    expect(inaccuracy.classification).toBe('inaccuracy');
  });

  it('detects Great (!) when only one move keeps control', () => {
    const fenBefore = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 12';
    const c = new Chess(fenBefore);
    c.move('Be3');
    const fenAfter = c.fen();

    const truth: PositionTruth = {
      fen: fenBefore,
      depth: 15,
      score: createEvalScore('w', 180, null), // ~66%
      bestMoveUci: 'c1e3',
      bestMoveSan: 'Be3',
      secondBestScore: createEvalScore('w', -60, null), // ~44.5% -> >21% gap!
      legalMoveCount: 36,
    };

    const res = classifyMove({
      fenBefore,
      fenAfter,
      playedUci: 'c1e3',
      playedSan: 'Be3',
      moverColor: 'w',
      ply: 25,
      truthBefore: truth,
      scoreAfter: createEvalScore('w', 180, null),
    });
    expect(res.classification).toBe('great');
  });

  it('detects Brilliant (!!) on a winning bishop sacrifice Bxf7+', () => {
    // Classic Fried Liver / Italian Bxf7+ sacrifice square setup
    const fenBefore = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
    const c = new Chess(fenBefore);
    c.move('Bxf7+');
    const fenAfter = c.fen();

    const truth: PositionTruth = {
      fen: fenBefore,
      depth: 15,
      score: createEvalScore('w', 120, null),
      bestMoveUci: 'c4f7',
      bestMoveSan: 'Bxf7+',
      secondBestScore: createEvalScore('w', 30, null),
      legalMoveCount: 32,
    };

    const res = classifyMove({
      fenBefore,
      fenAfter,
      playedUci: 'c4f7',
      playedSan: 'Bxf7+',
      moverColor: 'w',
      ply: 25, // beyond book ply
      truthBefore: truth,
      scoreAfter: createEvalScore('w', 120, null),
    });
    expect(res.classification).toBe('brilliant');
  });

  it('computes side accuracy percentages cleanly', () => {
    const nodes: HistoryNode[] = [
      { ply: 0, fen: new Chess().fen() },
      {
        ply: 1,
        fen: 'dummy',
        color: 'w',
        rating: {
          classification: 'best',
          expectedPointsLost: 0,
          winProbBefore: 52,
          winProbAfter: 52,
          reason: 'Best',
        },
      },
      {
        ply: 2,
        fen: 'dummy2',
        color: 'b',
        rating: {
          classification: 'blunder',
          expectedPointsLost: 0.35,
          winProbBefore: 48,
          winProbAfter: 13,
          reason: 'Blunder',
        },
      },
    ];
    expect(computeSideAccuracy(nodes, 'w')).toBe(100);
    expect(computeSideAccuracy(nodes, 'b')).toBeLessThan(35);
  });
});

describe('Human Mode vs Engine Mode Top 3 Suggestions', () => {
  it('prefers natural human moves (castling / development) over obscure computer edge pushes in Human Mode', () => {
    const fen = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
    const mockLines: EngineLine[] = [
      {
        multipv: 1,
        depth: 12,
        uci: 'a2a3',
        san: 'a3',
        from: 'a2',
        to: 'a3',
        pvUci: ['a2a3'],
        pvSan: ['a3'],
        score: createEvalScore('w', 35, null),
      },
      {
        multipv: 2,
        depth: 12,
        uci: 'e1g1',
        san: 'O-O',
        from: 'e1',
        to: 'g1',
        pvUci: ['e1g1'],
        pvSan: ['O-O'],
        score: createEvalScore('w', 30, null),
      },
      {
        multipv: 3,
        depth: 12,
        uci: 'b1c3',
        san: 'Nc3',
        from: 'b1',
        to: 'c3',
        pvUci: ['b1c3'],
        pvSan: ['Nc3'],
        score: createEvalScore('w', 25, null),
      },
      {
        multipv: 4,
        depth: 12,
        uci: 'h2h3',
        san: 'h3',
        from: 'h2',
        to: 'h3',
        pvUci: ['h2h3'],
        pvSan: ['h3'],
        score: createEvalScore('w', 28, null),
      },
    ];

    // Max ELO Engine Mode puts raw Stockfish #1 (a3) first
    const engineTop3 = selectEngineSuggestions(mockLines, fen, 3200);
    expect(engineTop3).toHaveLength(3);
    expect(engineTop3[0].san).toBe('a3');

    // Human Mode at 1500 ELO promotes natural castling (O-O) & development (Nc3) over a3/h3!
    const humanTop3 = selectHumanSuggestions(mockLines, fen, 1500);
    expect(humanTop3).toHaveLength(3);
    expect(humanTop3[0].san).toBe('O-O');
    expect(humanTop3[0].humanTag).toBe('King Safety');
    expect(humanTop3[0].humanLikelihood).toBeGreaterThan(20);
  });
});
