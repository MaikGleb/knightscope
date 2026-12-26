export type PieceColor = 'w' | 'b';

export type BoardThemeId = 'green' | 'walnut' | 'slate';

export type MoveClassification =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'forced'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export interface WdlStats {
  /** Permille 0..1000 from White's perspective */
  win: number;
  draw: number;
  loss: number;
}

export interface EvalScore {
  /** Centipawns from White's perspective (+ = White better, - = Black better) */
  cp: number | null;
  /** Mate in N moves from White's perspective (+ = White mates, - = Black mates) */
  mate: number | null;
  /** White winning probability 0..100 (50 = equal) */
  winProbWhite: number;
  /** Optional Stockfish NNUE WDL from White's perspective */
  wdl?: WdlStats;
}

export interface EngineLine {
  multipv: number;
  depth: number;
  uci: string;
  san: string;
  from: string;
  to: string;
  promotion?: string;
  pvUci: string[];
  pvSan: string[];
  score: EvalScore;
}

export interface SuggestedMove {
  rank: 1 | 2 | 3;
  uci: string;
  san: string;
  from: string;
  to: string;
  promotion?: string;
  pvSan: string[];
  score: EvalScore;
  depth: number;
  /** Present when Human Mode is active */
  humanTag?: string;
  /** Estimated human preference % among top candidates in Human Mode */
  humanLikelihood?: number;
  /** Whether this move is from opening book theory */
  isBook?: boolean;
}

export interface MoveRating {
  classification: MoveClassification;
  expectedPointsLost: number; // 0..1
  winProbBefore: number; // mover's perspective 0..100
  winProbAfter: number; // mover's perspective 0..100
  bestMoveSan?: string;
  bestMoveUci?: string;
  reason: string;
  /** True while engine is still deepening the evaluation */
  preliminary?: boolean;
}

export interface PositionTruth {
  fen: string;
  depth: number;
  score: EvalScore;
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  secondBestScore: EvalScore | null;
  legalMoveCount: number;
}

export interface HistoryNode {
  /** Ply index: 0 = initial position, 1 = after White's 1st move, etc. */
  ply: number;
  fen: string;
  /** Move that led to this position (undefined for ply 0) */
  uci?: string;
  san?: string;
  from?: string;
  to?: string;
  color?: PieceColor;
  captured?: string;
  isCheck?: boolean;
  isCheckmate?: boolean;
  openingName?: string;
  rating?: MoveRating;
  truth?: PositionTruth;
}

export interface AnalysisSettings {
  /** 400 to 3200 (3200 = Max Stockfish strength) */
  elo: number;
  /** When enabled, top 3 suggestions are transformed to human-like moves for the selected ELO */
  humanMode: boolean;
  boardTheme: BoardThemeId;
  showArrows: boolean;
  showMoveBadges: boolean;
  autoFlip: boolean;
  soundEnabled: boolean;
}

export interface BoardTheme {
  id: BoardThemeId;
  name: string;
  light: string;
  dark: string;
  coordLight: string;
  coordDark: string;
  lastMoveLight: string;
  lastMoveDark: string;
  selectedLight: string;
  selectedDark: string;
}

export const BOARD_THEMES: Record<BoardThemeId, BoardTheme> = {
  green: {
    id: 'green',
    name: 'Tournament Green',
    light: '#eeeed2',
    dark: '#769656',
    coordLight: '#769656',
    coordDark: '#eeeed2',
    lastMoveLight: '#f6f669',
    lastMoveDark: '#baca2b',
    selectedLight: '#f5f682',
    selectedDark: '#b9ca43',
  },
  walnut: {
    id: 'walnut',
    name: 'Classic Walnut',
    light: '#f0d9b5',
    dark: '#b58863',
    coordLight: '#b58863',
    coordDark: '#f0d9b5',
    lastMoveLight: '#cdd26a',
    lastMoveDark: '#aaa23a',
    selectedLight: '#d9df72',
    selectedDark: '#b8af44',
  },
  slate: {
    id: 'slate',
    name: 'Slate Blue',
    light: '#dee3e6',
    dark: '#8ca2ad',
    coordLight: '#687e8a',
    coordDark: '#eef2f4',
    lastMoveLight: '#c3d8e8',
    lastMoveDark: '#7ca7c7',
    selectedLight: '#aed2f0',
    selectedDark: '#6b9ec9',
  },
};

export interface ClassificationMeta {
  id: MoveClassification;
  label: string;
  symbol: string;
  color: string;
  bgTint: string;
  description: string;
}

export const CLASSIFICATION_META: Record<MoveClassification, ClassificationMeta> = {
  brilliant: {
    id: 'brilliant',
    label: 'Brilliant',
    symbol: '!!',
    color: '#1baca6',
    bgTint: 'rgba(27, 172, 166, 0.16)',
    description: 'A daring material sacrifice that creates or preserves a winning edge.',
  },
  great: {
    id: 'great',
    label: 'Great',
    symbol: '!',
    color: '#5c8bb0',
    bgTint: 'rgba(92, 139, 176, 0.18)',
    description: 'The only critical move that holds the position or seizes the initiative.',
  },
  best: {
    id: 'best',
    label: 'Best',
    symbol: '★',
    color: '#81b64c',
    bgTint: 'rgba(129, 182, 76, 0.16)',
    description: 'The strongest move in the position.',
  },
  excellent: {
    id: 'excellent',
    label: 'Excellent',
    symbol: '✓',
    color: '#96bc4b',
    bgTint: 'rgba(150, 188, 75, 0.15)',
    description: 'Nearly as strong as the best engine move.',
  },
  good: {
    id: 'good',
    label: 'Good',
    symbol: '✓',
    color: '#7da077',
    bgTint: 'rgba(125, 160, 119, 0.15)',
    description: 'A solid, playable move with only minor inaccuracy.',
  },
  book: {
    id: 'book',
    label: 'Book',
    symbol: 'B',
    color: '#a88865',
    bgTint: 'rgba(168, 136, 101, 0.18)',
    description: 'Established opening theory.',
  },
  forced: {
    id: 'forced',
    label: 'Forced',
    symbol: '→',
    color: '#889e83',
    bgTint: 'rgba(136, 158, 131, 0.16)',
    description: 'The only legal move available.',
  },
  inaccuracy: {
    id: 'inaccuracy',
    label: 'Inaccuracy',
    symbol: '?!',
    color: '#f7c631',
    bgTint: 'rgba(247, 198, 49, 0.16)',
    description: 'A slight slip that gives the opponent better chances.',
  },
  mistake: {
    id: 'mistake',
    label: 'Mistake',
    symbol: '?',
    color: '#e58f2a',
    bgTint: 'rgba(229, 143, 42, 0.16)',
    description: 'A clear error that significantly worsens your position.',
  },
  miss: {
    id: 'miss',
    label: 'Miss',
    symbol: '✕',
    color: '#ff7769',
    bgTint: 'rgba(255, 119, 105, 0.17)',
    description: 'Missed a concrete tactical blow or winning punishment.',
  },
  blunder: {
    id: 'blunder',
    label: 'Blunder',
    symbol: '??',
    color: '#ca3431',
    bgTint: 'rgba(202, 52, 49, 0.18)',
    description: 'A critical error that drops material or throws away the game.',
  },
};
