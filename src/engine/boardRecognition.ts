/**
 * Screenshot -> chess position recognition. Pure TypeScript (no DOM, no ML):
 * works on raw RGBA pixel buffers so it can run in the browser and in unit tests.
 *
 * 1. detectBoard():   finds the 8x8 board in a screenshot (two-colour checker search).
 * 2. recognizeBoard(): cuts the board into 64 tiles, builds a silhouette of whatever
 *    stands on each tile (relative to that tile's own background colour, so square
 *    highlights don't matter), decides white/black from the fill brightness and the
 *    piece type by matching the silhouette against the bundled piece shapes.
 * 3. gridToFen():     turns the (user-corrected) grid into a FEN.
 */

export const TILE = 32;
const NORM = 24;

export interface RGBAImage {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type PieceCode = 'wP' | 'wN' | 'wB' | 'wR' | 'wQ' | 'wK' | 'bP' | 'bN' | 'bB' | 'bR' | 'bQ' | 'bK';
/** 64 squares, row-major exactly as they appear in the image (row 0 = top). */
export type Grid = (PieceCode | null)[];

export const ALL_PIECE_CODES: PieceCode[] = [
  'wK', 'wQ', 'wR', 'wB', 'wN', 'wP',
  'bK', 'bQ', 'bR', 'bB', 'bN', 'bP',
];

export interface Templates {
  raw: Record<PieceType, Uint8Array[]>;
  norm: Record<PieceType, Uint8Array[]>;
}

const PIECE_TYPES: PieceType[] = ['p', 'n', 'b', 'r', 'q', 'k'];

/* ------------------------------------------------------------------ */
/* Templates                                                           */
/* ------------------------------------------------------------------ */

function normalizeMask(mask: Uint8Array, size: number, out = NORM): Uint8Array {
  let minX = size, minY = size, maxX = -1, maxY = -1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (mask[y * size + x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const res = new Uint8Array(out * out);
  if (maxX < 0) return res;
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  for (let y = 0; y < out; y++) {
    for (let x = 0; x < out; x++) {
      const sx = minX + Math.min(bw - 1, Math.floor(((x + 0.5) / out) * bw));
      const sy = minY + Math.min(bh - 1, Math.floor(((y + 0.5) / out) * bh));
      res[y * out + x] = mask[sy * size + sx];
    }
  }
  return res;
}

/** images: each piece rendered on a transparent TILE x TILE canvas. */
export function buildTemplates(images: Record<PieceCode, RGBAImage>): Templates {
  const raw = {} as Record<PieceType, Uint8Array[]>;
  const norm = {} as Record<PieceType, Uint8Array[]>;
  for (const t of PIECE_TYPES) {
    raw[t] = [];
    norm[t] = [];
    for (const c of ['w', 'b'] as const) {
      const img = images[`${c}${t.toUpperCase()}` as PieceCode];
      const mask = new Uint8Array(TILE * TILE);
      for (let i = 0; i < TILE * TILE; i++) mask[i] = img.data[i * 4 + 3] > 100 ? 1 : 0;
      raw[t].push(mask);
      norm[t].push(normalizeMask(mask, TILE));
    }
  }
  return { raw, norm };
}

/* ------------------------------------------------------------------ */
/* Tile extraction + classification                                    */
/* ------------------------------------------------------------------ */

function sampleTile(img: RGBAImage, rect: Rect, row: number, col: number): Uint8Array {
  const out = new Uint8Array(TILE * TILE * 3);
  const cw = rect.w / 8;
  const ch = rect.h / 8;
  const offs = [0.25, 0.75];
  for (let ty = 0; ty < TILE; ty++) {
    for (let tx = 0; tx < TILE; tx++) {
      let r = 0, g = 0, b = 0;
      for (const oy of offs) {
        for (const ox of offs) {
          const sx = Math.min(img.width - 1, Math.max(0, Math.floor(rect.x + (col + (tx + ox) / TILE) * cw)));
          const sy = Math.min(img.height - 1, Math.max(0, Math.floor(rect.y + (row + (ty + oy) / TILE) * ch)));
          const i = (sy * img.width + sx) * 4;
          r += img.data[i];
          g += img.data[i + 1];
          b += img.data[i + 2];
        }
      }
      const o = (ty * TILE + tx) * 3;
      out[o] = r / 4;
      out[o + 1] = g / 4;
      out[o + 2] = b / 4;
    }
  }
  return out;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** Silhouette of whatever is on the tile (holes filled), or null for an empty square. */
function tileSilhouette(tile: Uint8Array): Uint8Array | null {
  const bgSamples: number[][] = [[], [], []];
  const corners: [number, number][] = [
    [0, 0], [TILE - 3, 0], [0, TILE - 3], [TILE - 3, TILE - 3],
  ];
  for (const [cx, cy] of corners) {
    for (let y = cy; y < cy + 3; y++) {
      for (let x = cx; x < cx + 3; x++) {
        const o = (y * TILE + x) * 3;
        bgSamples[0].push(tile[o]);
        bgSamples[1].push(tile[o + 1]);
        bgSamples[2].push(tile[o + 2]);
      }
    }
  }
  const bg = bgSamples.map(median);

  const fg = new Uint8Array(TILE * TILE);
  for (let i = 0; i < TILE * TILE; i++) {
    const o = i * 3;
    const d = Math.abs(tile[o] - bg[0]) + Math.abs(tile[o + 1] - bg[1]) + Math.abs(tile[o + 2] - bg[2]);
    fg[i] = d > 60 ? 1 : 0;
  }

  // Close tiny outline gaps, then flood-fill the outside; anything unreached is interior.
  const closed = new Uint8Array(TILE * TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      let v = fg[y * TILE + x];
      if (!v) {
        for (let dy = -1; dy <= 1 && !v; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < TILE && ny < TILE && fg[ny * TILE + nx]) {
              v = 1;
              break;
            }
          }
        }
      }
      closed[y * TILE + x] = v;
    }
  }
  const reached = new Uint8Array(TILE * TILE);
  const stack: number[] = [];
  const push = (x: number, y: number) => {
    const i = y * TILE + x;
    if (!closed[i] && !reached[i]) {
      reached[i] = 1;
      stack.push(i);
    }
  };
  for (let k = 0; k < TILE; k++) {
    push(k, 0);
    push(k, TILE - 1);
    push(0, k);
    push(TILE - 1, k);
  }
  while (stack.length) {
    const i = stack.pop() as number;
    const x = i % TILE, y = (i / TILE) | 0;
    if (x > 0) push(x - 1, y);
    if (x < TILE - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < TILE - 1) push(x, y + 1);
  }

  const sil = new Uint8Array(TILE * TILE);
  let total = 0;
  let center = 0;
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const i = y * TILE + x;
      const v = fg[i] || (!closed[i] && !reached[i]) ? 1 : 0;
      sil[i] = v;
      if (v) {
        total++;
        if (x >= 8 && x < 24 && y >= 6 && y < 28) center++;
      }
    }
  }
  if (total / (TILE * TILE) < 0.1) return null;
  if (center / (16 * 22) < 0.3) return null;
  return sil;
}

function pieceIsWhite(tile: Uint8Array, sil: Uint8Array): boolean {
  const lum = (i: number) => 0.299 * tile[i * 3] + 0.587 * tile[i * 3 + 1] + 0.114 * tile[i * 3 + 2];
  const inner: number[] = [];
  const all: number[] = [];
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const i = y * TILE + x;
      if (!sil[i]) continue;
      all.push(lum(i));
      if (
        x >= 2 && y >= 2 && x < TILE - 2 && y < TILE - 2 &&
        sil[i - 2] && sil[i + 2] && sil[i - 2 * TILE] && sil[i + 2 * TILE]
      ) {
        inner.push(lum(i));
      }
    }
  }
  const vals = (inner.length >= 10 ? inner : all).sort((a, b) => a - b);
  // 70th percentile: white pieces have a large bright fill even when black detail lines cover half of it
  return vals[Math.floor(vals.length * 0.7)] > 140;
}

function iou(a: Uint8Array, b: Uint8Array): number {
  let inter = 0, uni = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] && b[i]) inter++;
    if (a[i] || b[i]) uni++;
  }
  return uni ? inter / uni : 0;
}

function shiftedIou(sil: Uint8Array, tmpl: Uint8Array): number {
  let best = 0;
  const shifted = new Uint8Array(TILE * TILE);
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      shifted.fill(0);
      for (let y = 0; y < TILE; y++) {
        const sy = y + dy;
        if (sy < 0 || sy >= TILE) continue;
        for (let x = 0; x < TILE; x++) {
          const sx = x + dx;
          if (sx < 0 || sx >= TILE) continue;
          shifted[y * TILE + x] = sil[sy * TILE + sx];
        }
      }
      const s = iou(shifted, tmpl);
      if (s > best) best = s;
    }
  }
  return best;
}

function classifyType(sil: Uint8Array, templates: Templates): PieceType {
  const normSil = normalizeMask(sil, TILE);
  let bestType: PieceType = 'p';
  let bestScore = -1;
  for (const t of PIECE_TYPES) {
    for (let k = 0; k < templates.raw[t].length; k++) {
      const score = 0.5 * shiftedIou(sil, templates.raw[t][k]) + 0.5 * iou(normSil, templates.norm[t][k]);
      if (score > bestScore) {
        bestScore = score;
        bestType = t;
      }
    }
  }
  return bestType;
}

export function recognizeBoard(img: RGBAImage, rect: Rect, templates: Templates): Grid {
  const grid: Grid = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const tile = sampleTile(img, rect, row, col);
      const sil = tileSilhouette(tile);
      if (!sil) {
        grid.push(null);
        continue;
      }
      const white = pieceIsWhite(tile, sil);
      const type = classifyType(sil, templates);
      grid.push(`${white ? 'w' : 'b'}${type.toUpperCase()}` as PieceCode);
    }
  }
  return grid;
}

/* ------------------------------------------------------------------ */
/* Board detection                                                     */
/* ------------------------------------------------------------------ */

interface Cluster {
  n: number;
  r: number;
  g: number;
  b: number;
}

const colorDist = (r: number, g: number, b: number, c: Cluster) =>
  Math.abs(r - c.r) + Math.abs(g - c.g) + Math.abs(b - c.b);

function longestRun(counts: Float64Array, thr: number, maxGap = 8): [number, number] | null {
  let best: [number, number] | null = null;
  let start = -1, last = -1;
  const flush = () => {
    if (start >= 0 && (!best || last - start > best[1] - best[0])) best = [start, last];
  };
  for (let i = 0; i < counts.length; i++) {
    if (counts[i] >= thr) {
      if (start < 0) start = i;
      else if (i - last > maxGap + 1) {
        flush();
        start = i;
      }
      last = i;
    }
  }
  flush();
  return best;
}

export function detectBoard(img: RGBAImage): Rect | null {
  const scale = Math.min(1, 640 / Math.max(img.width, img.height));
  const W = Math.max(16, Math.round(img.width * scale));
  const H = Math.max(16, Math.round(img.height * scale));
  const px = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const sx = Math.min(img.width - 1, Math.floor(x / scale));
      const sy = Math.min(img.height - 1, Math.floor(y / scale));
      const i = (sy * img.width + sx) * 4;
      const o = (y * W + x) * 3;
      px[o] = img.data[i];
      px[o + 1] = img.data[i + 1];
      px[o + 2] = img.data[i + 2];
    }
  }

  // 5-bit colour histogram, greedily merged into clusters.
  const hist = new Map<number, Cluster>();
  for (let i = 0; i < W * H; i++) {
    const r = px[i * 3], g = px[i * 3 + 1], b = px[i * 3 + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const c = hist.get(key);
    if (c) {
      c.n++;
      c.r += r;
      c.g += g;
      c.b += b;
    } else {
      hist.set(key, { n: 1, r, g, b });
    }
  }
  const buckets = [...hist.values()]
    .map((c) => ({ n: c.n, r: c.r / c.n, g: c.g / c.n, b: c.b / c.n }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 60);
  const clusters: Cluster[] = [];
  for (const bk of buckets) {
    const hit = clusters.find((c) => colorDist(bk.r, bk.g, bk.b, c) < 28);
    if (hit) {
      const tot = hit.n + bk.n;
      hit.r = (hit.r * hit.n + bk.r * bk.n) / tot;
      hit.g = (hit.g * hit.n + bk.g * bk.n) / tot;
      hit.b = (hit.b * hit.n + bk.b * bk.n) / tot;
      hit.n = tot;
    } else {
      clusters.push({ ...bk });
    }
  }
  clusters.sort((a, b) => b.n - a.n);
  const top = clusters.slice(0, 8).filter((c) => c.n > W * H * 0.004);

  let best: { rect: Rect; score: number } | null = null;

  for (let i = 0; i < top.length; i++) {
    for (let j = i + 1; j < top.length; j++) {
      const A = top[i], B = top[j];
      const dist = colorDist(A.r, A.g, A.b, B);
      if (dist < 30 || dist > 420) continue;

      const mask = new Uint8Array(W * H);
      for (let p = 0; p < W * H; p++) {
        const r = px[p * 3], g = px[p * 3 + 1], b = px[p * 3 + 2];
        mask[p] = colorDist(r, g, b, A) < 36 || colorDist(r, g, b, B) < 36 ? 1 : 0;
      }

      const rowCnt = new Float64Array(H);
      for (let y = 0; y < H; y++) {
        let s = 0;
        for (let x = 0; x < W; x++) s += mask[y * W + x];
        rowCnt[y] = s;
      }
      const rr = longestRun(rowCnt, 0.3 * Math.max(...rowCnt));
      if (!rr) continue;
      const colCnt = new Float64Array(W);
      for (let y = rr[0]; y <= rr[1]; y++) for (let x = 0; x < W; x++) colCnt[x] += mask[y * W + x];
      const cr = longestRun(colCnt, 0.3 * Math.max(...colCnt));
      if (!cr) continue;
      const rowCnt2 = new Float64Array(H);
      for (let y = 0; y < H; y++) for (let x = cr[0]; x <= cr[1]; x++) rowCnt2[y] += mask[y * W + x];
      const rr2 = longestRun(rowCnt2, 0.3 * Math.max(...rowCnt2));
      if (!rr2) continue;

      const x0 = cr[0], x1 = cr[1] + 1, y0 = rr2[0], y1 = rr2[1] + 1;
      const w = x1 - x0, h = y1 - y0;
      if (Math.min(w, h) < 64 || Math.min(w, h) / Math.max(w, h) < 0.9) continue;

      // Verify the checker pattern using the (piece-free) corners of each cell.
      let known = 0, matchA = 0, matchB = 0;
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          let votesA = 0, votesB = 0;
          for (const fy of [0.12, 0.88]) {
            for (const fx of [0.12, 0.88]) {
              const sx = Math.min(W - 1, Math.floor(x0 + (c + fx) * (w / 8)));
              const sy = Math.min(H - 1, Math.floor(y0 + (r + fy) * (h / 8)));
              const o = (sy * W + sx) * 3;
              const dA = colorDist(px[o], px[o + 1], px[o + 2], A);
              const dB = colorDist(px[o], px[o + 1], px[o + 2], B);
              if (dA < 36 && dA <= dB) votesA++;
              else if (dB < 36) votesB++;
            }
          }
          if (votesA + votesB === 0) continue;
          known++;
          const isA = votesA >= votesB;
          const parity = (r + c) % 2 === 0;
          if (isA === parity) matchA++;
          else matchB++;
        }
      }
      if (known < 40) continue;
      const checker = Math.max(matchA, matchB) / known;
      if (checker < 0.9) continue;

      const score = checker * w * h;
      if (!best || score > best.score) {
        best = {
          rect: {
            x: Math.round(x0 / scale),
            y: Math.round(y0 / scale),
            w: Math.round(w / scale),
            h: Math.round(h / scale),
          },
          score,
        };
      }
    }
  }
  return best ? best.rect : null;
}

/* ------------------------------------------------------------------ */
/* FEN helpers                                                         */
/* ------------------------------------------------------------------ */

export function gridToFen(grid: Grid, whiteAtBottom: boolean, turn: 'w' | 'b'): string {
  const at = (rank: number, file: number): PieceCode | null =>
    whiteAtBottom ? grid[(7 - rank) * 8 + file] : grid[rank * 8 + (7 - file)];

  const rows: string[] = [];
  for (let rank = 7; rank >= 0; rank--) {
    let row = '';
    let empty = 0;
    for (let file = 0; file < 8; file++) {
      const p = at(rank, file);
      if (!p) {
        empty++;
        continue;
      }
      if (empty) {
        row += empty;
        empty = 0;
      }
      row += p[0] === 'w' ? p[1] : p[1].toLowerCase();
    }
    if (empty) row += empty;
    rows.push(row);
  }

  let castling = '';
  if (at(0, 4) === 'wK') {
    if (at(0, 7) === 'wR') castling += 'K';
    if (at(0, 0) === 'wR') castling += 'Q';
  }
  if (at(7, 4) === 'bK') {
    if (at(7, 7) === 'bR') castling += 'k';
    if (at(7, 0) === 'bR') castling += 'q';
  }
  return `${rows.join('/')} ${turn} ${castling || '-'} - 0 1`;
}

/** Plain-language problems that would make the position unplayable. */
export function validateGrid(grid: Grid): string | null {
  const count = (code: PieceCode) => grid.filter((p) => p === code).length;
  if (count('wK') !== 1) return `White needs exactly one king (found ${count('wK')}).`;
  if (count('bK') !== 1) return `Black needs exactly one king (found ${count('bK')}).`;
  for (let c = 0; c < 8; c++) {
    if (grid[c]?.[1] === 'P' || grid[56 + c]?.[1] === 'P') {
      return 'There is a pawn on the first or last rank.';
    }
  }
  return null;
}
