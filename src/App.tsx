import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Brain, Cpu, FlipVertical2, ImagePlus, RotateCcw, Settings } from 'lucide-react';
import {
  type AnalysisSettings,
  type EvalScore,
  type HistoryNode,
  type PieceColor,
  type PositionTruth,
  type SuggestedMove,
} from './types/chess';
import {
  createEvalScore,
  getMaterialBalance,
} from './engine/evaluation';
import {
  getEngineSearchConfig,
  selectEngineSuggestions,
  selectHumanSuggestions,
} from './engine/humanMode';
import { classifyMove } from './engine/moveClassifier';
import { getOpeningName, isBookMove } from './engine/openingBook';
import { StockfishWorkerClient } from './engine/stockfishWorker';
import { soundEngine } from './engine/soundEffects';
import { EvalBar } from './components/EvalBar';
import { ChessBoard } from './components/ChessBoard';
import { TopMovesPanel } from './components/TopMovesPanel';
import { MoveReviewBanner } from './components/MoveReviewBanner';
import { MoveHistoryPanel } from './components/MoveHistoryPanel';
import { SettingsModal } from './components/SettingsModal';
import { ImportPositionModal } from './components/ImportPositionModal';

const SETTINGS_STORAGE_KEY = 'knightscope_settings_v1';

const DEFAULT_SETTINGS: AnalysisSettings = {
  elo: 1800,
  humanMode: false,
  boardTheme: 'green',
  showArrows: true,
  showMoveBadges: true,
  autoFlip: false,
  soundEnabled: true,
};

const START_FEN = new Chess().fen();

const INITIAL_SCORE: EvalScore = {
  cp: 20,
  mate: null,
  winProbWhite: 51.8,
};

function loadInitialSettings(): AnalysisSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AnalysisSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      elo: Math.max(400, Math.min(3200, Number(parsed.elo ?? DEFAULT_SETTINGS.elo))),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function createRootNode(fen = START_FEN): HistoryNode {
  return {
    ply: 0,
    fen,
  };
}

function getGameOverInfo(chess: Chess): { isOver: boolean; text?: string; terminalScore?: EvalScore } {
  if (chess.isCheckmate()) {
    const winner = chess.turn() === 'w' ? 'Black' : 'White';
    const whiteWon = winner === 'White';
    return {
      isOver: true,
      text: `Checkmate — ${winner} wins!`,
      terminalScore: {
        cp: null,
        mate: whiteWon ? 0 : 0,
        winProbWhite: whiteWon ? 100 : 0,
      },
    };
  }
  if (chess.isStalemate()) {
    return {
      isOver: true,
      text: 'Draw by Stalemate',
      terminalScore: { cp: 0, mate: null, winProbWhite: 50 },
    };
  }
  if (chess.isInsufficientMaterial()) {
    return {
      isOver: true,
      text: 'Draw — Insufficient Material',
      terminalScore: { cp: 0, mate: null, winProbWhite: 50 },
    };
  }
  if (chess.isThreefoldRepetition()) {
    return {
      isOver: true,
      text: 'Draw by Threefold Repetition',
      terminalScore: { cp: 0, mate: null, winProbWhite: 50 },
    };
  }
  if (chess.isDraw()) {
    return {
      isOver: true,
      text: 'Draw (50-Move Rule)',
      terminalScore: { cp: 0, mate: null, winProbWhite: 50 },
    };
  }
  return { isOver: false };
}

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AnalysisSettings>(loadInitialSettings);
  const [history, setHistory] = useState<HistoryNode[]>(() => [createRootNode(START_FEN)]);
  const [currentPly, setCurrentPly] = useState<number>(0);
  const [flipped, setFlipped] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [importOpen, setImportOpen] = useState<boolean>(false);
  const [hoveredRank, setHoveredRank] = useState<number | null>(null);

  // Live analysis UI state
  const [evalScore, setEvalScore] = useState<EvalScore>(INITIAL_SCORE);
  const [isEvalAnalyzing, setIsEvalAnalyzing] = useState<boolean>(true);
  const [suggestions, setSuggestions] = useState<SuggestedMove[]>([]);
  const [suggestionDepth, setSuggestionDepth] = useState<number>(0);
  const [isSugAnalyzing, setIsSugAnalyzing] = useState<boolean>(true);

  // Persistent refs for dual Stockfish 19 workers + truth evaluation cache
  const truthWorkerRef = useRef<StockfishWorkerClient | null>(null);
  const suggestionWorkerRef = useRef<StockfishWorkerClient | null>(null);
  const truthCacheRef = useRef<Map<string, PositionTruth>>(new Map());
  const historyRef = useRef<HistoryNode[]>(history);
  historyRef.current = history;

  // Save settings cleanly
  const updateSettings = useCallback((patch: Partial<AnalysisSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

  // Initialize dual Stockfish 19 WASM Web Workers once
  useEffect(() => {
    const truthWorker = new StockfishWorkerClient();
    const sugWorker = new StockfishWorkerClient();
    truthWorkerRef.current = truthWorker;
    suggestionWorkerRef.current = sugWorker;

    return () => {
      truthWorker.terminate();
      sugWorker.terminate();
      truthWorkerRef.current = null;
      suggestionWorkerRef.current = null;
    };
  }, []);

  const currentNode = history[currentPly] ?? history[0];
  const currentChess = useMemo(() => new Chess(currentNode.fen), [currentNode.fen]);
  const turn = currentChess.turn() as PieceColor;
  const gameOver = useMemo(() => getGameOverInfo(currentChess), [currentChess]);
  const material = useMemo(() => getMaterialBalance(currentNode.fen), [currentNode.fen]);

  // Most recent recognized opening name up to currentPly
  const activeOpeningName = useMemo(() => {
    for (let i = currentPly; i >= 1; i--) {
      if (history[i]?.openingName) return history[i].openingName;
    }
    return undefined;
  }, [history, currentPly]);

  // Helper to stamp a rating onto a specific history ply if FEN still matches
  const applyNodeRating = useCallback(
    (ply: number, expectedFen: string, rating: HistoryNode['rating'], truth?: PositionTruth) => {
      setHistory((prev) => {
        const target = prev[ply];
        if (!target || target.fen !== expectedFen) return prev;
        const copy = [...prev];
        copy[ply] = {
          ...target,
          rating: rating ?? target.rating,
          truth: truth ?? target.truth,
        };
        return copy;
      });
    },
    []
  );

  // =========================================================================
  // WORKER A: Objective Full-Strength Stockfish 19 (Left Win Prob + Move Rating)
  // =========================================================================
  useEffect(() => {
    let cancelled = false;
    const worker = truthWorkerRef.current;
    const node = historyRef.current[currentPly];
    if (!worker || !node) return;

    const chess = new Chess(node.fen);
    const overInfo = getGameOverInfo(chess);

    // Handle terminal positions (Checkmate / Stalemate / Draw) immediately
    if (overInfo.isOver && overInfo.terminalScore) {
      setEvalScore(overInfo.terminalScore);
      setIsEvalAnalyzing(false);

      const prevNode = currentPly > 0 ? historyRef.current[currentPly - 1] : null;
      if (prevNode && node.uci && node.san && node.color && !node.rating) {
        const prevTruth: PositionTruth = truthCacheRef.current.get(prevNode.fen) ?? {
          fen: prevNode.fen,
          depth: 12,
          score: createEvalScore(node.color, 0, null),
          bestMoveUci: node.uci,
          bestMoveSan: node.san,
          secondBestScore: null,
          legalMoveCount: new Chess(prevNode.fen).moves().length,
        };
        const rating = classifyMove({
          fenBefore: prevNode.fen,
          fenAfter: node.fen,
          playedUci: node.uci,
          playedSan: node.san,
          moverColor: node.color,
          ply: node.ply,
          truthBefore: prevTruth,
          scoreAfter: overInfo.terminalScore,
          preliminary: false,
        });
        applyNodeRating(node.ply, node.fen, rating);
      }
      return;
    }

    const runTruthPipeline = async () => {
      setIsEvalAnalyzing(true);

      // Step 1: If this node resulted from a move, ensure we have an accurate Truth eval for prevNode!
      const prevNode = currentPly > 0 ? historyRef.current[currentPly - 1] : null;
      let prevTruth: PositionTruth | null = prevNode
        ? truthCacheRef.current.get(prevNode.fen) ?? prevNode.truth ?? null
        : null;

      // Instant fast-path for Book or Forced moves so badge pops in immediately
      if (prevNode && node.uci && node.san && node.color && !node.rating) {
        const prevChess = new Chess(prevNode.fen);
        const legalCount = prevChess.moves().length;
        const bookHit = node.ply <= 20 ? isBookMove(prevNode.fen, node.uci) : null;
        if (legalCount === 1) {
          applyNodeRating(node.ply, node.fen, {
            classification: 'forced',
            expectedPointsLost: 0,
            winProbBefore: 50,
            winProbAfter: 50,
            reason: `${node.san} is the only legal move.`,
          });
        } else if (bookHit) {
          applyNodeRating(node.ply, node.fen, {
            classification: 'book',
            expectedPointsLost: 0,
            winProbBefore: 50,
            winProbAfter: 50,
            reason: `${bookHit.openingName} — established opening theory.`,
          });
        }
      }

      if (prevNode && (!prevTruth || prevTruth.depth < 10)) {
        const prevRes = await worker.search({
          fen: prevNode.fen,
          depth: 12,
          multiPv: 2,
          showWdl: true,
        });
        if (cancelled) return;
        if (prevRes.lines.length > 0) {
          const computed: PositionTruth = {
            fen: prevNode.fen,
            depth: prevRes.depth,
            score: prevRes.lines[0].score,
            bestMoveUci: prevRes.lines[0].uci,
            bestMoveSan: prevRes.lines[0].san,
            secondBestScore: prevRes.lines[1]?.score ?? null,
            legalMoveCount: new Chess(prevNode.fen).moves().length,
          };
          truthCacheRef.current.set(prevNode.fen, computed);
          prevTruth = computed;
        }
      }

      if (cancelled) return;

      // Step 2: Check cache for current position
      const cachedCurrent = truthCacheRef.current.get(node.fen);
      if (cachedCurrent && cachedCurrent.depth >= 14) {
        setEvalScore(cachedCurrent.score);
        setIsEvalAnalyzing(false);

        if (prevNode && prevTruth && node.uci && node.san && node.color && (!node.rating || node.rating.preliminary)) {
          const finalRating = classifyMove({
            fenBefore: prevNode.fen,
            fenAfter: node.fen,
            playedUci: node.uci,
            playedSan: node.san,
            moverColor: node.color,
            ply: node.ply,
            truthBefore: prevTruth,
            scoreAfter: cachedCurrent.score,
            preliminary: false,
          });
          applyNodeRating(node.ply, node.fen, finalRating, cachedCurrent);
        }
        return;
      }

      // Step 3: Evaluate current position live with full-strength Stockfish 19 (MultiPV 2 + WDL)
      let ratedPrelim = false;
      const legalMoveCount = chess.moves().length;

      const res = await worker.search({
        fen: node.fen,
        depth: 15,
        multiPv: 2,
        showWdl: true,
        onUpdate: (lines, depth) => {
          if (cancelled || lines.length === 0) return;
          const topScore = lines[0].score;
          setEvalScore(topScore);

          // Deliver a crisp preliminary move rating as soon as depth >= 10 (~80ms!)
          if (
            !ratedPrelim &&
            depth >= 10 &&
            prevNode &&
            prevTruth &&
            node.uci &&
            node.san &&
            node.color
          ) {
            ratedPrelim = true;
            const prelimRating = classifyMove({
              fenBefore: prevNode.fen,
              fenAfter: node.fen,
              playedUci: node.uci,
              playedSan: node.san,
              moverColor: node.color,
              ply: node.ply,
              truthBefore: prevTruth,
              scoreAfter: topScore,
              preliminary: true,
            });
            applyNodeRating(node.ply, node.fen, prelimRating);
          }
        },
      });

      if (cancelled) return;
      setIsEvalAnalyzing(false);

      if (res.lines.length > 0) {
        const finalTruth: PositionTruth = {
          fen: node.fen,
          depth: res.depth,
          score: res.lines[0].score,
          bestMoveUci: res.lines[0].uci,
          bestMoveSan: res.lines[0].san,
          secondBestScore: res.lines[1]?.score ?? null,
          legalMoveCount,
        };
        truthCacheRef.current.set(node.fen, finalTruth);
        setEvalScore(finalTruth.score);

        if (prevNode && prevTruth && node.uci && node.san && node.color) {
          const finalRating = classifyMove({
            fenBefore: prevNode.fen,
            fenAfter: node.fen,
            playedUci: node.uci,
            playedSan: node.san,
            moverColor: node.color,
            ply: node.ply,
            truthBefore: prevTruth,
            scoreAfter: finalTruth.score,
            preliminary: false,
          });
          applyNodeRating(node.ply, node.fen, finalRating, finalTruth);
        }
      }
    };

    runTruthPipeline();

    return () => {
      cancelled = true;
    };
  }, [currentNode.fen, currentPly, applyNodeRating]);

  // =========================================================================
  // WORKER B: User-Configured Top 3 Moves Engine (ELO + Human Mode)
  // =========================================================================
  useEffect(() => {
    let cancelled = false;
    const worker = suggestionWorkerRef.current;
    if (!worker) return;

    const chess = new Chess(currentNode.fen);
    if (getGameOverInfo(chess).isOver) {
      worker.stopCurrent();
      setSuggestions([]);
      setSuggestionDepth(0);
      setIsSugAnalyzing(false);
      return;
    }

    const lastCaptureSq = currentNode.captured ? currentNode.to ?? null : null;
    const cfg = getEngineSearchConfig(settings.elo, settings.humanMode);

    const runSuggestions = async () => {
      setIsSugAnalyzing(true);
      setHoveredRank(null);

      const res = await worker.search({
        fen: currentNode.fen,
        depth: cfg.depth,
        multiPv: cfg.multiPv,
        useLimitStrength: cfg.useLimitStrength,
        uciElo: cfg.uciElo,
        showWdl: false,
        onUpdate: (lines, depth) => {
          if (cancelled || lines.length === 0) return;
          setSuggestionDepth(depth);
          const picked = settings.humanMode
            ? selectHumanSuggestions(lines, currentNode.fen, settings.elo, lastCaptureSq)
            : selectEngineSuggestions(lines, currentNode.fen, settings.elo, null);
          setSuggestions(picked);
        },
      });

      if (cancelled) return;
      setIsSugAnalyzing(false);

      if (res.lines.length > 0) {
        setSuggestionDepth(res.depth);
        const finalPicked = settings.humanMode
          ? selectHumanSuggestions(res.lines, currentNode.fen, settings.elo, lastCaptureSq)
          : selectEngineSuggestions(res.lines, currentNode.fen, settings.elo, res.bestMoveUci);
        setSuggestions(finalPicked);
      }
    };

    runSuggestions();

    return () => {
      cancelled = true;
    };
  }, [currentNode.fen, currentNode.captured, currentNode.to, settings.elo, settings.humanMode]);

  // Execute a legal move on the board (works for BOTH White and Black seamlessly!)
  const handleMove = useCallback(
    (from: string, to: string, promotion?: string): boolean => {
      const baseNode = historyRef.current[currentPly];
      if (!baseNode) return false;

      const chess = new Chess(baseNode.fen);
      let moved;
      try {
        moved = chess.move({ from, to, promotion: promotion ?? 'q' });
      } catch {
        return false;
      }
      if (!moved) return false;

      const newFen = chess.fen();
      const newPly = currentPly + 1;
      const uci = `${moved.from}${moved.to}${moved.promotion ?? ''}`;
      const openingName = getOpeningName(newFen);

      const newNode: HistoryNode = {
        ply: newPly,
        fen: newFen,
        uci,
        san: moved.san,
        from: moved.from,
        to: moved.to,
        color: moved.color as PieceColor,
        captured: moved.captured,
        isCheck: chess.inCheck(),
        isCheckmate: chess.isCheckmate(),
        openingName,
      };

      // Play tactile audio cue
      if (settings.soundEnabled) {
        if (chess.isGameOver()) {
          soundEngine.playGameOver();
        } else if (chess.inCheck()) {
          soundEngine.playCheck();
        } else if (moved.san === 'O-O' || moved.san === 'O-O-O') {
          soundEngine.playCastle();
        } else if (moved.captured) {
          soundEngine.playCapture();
        } else {
          soundEngine.playMove();
        }
      }

      // If stepping back and making a new move, branch cleanly from currentPly
      setHistory((prev) => [...prev.slice(0, currentPly + 1), newNode]);
      setCurrentPly(newPly);

      if (settings.autoFlip) {
        setFlipped(chess.turn() === 'b');
      }
      return true;
    },
    [currentPly, settings.soundEnabled, settings.autoFlip]
  );

  const handlePlaySuggestion = useCallback(
    (sug: SuggestedMove) => {
      handleMove(sug.from, sug.to, sug.promotion);
    },
    [handleMove]
  );

  const handleResetBoard = useCallback(() => {
    truthWorkerRef.current?.stopCurrent();
    suggestionWorkerRef.current?.stopCurrent();
    setHistory([createRootNode(START_FEN)]);
    setCurrentPly(0);
    setEvalScore(INITIAL_SCORE);
    setSuggestions([]);
    setHoveredRank(null);
    if (settings.autoFlip) setFlipped(false);
  }, [settings.autoFlip]);

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.slice(0, prev.length - 1);
      setCurrentPly((cur) => Math.min(cur, next.length - 1));
      return next;
    });
  }, []);

  const handleCopyFen = useCallback(() => {
    navigator.clipboard?.writeText(currentNode.fen).catch(() => {});
  }, [currentNode.fen]);

  const handleCopyPgn = useCallback(() => {
    const chess = new Chess(history[0].fen);
    for (let i = 1; i < history.length; i++) {
      const m = history[i];
      if (m.from && m.to) {
        try {
          chess.move({ from: m.from, to: m.to, promotion: m.uci?.slice(4) || undefined });
        } catch {
          break;
        }
      }
    }
    navigator.clipboard?.writeText(chess.pgn()).catch(() => {});
  }, [history]);

  const handleLoadFen = useCallback((fen: string): { ok: boolean; error?: string } => {
    try {
      const parsed = new Chess(fen);
      const validFen = parsed.fen();
      truthWorkerRef.current?.stopCurrent();
      suggestionWorkerRef.current?.stopCurrent();
      setHistory([createRootNode(validFen)]);
      setCurrentPly(0);
      setSuggestions([]);
      setHoveredRank(null);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Invalid FEN string. Check piece placement and turn.' };
    }
  }, []);

  const handleImportPosition = useCallback(
    (fen: string, whiteAtBottom: boolean): { ok: boolean; error?: string } => {
      const res = handleLoadFen(fen);
      if (res.ok) {
        setFlipped(!whiteAtBottom);
        setEvalScore(INITIAL_SCORE);
      }
      return res;
    },
    [handleLoadFen]
  );

  // Keyboard shortcuts for smooth desktop analysis workflow
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'Escape') {
        setSettingsOpen(false);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurrentPly((p) => Math.max(0, p - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCurrentPly((p) => Math.min(historyRef.current.length - 1, p + 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setCurrentPly(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setCurrentPly(historyRef.current.length - 1);
      } else if (e.key === 'f' || e.key === 'F') {
        setFlipped((v) => !v);
      } else if (e.key === 'h' || e.key === 'H') {
        updateSettings({ humanMode: !settings.humanMode });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settings.humanMode, updateSettings]);

  const renderPlayerStrip = (side: PieceColor) => {
    const isWhite = side === 'w';
    const isTurn = !gameOver.isOver && turn === side;
    const capturedPieces = isWhite ? material.capturedByWhite : material.capturedByBlack;
    const capturedColor: PieceColor = isWhite ? 'b' : 'w';
    const adv = isWhite ? material.diff : -material.diff;

    return (
      <div className={`player-strip ${isTurn ? 'is-active-turn' : ''}`}>
        <div className="player-identity">
          <span className={`player-piece-badge ${isWhite ? 'badge-white' : 'badge-black'}`}>
            <img
              src={`${import.meta.env.BASE_URL}pieces/cburnett/${isWhite ? 'wK' : 'bK'}.svg`}
              alt={isWhite ? 'White' : 'Black'}
              draggable={false}
            />
          </span>
          <span className="player-name">{isWhite ? 'White' : 'Black'}</span>
          {isTurn && <span className="active-turn-tag">To move</span>}
        </div>

        <div className="captured-strip" aria-label={`Pieces captured by ${isWhite ? 'White' : 'Black'}`}>
          {capturedPieces.map((type, idx) => (
            <img
              key={`${type}-${idx}`}
              src={`${import.meta.env.BASE_URL}pieces/cburnett/${capturedColor}${type.toUpperCase()}.svg`}
              alt=""
              className="captured-mini-piece"
              draggable={false}
            />
          ))}
          {adv > 0 && <span className="material-adv-badge">+{adv}</span>}
        </div>
      </div>
    );
  };

  const topSide: PieceColor = flipped ? 'w' : 'b';
  const bottomSide: PieceColor = flipped ? 'b' : 'w';

  return (
    <div className="app-shell">
      {/* Compact Studio Header */}
      <header className="top-header">
        <div className="brand-block">
          <img
            src={`${import.meta.env.BASE_URL}pieces/cburnett/wN.svg`}
            alt="KnightScope"
            className="brand-logo"
            draggable={false}
          />
          <div className="brand-text">
            <h1 className="brand-title">KnightScope</h1>
            <span className="brand-subtitle">Chess Analysis Board</span>
          </div>
        </div>

        <div className="header-controls">
          <button
            type="button"
            className={`header-pill-btn human-quick-btn ${settings.humanMode ? 'is-human-active' : ''}`}
            onClick={() => updateSettings({ humanMode: !settings.humanMode })}
            title="Toggle Human Mode (Shortcut: H)"
          >
            {settings.humanMode ? <Brain size={15} /> : <Cpu size={15} />}
            <span>{settings.humanMode ? 'Human Mode: ON' : 'Human Mode: OFF'}</span>
          </button>

          <button
            type="button"
            className="header-pill-btn elo-quick-btn"
            onClick={() => setSettingsOpen(true)}
            title="Change Engine ELO & Settings"
          >
            <span>{settings.elo >= 3200 ? 'ELO Max' : `ELO ${settings.elo}`}</span>
          </button>

          <button
            type="button"
            className="header-icon-btn"
            onClick={() => setFlipped((f) => !f)}
            title="Flip board (Shortcut: F)"
          >
            <FlipVertical2 size={16} />
            <span>Flip</span>
          </button>

          <button
            type="button"
            className="header-icon-btn"
            onClick={() => setImportOpen(true)}
            title="Import a position from a screenshot"
          >
            <ImagePlus size={15} />
            <span>Import</span>
          </button>

          <button
            type="button"
            className="header-icon-btn"
            onClick={handleResetBoard}
            title="Reset to starting position"
          >
            <RotateCcw size={15} />
            <span>New</span>
          </button>

          <button
            type="button"
            className="header-icon-btn settings-trigger-btn"
            onClick={() => setSettingsOpen(true)}
            title="Engine ELO, Human Mode & Board Settings"
          >
            <Settings size={16} />
            <span>Settings</span>
          </button>
        </div>
      </header>

      {/* Main Analysis Workspace: Left Winning Probability Bar + Board + Right Analysis Panel */}
      <main className="workspace-main">
        <div className="board-stage">
          {/* Left Vertical Winning Probability Bar */}
          <div className="eval-column-wrap">
            <EvalBar
              score={evalScore}
              flipped={flipped}
              isAnalyzing={isEvalAnalyzing}
            />
          </div>

          {/* Center Board & Player Strips (Zero Timers!) */}
          <div className="board-center-column">
            {renderPlayerStrip(topSide)}

            <ChessBoard
              fen={currentNode.fen}
              flipped={flipped}
              themeId={settings.boardTheme}
              lastMove={
                currentNode.from && currentNode.to
                  ? { from: currentNode.from, to: currentNode.to }
                  : null
              }
              lastMoveRating={currentNode.rating ?? null}
              suggestions={suggestions}
              hoveredRank={hoveredRank}
              showArrows={settings.showArrows}
              showMoveBadges={settings.showMoveBadges}
              humanMode={settings.humanMode}
              onMove={handleMove}
            />

            {renderPlayerStrip(bottomSide)}
          </div>
        </div>

        {/* Right Analysis Column */}
        <aside className="analysis-sidebar" aria-label="Engine analysis and move history">
          <TopMovesPanel
            suggestions={suggestions}
            turn={turn}
            elo={settings.elo}
            humanMode={settings.humanMode}
            isAnalyzing={isSugAnalyzing}
            depth={suggestionDepth}
            isGameOver={gameOver.isOver}
            gameOverText={gameOver.text}
            hoveredRank={hoveredRank}
            onHoverRank={setHoveredRank}
            onPlaySuggestion={handlePlaySuggestion}
            onOpenSettings={() => setSettingsOpen(true)}
          />

          <MoveReviewBanner
            currentNode={currentNode}
            openingName={activeOpeningName}
          />

          <MoveHistoryPanel
            history={history}
            currentPly={currentPly}
            openingName={activeOpeningName}
            onSelectPly={setCurrentPly}
            onUndo={handleUndo}
            onCopyFen={handleCopyFen}
            onCopyPgn={handleCopyPgn}
            onLoadFen={handleLoadFen}
          />
        </aside>
      </main>

      <ImportPositionModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImport={handleImportPosition}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onUpdate={updateSettings}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
};

export default App;
