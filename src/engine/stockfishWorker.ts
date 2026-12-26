import { Chess } from 'chess.js';
import type { EngineLine, PieceColor } from '../types/chess';
import { createEvalScore, pvUciToSan } from './evaluation';

export interface SearchRequest {
  fen: string;
  depth: number;
  multiPv: number;
  useLimitStrength?: boolean;
  uciElo?: number;
  showWdl?: boolean;
  onUpdate?: (lines: EngineLine[], depth: number) => void;
}

export interface SearchResult {
  fen: string;
  lines: EngineLine[];
  bestMoveUci: string | null;
  depth: number;
}

/**
 * Clean UCI Web Worker controller for Stockfish 19 WASM (`stockfish-19-lite-single.js`).
 * Guarantees race-free cancellation: starting a new search cancels the old search,
 * syncs via `isready` / `readyok`, and ignores any stray lines from previous searches.
 */
export class StockfishWorkerClient {
  private worker: Worker | null = null;
  private readyPromise: Promise<void>;
  private resolveReady!: () => void;
  private isUciReady = false;

  private activeSearchId = 0;
  private currentJob: {
    id: number;
    fen: string;
    turn: PieceColor;
    linesMap: Map<number, EngineLine>;
    maxDepth: number;
    onUpdate?: (lines: EngineLine[], depth: number) => void;
    resolve: (result: SearchResult) => void;
    reject: (err: Error) => void;
  } | null = null;

  private pendingStart: (() => void) | null = null;
  private waitingForReadyOk = false;

  constructor() {
    this.readyPromise = new Promise<void>((resolve) => {
      this.resolveReady = resolve;
    });

    this.worker = new Worker(`${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`);
    this.worker.onmessage = (ev: MessageEvent) => {
      const line = typeof ev.data === 'string' ? ev.data : String(ev.data ?? '');
      this.handleLine(line.trim());
    };
    this.worker.onerror = (err) => {
      console.error('[Stockfish Worker Error]', err);
    };

    this.send('uci');
  }

  private send(cmd: string) {
    this.worker?.postMessage(cmd);
  }

  public async waitUntilReady(): Promise<void> {
    return this.readyPromise;
  }

  public stopCurrent(): void {
    this.activeSearchId++;
    if (this.currentJob) {
      const old = this.currentJob;
      this.currentJob = null;
      old.resolve({
        fen: old.fen,
        lines: this.sortedLines(old.linesMap),
        bestMoveUci: null,
        depth: old.maxDepth,
      });
    }
    this.send('stop');
  }

  public async search(req: SearchRequest): Promise<SearchResult> {
    await this.readyPromise;

    // Immediately check terminal positions (checkmate / stalemate) without asking Stockfish
    const chess = new Chess(req.fen);
    const legalMoves = chess.moves();
    if (legalMoves.length === 0) {
      return { fen: req.fen, lines: [], bestMoveUci: null, depth: 0 };
    }

    // Cancel any ongoing search
    this.activeSearchId++;
    const searchId = this.activeSearchId;

    if (this.currentJob) {
      const old = this.currentJob;
      this.currentJob = null;
      old.resolve({
        fen: old.fen,
        lines: this.sortedLines(old.linesMap),
        bestMoveUci: null,
        depth: old.maxDepth,
      });
    }

    const turn = chess.turn() as PieceColor;
    const effectiveMultiPv = Math.min(Math.max(1, req.multiPv), legalMoves.length);

    return new Promise<SearchResult>((resolve, reject) => {
      const startJob = () => {
        if (searchId !== this.activeSearchId) {
          resolve({ fen: req.fen, lines: [], bestMoveUci: null, depth: 0 });
          return;
        }

        this.currentJob = {
          id: searchId,
          fen: req.fen,
          turn,
          linesMap: new Map(),
          maxDepth: 0,
          onUpdate: req.onUpdate,
          resolve,
          reject,
        };

        this.send(`setoption name MultiPV value ${effectiveMultiPv}`);
        this.send(`setoption name UCI_ShowWDL value ${req.showWdl ? 'true' : 'false'}`);

        if (req.useLimitStrength) {
          const clampedElo = Math.max(1320, Math.min(3190, Math.round(req.uciElo ?? 1500)));
          this.send('setoption name UCI_LimitStrength value true');
          this.send(`setoption name UCI_Elo value ${clampedElo}`);
        } else {
          this.send('setoption name UCI_LimitStrength value false');
        }

        this.send(`position fen ${req.fen}`);
        this.send(`go depth ${req.depth}`);
      };

      // Sync with engine via stop + isready so previous search output is completely drained
      this.pendingStart = startJob;
      this.waitingForReadyOk = true;
      this.send('stop');
      this.send('isready');
    });
  }

  private handleLine(line: string) {
    if (!line) return;

    if (line === 'uciok' && !this.isUciReady) {
      this.send('setoption name Hash value 32');
      this.send('isready');
      return;
    }

    if (line === 'readyok') {
      if (!this.isUciReady) {
        this.isUciReady = true;
        this.resolveReady();
        return;
      }
      if (this.waitingForReadyOk) {
        this.waitingForReadyOk = false;
        const next = this.pendingStart;
        this.pendingStart = null;
        if (next) next();
      }
      return;
    }

    const job = this.currentJob;
    if (!job || this.waitingForReadyOk) return;

    if (line.startsWith('info ') && line.includes(' pv ') && line.includes(' score ')) {
      const parsed = this.parseInfoLine(line, job.fen, job.turn);
      if (!parsed) return;

      // Ignore upperbound/lowerbound partial Aspiration Window spikes unless we have no entry yet
      const isBound = line.includes(' upperbound') || line.includes(' lowerbound');
      const existing = job.linesMap.get(parsed.multipv);
      if (isBound && existing && existing.depth >= parsed.depth) return;

      job.linesMap.set(parsed.multipv, parsed);
      if (parsed.depth > job.maxDepth) {
        job.maxDepth = parsed.depth;
      }

      if (job.onUpdate) {
        job.onUpdate(this.sortedLines(job.linesMap), job.maxDepth);
      }
      return;
    }

    if (line.startsWith('bestmove ')) {
      const parts = line.split(/\s+/);
      const bestMoveUci = parts[1] && parts[1] !== '(none)' ? parts[1] : null;
      const finishedJob = this.currentJob;
      this.currentJob = null;
      if (finishedJob) {
        finishedJob.resolve({
          fen: finishedJob.fen,
          lines: this.sortedLines(finishedJob.linesMap),
          bestMoveUci,
          depth: finishedJob.maxDepth,
        });
      }
    }
  }

  private parseInfoLine(line: string, fen: string, turn: PieceColor): EngineLine | null {
    const depthMatch = line.match(/\bdepth\s+(\d+)/);
    if (!depthMatch) return null;
    const depth = parseInt(depthMatch[1], 10);

    const mpvMatch = line.match(/\bmultipv\s+(\d+)/);
    const multipv = mpvMatch ? parseInt(mpvMatch[1], 10) : 1;

    let rawCp: number | null = null;
    let rawMate: number | null = null;
    const scoreCpMatch = line.match(/\bscore\s+cp\s+(-?\d+)/);
    const scoreMateMatch = line.match(/\bscore\s+mate\s+(-?\d+)/);
    if (scoreMateMatch) {
      rawMate = parseInt(scoreMateMatch[1], 10);
    } else if (scoreCpMatch) {
      rawCp = parseInt(scoreCpMatch[1], 10);
    } else {
      return null;
    }

    let rawWdl: { win: number; draw: number; loss: number } | undefined;
    const wdlMatch = line.match(/\bwdl\s+(\d+)\s+(\d+)\s+(\d+)/);
    if (wdlMatch) {
      rawWdl = {
        win: parseInt(wdlMatch[1], 10),
        draw: parseInt(wdlMatch[2], 10),
        loss: parseInt(wdlMatch[3], 10),
      };
    }

    const pvIdx = line.indexOf(' pv ');
    if (pvIdx === -1) return null;
    const pvUci = line
      .slice(pvIdx + 4)
      .trim()
      .split(/\s+/)
      .filter((t) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(t));

    if (pvUci.length === 0) return null;

    const firstUci = pvUci[0];
    const pvSan = pvUciToSan(fen, pvUci, 6);
    if (pvSan.length === 0) return null;

    return {
      multipv,
      depth,
      uci: firstUci,
      san: pvSan[0],
      from: firstUci.slice(0, 2),
      to: firstUci.slice(2, 4),
      promotion: firstUci.length > 4 ? firstUci[4] : undefined,
      pvUci,
      pvSan,
      score: createEvalScore(turn, rawCp, rawMate, rawWdl),
    };
  }

  private sortedLines(map: Map<number, EngineLine>): EngineLine[] {
    return Array.from(map.values()).sort((a, b) => a.multipv - b.multipv);
  }

  public terminate(): void {
    this.activeSearchId++;
    this.currentJob = null;
    this.pendingStart = null;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}
