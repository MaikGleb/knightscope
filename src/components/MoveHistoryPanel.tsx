import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileInput,
  Undo2,
} from 'lucide-react';
import { CLASSIFICATION_META, type HistoryNode } from '../types/chess';
import { computeSideAccuracy } from '../engine/moveClassifier';
import { MoveBadgeIcon } from './MoveBadgeIcon';

interface MoveHistoryPanelProps {
  history: HistoryNode[];
  currentPly: number;
  openingName?: string;
  onSelectPly: (ply: number) => void;
  onUndo: () => void;
  onCopyFen: () => void;
  onCopyPgn: () => void;
  onLoadFen: (fen: string) => { ok: boolean; error?: string };
}

export const MoveHistoryPanel: React.FC<MoveHistoryPanelProps> = ({
  history,
  currentPly,
  openingName,
  onSelectPly,
  onUndo,
  onCopyFen,
  onCopyPgn,
  onLoadFen,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [copiedType, setCopiedType] = useState<'fen' | 'pgn' | null>(null);
  const [showFenInput, setShowFenInput] = useState(false);
  const [fenDraft, setFenDraft] = useState('');
  const [fenError, setFenError] = useState<string | null>(null);

  const maxPly = history.length - 1;

  // Group moves into full-move pairs: [White ply, Black ply?]
  const pairs = useMemo(() => {
    const out: Array<{ moveNumber: number; white: HistoryNode; black?: HistoryNode }> = [];
    for (let i = 1; i < history.length; i += 2) {
      out.push({
        moveNumber: Math.floor((i - 1) / 2) + 1,
        white: history[i],
        black: history[i + 1],
      });
    }
    return out;
  }, [history]);

  const whiteAcc = useMemo(() => computeSideAccuracy(history, 'w'), [history]);
  const blackAcc = useMemo(() => computeSideAccuracy(history, 'b'), [history]);

  // Auto-scroll active move into view
  useEffect(() => {
    if (!scrollRef.current) return;
    const activeEl = scrollRef.current.querySelector('.move-cell.is-active');
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [currentPly, history.length]);

  const handleCopy = (type: 'fen' | 'pgn') => {
    if (type === 'fen') onCopyFen();
    else onCopyPgn();
    setCopiedType(type);
    setTimeout(() => setCopiedType(null), 1500);
  };

  const handleFenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onLoadFen(fenDraft.trim());
    if (res.ok) {
      setShowFenInput(false);
      setFenDraft('');
      setFenError(null);
    } else {
      setFenError(res.error ?? 'Invalid FEN string');
    }
  };

  const renderMoveCell = (node: HistoryNode | undefined) => {
    if (!node) return <div className="move-cell is-empty" />;
    const isActive = node.ply === currentPly;
    const rating = node.rating;
    const meta = rating ? CLASSIFICATION_META[rating.classification] : null;

    return (
      <button
        type="button"
        className={`move-cell ${isActive ? 'is-active' : ''}`}
        onClick={() => onSelectPly(node.ply)}
        title={meta ? `${node.san} — ${meta.label}: ${rating?.reason}` : node.san}
      >
        <span className="move-cell-san">{node.san}</span>
        {rating ? (
          <MoveBadgeIcon classification={rating.classification} size={17} />
        ) : (
          <span className="move-rating-pending" title="Evaluating..." />
        )}
      </button>
    );
  };

  return (
    <section className="panel-card history-card" aria-label="Move history and ratings">
      <div className="history-header">
        <div className="history-title-group">
          <h2 className="panel-heading">Moves</h2>
          {openingName && (
            <span className="opening-badge" title={openingName}>
              {openingName}
            </span>
          )}
        </div>

        {(whiteAcc !== null || blackAcc !== null) && (
          <div className="accuracy-strip" title="Estimated Accuracy %">
            <span className="acc-chip acc-white">
              <span className="acc-swatch swatch-white" />
              {whiteAcc !== null ? `${whiteAcc.toFixed(0)}%` : '—'}
            </span>
            <span className="acc-chip acc-black">
              <span className="acc-swatch swatch-black" />
              {blackAcc !== null ? `${blackAcc.toFixed(0)}%` : '—'}
            </span>
          </div>
        )}
      </div>

      <div className="move-list-scroll" ref={scrollRef}>
        {pairs.length === 0 ? (
          <div className="move-list-empty">
            No moves yet. Drag or click any White piece to begin analyzing.
          </div>
        ) : (
          <div className="move-table">
            {pairs.map((pair) => (
              <div key={pair.moveNumber} className="move-pair-row">
                <span className="move-num">{pair.moveNumber}.</span>
                {renderMoveCell(pair.white)}
                {renderMoveCell(pair.black)}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Optional Load FEN Drawer */}
      {showFenInput && (
        <form className="fen-import-bar" onSubmit={handleFenSubmit}>
          <input
            type="text"
            className="fen-input"
            placeholder="Paste FEN position..."
            value={fenDraft}
            onChange={(e) => {
              setFenDraft(e.target.value);
              setFenError(null);
            }}
            autoFocus
          />
          <button type="submit" className="fen-apply-btn">
            Load
          </button>
          {fenError && <div className="fen-error-text">{fenError}</div>}
        </form>
      )}

      {/* Navigation & Export Footer */}
      <div className="history-footer">
        <div className="nav-btn-group">
          <button
            type="button"
            className="icon-nav-btn"
            onClick={() => onSelectPly(0)}
            disabled={currentPly === 0}
            title="Start position (Home)"
          >
            <ChevronFirst size={17} />
          </button>
          <button
            type="button"
            className="icon-nav-btn"
            onClick={() => onSelectPly(Math.max(0, currentPly - 1))}
            disabled={currentPly === 0}
            title="Previous move (Left Arrow)"
          >
            <ChevronLeft size={17} />
          </button>
          <button
            type="button"
            className="icon-nav-btn"
            onClick={() => onSelectPly(Math.min(maxPly, currentPly + 1))}
            disabled={currentPly >= maxPly}
            title="Next move (Right Arrow)"
          >
            <ChevronRight size={17} />
          </button>
          <button
            type="button"
            className="icon-nav-btn"
            onClick={() => onSelectPly(maxPly)}
            disabled={currentPly >= maxPly}
            title="Latest move (End)"
          >
            <ChevronLast size={17} />
          </button>
          <button
            type="button"
            className="icon-nav-btn"
            onClick={onUndo}
            disabled={maxPly === 0}
            title="Take back last move"
          >
            <Undo2 size={15} />
          </button>
        </div>

        <div className="utility-btn-group">
          <button
            type="button"
            className="mini-util-btn"
            onClick={() => handleCopy('fen')}
            title="Copy current FEN"
          >
            {copiedType === 'fen' ? <Check size={13} /> : <Copy size={13} />}
            <span>FEN</span>
          </button>
          <button
            type="button"
            className="mini-util-btn"
            onClick={() => handleCopy('pgn')}
            title="Copy game PGN"
          >
            {copiedType === 'pgn' ? <Check size={13} /> : <Copy size={13} />}
            <span>PGN</span>
          </button>
          <button
            type="button"
            className={`mini-util-btn ${showFenInput ? 'is-open' : ''}`}
            onClick={() => {
              setShowFenInput((prev) => !prev);
              setFenError(null);
            }}
            title="Load a custom FEN position"
          >
            <FileInput size={13} />
            <span>Import</span>
          </button>
        </div>
      </div>
    </section>
  );
};
