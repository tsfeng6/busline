import { dailyQuestionScore, type DailyGradeResult, type DailyPick } from '../../utils/dailyPlan';
import { drawingQuestion } from '../../utils/drawingQuestion';
import { isDrawing, quizMode, drawingPass, CHALLENGE_TOTAL_TIME_SECONDS, challengeCities, challengeExclusionFactor, challengeProvinceLabel, questionRules, stageAt, availableGroups, roundMode, rounded, type Run, type Mode } from '../../utils/provinceChallenge';
import { challengeQuestion } from '../../utils/challengeQuestion';
import { routeEditRequest } from '../../utils/routeEditClient';
import { useGameCatalog } from './useGameCatalog';
import { useGameClock, useGameClockState } from './useGameClock';
import {
  gameLobbyReducer,
  gameReviewReducer,
  initialGameLobbyState,
  initialGameReviewState,
  makeLobbySetter,
  makeReviewSetter,
} from './gameSessionReducer';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ContestRegionId } from '../../components/GameLobby';
import type { GameFeedback, GameHint, GameHistoryItem, GameQuestionData, GameState, UnansweredQuestion } from '../../types/game';
import type { MapMode } from '../../types/map';
import type { CityDataset } from '../../utils/cityDataset';
import type { PublishedCity } from '../../utils/localTransit';
import type { GameMode, OfflineQuestion } from '../../utils/offlineGame';
import type { RankedPuzzle } from '../../utils/rankedGame';
import { isGameAnswerCorrect } from '../../utils/gameAnswers';
import { getGameHint, isGameHintComplete } from '../../utils/gameHint';
import { getContestTotalTime } from '../../utils/gameTimer';
import { gameAccountEnabled, type GameAccount } from '../../utils/gameAccount';
import { isCombinedArea, contests, contestTagGroups, contestRules, contestPrompts, type ContestRules } from '../../utils/contestRules';
import { loadPublishedCities, loadGameCity, loadGameCityImage } from '../../utils/publishedTransit';

let loadedDrawContestQuestion: typeof import('../../utils/contestDrawing').drawContestQuestion | undefined;
const createSimulationQuestion: typeof import('../../utils/simulationQuestion').createSimulationQuestion = async (...args) => {
  const [simMod, drawMod] = await Promise.all([
    import('../../utils/simulationQuestion'),
    import('../../utils/contestDrawing'),
  ]);
  loadedDrawContestQuestion = drawMod.drawContestQuestion;
  return simMod.createSimulationQuestion(...args);
};
const drawContestQuestion: typeof import('../../utils/contestDrawing').drawContestQuestion = (...args) => {
  if (!loadedDrawContestQuestion) throw Error('绘图模块尚未加载');
  return loadedDrawContestQuestion(...args);
};

type GameSessionOptions = {
  gamePage: boolean;
  gameAccount: GameAccount | null;
  gameAccessToken: string;
  readMapMode: () => MapMode;
  setMapMode: (mode: MapMode) => void;
  clearMapStateForMinigame: () => void;
  resetQuestionMap: () => void;
  resetCountyMask: () => void;
  clearGameOverlays: () => void;
  openSignIn: () => void;
};

export function useGameSession({
  gamePage, gameAccount, gameAccessToken, readMapMode, setMapMode, clearMapStateForMinigame,
  resetQuestionMap, resetCountyMask, clearGameOverlays, openSignIn,
}: GameSessionOptions) {
  const [lobby, dispatchLobby] = useReducer(gameLobbyReducer, initialGameLobbyState);
  const {
    gameDivision, contestRegion, contest, contestTags, simulationMode, simulationTags,
    gameMode, gameCity, gameProvince, gameCountyProvince,
  } = lobby;
  const {
    setGameDivision, setContestRegion, setContest, setContestTags, setSimulationMode, setSimulationTags,
    setGameMode, setGameCity, setGameProvince, setGameCountyProvince,
  } = useMemo(() => ({
    setGameDivision: makeLobbySetter(dispatchLobby, 'gameDivision'),
    setContestRegion: makeLobbySetter(dispatchLobby, 'contestRegion'),
    setContest: makeLobbySetter(dispatchLobby, 'contest'),
    setContestTags: makeLobbySetter(dispatchLobby, 'contestTags'),
    setSimulationMode: makeLobbySetter(dispatchLobby, 'simulationMode'),
    setSimulationTags: makeLobbySetter(dispatchLobby, 'simulationTags'),
    setGameMode: makeLobbySetter(dispatchLobby, 'gameMode'),
    setGameCity: makeLobbySetter(dispatchLobby, 'gameCity'),
    setGameProvince: makeLobbySetter(dispatchLobby, 'gameProvince'),
    setGameCountyProvince: makeLobbySetter(dispatchLobby, 'gameCountyProvince'),
  }), []);
  useEffect(() => {
    if (gamePage) document.title = '巴士猜线';
  }, [gamePage]);
  const showMinigameModal = gamePage;
  const [gameState, setGameState] = useState<GameState>('menu');
  const [gameLoading, setGameLoading] = useState(false);
  const [gameScore, setGameScore] = useState(0);
  const [gameAuthMessage, setGameAuthMessage] = useState('');
  const [gameLaunchAnimation, setGameLaunchAnimation] = useState(false);

  const [gameDataError, setGameDataError] = useState('');
  const { gameCatalog, gameCatalogLoading, gameCatalogError, gameProvinces, gameCities, countyProvinces } = useGameCatalog({
    enabled: showMinigameModal, gameCity, gameProvince, setGameCity, setGameProvince, setGameCountyProvince,
  });
  const {
    gameTimeLeft, setGameTimeLeft, contestTimeLeft, setContestTimeLeft, gameTimedOut, setGameTimedOut,
    gameTimeRemainingMsRef, gameDeadlineRef, contestDeadlineRef, gameTimedOutRef,
    questionShownAtRef, gameElapsedMs, setGameElapsedMs, totalTimeLimitRef, recordQuestionTime,
  } = useGameClockState();
  const [playedContestTags, setPlayedContestTags] = useState<ReturnType<typeof contestTagGroups>[number]['tags']>([]);
  const gameScoreRef = useRef(0);
  const [gameHints, setGameHints] = useState({ remaining: 7, usedOnQuestion: 0 });
  const gameRulesRef = useRef<ContestRules | null>(null);
  const questionAbortRef = useRef<AbortController | null>(null);
  const gameRunDataRef = useRef<{
    catalog?: PublishedCity[];
    snapshot?: { city: string; data: CityDataset };
  } | null>(null);
  const [localGameDrawing, setLocalGameDrawing] = useState<RankedPuzzle['drawing'] | null>(null);
  const [amapGameDrawing, setAmapGameDrawing] = useState<RankedPuzzle['drawing'] | null>(null);
  const gameAnswerPanelRef = useRef<HTMLDivElement>(null);
  const accessibilityContextRef = useRef<OfflineQuestion['contextPaths']>(undefined);
  const [gameHint, setGameHint] = useState<GameHint | null>(null);
  const [adminQuizAnswer, setAdminQuizAnswer] = useState('');
  const handleGameHint = () => {
    const question = currentGameQuestionRef.current;
    if (!question || question.drawingMode || gameState !== 'playing' || gameLoading || gameFeedback
      || gameHints.remaining <= 0 || gameHint?.complete || gameTimedOutRef.current) return;
    const used = gameHints.usedOnQuestion + 1;
    if (question.mode === 'accessibility') {
      if (used === 1) {
        void import('../../utils/contestDrawing').then(({ drawContestQuestion }) => {
          setLocalGameDrawing(drawContestQuestion({
            ...question, options: [], isFillIn: false, showStops: gameRulesRef.current?.showStops,
            contextPaths: accessibilityContextRef.current,
          }, question.mode));
        });
      } else {
        setMapMode('normal');
      }
      setGameHint({ text: used === 1 ? '已显示周边线路图' : '已显示完整地图底图', complete: used === 2 });
    } else {
      setGameHint({ text: getGameHint(question.correctAnswer, used), complete: isGameHintComplete(question.correctAnswer, used) });
    }
    setGameHints({ remaining: gameHints.remaining - 1, usedOnQuestion: used });
  };
  const [gameQuestionNum, setGameQuestionNum] = useState(1);
  const [gameQuestionData, setGameQuestionData] = useState<GameQuestionData | null>(null);
  const [gameUserInput, setGameUserInput] = useState('');
  const gameUserPickRef = useRef<DailyPick | undefined>(undefined);
  const setGameUserPick = useCallback((pick?: DailyPick) => {
    gameUserPickRef.current = pick;
  }, []);
  const [gameFeedback, setGameFeedback] = useState<GameFeedback | null>(null);
  const [gameHistory, setGameHistory] = useState<GameHistoryItem[]>([]);
  const currentGameQuestionRef = useRef<UnansweredQuestion | null>(null);
  const [review, dispatchReview] = useReducer(gameReviewReducer, initialGameReviewState);
  const {
    reviewIndex, reviewShowBasemap, reviewShowStops, reviewAutoPlay, reviewNetworkStatus, reviewHoveredStop,
  } = review;
  const {
    setReviewIndex, setReviewShowBasemap, setReviewShowStops, setReviewAutoPlay, setReviewNetworkStatus, setReviewHoveredStop,
  } = useMemo(() => ({
    setReviewIndex: makeReviewSetter(dispatchReview, 'reviewIndex'),
    setReviewShowBasemap: makeReviewSetter(dispatchReview, 'reviewShowBasemap'),
    setReviewShowStops: makeReviewSetter(dispatchReview, 'reviewShowStops'),
    setReviewAutoPlay: makeReviewSetter(dispatchReview, 'reviewAutoPlay'),
    setReviewNetworkStatus: makeReviewSetter(dispatchReview, 'reviewNetworkStatus'),
    setReviewHoveredStop: makeReviewSetter(dispatchReview, 'reviewHoveredStop'),
  }), []);
  const prevMapModeBeforeGameRef = useRef<'normal' | 'satellite' | 'blank' | null>(null);
  const gameSessionIdRef = useRef(0);
  const activeContestRef = useRef<{
    run: Run; scope: string; correctCount: number; submitting: boolean; saved: boolean;
  } | null>(null);
  const [contestSubmissionFailed, setContestSubmissionFailed] = useState(false);
  const contestResultLocked = gameState === 'gameover' && activeContestRef.current !== null && !activeContestRef.current.saved && !contestSubmissionFailed;
  const [contestBoardRevision, setContestBoardRevision] = useState(0);
  const isMinigameActiveRef = useRef(false);
  const saveContestResult = useCallback(() => {
    const contest = activeContestRef.current;
    if (!contest || contest.submitting || contest.saved) return;
    contest.submitting = true;
    setContestSubmissionFailed(false);
    setGameAuthMessage('正在记录排行榜成绩…');
    void routeEditRequest('/challenges/'+contest.run.challenge.id+'/finish', {
      method: 'POST', body: { token: contest.run.token, correct: contest.correctCount },
    })
      .then(() => {
        contest.saved = true;
        setContestBoardRevision(revision => revision + 1);
        if (activeContestRef.current === contest) setGameAuthMessage(contest.correctCount || gameScoreRef.current > 0 ? '已提交成绩，榜单保留最高分。' : '本局未得分。');
      }, (error: Error) => {
        if (activeContestRef.current !== contest) return;
        setGameAuthMessage(error.message);
        setContestSubmissionFailed(true);
      }).finally(() => { contest.submitting = false; });
  }, []);

  useEffect(() => {
    if (gameState !== 'playing') gameRunDataRef.current = null;
    if (gameState === 'gameover') saveContestResult();
  }, [gameState, saveContestResult]);

  const advanceDaily = useRef<()=>void>(()=>{});
  const finishGameOnTimeout = useCallback((contestExpired = false) => {
    if (gameTimedOutRef.current) return;
    const question = currentGameQuestionRef.current;
    if (!question && !contestExpired) return;
    currentGameQuestionRef.current = null;
    recordQuestionTime(Date.now(), contestExpired ? contestDeadlineRef.current : gameDeadlineRef.current);
    if (question) setGameHistory(previous => [...previous, { ...question, userAnswer: '', isCorrect: false, timedOut: true }]);
    if (!contestExpired && question && activeContestRef.current?.run.challenge.dailyCity && question.questionNum<5) {
      gameDeadlineRef.current=null;
      advanceDaily.current();
      return;
    }
    gameTimedOutRef.current = true;
    questionAbortRef.current?.abort();
    gameTimeRemainingMsRef.current = 0;
    gameDeadlineRef.current = null;
    gameSessionIdRef.current++;
    setGameTimeLeft(0);
    if (contestExpired) setContestTimeLeft(0);
    setGameTimedOut(true);
    setGameLoading(false);
    setGameFeedback(null);
    setConfirmQuitGame(false);
    setGameState('gameover');
  }, [recordQuestionTime]);

  useGameClock({
    gameState, gameLoading, gameQuestionData, gameFeedback, finishGameOnTimeout,
    totalTimeLimitRef, contestDeadlineRef, gameTimedOutRef, gameTimeRemainingMsRef,
    questionShownAtRef, gameDeadlineRef, setContestTimeLeft, setGameTimeLeft,
  });

  const [confirmQuitGame, setConfirmQuitGame] = useState(false);
  const [bestRecords, setBestRecords] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(localStorage.getItem('busline_simulation_tag_records') ?? '{}') ?? {};
    } catch {
      return {};
    }
  });
  const simulationKey = JSON.stringify([
    simulationMode, simulationMode === 'county' ? gameCountyProvince : simulationMode === 'city' ? '全国' : gameCity,
    [...simulationTags].sort(),
  ]);

  const restoreMapAfterMinigame = () => {
    resetCountyMask();
    if (prevMapModeBeforeGameRef.current) {
      setMapMode(prevMapModeBeforeGameRef.current);
      prevMapModeBeforeGameRef.current = null;
    }
    clearGameOverlays();
  };

  const returnToMinigameMenu = () => {
    if (contestResultLocked) return;
    questionAbortRef.current?.abort();
    gameRunDataRef.current = null;
    currentGameQuestionRef.current = null;
    setAdminQuizAnswer('');
    setLocalGameDrawing(null);
    gameSessionIdRef.current++;
    activeContestRef.current = null;
    contestDeadlineRef.current = null;
    setGameHint(null);
    isMinigameActiveRef.current = false;
    setConfirmQuitGame(false);
    setGameState('menu');
    setGameLoading(false);
    setGameQuestionData(null);
    setGameFeedback(null);
    setGameUserInput('');
    setReviewAutoPlay(false);
    setReviewHoveredStop(null);
    restoreMapAfterMinigame();
  };

  const startMinigameReview = () => {
    if (contestResultLocked || gameHistory.length === 0) return;
    isMinigameActiveRef.current = true;
    clearMapStateForMinigame();
    if (!prevMapModeBeforeGameRef.current) {
      prevMapModeBeforeGameRef.current = readMapMode();
    }
    setConfirmQuitGame(false);
    setReviewIndex(0);
    setReviewAutoPlay(false);
    setReviewHoveredStop(null);
    setGameState('review');
  };

  useEffect(() => {
    isMinigameActiveRef.current = showMinigameModal && (gameState === 'playing' || gameState === 'review');
  }, [showMinigameModal, gameState]);

  useEffect(() => {
    if (!showMinigameModal || gameState !== 'review' || !reviewAutoPlay) return;
    if (reviewIndex >= gameHistory.length - 1) {
      setReviewAutoPlay(false);
      return;
    }
    const timer = setTimeout(() => {
      setReviewIndex(idx => Math.min(gameHistory.length - 1, idx + 1));
    }, 3500);
    return () => clearTimeout(timer);
  }, [showMinigameModal, gameState, reviewAutoPlay, reviewIndex, gameHistory.length]);

  const startMinigame = (
    mode: GameMode,
    city: string,
    province?: string,
    competitive = false, run?: Run,
  ) => {
    if (competitive && !run) return;
    if (contestResultLocked || gameLoading || (gameState === 'playing' && isMinigameActiveRef.current)) return;
    const tags = run ? run.tags : isCombinedArea(city)
      ? simulationTags.filter(id => id !== 'all-city') : simulationTags;
    const rules = run ? questionRules(run,1) : contestRules(mode, tags);
    const activeProv = province ?? (mode === 'county' ? gameCountyProvince : gameProvince);
    if (competitive && (!gameAccountEnabled || !gameAccount || !gameAccessToken)) {
      openSignIn();
      return;
    }
    gameSessionIdRef.current++;
    gameRunDataRef.current = {
      catalog: !gameCatalogLoading && !gameCatalogError && gameCatalog.length ? gameCatalog : undefined,
    };
    activeContestRef.current = run ? {
      run, scope: challengeProvinceLabel(run.challenge), correctCount: 0, submitting: false, saved: false,
    } : null;
    setGameDataError('');
    setGameHint(null);
    setContestSubmissionFailed(false);
    setGameAuthMessage(competitive ? '' : '本局成绩仅保存在本机。');
    setGameLaunchAnimation(true);
    window.setTimeout(() => setGameLaunchAnimation(false), 1150);
    isMinigameActiveRef.current = true;
    if (!prevMapModeBeforeGameRef.current) prevMapModeBeforeGameRef.current = readMapMode();
    clearMapStateForMinigame();
    setGameMode(mode);
    gameRulesRef.current = rules;
    setLocalGameDrawing(null);
    if (!competitive) setGameCity(city);
    const timeLimit = rules.timeLimit;
    contestDeadlineRef.current = null;
    totalTimeLimitRef.current = run ? run.challenge.design ? run.challenge.design.minutes*60 : CHALLENGE_TOTAL_TIME_SECONDS : getContestTotalTime(mode, competitive);
    setContestTimeLeft(totalTimeLimitRef.current);
    gameTimeRemainingMsRef.current = competitive && !rules.perQuestion ? null : timeLimit * 1000;
    gameDeadlineRef.current = null;
    gameTimedOutRef.current = false;
    setGameTimedOut(false);
    setGameTimeLeft(gameTimeRemainingMsRef.current === null ? null : timeLimit);
    setGameState('playing');
    gameScoreRef.current = 0;
    questionShownAtRef.current = null;
    setGameElapsedMs(0);
    setPlayedContestTags(run ? [
      ...availableGroups(run.challenge).flatMap(g => g.tags).filter(tag => run.tags.includes(tag.id)),
      ...(run.excluded.length ? [{
        id: 'excluded-cities',
        label: `排除 ${run.excluded.length} 城`,
        factor: challengeExclusionFactor(run.excluded.length, challengeCities(run.challenge).length),
      }] : []),
    ] : contestTagGroups(mode).flatMap(group => group.tags.filter(tag => tags.includes(tag.id))));
    setGameScore(0);
    setGameHints({ remaining: rules.hintLimit, usedOnQuestion: 0 });
    setGameQuestionNum(1);
    setGameFeedback(null);
    setGameUserInput('');
    setGameQuestionData(null);
    setGameHistory([]);
    currentGameQuestionRef.current = null;
    setReviewIndex(0);
    setReviewAutoPlay(false);
    setReviewHoveredStop(null);
    setMapMode(rules.showBasemap ? 'normal' : 'blank');
    void generateQuestion(mode, city, 1, undefined, activeProv);
  };

  const generateQuestion = async (
    mode: GameMode, city: string,
    qNum: number, prevAnswer?: string, provinceOverride?: string
  ) => {
    const run = activeContestRef.current?.run;
    const selected = run && roundMode(run,qNum-1);
    const drawingMode = selected && isDrawing(selected) ? selected : undefined;
    if (run) {
      mode = quizMode(roundMode(run,qNum-1));
      setGameMode(mode);
      gameRulesRef.current = questionRules(run,qNum);
      const limit = gameRulesRef.current.hintLimit;
      setGameHints(prev => ({...prev,remaining: Math.min(limit,prev.remaining)}));
      setMapMode(drawingMode || gameRulesRef.current.showBasemap ? 'normal' : 'blank');
    }
    const rules = gameRulesRef.current;
    const runData = gameRunDataRef.current;
    if (!rules || !runData) return;
    const contestExpired = () => contestDeadlineRef.current !== null && Date.now() >= contestDeadlineRef.current;
    if (contestExpired()) {
      finishGameOnTimeout(true);
      return;
    }
    questionAbortRef.current?.abort();
    const controller = new AbortController();
    questionAbortRef.current = controller;
    const sessionId = ++gameSessionIdRef.current;
    setGameHints(prev => ({ ...prev, usedOnQuestion: 0 }));
    accessibilityContextRef.current = undefined;
    if (mode === 'accessibility') setMapMode('blank');
    setGameHint(null);
    setAdminQuizAnswer('');
    setConfirmQuitGame(false);setGameLoading(true);
    resetQuestionMap();
    try {
      const contest = activeContestRef.current;
      const daily = run?.challenge.dailyCity;
      if (daily) loadedDrawContestQuestion=(await import('../../utils/contestDrawing')).drawContestQuestion;
      const catalog = runData.catalog ?? (daily ? [] : await loadPublishedCities());
      controller.signal.throwIfAborted();
      runData.catalog = catalog;
      const province = run ? '' : (mode === 'county' ? contest?.scope ?? provinceOverride ?? gameCountyProvince : gameProvince);
      const load = async (targetCity:string) => {
          // Large snapshots can exceed the shared map cache budget. Keep only
          // the most recent city for this run so consecutive questions can reuse it.
          if (runData.snapshot?.city === targetCity) return runData.snapshot.data;
          runData.snapshot = undefined;
          const data = await loadGameCity(targetCity);
          controller.signal.throwIfAborted();
          runData.snapshot = { city: targetCity, data };
          return data;
        };
      const draw = (target: string, pool: PublishedCity[]) => drawingMode
        ? drawingQuestion(target,load,controller.signal,prevAnswer ?? '',run?.challenge.design?.scope)
        : createSimulationQuestion(mode,target,province,rules,prevAnswer ?? '',pool,load,controller.signal,Math.random,
        mode === 'city' ? item => loadGameCityImage(item, controller.signal) : undefined, run?.challenge.design?.scope);
      const question = daily ? run?.dailyQuestions?.[qNum-1] : run ? await challengeQuestion(run, mode as Mode, catalog, controller.signal, draw)
        : await draw(contest?.scope ?? city,catalog);
      if (gameSessionIdRef.current !== sessionId) return;
      if(!question)throw Error('每日题目不完整，请重新开始。');
      const { contextPaths, networkImage, sourceRevision, options, isFillIn, route, ...review } = question as OfflineQuestion & {route?:import('../../utils/memoryRoute').MemoryRoute};
      if (mode === 'accessibility') accessibilityContextRef.current = contextPaths;
      const drawing = drawingMode ? null : drawContestQuestion(mode === 'accessibility' ? { ...question, contextPaths: undefined } : question, mode);
      if (contestExpired()) {
        finishGameOnTimeout(true);
        return;
      }
      const shownAt = Date.now();
      if (totalTimeLimitRef.current !== null && contestDeadlineRef.current === null) {
        contestDeadlineRef.current = shownAt + totalTimeLimitRef.current * 1000;
      }
      setLocalGameDrawing(drawing);
      currentGameQuestionRef.current = { ...review, drawingMode, questionNum: qNum, mode, province };
      if (rules.perQuestion) gameTimeRemainingMsRef.current = rules.timeLimit * 1000;
      const budget = gameTimeRemainingMsRef.current;
      setGameTimeLeft(budget === null ? null : Math.ceil(budget / 1000));
      questionShownAtRef.current = shownAt;
      const stage = run && stageAt(run.challenge,run,qNum).stage;
      const nextStage = run?.challenge.design?.stages.find(s=>s.from>qNum);
      const prefix = stage || nextStage
        ? `${stage?.name ?? '起步'} · ${rules.multiplier}×${nextStage ? ' · 距下一阶段 '+(nextStage.from-qNum)+' 题' : ''}　`
        : '';
      setGameQuestionData({ daily:!!daily,city:question.targetCity,drawing: route ? {route,city:question.targetCity,freehand:drawingMode==='freehand'} : undefined, options, isFillIn, promptText: prefix+(question.promptText || contestPrompts[mode]) });
    } catch(error:any) {
      if (gameSessionIdRef.current === sessionId) {
        if (contestExpired()) finishGameOnTimeout(true);
        else {
          controller.abort();
          if (activeContestRef.current?.correctCount) {
            setGameDataError(error.message);
            setGameState('gameover');
            return;
          }
          activeContestRef.current = null;
          contestDeadlineRef.current = null;
          setGameState('menu');
          isMinigameActiveRef.current = false;
          restoreMapAfterMinigame();
          setGameDataError(error.message || '读取题目失败，请稍后重试。');
        }
      }
    } finally {if(gameSessionIdRef.current===sessionId)setGameLoading(false);}
  };

  advanceDaily.current=()=>{
    setGameFeedback(null);
    setGameUserInput('');
    gameUserPickRef.current = undefined;
    const next=gameQuestionNum+1;
    setGameQuestionNum(next);
    void generateQuestion('line','',next);
  };

  const handleMinigameSubmit = (answer: string) => {
    if (!gameQuestionData || gameState !== 'playing' || gameLoading || gameFeedback !== null || gameTimedOutRef.current) return;
    const submittedAt = Date.now();
    if (contestDeadlineRef.current !== null && submittedAt >= contestDeadlineRef.current) {
      finishGameOnTimeout(true);
      return;
    }
    if (gameDeadlineRef.current !== null && submittedAt >= gameDeadlineRef.current) {
      finishGameOnTimeout();
      return;
    }
    const question = currentGameQuestionRef.current;
    if (!question) return;
    const submittedSessionId = gameSessionIdRef.current;
    currentGameQuestionRef.current = null;
    const rawUser = answer.trim();
    const rawCorrect = question.correctAnswer.trim();
    const questionElapsedMs = questionShownAtRef.current !== null ? Math.max(0, submittedAt - questionShownAtRef.current) : 0;
    const selectedPick = gameUserPickRef.current;
    gameUserPickRef.current = undefined;
    if (gameDeadlineRef.current !== null) gameTimeRemainingMsRef.current = Math.max(0, gameDeadlineRef.current - submittedAt);
    recordQuestionTime(submittedAt, gameDeadlineRef.current);

    const dailyContest = activeContestRef.current?.run.challenge.dailyCity ? activeContestRef.current : null;
    if (dailyContest) {
      const drawingRaw = question.drawingMode ? Number(rawUser) : undefined;
      const isCorrect = question.drawingMode
        ? Number(rawUser) >= drawingPass
        : isGameAnswerCorrect(rawUser, rawCorrect, gameQuestionData.isFillIn, gameMode, gameMode === 'line');
      const recorded = { ...question, userAnswer: question.drawingMode ? rawUser + ' 分' : rawUser, isCorrect };
      setGameHistory(previous => [...previous, recorded]);
      if (isCorrect) dailyContest.correctCount++;
      setGameFeedback({ correct: true, msg: '正在评分…' });

      const advanceAfter = (delayMs: number) => {
        setTimeout(() => {
          if (gameSessionIdRef.current !== submittedSessionId || gameTimedOutRef.current) return;
          setGameFeedback(null);
          setGameUserInput('');
          const cap = dailyContest.run.challenge.design?.limit ?? 5;
          if (gameQuestionNum >= cap) {
            setGameState('gameover');
            return;
          }
          const nextNum = gameQuestionNum + 1;
          setGameQuestionNum(nextNum);
          generateQuestion(gameMode!, gameCity, nextNum, rawCorrect);
        }, delayMs);
      };

      void routeEditRequest<DailyGradeResult>('/challenges/' + dailyContest.run.challenge.id + '/daily-grade', {
        method: 'POST',
        body: {
          token: dailyContest.run.token,
          questionIndex: question.questionNum - 1,
          answer: rawUser,
          pick: selectedPick,
          drawingScore: drawingRaw,
          elapsedMs: questionElapsedMs,
        },
      }).then((graded) => {
        if (gameSessionIdRef.current !== submittedSessionId || gameTimedOutRef.current) return;
        const nextTotal = graded.totalScore ?? (gameScoreRef.current + graded.score);
        gameScoreRef.current = nextTotal;
        setGameScore(rounded(nextTotal));
        let msg: string;
        if (question.drawingMode) {
          msg = `本题 +${graded.score} 分（绘制 ${graded.qualityScore} + 速度 ${graded.speedBonus}）`;
        } else if (graded.exact) {
          msg = `回答正确！+${graded.score} 分（准确 ${graded.qualityScore} + 速度 ${graded.speedBonus}）`;
        } else if (graded.distanceMeters !== null) {
          const distText = graded.distanceMeters >= 1000
            ? `${(graded.distanceMeters / 1000).toFixed(2)} 公里`
            : `${graded.distanceMeters} 米`;
          msg = `距离目标 ${distText} · +${graded.score} 分（正确答案：${rawCorrect}）`;
        } else {
          msg = `未匹配到有效位置 · +0 分（正确答案：${rawCorrect}）`;
        }
        setGameFeedback({ correct: graded.exact || graded.score >= 120, msg });
        advanceAfter(question.drawingMode ? 2400 : graded.exact ? 900 : 1800);
      }, () => {
        if (gameSessionIdRef.current !== submittedSessionId || gameTimedOutRef.current) return;
        const fallbackQuality = question.drawingMode
          ? Math.max(0, Math.min(1, Number(rawUser) / 100))
          : (isCorrect ? 1 : 0);
        const fallback = dailyQuestionScore(fallbackQuality, questionElapsedMs);
        gameScoreRef.current += fallback.score;
        setGameScore(rounded(gameScoreRef.current));
        setGameFeedback({
          correct: isCorrect,
          msg: isCorrect ? `回答正确！+${fallback.score} 分` : `正确答案是：${rawCorrect}`,
        });
        advanceAfter(question.drawingMode ? 2400 : 1500);
      });
      return;
    }

    const isCorrect = question.drawingMode ? Number(rawUser)>=drawingPass : isGameAnswerCorrect(rawUser, rawCorrect, gameQuestionData.isFillIn, gameMode, gameRulesRef.current?.range === 'unlimited' || !!activeContestRef.current?.run.challenge.design?.scope?.custom && gameMode==='line');
    const recorded = { ...question, userAnswer: question.drawingMode ? rawUser+" 分" : rawUser, isCorrect };
    setGameHistory(previous => [...previous, recorded]);

    if (isCorrect) {
      const newScore = gameScoreRef.current + (gameRulesRef.current?.multiplier ?? 1);
      gameScoreRef.current = newScore;
      setGameScore(rounded(newScore));

      if (activeContestRef.current) activeContestRef.current.correctCount++;
      else setBestRecords(previous => {
        if (newScore <= (previous[simulationKey] ?? 0)) return previous;
        const updated = { ...previous, [simulationKey]: newScore };
        try {
          localStorage.setItem('busline_simulation_tag_records', JSON.stringify(updated));
        } catch (err) {
          console.warn('[game] Failed to persist simulation best records:', err);
        }
        return updated;
      });

    }
    if (isCorrect) {
      setGameFeedback({ correct: true, msg: '回答正确！' });
      setTimeout(() => {
        if (gameSessionIdRef.current !== submittedSessionId || gameTimedOutRef.current) return;
        setGameFeedback(null);
        setGameUserInput('');
        const cap = activeContestRef.current?.run.challenge.design?.limit;
        if (cap && gameQuestionNum >= cap) {
          setGameState('gameover');
          return;
        }
        const nextNum = gameQuestionNum + 1;
        setGameQuestionNum(nextNum);
        generateQuestion(gameMode!, gameCity, nextNum, rawCorrect);
      }, question.drawingMode ? 3000 : 450);
    } else {
      setGameFeedback({ correct: false, msg: `回答错误！正确答案是：${rawCorrect}` });
      setTimeout(() => {
        if (gameSessionIdRef.current !== submittedSessionId || gameTimedOutRef.current) return;
        setGameState('gameover');
      }, question.drawingMode ? 3500 : 1500);
    }
  };

  return {
    setGameDataError, isMinigameActiveRef, gameHistory, reviewIndex, setReviewNetworkStatus, gameState,
    setGameHistory, showMinigameModal, reviewShowBasemap, setReviewHoveredStop, reviewShowStops, gameCatalog,
    gameMode, gameHints, gameRulesRef, currentGameQuestionRef, gameLoading, localGameDrawing,
    gameAnswerPanelRef, setAmapGameDrawing, setGameCity, setGameProvince, setGameCountyProvince, gameDivision,
    startMinigame, contest, simulationMode, gameCity, setGameDivision, contestRegion, setContestRegion,
    setContest, setContestTags, contestTags, simulationTags, setSimulationTags, setSimulationMode, bestRecords,
    simulationKey, gameProvince, gameProvinces, gameCities, gameCountyProvince, countyProvinces,
    gameCatalogLoading, gameDataError, gameCatalogError, contestBoardRevision, startMinigameReview,
    amapGameDrawing, gameQuestionNum, contestResultLocked, returnToMinigameMenu, gameLaunchAnimation,
    contestTimeLeft, contestDeadlineRef, gameQuestionData, gameTimeLeft, gameScore, confirmQuitGame,
    setConfirmQuitGame, activeContestRef, adminQuizAnswer, setAdminQuizAnswer, handleGameHint, gameFeedback,
    gameHint, handleMinigameSubmit, gameUserInput, setGameUserInput, setGameUserPick, generateQuestion, gameTimedOut,
    gameElapsedMs, playedContestTags, gameAuthMessage, contestSubmissionFailed, saveContestResult,
    reviewNetworkStatus, reviewHoveredStop, setReviewAutoPlay, setGameState, setReviewIndex, reviewAutoPlay,
    setReviewShowBasemap, setReviewShowStops, restoreMapAfterMinigame,
  };
}
