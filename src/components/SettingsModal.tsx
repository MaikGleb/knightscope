import React from 'react';
import { Brain, Cpu, Sliders, Volume2, X } from 'lucide-react';
import {
  BOARD_THEMES,
  CLASSIFICATION_META,
  type AnalysisSettings,
  type BoardThemeId,
  type MoveClassification,
} from '../types/chess';
import { getEloCategory } from '../engine/evaluation';
import { MoveBadgeIcon } from './MoveBadgeIcon';

interface SettingsModalProps {
  open: boolean;
  settings: AnalysisSettings;
  onUpdate: (patch: Partial<AnalysisSettings>) => void;
  onClose: () => void;
}

const ELO_PRESETS = [600, 1000, 1400, 1800, 2200, 2600, 3200];

const LEGEND_ORDER: MoveClassification[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'forced',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  onUpdate,
  onClose,
}) => {
  if (!open) return null;

  const eloCategory = getEloCategory(settings.elo);

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Engine and board settings">
      <div className="settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <div className="settings-title-wrap">
            <Sliders size={18} />
            <h2>Engine &amp; Board Settings</h2>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close settings">
            <X size={18} />
          </button>
        </div>

        <div className="settings-body">
          {/* 1. Engine ELO Control */}
          <div className="settings-section">
            <div className="settings-section-head">
              <div className="settings-label-group">
                <Cpu size={16} />
                <span>Engine Strength (ELO)</span>
              </div>
              <div className="elo-readout-pill">
                <span className="elo-readout-num">
                  {settings.elo >= 3200 ? '3200 (Max)' : settings.elo}
                </span>
                <span className="elo-readout-cat">{eloCategory}</span>
              </div>
            </div>

            <div className="elo-slider-wrap">
              <input
                type="range"
                min={400}
                max={3200}
                step={50}
                value={settings.elo}
                onChange={(e) => onUpdate({ elo: Number(e.target.value) })}
                className="elo-slider"
                aria-label="Chess engine ELO rating"
              />
              <div className="elo-scale-marks">
                <span>400</span>
                <span>1100</span>
                <span>1800</span>
                <span>2500</span>
                <span>Max</span>
              </div>
            </div>

            <div className="elo-presets-row">
              {ELO_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`elo-preset-btn ${settings.elo === preset ? 'is-selected' : ''}`}
                  onClick={() => onUpdate({ elo: preset })}
                >
                  {preset === 3200 ? 'Max' : preset}
                </button>
              ))}
            </div>
          </div>

          {/* 2. Human Mode Toggle Card */}
          <div className={`human-mode-card ${settings.humanMode ? 'is-enabled' : ''}`}>
            <div className="human-mode-info">
              <div className="human-mode-title">
                <Brain size={18} />
                <span>Human Mode</span>
                {settings.humanMode && <span className="active-tag">ACTIVE</span>}
              </div>
              <p className="human-mode-desc">
                Adapts the 3 suggested moves to realistic human choices at your selected ELO — prioritizing
                popular opening theory, natural development, castling, clear recaptures, and practical attacks
                over obscure computer-only lines.
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.humanMode}
              className={`toggle-switch ${settings.humanMode ? 'is-on' : ''}`}
              onClick={() => onUpdate({ humanMode: !settings.humanMode })}
            >
              <span className="toggle-knob" />
            </button>
          </div>

          {/* 3. Board Theme Picker */}
          <div className="settings-section">
            <div className="settings-section-head">
              <span className="settings-label-text">Board Theme</span>
            </div>
            <div className="theme-swatches-row">
              {(Object.keys(BOARD_THEMES) as BoardThemeId[]).map((id) => {
                const theme = BOARD_THEMES[id];
                const isSelected = settings.boardTheme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`theme-swatch-btn ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => onUpdate({ boardTheme: id })}
                  >
                    <span className="theme-mini-grid">
                      <span style={{ background: theme.light }} />
                      <span style={{ background: theme.dark }} />
                      <span style={{ background: theme.dark }} />
                      <span style={{ background: theme.light }} />
                    </span>
                    <span className="theme-swatch-name">{theme.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Display & Audio Preferences */}
          <div className="settings-section">
            <div className="settings-section-head">
              <span className="settings-label-text">Display &amp; Audio</span>
            </div>
            <div className="toggles-grid">
              <label className="setting-row-toggle">
                <span>Show Top 3 Move Arrows</span>
                <input
                  type="checkbox"
                  checked={settings.showArrows}
                  onChange={(e) => onUpdate({ showArrows: e.target.checked })}
                />
              </label>

              <label className="setting-row-toggle">
                <span>Show Rating Icon on Board</span>
                <input
                  type="checkbox"
                  checked={settings.showMoveBadges}
                  onChange={(e) => onUpdate({ showMoveBadges: e.target.checked })}
                />
              </label>

              <label className="setting-row-toggle">
                <span>Auto-Flip Board Each Turn</span>
                <input
                  type="checkbox"
                  checked={settings.autoFlip}
                  onChange={(e) => onUpdate({ autoFlip: e.target.checked })}
                />
              </label>

              <label className="setting-row-toggle">
                <span className="inline-icon-label">
                  <Volume2 size={14} /> Move Sound Effects
                </span>
                <input
                  type="checkbox"
                  checked={settings.soundEnabled}
                  onChange={(e) => onUpdate({ soundEnabled: e.target.checked })}
                />
              </label>
            </div>
          </div>

          {/* 5. Chess.com Move Rating Legend */}
          <div className="settings-section">
            <div className="settings-section-head">
              <span className="settings-label-text">Move Rating Icons</span>
            </div>
            <div className="rating-legend-grid">
              {LEGEND_ORDER.map((cls) => {
                const meta = CLASSIFICATION_META[cls];
                return (
                  <div key={cls} className="legend-item" title={meta.description}>
                    <MoveBadgeIcon classification={cls} size={20} />
                    <span className="legend-label">{meta.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
