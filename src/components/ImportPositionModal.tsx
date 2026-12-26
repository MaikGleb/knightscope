import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Eraser, ImagePlus, Upload, X } from 'lucide-react';
import {
  ALL_PIECE_CODES,
  TILE,
  buildTemplates,
  detectBoard,
  gridToFen,
  recognizeBoard,
  validateGrid,
  type Grid,
  type PieceCode,
  type Rect,
  type RGBAImage,
  type Templates,
} from '../engine/boardRecognition';

interface ImportPositionModalProps {
  open: boolean;
  onClose: () => void;
  /** fen = position to analyse; whiteAtBottom = how the user wants the board oriented. */
  onImport: (fen: string, whiteAtBottom: boolean) => { ok: boolean; error?: string };
}

const MAX_SIDE = 2400;
const EMPTY_GRID: Grid = Array(64).fill(null);
const pieceUrl = (code: PieceCode) => `${import.meta.env.BASE_URL}pieces/cburnett/${code}.svg`;

let templatePromise: Promise<Templates> | null = null;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = src;
  });
}

function getTemplates(): Promise<Templates> {
  if (!templatePromise) {
    templatePromise = (async () => {
      const entries = await Promise.all(
        ALL_PIECE_CODES.map(async (code) => {
          const img = await loadImage(pieceUrl(code));
          const canvas = document.createElement('canvas');
          canvas.width = TILE;
          canvas.height = TILE;
          const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
          ctx.drawImage(img, 0, 0, TILE, TILE);
          const d = ctx.getImageData(0, 0, TILE, TILE);
          return [code, { data: d.data, width: TILE, height: TILE }] as const;
        })
      );
      return buildTemplates(Object.fromEntries(entries) as unknown as Record<PieceCode, RGBAImage>);
    })();
    templatePromise.catch(() => {
      templatePromise = null;
    });
  }
  return templatePromise;
}

type DragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se';

export const ImportPositionModal: React.FC<ImportPositionModalProps> = ({ open, onClose, onImport }) => {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [pixels, setPixels] = useState<RGBAImage | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [grid, setGrid] = useState<Grid>(EMPTY_GRID);
  const [status, setStatus] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [tool, setTool] = useState<PieceCode | 'erase' | null>(null);
  const [turn, setTurn] = useState<'w' | 'b'>('w');
  const [whiteAtBottom, setWhiteAtBottom] = useState(true);
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const urlRef = useRef<string | null>(null);
  const pixelsRef = useRef<RGBAImage | null>(null);
  pixelsRef.current = pixels;

  const scan = useCallback(async (img: RGBAImage, r: Rect) => {
    setBusy(true);
    try {
      const templates = await getTemplates();
      await new Promise((res) => setTimeout(res, 0));
      setGrid(recognizeBoard(img, r, templates));
    } catch {
      setStatus('Something went wrong reading the board. You can still set pieces by hand below.');
    } finally {
      setBusy(false);
    }
  }, []);

  const loadBlob = useCallback(
    async (blob: Blob) => {
      if (!blob.type.startsWith('image/')) {
        setStatus('That file is not an image.');
        return;
      }
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      setBusy(true);
      setStatus('');
      try {
        const el = await loadImage(url);
        const k = Math.min(1, MAX_SIDE / Math.max(el.naturalWidth, el.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(el.naturalWidth * k);
        canvas.height = Math.round(el.naturalHeight * k);
        const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
        ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
        const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const img: RGBAImage = { data: d.data, width: canvas.width, height: canvas.height };

        const found = detectBoard(img);
        let r: Rect;
        if (found) {
          r = found;
          setStatus('Board found. Check the pieces below and fix anything that is wrong.');
        } else {
          const side = Math.min(img.width, img.height);
          r = { x: Math.round((img.width - side) / 2), y: Math.round((img.height - side) / 2), w: side, h: side };
          setStatus("Couldn't find the board automatically. Drag the green box so its edges line up with the board.");
        }
        setImageUrl(url);
        setPixels(img);
        setRect(r);
        setGrid(EMPTY_GRID);
        await scan(img, r);
      } catch {
        setStatus('Could not open that image.');
      } finally {
        setBusy(false);
      }
    },
    [scan]
  );

  // Paste an image from the clipboard while the dialog is open
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
      const file = item?.getAsFile();
      if (file) {
        e.preventDefault();
        void loadBlob(file);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open, loadBlob]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    []
  );

  /* ---- crop box dragging ---- */
  const startDrag = (mode: DragMode) => (e: React.PointerEvent) => {
    if (!rect || !pixels || !imgRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const start = rect;
    const sx = e.clientX;
    const sy = e.clientY;
    const k = pixels.width / imgRef.current.clientWidth;
    const minSize = 48;
    let latest = rect;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) * k;
      const dy = (ev.clientY - sy) * k;
      let { x, y, w, h } = start;
      if (mode === 'move') {
        x = Math.min(Math.max(0, start.x + dx), pixels.width - w);
        y = Math.min(Math.max(0, start.y + dy), pixels.height - h);
      } else {
        if (mode === 'nw' || mode === 'sw') {
          const nx = Math.min(Math.max(0, start.x + dx), start.x + start.w - minSize);
          w = start.w + (start.x - nx);
          x = nx;
        } else {
          w = Math.min(Math.max(minSize, start.w + dx), pixels.width - start.x);
        }
        if (mode === 'nw' || mode === 'ne') {
          const ny = Math.min(Math.max(0, start.y + dy), start.y + start.h - minSize);
          h = start.h + (start.y - ny);
          y = ny;
        } else {
          h = Math.min(Math.max(minSize, start.h + dy), pixels.height - start.y);
        }
      }
      latest = { x, y, w, h };
      setRect(latest);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const img = pixelsRef.current;
      if (img) void scan(img, latest);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  /* ---- editing the recognised grid ---- */
  const onSquareClick = (idx: number) => {
    if (!tool) return;
    setGrid((prev) => {
      const next = [...prev];
      next[idx] = tool === 'erase' || prev[idx] === tool ? null : tool;
      return next;
    });
  };

  const fen = useMemo(() => gridToFen(grid, whiteAtBottom, turn), [grid, whiteAtBottom, turn]);

  const problem = useMemo(() => {
    if (!pixels) return null;
    const basic = validateGrid(grid);
    if (basic) return basic;
    try {
      new Chess(fen);
      // the side that is NOT to move must not be in check
      const other = new Chess(fen.replace(` ${turn} `, ` ${turn === 'w' ? 'b' : 'w'} `));
      if (other.inCheck()) {
        return `${turn === 'w' ? 'Black' : 'White'}'s king is in check, so it can't be ${turn === 'w' ? "White's" : "Black's"} move. Switch who plays next.`;
      }
    } catch (err) {
      return err instanceof Error && /check/i.test(err.message)
        ? `That position isn't legal. Switch who plays next, or fix a piece.`
        : 'That position is not legal. Check the pieces.';
    }
    return null;
  }, [pixels, grid, fen, turn]);

  const handleImport = () => {
    const res = onImport(fen, whiteAtBottom);
    if (res.ok) onClose();
    else setStatus(res.error ?? 'Could not load that position.');
  };

  if (!open) return null;

  const hasImage = Boolean(imageUrl && pixels && rect);
  const pct = (v: number, total: number) => `${(v / total) * 100}%`;

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void loadBlob(file);
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Import position from image">
      <div className="settings-modal import-modal" onClick={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <div className="settings-title-wrap">
            <ImagePlus size={18} />
            <h2>Import position from image</h2>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close import">
            <X size={18} />
          </button>
        </div>

        <div className="settings-body import-body">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void loadBlob(f);
              e.target.value = '';
            }}
          />

          {!hasImage && (
            <div
              className={`import-dropzone ${dragOver ? 'is-over' : ''}`}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
              }}
            >
              <Upload size={28} />
              <strong>{busy ? 'Reading image…' : 'Upload a screenshot of a chess board'}</strong>
              <span>Click to choose, drag &amp; drop, or just paste (Ctrl+V)</span>
            </div>
          )}

          {hasImage && imageUrl && pixels && rect && (
            <div className="import-grid">
              <div className="import-col">
                <div className="import-col-title">1. Your image</div>
                <div className="import-image-wrap">
                  <img ref={imgRef} src={imageUrl} alt="Uploaded board" draggable={false} className="import-image" />
                  <div
                    className="import-crop"
                    style={{
                      left: pct(rect.x, pixels.width),
                      top: pct(rect.y, pixels.height),
                      width: pct(rect.w, pixels.width),
                      height: pct(rect.h, pixels.height),
                    }}
                    onPointerDown={startDrag('move')}
                  >
                    {(['nw', 'ne', 'sw', 'se'] as const).map((m) => (
                      <span key={m} className={`import-handle handle-${m}`} onPointerDown={startDrag(m)} />
                    ))}
                  </div>
                </div>
                <button type="button" className="import-link-btn" onClick={() => fileInputRef.current?.click()}>
                  Use a different image
                </button>
              </div>

              <div className="import-col">
                <div className="import-col-title">2. Detected position {busy && <em>(scanning…)</em>}</div>
                <div className="import-board">
                  {grid.map((p, idx) => {
                    const r = (idx / 8) | 0;
                    const c = idx % 8;
                    return (
                      <button
                        type="button"
                        key={idx}
                        className={`import-sq ${(r + c) % 2 === 0 ? 'sq-light' : 'sq-dark'} ${tool ? 'is-editable' : ''}`}
                        onClick={() => onSquareClick(idx)}
                        aria-label={`Square ${idx + 1}${p ? ` ${p}` : ' empty'}`}
                      >
                        {p && <img src={pieceUrl(p)} alt="" draggable={false} />}
                      </button>
                    );
                  })}
                </div>

                <div className="import-palette" aria-label="Piece palette">
                  {ALL_PIECE_CODES.map((code) => (
                    <button
                      type="button"
                      key={code}
                      className={`palette-btn ${tool === code ? 'is-active' : ''}`}
                      onClick={() => setTool(tool === code ? null : code)}
                      title="Pick, then click squares to place it"
                    >
                      <img src={pieceUrl(code)} alt={code} draggable={false} />
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`palette-btn ${tool === 'erase' ? 'is-active' : ''}`}
                    onClick={() => setTool(tool === 'erase' ? null : 'erase')}
                    title="Erase pieces"
                  >
                    <Eraser size={18} />
                  </button>
                </div>
                <div className="import-hint">Wrong piece? Pick one above, then click squares to fix them.</div>
              </div>
            </div>
          )}

          {status && <div className="import-status">{status}</div>}

          {hasImage && (
            <div className="import-options">
              <div className="import-opt">
                <span className="import-opt-label">Who plays next?</span>
                <div className="seg">
                  <button type="button" className={turn === 'w' ? 'is-on' : ''} onClick={() => setTurn('w')}>
                    White
                  </button>
                  <button type="button" className={turn === 'b' ? 'is-on' : ''} onClick={() => setTurn('b')}>
                    Black
                  </button>
                </div>
              </div>
              <div className="import-opt">
                <span className="import-opt-label">In the image, White is at the</span>
                <div className="seg">
                  <button type="button" className={whiteAtBottom ? 'is-on' : ''} onClick={() => setWhiteAtBottom(true)}>
                    Bottom
                  </button>
                  <button type="button" className={!whiteAtBottom ? 'is-on' : ''} onClick={() => setWhiteAtBottom(false)}>
                    Top
                  </button>
                </div>
              </div>
            </div>
          )}

          {hasImage && problem && <div className="import-problem">{problem}</div>}

          {hasImage && (
            <div className="import-actions">
              <button type="button" className="import-cancel" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="import-confirm" disabled={Boolean(problem) || busy} onClick={handleImport}>
                Analyze this position
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ImportPositionModal;
