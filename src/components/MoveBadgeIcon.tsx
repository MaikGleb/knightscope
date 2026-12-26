import React from 'react';
import { CLASSIFICATION_META, type MoveClassification } from '../types/chess';

interface MoveBadgeIconProps {
  classification: MoveClassification;
  size?: number;
  className?: string;
  withShadow?: boolean;
}

/**
 * Handcrafted authentic Chess.com-style circular SVG move rating badges.
 * Crisp at every size (16px inline in move history, 24px on board corner, 32px in review banner).
 */
export const MoveBadgeIcon: React.FC<MoveBadgeIconProps> = ({
  classification,
  size = 22,
  className = '',
  withShadow = false,
}) => {
  const meta = CLASSIFICATION_META[classification];
  const isLightBg = classification === 'inaccuracy';
  const fg = isLightBg ? '#1f1d1a' : '#ffffff';

  const renderGlyph = () => {
    switch (classification) {
      case 'brilliant':
        // Bold double exclamation "!!"
        return (
          <g fill={fg}>
            <rect x="10.2" y="6.8" width="4.1" height="11.2" rx="1.6" />
            <circle cx="12.25" cy="21.8" r="2.15" />
            <rect x="17.7" y="6.8" width="4.1" height="11.2" rx="1.6" />
            <circle cx="19.75" cy="21.8" r="2.15" />
          </g>
        );
      case 'great':
        // Bold single exclamation "!"
        return (
          <g fill={fg}>
            <rect x="13.7" y="6.5" width="4.6" height="11.8" rx="2" />
            <circle cx="16" cy="22.1" r="2.4" />
          </g>
        );
      case 'best':
        // Classic Chess.com 5-point star ★
        return (
          <path
            d="M16 6.2l2.75 5.65 6.2.88-4.5 4.35 1.07 6.17L16 20.32l-5.52 2.93 1.07-6.17-4.5-4.35 6.2-.88L16 6.2z"
            fill={fg}
          />
        );
      case 'excellent':
        // Bold crisp checkmark (thumbs-up / double-precision style)
        return (
          <path
            d="M9.4 16.4l4.3 4.4 9.1-9.5"
            fill="none"
            stroke={fg}
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      case 'good':
        // Slightly lighter clean checkmark
        return (
          <path
            d="M10.2 16.5l3.9 4.0 7.9-8.4"
            fill="none"
            stroke={fg}
            strokeWidth="2.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      case 'book':
        // Crisp open book icon
        return (
          <g fill="none" stroke={fg} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M16 10.5c-1.8-1.3-4.6-1.6-7.2-1.2v11.4c2.6-.4 5.4-.1 7.2 1.2" />
            <path d="M16 10.5c1.8-1.3 4.6-1.6 7.2-1.2v11.4c-2.6-.4-5.4-.1-7.2 1.2" />
            <line x1="16" y1="10.5" x2="16" y2="21.9" />
          </g>
        );
      case 'forced':
        // Right-pointing arrow (only move)
        return (
          <g fill="none" stroke={fg} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <line x1="8.8" y1="16" x2="21.8" y2="16" />
            <polyline points="16.4,10.6 22,16 16.4,21.4" />
          </g>
        );
      case 'inaccuracy':
        // "?!" glyph
        return (
          <g fill={fg}>
            <path
              d="M9.0 11.4c.2-2.2 1.8-3.7 4.2-3.7 2.4 0 4.0 1.4 4.0 3.4 0 1.4-.7 2.3-2.0 3.1-1.0.6-1.3 1.1-1.3 2.1v.6h-2.7v-.8c0-1.5.5-2.5 1.8-3.3.9-.6 1.3-1.0 1.3-1.7 0-.8-.5-1.3-1.3-1.3-.9 0-1.4.6-1.5 1.6H9.0z"
            />
            <circle cx="12.6" cy="21.8" r="1.75" />
            <rect x="19.3" y="7.7" width="3.3" height="10.2" rx="1.4" />
            <circle cx="20.95" cy="21.8" r="1.75" />
          </g>
        );
      case 'mistake':
        // Bold "?" glyph
        return (
          <g fill={fg}>
            <path
              d="M11.1 11.6c.2-2.7 2.2-4.4 5.1-4.4 2.9 0 4.9 1.6 4.9 4.0 0 1.7-.9 2.9-2.4 3.8-1.1.7-1.4 1.2-1.4 2.3v.6h-3.2v-.9c0-1.7.6-2.8 2.0-3.7 1.1-.7 1.6-1.2 1.6-2.0 0-1.0-.7-1.6-1.7-1.6-1.1 0-1.7.7-1.8 1.9h-3.1z"
            />
            <circle cx="15.7" cy="22.1" r="2.2" />
          </g>
        );
      case 'miss':
        // Bold crisp "✕" glyph
        return (
          <g stroke={fg} strokeWidth="3.5" strokeLinecap="round">
            <line x1="10.4" y1="10.4" x2="21.6" y2="21.6" />
            <line x1="21.6" y1="10.4" x2="10.4" y2="21.6" />
          </g>
        );
      case 'blunder':
        // Bold double question mark "??"
        return (
          <g fill={fg}>
            <path
              d="M6.8 11.6c.2-2.2 1.7-3.6 3.9-3.6 2.2 0 3.7 1.3 3.7 3.2 0 1.3-.6 2.2-1.8 2.9-.9.5-1.2 1.0-1.2 1.9v.5H8.9v-.7c0-1.4.4-2.3 1.6-3.0.8-.5 1.2-.9 1.2-1.6 0-.7-.5-1.2-1.2-1.2-.8 0-1.3.5-1.4 1.6H6.8z"
            />
            <circle cx="10.2" cy="21.6" r="1.75" />
            <path
              d="M16.9 11.6c.2-2.2 1.7-3.6 3.9-3.6 2.2 0 3.7 1.3 3.7 3.2 0 1.3-.6 2.2-1.8 2.9-.9.5-1.2 1.0-1.2 1.9v.5h-2.5v-.7c0-1.4.4-2.3 1.6-3.0.8-.5 1.2-.9 1.2-1.6 0-.7-.5-1.2-1.2-1.2-.8 0-1.3.5-1.4 1.6h-2.3z"
            />
            <circle cx="20.3" cy="21.6" r="1.75" />
          </g>
        );
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      className={className}
      role="img"
      aria-label={meta.label}
      style={{
        display: 'inline-block',
        flexShrink: 0,
        filter: withShadow ? 'drop-shadow(0 2px 4px rgba(0, 0, 0, 0.55))' : undefined,
      }}
    >
      <circle cx="16" cy="16" r="15" fill={meta.color} stroke="rgba(0,0,0,0.22)" strokeWidth="1" />
      {renderGlyph()}
    </svg>
  );
};
