import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameFeedback, GameQuestionData, GameState } from '../../types/game';

export function useGameClockState() {
  const [gameTimeLeft, setGameTimeLeft] = useState<number | null>(null);
  const [contestTimeLeft, setContestTimeLeft] = useState<number | null>(null);
  const [gameTimedOut, setGameTimedOut] = useState(false);
  const gameTimeRemainingMsRef = useRef<number | null>(null);
  const gameDeadlineRef = useRef<number | null>(null);
  const contestDeadlineRef = useRef<number | null>(null);
  const gameTimedOutRef = useRef(false);
  const questionShownAtRef = useRef<number | null>(null);
  const [gameElapsedMs, setGameElapsedMs] = useState(0);
  const totalTimeLimitRef = useRef<number | null>(null);
  const recordQuestionTime = useCallback((submittedAt: number, deadline: number | null) => {
    const shownAt = questionShownAtRef.current;
    questionShownAtRef.current = null;
    const contestDeadline = contestDeadlineRef.current;
    if (contestDeadline !== null && totalTimeLimitRef.current !== null) {
      const endedAt = Math.min(submittedAt, deadline ?? submittedAt, contestDeadline);
      setGameElapsedMs(Math.max(0, endedAt - (contestDeadline - totalTimeLimitRef.current * 1000)));
      return;
    }
    if (shownAt === null) return;
    const elapsed = Math.max(0, Math.min(submittedAt, deadline ?? submittedAt) - shownAt);
    setGameElapsedMs(total => total + elapsed);
  }, []);
  return {
    gameTimeLeft, setGameTimeLeft, contestTimeLeft, setContestTimeLeft, gameTimedOut, setGameTimedOut,
    gameTimeRemainingMsRef, gameDeadlineRef, contestDeadlineRef, gameTimedOutRef,
    questionShownAtRef, gameElapsedMs, setGameElapsedMs, totalTimeLimitRef, recordQuestionTime,
  };
}

type ClockBindings = Pick<ReturnType<typeof useGameClockState>,
  'totalTimeLimitRef' | 'contestDeadlineRef' | 'gameTimedOutRef' | 'gameTimeRemainingMsRef' |
  'questionShownAtRef' | 'gameDeadlineRef' | 'setContestTimeLeft' | 'setGameTimeLeft'>;

export function useGameClock({
  gameState, gameLoading, gameQuestionData, gameFeedback, finishGameOnTimeout,
  totalTimeLimitRef, contestDeadlineRef, gameTimedOutRef, gameTimeRemainingMsRef,
  questionShownAtRef, gameDeadlineRef, setContestTimeLeft, setGameTimeLeft,
}: ClockBindings & {
  gameState: GameState;
  gameLoading: boolean;
  gameQuestionData: GameQuestionData | null;
  gameFeedback: GameFeedback | null;
  finishGameOnTimeout: (contestExpired?: boolean) => void;
}) {
  useEffect(() => {
    if (gameState !== 'playing' || totalTimeLimitRef.current === null || gameFeedback?.correct === false) return;
    const tick = () => {
      const deadline = contestDeadlineRef.current;
      if (deadline === null || gameTimedOutRef.current) return;
      const remaining = Math.max(0, deadline - Date.now());
      setContestTimeLeft(Math.ceil(remaining / 1000));
      if (remaining === 0) finishGameOnTimeout(true);
    };
    tick();
    const interval = window.setInterval(tick, 200);
    return () => window.clearInterval(interval);
  }, [gameState, gameFeedback?.correct, finishGameOnTimeout]);

  // Use a deadline so background-tab throttling cannot extend the challenge.
  // Loading questions pauses the clock; each new question keeps the same budget.
  useEffect(() => {
    const budget = gameTimeRemainingMsRef.current;
    if (gameState !== 'playing' || gameLoading || !gameQuestionData || budget === null || gameTimedOutRef.current) return;
    const deadline = (questionShownAtRef.current ?? Date.now()) + budget;
    gameDeadlineRef.current = deadline;
    const tick = () => {
      if (questionShownAtRef.current === null) return;
      const remaining = Math.max(0, deadline - Date.now());
      setGameTimeLeft(Math.ceil(remaining / 1000));
      if (remaining === 0) finishGameOnTimeout();
    };
    tick();
    const interval = window.setInterval(tick, 200);
    return () => {
      window.clearInterval(interval);
      gameDeadlineRef.current = null;
    };
  }, [gameState, gameLoading, gameQuestionData, finishGameOnTimeout]);
}
