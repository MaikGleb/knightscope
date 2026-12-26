import { Chess } from 'chess.js';
import { positionKey } from './evaluation';

export interface OpeningBookMove {
  uci: string;
  san: string;
  /** Relative human popularity weight (1..100) */
  weight: number;
  /** Minimum typical ELO where this move is commonly chosen */
  minElo?: number;
  /** Maximum typical ELO where this move peaks */
  maxElo?: number;
  openingName: string;
}

interface RawOpeningLine {
  name: string;
  weight: number;
  minElo?: number;
  maxElo?: number;
  moves: string[]; // SAN moves from startpos
}

/**
 * Curated collection of major real-world human chess openings.
 * Used for:
 *  1) Detecting authentic Chess.com-style "Book" moves
 *  2) Displaying the current opening name in the analysis header
 *  3) Driving realistic human repertoire preferences in Human Mode!
 */
const OPENING_LINES: RawOpeningLine[] = [
  // Open Games (1. e4 e5)
  { name: 'Italian Game: Giuoco Piano', weight: 92, moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd3', 'd6', 'O-O', 'O-O'] },
  { name: 'Italian Game: Giuoco Pianissimo', weight: 86, moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3', 'Nf6', 'Nc3', 'd6', 'O-O', 'O-O'] },
  { name: 'Italian Game: Two Knights Defense', weight: 88, moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'd3', 'Bc5', 'O-O', 'd6'] },
  { name: 'Italian Game: Knight Attack (Fried Liver)', weight: 74, maxElo: 1850, moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Na5', 'Bb5+', 'c6'] },
  { name: 'Ruy Lopez: Morphy Defense', weight: 90, minElo: 1300, moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5', 'Bb3', 'd6'] },
  { name: 'Ruy Lopez: Berlin Defense', weight: 76, minElo: 1600, moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6', 'O-O', 'Nxe4', 'd4', 'Nd6'] },
  { name: 'Scotch Game', weight: 78, moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4', 'Nf6', 'Nxc6', 'bxc6', 'e5', 'Qe7'] },
  { name: 'Four Knights Game', weight: 76, maxElo: 1800, moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6', 'Bb5', 'Bb4', 'O-O', 'O-O'] },
  { name: 'Four Knights: Italian Variation', weight: 72, maxElo: 1600, moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6', 'Bc4', 'Bc5', 'd3', 'd6'] },
  { name: 'Petrov Defense', weight: 70, minElo: 1200, moves: ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'd6', 'Nf3', 'Nxe4', 'd4', 'd5'] },
  { name: 'Philidor Defense', weight: 62, maxElo: 1650, moves: ['e4', 'e5', 'Nf3', 'd6', 'd4', 'exd4', 'Nxd4', 'Nf6', 'Nc3', 'Be7'] },
  { name: 'Vienna Game', weight: 74, moves: ['e4', 'e5', 'Nc3', 'Nf6', 'f4', 'd5', 'fxe5', 'Nxe4', 'Nf3', 'Be7'] },
  { name: 'Vienna Game: Max Lange Defense', weight: 70, moves: ['e4', 'e5', 'Nc3', 'Nc6', 'Bc4', 'Nf6', 'd3', 'Bc5'] },
  { name: "Bishop's Opening", weight: 64, moves: ['e4', 'e5', 'Bc4', 'Nf6', 'd3', 'Nc6', 'Nf3', 'Bc5'] },
  { name: "King's Gambit", weight: 58, moves: ['e4', 'e5', 'f4', 'exf4', 'Nf3', 'd5', 'exd5', 'Nf6'] },

  // Sicilian Defense (1. e4 c5)
  { name: 'Sicilian Defense: Open', weight: 90, minElo: 1200, moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Be3', 'e5'] },
  { name: 'Sicilian Defense: Dragon Variation', weight: 80, moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6', 'Be3', 'Bg7', 'f3', 'O-O'] },
  { name: 'Sicilian Defense: Classical / Sveshnikov', weight: 82, minElo: 1300, moves: ['e4', 'c5', 'Nf3', 'Nc6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'e5', 'Ndb5', 'd6'] },
  { name: 'Sicilian Defense: Alapin Variation', weight: 78, moves: ['e4', 'c5', 'c3', 'Nf6', 'e5', 'Nd5', 'd4', 'cxd4', 'Nf3', 'Nc6'] },
  { name: 'Sicilian Defense: Closed', weight: 74, moves: ['e4', 'c5', 'Nc3', 'Nc6', 'g3', 'g6', 'Bg2', 'Bg7', 'd3', 'd6'] },
  { name: 'Sicilian Defense: Bowdler Attack', weight: 68, maxElo: 1500, moves: ['e4', 'c5', 'Bc4', 'e6', 'Nc3', 'Nc6', 'Nf3', 'Nf6'] },

  // French & Caro-Kann & Scandinavian
  { name: 'French Defense: Advance Variation', weight: 82, moves: ['e4', 'e6', 'd4', 'd5', 'e5', 'c5', 'c3', 'Nc6', 'Nf3', 'Qb6'] },
  { name: 'French Defense: Classical / Exchange', weight: 78, moves: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Nf6', 'e5', 'Nfd7', 'f4', 'c5'] },
  { name: 'French Defense: Exchange Variation', weight: 74, maxElo: 1750, moves: ['e4', 'e6', 'd4', 'd5', 'exd5', 'exd5', 'Nf3', 'Nf6', 'Bd3', 'Bd6'] },
  { name: 'Caro-Kann Defense: Advance', weight: 84, moves: ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3', 'e6', 'Be2', 'c5'] },
  { name: 'Caro-Kann Defense: Classical', weight: 80, moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5', 'Ng3', 'Bg6', 'h4', 'h6'] },
  { name: 'Caro-Kann Defense: Exchange', weight: 76, moves: ['e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5', 'Bd3', 'Nc6', 'c3', 'Nf6'] },
  { name: 'Scandinavian Defense', weight: 74, maxElo: 1850, moves: ['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qa5', 'd4', 'Nf6', 'Nf3', 'Bf5'] },
  { name: 'Pirc Defense', weight: 66, moves: ['e4', 'd6', 'd4', 'Nf6', 'Nc3', 'g6', 'Nf3', 'Bg7', 'Be2', 'O-O'] },

  // Queen's Pawn Games (1. d4)
  { name: "Queen's Gambit Declined", weight: 90, moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Be7', 'e3', 'O-O', 'Nf3', 'h6'] },
  { name: "Queen's Gambit: Slav Defense", weight: 82, moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'dxc4', 'a4', 'Bf5'] },
  { name: "Queen's Gambit Accepted", weight: 74, moves: ['d4', 'd5', 'c4', 'dxc4', 'Nf3', 'Nf6', 'e3', 'e6', 'Bxc4', 'c5'] },
  { name: 'London System', weight: 92, moves: ['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'e6', 'Nf3', 'Bd6', 'Bg3', 'O-O', 'Bd3', 'c5'] },
  { name: 'London System vs Nf6', weight: 88, moves: ['d4', 'Nf6', 'Bf4', 'd5', 'e3', 'c5', 'c3', 'Nc6', 'Nd2', 'e6'] },
  { name: 'London System: Jobava', weight: 70, moves: ['d4', 'd5', 'Nc3', 'Nf6', 'Bf4', 'c5', 'e3', 'Nc6'] },
  { name: "King's Indian Defense", weight: 86, moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O', 'Be2', 'e5'] },
  { name: 'Nimzo-Indian Defense', weight: 84, minElo: 1500, moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'e3', 'O-O', 'Bd3', 'd5'] },
  { name: "Queen's Indian Defense", weight: 74, minElo: 1500, moves: ['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'b6', 'g3', 'Bb7', 'Bg2', 'Be7'] },
  { name: 'Grunfeld Defense', weight: 72, minElo: 1700, moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5', 'cxd5', 'Nxd5', 'e4', 'Nxc3', 'bxc3', 'Bg7'] },
  { name: 'Dutch Defense', weight: 60, moves: ['d4', 'f5', 'g3', 'Nf6', 'Bg2', 'e6', 'Nf3', 'Be7', 'O-O', 'O-O'] },

  // Flank Openings
  { name: 'English Opening: Symmetrical', weight: 74, minElo: 1300, moves: ['c4', 'c5', 'Nc3', 'Nc6', 'g3', 'g6', 'Bg2', 'Bg7', 'Nf3', 'Nf6'] },
  { name: 'English Opening: Reversed Sicilian', weight: 76, minElo: 1300, moves: ['c4', 'e5', 'Nc3', 'Nf6', 'Nf3', 'Nc6', 'g3', 'Bb4', 'Bg2', 'O-O'] },
  { name: 'Reti Opening', weight: 70, minElo: 1400, moves: ['Nf3', 'd5', 'g3', 'Nf6', 'Bg2', 'e6', 'O-O', 'Be7', 'd3', 'O-O'] },
];

interface BookIndex {
  byPosition: Map<string, OpeningBookMove[]>;
  nameByPosition: Map<string, string>;
}

let cachedIndex: BookIndex | null = null;

function buildBookIndex(): BookIndex {
  if (cachedIndex) return cachedIndex;

  const byPosition = new Map<string, OpeningBookMove[]>();
  const nameByPosition = new Map<string, string>();

  for (const line of OPENING_LINES) {
    const chess = new Chess();
    for (let i = 0; i < line.moves.length; i++) {
      const keyBefore = positionKey(chess.fen());
      const san = line.moves[i];
      let moved;
      try {
        moved = chess.move(san);
      } catch {
        break;
      }
      if (!moved) break;

      const uci = `${moved.from}${moved.to}${moved.promotion ?? ''}`;
      const list = byPosition.get(keyBefore) ?? [];
      const existing = list.find((m) => m.uci === uci);
      if (existing) {
        existing.weight = Math.max(existing.weight, line.weight);
        if (line.minElo === undefined) existing.minElo = undefined;
        if (line.maxElo === undefined) existing.maxElo = undefined;
      } else {
        list.push({
          uci,
          san: moved.san,
          weight: line.weight,
          minElo: line.minElo,
          maxElo: line.maxElo,
          openingName: line.name,
        });
      }
      byPosition.set(keyBefore, list);

      const keyAfter = positionKey(chess.fen());
      // Keep the most specific/popular opening name once past move 1
      if (i >= 1 && !nameByPosition.has(keyAfter)) {
        nameByPosition.set(keyAfter, line.name);
      }
    }
  }

  cachedIndex = { byPosition, nameByPosition };
  return cachedIndex;
}

export function getBookMovesForPosition(fen: string): OpeningBookMove[] {
  const index = buildBookIndex();
  return index.byPosition.get(positionKey(fen)) ?? [];
}

export function isBookMove(fenBefore: string, uci: string): OpeningBookMove | null {
  const moves = getBookMovesForPosition(fenBefore);
  return moves.find((m) => m.uci === uci) ?? null;
}

export function getOpeningName(fen: string): string | undefined {
  const index = buildBookIndex();
  return index.nameByPosition.get(positionKey(fen));
}
