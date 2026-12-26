import React from 'react';
import type { EvalScore } from '../types/chess';
import { formatEvalShort } from '../engine/evaluation';

interface EvalBarProps {
  score: EvalScore;
  flipped: boolean;
  isAnalyzing?: boolean;
}

/**
 * Vertical Winning Probability Bar placed directly to the LEFT of the chessboard.
 * Displays real-time White vs Black winning probability (%) plus Stockfish eval score (+1.4 / M2).
 */
export const EvalBar: React.FC<EvalBarProps> = ({ score, flipped, isAnalyzing = false }) => {
  const whitePct = Math.max(0, Math.min(100, score.winProbWhite));
  const blackPct = 100 - whitePct;
  const whiteRounded = Math.round(whitePct);
  const blackRounded = 100 - whiteRounded;
  const evalText = formatEvalShort(score);

  // When not flipped: Black is on top, White is on bottom.
  // When flipped (Black at bottom): White is on top, Black is on bottom.
  const topIsWhite = flipped;
  const topPct = topIsWhite ? whitePct : blackPct;
  const topLabel = topIsWhite ? `${whiteRounded}%` : `${blackRounded}%`;
  const bottomLabel = topIsWhite ? `${blackRounded}%` : `${whiteRounded}%`;

  const whiteAdvantage = whitePct >= 50;
  const showEvalOnTop = (topIsWhite && whiteAdvantage) || (!topIsWhite && !whiteAdvantage);

  const wdlTooltip = score.wdl
    ? ` • WDL: ${(score.wdl.win / 10).toFixed(0)}% W / ${(score.wdl.draw / 10).toFixed(0)}% D / ${(score.wdl.loss / 10).toFixed(0)}% B`
    : '';

  return (
    <div
      className="eval-bar-column"
      title={`Winning Probability — White ${whitePct.toFixed(1)}% / Black ${blackPct.toFixed(1)}% (Eval ${evalText})${wdlTooltip}`}
      aria-label={`Winning probability: White ${whiteRounded} percent, Black ${blackRounded} percent, evaluation ${evalText}`}
    >
      <div className={`eval-pct-cap ${topIsWhite ? 'is-white-cap' : 'is-black-cap'}`}>
        <span className="eval-pct-value">{topLabel}</span>
      </div>

      <div className="eval-bar-track">
        {/* Top half fill */}
        <div
          className={`eval-bar-fill-top ${topIsWhite ? 'fill-white' : 'fill-black'}`}
          style={{ height: `${topPct}%` }}
        />
        {/* Bottom half fill */}
        <div
          className={`eval-bar-fill-bottom ${topIsWhite ? 'fill-black' : 'fill-white'}`}
          style={{ height: `${100 - topPct}%` }}
        />

        {/* Subtle 50% equilibrium center marker */}
        <div className="eval-bar-midline" />

        {/* Evaluation score label inside the winning half */}
        <div
          className={`eval-score-label ${showEvalOnTop ? 'pos-top' : 'pos-bottom'} ${
            (showEvalOnTop && topIsWhite) || (!showEvalOnTop && !topIsWhite)
              ? 'text-on-light'
              : 'text-on-dark'
          }`}
        >
          {evalText}
        </div>

        {isAnalyzing && <div className="eval-bar-pulse" />}
      </div>

      <div className={`eval-pct-cap ${topIsWhite ? 'is-black-cap' : 'is-white-cap'}`}>
        <span className="eval-pct-value">{bottomLabel}</span>
      </div>
    </div>
  );
};
