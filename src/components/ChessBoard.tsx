import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import {
  BOARD_THEMES,
  CLASSIFICATION_META,
  type BoardThemeId,
  type MoveRating,
  type PieceColor,
  type SuggestedMove,
} from '../types/chess';
import { MoveBadgeIcon } from './MoveBadgeIcon';

interface ChessBoardProps {
  fen: string;
  flipped: boolean;
  themeId: BoardThemeId;
  lastMove?: { from: string; to: string } | null;
  lastMoveRating?: MoveRating | null;
  suggestions: SuggestedMove[];
  hoveredRank: number | null;
  showArrows: boolean;
  showMoveBadges: boolean;
  humanMode: boolean;
  onMove: (from: string, to: string, promotion?: string) => boolean;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

function pieceAsset(color: PieceColor, type: string): string {
  return `${import.meta.env.BASE_URL}pieces/cburnett/${color}${type.toUpperCase()}.svg`;
}

function squareToBoardCoords(square: string, flipped: boolean): { col: number; row: number } {
  const fileIdx = square.charCodeAt(0) - 'a'.charCodeAt(0); // 0..7
  const rankIdx = 8 - parseInt(square[1], 10); // 0..7 (8 -> 0, 1 -> 7)
  if (flipped) {
    return { col: 7 - fileIdx, row: 7 - rankIdx };
  }
  return { col: fileIdx, row: rankIdx };
}

function coordsToSquare(col: number, row: number, flipped: boolean): Square | null {
  if (col < 0 || col > 7 || row < 0 || row > 7) return null;
  const fileIdx = flipped ? 7 - col : col;
  const rankIdx = flipped ? 7 - row : row;
  return `${FILES[fileIdx]}${RANKS[rankIdx]}` as Square;
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  flipped,
  themeId,
  lastMove,
  lastMoveRating,
  suggestions,
  hoveredRank,
  showArrows,
  showMoveBadges,
  humanMode,
  onMove,
}) => {
  const theme = BOARD_THEMES[themeId];
  const boardRef = useRef<HTMLDivElement | null>(null);

  const chess = useMemo(() => new Chess(fen), [fen]);
  const boardMatrix = useMemo(() => chess.board(), [chess]);
  const turn = chess.turn() as PieceColor;
  const inCheck = chess.inCheck();

  // Locate king square if in check
  const checkedKingSquare = useMemo(() => {
    if (!inCheck) return null;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = boardMatrix[r][c];
        if (cell && cell.type === 'k' && cell.color === turn) {
          return cell.square;
        }
      }
    }
    return null;
  }, [boardMatrix, inCheck, turn]);

  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [promotionPending, setPromotionPending] = useState<{
    from: Square;
    to: Square;
    color: PieceColor;
  } | null>(null);

  // Dragging state (smooth pointer-tracked piece ghost)
  const [dragState, setDragState] = useState<{
    from: Square;
    pieceKey: string;
    x: number;
    y: number;
    active: boolean;
    startX: number;
    startY: number;
  } | null>(null);

  // Clear selection / promotion when position changes
  useEffect(() => {
    setSelectedSquare(null);
    setPromotionPending(null);
    setDragState(null);
  }, [fen]);

  // Compute legal target squares for selected or dragged piece
  const activeFromSquare = dragState?.from ?? selectedSquare;
  const legalTargets = useMemo(() => {
    if (!activeFromSquare) return new Map<string, boolean>();
    const moves = chess.moves({ square: activeFromSquare, verbose: true });
    const map = new Map<string, boolean>();
    for (const m of moves) {
      map.set(m.to, Boolean(m.captured));
    }
    return map;
  }, [chess, activeFromSquare]);

  const tryAttemptMove = (from: Square, to: Square) => {
    if (from === to) return false;
    const moves = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
    if (moves.length === 0) return false;

    const isPromotion = moves.some((m) => Boolean(m.promotion));
    if (isPromotion) {
      setPromotionPending({ from, to, color: turn });
      return true;
    }
    const ok = onMove(from, to);
    if (ok) setSelectedSquare(null);
    return ok;
  };

  // Global pointer move & pointer up listeners during drag
  useEffect(() => {
    if (!dragState) return;

    const handleMove = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
      setDragState((prev) =>
        prev
          ? {
              ...prev,
              x: e.clientX,
              y: e.clientY,
              active: prev.active || dist > 5,
            }
          : null
      );
    };

    const handleUp = (e: PointerEvent) => {
      const current = dragState;
      setDragState(null);
      if (!current.active || !boardRef.current) return;

      const rect = boardRef.current.getBoundingClientRect();
      const col = Math.floor(((e.clientX - rect.left) / rect.width) * 8);
      const row = Math.floor(((e.clientY - rect.top) / rect.height) * 8);
      const targetSq = coordsToSquare(col, row, flipped);
      if (targetSq && targetSq !== current.from) {
        tryAttemptMove(current.from, targetSq);
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [dragState, flipped, chess, turn, onMove]);

  const handleSquarePointerDown = (e: React.PointerEvent, sq: Square) => {
    if (e.button !== 0) return;
    if (promotionPending) return;

    const piece = chess.get(sq);

    // If a piece is already selected and user clicks a legal target square -> execute move immediately
    if (selectedSquare && legalTargets.has(sq)) {
      tryAttemptMove(selectedSquare, sq);
      return;
    }

    // Clicking a piece belonging to the side to move -> select & initiate potential drag
    if (piece && piece.color === turn) {
      e.preventDefault();
      setSelectedSquare((prev) => (prev === sq ? prev : sq));
      setDragState({
        from: sq,
        pieceKey: `${piece.color}${piece.type.toUpperCase()}`,
        x: e.clientX,
        y: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
      });
      return;
    }

    // Clicked empty or non-target square -> deselect
    setSelectedSquare(null);
  };

  // Build ordered 64 squares according to orientation
  const displayRows = flipped ? [...RANKS].reverse() : [...RANKS];
  const displayCols = flipped ? [...FILES].reverse() : [...FILES];

  // Arrow color scheme for Rank 1, 2, 3
  const getArrowColor = (rank: 1 | 2 | 3) => {
    if (rank === 1) return humanMode ? '#14b8a6' : '#22c55e';
    if (rank === 2) return '#38bdf8';
    return '#f59e0b';
  };

  // Render rank 3 -> 2 -> 1 so #1 Best arrow is always cleanly drawn on top
  const arrowsToDraw = showArrows ? [...suggestions].sort((a, b) => b.rank - a.rank) : [];

  return (
    <div className="chessboard-shell">
      <div
        ref={boardRef}
        className="chessboard-grid"
        role="grid"
        aria-label="Chess analysis board"
      >
        {displayRows.map((rank, rowIdx) =>
          displayCols.map((file, colIdx) => {
            const sq = `${file}${rank}` as Square;
            const fileOrigIdx = file.charCodeAt(0) - 'a'.charCodeAt(0);
            const rankOrigIdx = 8 - parseInt(rank, 10);
            const isLight = (fileOrigIdx + rankOrigIdx) % 2 === 0;
            const cell = boardMatrix[rankOrigIdx][fileOrigIdx];

            const isSelected = selectedSquare === sq;
            const isLastMove = lastMove?.from === sq || lastMove?.to === sq;
            const isLegalTarget = legalTargets.has(sq);
            const isCaptureTarget = legalTargets.get(sq) === true;
            const isCheckedKing = checkedKingSquare === sq;
            const isBeingDragged = dragState?.active && dragState.from === sq;

            let bg = isLight ? theme.light : theme.dark;
            if (isSelected) {
              bg = isLight ? theme.selectedLight : theme.selectedDark;
            } else if (isLastMove) {
              bg = isLight ? theme.lastMoveLight : theme.lastMoveDark;
            }

            const coordColor = isLight ? theme.coordLight : theme.coordDark;
            const showRankLabel = colIdx === 0;
            const showFileLabel = rowIdx === 7;
            const showRatingOnThisSquare =
              showMoveBadges && lastMove?.to === sq && Boolean(lastMoveRating);

            return (
              <div
                key={sq}
                className={`board-square ${isLegalTarget ? 'is-legal-target' : ''}`}
                style={{ backgroundColor: bg }}
                data-square={sq}
                onPointerDown={(e) => handleSquarePointerDown(e, sq)}
              >
                {/* Check crimson radial aura */}
                {isCheckedKing && <div className="check-highlight" />}

                {/* Coordinates (Chess.com inside-corner style) */}
                {showRankLabel && (
                  <span className="coord-label coord-rank" style={{ color: coordColor }}>
                    {rank}
                  </span>
                )}
                {showFileLabel && (
                  <span className="coord-label coord-file" style={{ color: coordColor }}>
                    {file}
                  </span>
                )}

                {/* Piece SVG */}
                {cell && !isBeingDragged && (
                  <img
                    src={pieceAsset(cell.color, cell.type)}
                    alt={`${cell.color === 'w' ? 'White' : 'Black'} ${cell.type}`}
                    className={`chess-piece ${cell.color === turn ? 'is-movable' : ''}`}
                    draggable={false}
                  />
                )}

                {/* Legal move dot / capture ring */}
                {isLegalTarget && !isCaptureTarget && <div className="legal-dot" />}
                {isLegalTarget && isCaptureTarget && <div className="legal-capture-ring" />}

                {/* Chess.com Move Classification Icon Badge on destination square */}
                {showRatingOnThisSquare && lastMoveRating && (
                  <div
                    className="board-move-badge"
                    title={`${CLASSIFICATION_META[lastMoveRating.classification].label}: ${lastMoveRating.reason}`}
                  >
                    <MoveBadgeIcon
                      classification={lastMoveRating.classification}
                      size={24}
                      withShadow
                    />
                  </div>
                )}
              </div>
            );
          })
        )}

        {/* SVG Overlay for Top 3 Engine / Human Mode Suggested Move Arrows */}
        {arrowsToDraw.length > 0 && (
          <svg
            className="board-arrows-overlay"
            viewBox="0 0 800 800"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {arrowsToDraw.map((sug) => {
              const fromCoord = squareToBoardCoords(sug.from, flipped);
              const toCoord = squareToBoardCoords(sug.to, flipped);

              const x1 = fromCoord.col * 100 + 50;
              const y1 = fromCoord.row * 100 + 50;
              const x2 = toCoord.col * 100 + 50;
              const y2 = toCoord.row * 100 + 50;

              const dx = x2 - x1;
              const dy = y2 - y1;
              const len = Math.hypot(dx, dy) || 1;
              const ux = dx / len;
              const uy = dy / len;

              // Pull start slightly forward from center and stop shaft cleanly at arrowhead base
              const startOffset = 18;
              const headLength = sug.rank === 1 ? 30 : 25;
              const headWidth = sug.rank === 1 ? 30 : 24;
              const shaftWidth = sug.rank === 1 ? 13 : sug.rank === 2 ? 10 : 8.5;

              // Perpendicular unit vector for arrowhead wings & collinear de-overlap
              const px = -uy;
              const py = ux;

              // If another higher-rank arrow starts on the same square along the exact same ray
              // (e.g., pawn d2->d4 and d2->d3), gently offset this lower-rank arrow laterally
              // so neither arrow nor its numbered circle gets covered!
              let lateralShift = 0;
              for (const other of arrowsToDraw) {
                if (other.rank >= sug.rank) continue;
                if (other.from !== sug.from) continue;
                const oTo = squareToBoardCoords(other.to, flipped);
                const odx = oTo.col * 100 + 50 - x1;
                const ody = oTo.row * 100 + 50 - y1;
                const olen = Math.hypot(odx, ody) || 1;
                const dot = (dx / len) * (odx / olen) + (dy / len) * (ody / olen);
                if (dot > 0.99) {
                  lateralShift = sug.rank === 2 ? 20 : -20;
                  break;
                }
              }

              const ox = px * lateralShift;
              const oy = py * lateralShift;

              const sx = x1 + ux * startOffset + ox;
              const sy = y1 + uy * startOffset + oy;
              const tipX = x2 - ux * 10 + ox;
              const tipY = y2 - uy * 10 + oy;
              const baseX = tipX - ux * headLength;
              const baseY = tipY - uy * headLength;

              const leftX = baseX + px * (headWidth / 2);
              const leftY = baseY + py * (headWidth / 2);
              const rightX = baseX - px * (headWidth / 2);
              const rightY = baseY - py * (headWidth / 2);

              const color = getArrowColor(sug.rank);
              const isHighlighted = hoveredRank === sug.rank;
              const isDimmed = hoveredRank !== null && hoveredRank !== sug.rank;
              const opacity = isHighlighted
                ? 0.96
                : isDimmed
                ? 0.22
                : sug.rank === 1
                ? 0.86
                : sug.rank === 2
                ? 0.68
                : 0.52;

              // Place numbered rank badge cleanly near the destination end of the shaft
              const badgeT = len > 150 ? 0.64 : 0.5;
              const badgeX = sx + (baseX - sx) * badgeT;
              const badgeY = sy + (baseY - sy) * badgeT;

              return (
                <g key={`${sug.rank}-${sug.uci}`} opacity={opacity} className="arrow-group">
                  <line
                    x1={sx}
                    y1={sy}
                    x2={baseX}
                    y2={baseY}
                    stroke={color}
                    strokeWidth={isHighlighted ? shaftWidth + 3 : shaftWidth}
                    strokeLinecap="round"
                  />
                  <polygon
                    points={`${tipX},${tipY} ${leftX},${leftY} ${rightX},${rightY}`}
                    fill={color}
                  />
                  {/* Numbered rank pill (1, 2, 3) */}
                  <circle
                    cx={badgeX}
                    cy={badgeY}
                    r={sug.rank === 1 ? 14 : 12.5}
                    fill={color}
                    stroke="#1c1a17"
                    strokeWidth="2.5"
                  />
                  <text
                    x={badgeX}
                    y={badgeY + 0.5}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#111111"
                    fontSize={sug.rank === 1 ? '16' : '14'}
                    fontWeight="800"
                    fontFamily="Inter, system-ui, sans-serif"
                  >
                    {sug.rank}
                  </text>
                </g>
              );
            })}
          </svg>
        )}

        {/* Pawn Promotion Picker Overlay */}
        {promotionPending && (
          <div
            className="promotion-backdrop"
            onClick={() => setPromotionPending(null)}
          >
            <div
              className="promotion-picker"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="promotion-title">Promote Pawn</div>
              <div className="promotion-options">
                {(['q', 'r', 'b', 'n'] as const).map((promo) => (
                  <button
                    key={promo}
                    className="promotion-btn"
                    onClick={() => {
                      const { from, to } = promotionPending;
                      setPromotionPending(null);
                      setSelectedSquare(null);
                      onMove(from, to, promo);
                    }}
                    title={`Promote to ${promo.toUpperCase()}`}
                  >
                    <img
                      src={pieceAsset(promotionPending.color, promo)}
                      alt={promo}
                      draggable={false}
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Floating Ghost Piece while Dragging */}
      {dragState?.active && (
        <img
          src={`${import.meta.env.BASE_URL}pieces/cburnett/${dragState.pieceKey}.svg`}
          alt="Dragging piece"
          className="drag-ghost-piece"
          style={{
            left: dragState.x,
            top: dragState.y,
          }}
          draggable={false}
        />
      )}
    </div>
  );
};
