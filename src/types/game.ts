import type { GameMode, OfflineQuestion } from '../utils/offlineGame';

export type GameHistoryItem = Pick<OfflineQuestion,
  'targetCity' | 'promptText' | 'correctAnswer' | 'lineInfos' | 'networkPaths' | 'networkStops' |
  'targetPoint' | 'fallbackCenter' | 'countyWindow'
> & {
  questionNum: number;
  mode: GameMode;
  province?: string;
  userAnswer: string;
  isCorrect: boolean;
  timedOut?: boolean;
};

export type UnansweredQuestion = Omit<GameHistoryItem, 'userAnswer' | 'isCorrect' | 'timedOut'>;
