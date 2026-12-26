import React from 'react';
import { Brain, Cpu, Sparkles } from 'lucide-react';
import type { PieceColor, SuggestedMove } from '../types/chess';
import { formatEvalShort, winProbForColor } from '../engine/evaluation';

interface TopMovesPanelProps {
  suggestions: SuggestedMove[];
  turn: PieceColor;
  elo: number;
  humanMode: boolean;
  isAnalyzing: boolean;
  depth: number;
  isGameOver: boolean;
  gameOverText?: string;
  hoveredRank: number | null;
  onHoverRank: (rank: number | null) => void;
  onPlaySuggestion: (move: SuggestedMove) => void;
  onOpenSettings: () => void;
}

const RANK_LABELS: Record<1 | 2 | 3, string> = {
  1: 'Best',
  2: '2nd',
  3: '3rd',
};

export const TopMovesPanel: React.FC<TopMovesPanelProps> = ({
  suggestions,
  turn,
  elo,
  humanMode,
  isAnalyzing,
  depth,
  isGameOver,
  gameOverText,
  hoveredRank,
  onHoverRank,
  onPlaySuggestion,
  onOpenSettings,
}) => {
  const eloLabel = elo >= 3200 && !humanMode ? 'Max (3200)' : `${elo} ELO`;
  const turnLabel = turn === 'w' ? 'White to move' : 'Black to move';

  return (
    <section className="panel-card top-moves-card" aria-label="Top 3 suggested moves">
      <div className="panel-header">
        <div className="panel-title-row">
          <h2 className="panel-heading">Top 3 Moves</h2>
          <span className={`turn-pill ${turn === 'w' ? 'turn-white' : 'turn-black'}`}>
            <span className="turn-dot" />
            {turnLabel}
          </span>
        </div>

        <div className="panel-meta-row">
          <button
            type="button"
            className={`engine-mode-chip ${humanMode ? 'mode-human' : 'mode-engine'}`}
            onClick={onOpenSettings}
            title="Click to adjust Engine ELO or Human Mode in Settings"
          >
            {humanMode ? <Brain size={13} /> : <Cpu size={13} />}
            <span>{humanMode ? `Human Mode • ${eloLabel}` : `Stockfish • ${eloLabel}`}</span>
          </button>

          <span className="depth-pill">
            {isAnalyzing && <span className="thinking-dot" />}
            {depth > 0 ? `d${depth}` : isAnalyzing ? 'Thinking...' : 'Ready'}
          </span>
        </div>
      </div>

      {isGameOver ? (
        <div className="game-over-notice">
          <Sparkles size={16} />
          <span>{gameOverText || 'Game Over — no legal moves remaining.'}</span>
        </div>
      ) : suggestions.length === 0 ? (
        <div className="suggestions-skeleton">
          {[1, 2, 3].map((r) => (
            <div key={r} className="suggestion-row is-skeleton">
              <span className={`rank-badge rank-${r}`}>{r}</span>
              <span className="skeleton-bar" />
            </div>
          ))}
        </div>
      ) : (
        <div className="suggestions-list">
          {suggestions.map((sug) => {
            const evalStr = formatEvalShort(sug.score);
            const moverWinPct = Math.round(winProbForColor(sug.score, turn));
            const continuation = sug.pvSan.slice(1, 5).join(' ');
            const isHovered = hoveredRank === sug.rank;

            return (
              <button
                key={`${sug.rank}-${sug.uci}`}
                type="button"
                className={`suggestion-row rank-row-${sug.rank} ${humanMode ? 'is-human-row' : ''} ${
                  isHovered ? 'is-hovered' : ''
                }`}
                onMouseEnter={() => onHoverRank(sug.rank)}
                onMouseLeave={() => onHoverRank(null)}
                onClick={() => onPlaySuggestion(sug)}
                title={`Click to play #${sug.rank} suggestion: ${sug.san}`}
              >
                <div className="suggestion-left">
                  <span
                    className={`rank-badge rank-${sug.rank} ${humanMode && sug.rank === 1 ? 'rank-1-human' : ''}`}
                  >
                    {sug.rank}
                  </span>

                  <div className="suggestion-main">
                    <div className="suggestion-move-line">
                      <span className="suggestion-san">{sug.san}</span>
                      <span className="suggestion-rank-tag">{RANK_LABELS[sug.rank]}</span>
                      {humanMode && sug.humanTag && (
                        <span className="human-reason-tag">{sug.humanTag}</span>
                      )}
                    </div>
                    {continuation && (
                      <div className="suggestion-pv">{continuation}</div>
                    )}
                  </div>
                </div>

                <div className="suggestion-right">
                  {humanMode && sug.humanLikelihood !== undefined ? (
                    <>
                      <span className="human-prob-badge" title="Estimated human play preference">
                        {sug.humanLikelihood}%
                      </span>
                      <span className="eval-sub-pill">{evalStr}</span>
                    </>
                  ) : (
                    <>
                      <span
                        className={`eval-pill ${
                          sug.score.winProbWhite >= 52
                            ? 'eval-white'
                            : sug.score.winProbWhite <= 48
                            ? 'eval-black'
                            : 'eval-even'
                        }`}
                      >
                        {evalStr}
                      </span>
                      <span className="win-sub-pct" title="Side to move winning probability">
                        {moverWinPct}% win
                      </span>
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
