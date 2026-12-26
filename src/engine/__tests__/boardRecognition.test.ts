import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { Chess } from 'chess.js';
import {
  ALL_PIECE_CODES,
  TILE,
  buildTemplates,
  detectBoard,
  gridToFen,
  recognizeBoard,
  type Grid,
  type PieceCode,
  type RGBAImage,
} from '../boardRecognition';

const svgPath = (code: string) => resolve(__dirname, '../../../public/pieces/cburnett', `${code}.svg`);

function render(code: PieceCode, size: number): RGBAImage {
  const r = new Resvg(readFileSync(svgPath(code)), { fitTo: { mode: 'width', value: size } }).render();
  return { data: r.pixels, width: r.width, height: r.height };
}

const templates = buildTemplates(
  Object.fromEntries(ALL_PIECE_CODES.map((c) => [c, render(c, TILE)])) as Record<PieceCode, RGBAImage>
);

function fenToGrid(fen: string): Grid {
  const grid: Grid = [];
  for (const ch of fen.split(' ')[0]) {
    if (ch === '/') continue;
    if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) grid.push(null);
    else grid.push(`${ch === ch.toUpperCase() ? 'w' : 'b'}${ch.toUpperCase()}` as PieceCode);
  }
  return grid;
}

type RGB = [number, number, number];

/** Paint a synthetic screenshot: background, board at (ox,oy) with square size `sq`. */
function paintBoard(
  grid: Grid,
  opts: { W: number; H: number; ox: number; oy: number; sq: number; light: RGB; dark: RGB; bg: RGB; highlight?: number[] }
): RGBAImage {
  const { W, H, ox, oy, sq, light, dark, bg } = opts;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    data[i * 4] = bg[0];
    data[i * 4 + 1] = bg[1];
    data[i * 4 + 2] = bg[2];
    data[i * 4 + 3] = 255;
  }
  const pieceImgs = new Map<PieceCode, RGBAImage>();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      let col = (r + c) % 2 === 0 ? light : dark;
      if (opts.highlight?.includes(r * 8 + c)) {
        col = [Math.round(col[0] * 0.5 + 155 * 0.5), Math.round(col[1] * 0.5 + 170 * 0.5), Math.round(col[2] * 0.5 + 0.5 * 30)];
      }
      for (let y = 0; y < sq; y++) {
        for (let x = 0; x < sq; x++) {
          const o = ((oy + r * sq + y) * W + ox + c * sq + x) * 4;
          data[o] = col[0];
          data[o + 1] = col[1];
          data[o + 2] = col[2];
        }
      }
      const piece = grid[r * 8 + c];
      if (piece) {
        if (!pieceImgs.has(piece)) pieceImgs.set(piece, render(piece, sq));
        const img = pieceImgs.get(piece) as RGBAImage;
        for (let y = 0; y < img.height; y++) {
          for (let x = 0; x < img.width; x++) {
            const a = img.data[(y * img.width + x) * 4 + 3] / 255;
            const o = ((oy + r * sq + y) * W + ox + c * sq + x) * 4;
            for (let k = 0; k < 3; k++) {
              data[o + k] = img.data[(y * img.width + x) * 4 + k] * a + data[o + k] * (1 - a);
            }
          }
        }
      }
    }
  }
  return { data, width: W, height: H };
}

const THEMES: Record<string, { light: RGB; dark: RGB }> = {
  green: { light: [238, 238, 210], dark: [118, 150, 86] },
  brown: { light: [240, 217, 181], dark: [181, 136, 99] },
  blue: { light: [222, 227, 230], dark: [140, 162, 173] },
};

const POSITIONS = [
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  'r1bqk2r/pp2bppp/2n1pn2/2pp4/3P1B2/2PBPN2/PP3PPP/RN1QK2R w KQkq - 0 1',
  '8/5pk1/6p1/8/3Q4/2K5/8/7r b - - 0 1',
  '2r3k1/1p3ppp/p1n1p3/q2pP3/3P4/P1N1Q3/1P3PPP/R5K1 w - - 0 1',
];

describe('board recognition', () => {
  for (const [name, theme] of Object.entries(THEMES)) {
    POSITIONS.forEach((fen, idx) => {
      it(`reads position ${idx} on ${name} theme (detect + recognize)`, () => {
        const expected = fenToGrid(fen);
        const img = paintBoard(expected, {
          W: 900, H: 700, ox: 130, oy: 40, sq: 72,
          light: theme.light, dark: theme.dark, bg: [38, 36, 33],
          highlight: [20, 28],
        });
        const rect = detectBoard(img);
        expect(rect).not.toBeNull();
        expect(Math.abs((rect?.x ?? 0) - 130)).toBeLessThanOrEqual(4);
        expect(Math.abs((rect?.y ?? 0) - 40)).toBeLessThanOrEqual(4);
        expect(Math.abs((rect?.w ?? 0) - 576)).toBeLessThanOrEqual(8);

        const grid = recognizeBoard(img, rect!, templates);
        const wrong = grid
          .map((p, i) => (p === expected[i] ? null : `sq${i}: got ${p} want ${expected[i]}`))
          .filter(Boolean);
        expect(wrong).toEqual([]);
      });
    });
  }

  it('builds a valid FEN for either orientation and side to move', () => {
    const fen = POSITIONS[1];
    const grid = fenToGrid(fen);
    const white = gridToFen(grid, true, 'w');
    expect(white).toBe('r1bqk2r/pp2bppp/2n1pn2/2pp4/3P1B2/2PBPN2/PP3PPP/RN1QK2R w KQkq - - 0 1'.replace('- - 0 1', '- 0 1').replace('KQkq - 0 1', 'KQkq - 0 1'));
    expect(() => new Chess(white)).not.toThrow();

    // Same position seen from Black's side = grid rotated 180 degrees
    const rotated = [...grid].reverse();
    expect(gridToFen(rotated, false, 'b').split(' ')[0]).toBe(fen.split(' ')[0]);
    expect(gridToFen(rotated, false, 'b').split(' ')[1]).toBe('b');
  });
});
