import React from 'react';
import { CLASSIFICATION_META, type HistoryNode } from '../types/chess';
import { MoveBadgeIcon } from './MoveBadgeIcon';

interface MoveReviewBannerProps {
  currentNode: HistoryNode;
  openingName?: string;
}

export const MoveReviewBanner: React.FC<MoveReviewBannerProps> = ({
  currentNode,
  openingName,
}) => {
  if (currentNode.ply === 0) {
    return (
      <div className="review-banner is-idle">
        <div className="review-idle-content">
          <div className="review-idle-title">Free Analysis Board</div>
          <div className="review-idle-sub">
            Move White or Black pieces freely. Every move is rated live with Chess.com-style icons.
          </div>
        </div>
      </div>
    );
  }

  const rating = currentNode.rating;
  if (!rating) {
    return (
      <div className="review-banner is-loading">
        <div className="review-spinner" />
        <div className="review-text-block">
          <div className="review-headline">
            <span className="review-move-san">{currentNode.san}</span>
            <span className="review-evaluating">Evaluating move...</span>
          </div>
          {openingName && <div className="review-opening">{openingName}</div>}
        </div>
      </div>
    );
  }

  const meta = CLASSIFICATION_META[rating.classification];
  const beforePct = Math.round(rating.winProbBefore);
  const afterPct = Math.round(rating.winProbAfter);
  const delta = afterPct - beforePct;
  const deltaStr = delta > 0 ? `+${delta}%` : `${delta}%`;

  return (
    <div
      className="review-banner"
      style={{
        borderLeftColor: meta.color,
        backgroundColor: meta.bgTint,
      }}
    >
      <MoveBadgeIcon classification={rating.classification} size={32} withShadow />
      <div className="review-text-block">
        <div className="review-headline">
          <span className="review-move-san">{currentNode.san}</span>
          <span className="review-class-label" style={{ color: meta.color }}>
            is {meta.label}
          </span>
          <span className="review-win-shift" title="Mover winning probability change">
            {beforePct}% → {afterPct}% ({deltaStr})
          </span>
        </div>
        <div className="review-reason">{rating.reason}</div>
      </div>
    </div>
  );
};
