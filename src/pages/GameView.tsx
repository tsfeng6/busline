import { gameCityCenter } from '../utils/gameUrbanArea';
import { challengeNames } from '../utils/provinceChallenge';
import { MemoryRound, MemoryGame } from '../features/game/MemoryGame';
import { useMaintenance } from '../components/MaintenanceGate';
import { useState } from 'react';
import { TimeGame } from '../features/game/TimeGame';
import { ChevronLeft, ChevronRight, History, Loader2, Map as MapIcon, MapPin, Pause, Play, Route, Shield, Sparkles, Trophy, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { GameLobby, type DrawingMode } from '../components/GameLobby';
import { RankedGameDrawing } from '../components/RankedGameDrawing';
import { WechatAccountLink } from '../components/WechatAccountLink';
import type { GameViewProps } from '../types/gameView';
import { gameNames } from '../utils/contestRules';
import { contestRouteEndpoints } from '../utils/contestRouteName';
import { formatGameTime } from '../utils/gameTimer';

export default function GameView({
  lobby, mapInstance, containerRef, gameAnswerPanelRef, currentGameQuestionRef, gameState, isAnswering, gameDrawing,
  amapGameDrawing, gameQuestionNum, gameLoading, contestResultLocked, returnToMinigameMenu,
  gameLaunchAnimation, contestTimeLeft, contestStarted, gameQuestionData, gameMode, gameTimeLeft, gameScore,
  confirmQuitGame, setConfirmQuitGame, isAdminVerified, isContest, adminQuizAnswer, setAdminQuizAnswer,
  handleGameHint, gameFeedback, gameHints, gameHint, gameHintLimit, handleMinigameSubmit, gameUserInput,
  setGameUserInput, retryQuestion, gameTimedOut, gameElapsedMs, gameHistory, playedContestTags, gameAuthMessage,
  contestSubmissionFailed, saveContestResult, startMinigameReview, reviewIndex, reviewNetworkStatus,
  reviewHoveredStop, setReviewAutoPlay, restoreMapAfterMinigame, setGameState, setReviewIndex, reviewAutoPlay,
  setReviewShowBasemap, reviewShowBasemap, setReviewShowStops, reviewShowStops, gameAccount, gameAccessToken,
  gameAuthLoading, gameDataError, showSettings, setShowSettings, setGameAccount, setGameAccessToken, setGameAuthLoading,
}: GameViewProps) {
  const { blocked } = useMaintenance();
  const [drawingMode,setDrawingMode] = useState<DrawingMode>();
  const [memoryCity, setMemoryCity] = useState<string>();
  const [timeCity, setTimeCity] = useState('');
  const drawing = gameState==='playing' && !gameLoading && gameQuestionData?.drawing;
  return <div className="relative h-dvh w-full overflow-hidden bg-m3-surface-container-low">
    <div ref={containerRef} aria-hidden={(gameState === 'menu' && !timeCity && (!memoryCity || drawingMode === 'freehand')) || (isAnswering && amapGameDrawing !== gameDrawing)} className="relative isolate h-full w-full bg-white" id="busline-map-container" />
    {isAnswering && gameDrawing && amapGameDrawing !== gameDrawing && <RankedGameDrawing key={gameQuestionNum} drawing={gameDrawing} />}
    {gameState === 'menu' && (memoryCity
      ? <MemoryGame city={memoryCity} freehand={drawingMode === 'freehand'} map={mapInstance} exit={() => setMemoryCity('')} />
      : timeCity
      ? <TimeGame city={timeCity} map={mapInstance} exit={() => setTimeCity('')} />
      : <GameLobby {...lobby} returnToMemory={drawingMode} onMemoryGame={(city,mode)=>{setDrawingMode(mode);setMemoryCity(city);}} onTimeGame={setTimeCity} />)}
      {drawing && <MemoryRound key={gameQuestionNum} {...drawing} map={mapInstance} exit={returnToMinigameMenu}
        origin={gameCityCenter(drawing.city)!} challenge={{number:gameQuestionNum,remaining:Math.min(gameTimeLeft??Infinity,contestTimeLeft??Infinity),submit:handleMinigameSubmit}} />}
      <AnimatePresence>
        {!drawing && (gameState !== 'menu' || gameLoading) && (
          <>
            {(gameState === 'menu' || gameState === 'gameover' || gameLoading) && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={gameLoading || contestResultLocked ? undefined : returnToMinigameMenu}
                className="fixed inset-0 z-[120] bg-slate-950/80 backdrop-blur-md pointer-events-auto flex flex-col items-center justify-center text-white gap-3"
              >
                {gameLoading && (
                  <>
                    {gameLaunchAnimation ? <motion.div initial={{ scale: 0.4, opacity: 0, rotate: -40 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 18 }} className="relative flex h-24 w-24 items-center justify-center rounded-[30px] bg-m3-primary text-white shadow-[0_0_70px_rgba(82,121,111,0.8)]"><motion.div animate={{ scale: [1, 1.28, 1], opacity: [0.8, 0.15, 0.8] }} transition={{ duration: 1.05, repeat: Infinity }} className="absolute inset-[-18px] rounded-[40px] border-2 border-m3-primary" /><Route className="h-10 w-10" /></motion.div> : <Loader2 className="w-10 h-10 animate-spin text-m3-primary" />}
                    <motion.p key="loading" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="text-sm font-black tracking-wide">正在出题</motion.p>
                    {contestTimeLeft !== null && contestStarted && (
                      <span role="timer" className="text-xs font-bold tabular-nums">整局 {formatGameTime(contestTimeLeft)}</span>
                    )}
                    <button type="button" onClick={returnToMinigameMenu} className="mt-2 rounded-xl border border-white/35 px-4 py-2 text-xs font-black text-white transition-colors hover:bg-white/10">取消并返回菜单</button>
                  </>
                )}
              </motion.div>
            )}

            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: 16 }}
              transition={{ type: 'spring', damping: 24, stiffness: 220 }}
              className={
                (gameState === 'playing' || gameState === 'review') && !gameLoading
                  ? "fixed bottom-3 left-1/2 -translate-x-1/2 z-[121] w-[860px] max-w-[96vw] bg-m3-surface/95 backdrop-blur-xl border border-m3-outline-variant/40 rounded-[22px] shadow-2xl overflow-hidden flex flex-col pointer-events-auto"
                  : gameState === 'playing' && gameLoading
                  ? "hidden"
                  : "fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[121] w-[980px] max-w-[94vw] max-h-[85vh] bg-m3-surface-container-high border border-m3-outline-variant/30 rounded-[32px] shadow-2xl overflow-hidden flex flex-col pointer-events-auto"
              }
            >
              {gameState === 'playing' && gameQuestionData && (
                <div ref={gameAnswerPanelRef} className="px-4 py-3 flex flex-col gap-2 relative bg-m3-surface">
                  <div className="flex items-center justify-between gap-2 border-b border-m3-outline-variant/20 pb-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="px-2.5 py-0.5 rounded-full bg-m3-primary-container text-m3-on-primary-container text-[11px] font-black shrink-0">
                        {gameMode && gameNames[gameMode]}
                      </span>
                      <span className="text-[11px] font-bold text-slate-500 shrink-0">
                        第 {gameQuestionNum} 题
                      </span>
                      <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-50/90 border border-amber-200/70 text-amber-900 text-[11px] font-bold min-w-0 truncate">
                        <Shield className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span className="truncate">{gameQuestionData.promptText}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0 ml-auto">
                      {contestTimeLeft !== null && <span
                        role="timer"
                        aria-label={`整局剩余时间 ${formatGameTime(contestTimeLeft)}`}
                        className={`px-2.5 py-1 rounded-full text-xs font-black tabular-nums ${contestTimeLeft <= 30 ? 'bg-red-50 text-red-600' : 'bg-m3-primary-container text-m3-on-primary-container'}`}
                      >
                        整局 {formatGameTime(contestTimeLeft)}
                      </span>}
                      {(contestTimeLeft === null || gameTimeLeft !== null) && <span
                        role="timer"
                        aria-label={gameTimeLeft === null ? '无时间限制' : `${contestTimeLeft === null ? '' : '本题'}剩余时间 ${formatGameTime(gameTimeLeft)}`}
                        className={`px-2.5 py-1 rounded-full text-xs font-black tabular-nums ${gameTimeLeft !== null && gameTimeLeft <= 30 ? 'bg-red-50 text-red-600' : 'bg-m3-primary-container text-m3-on-primary-container'}`}
                      >
                        {contestTimeLeft !== null && '本题 '}
                        {gameTimeLeft === null ? '不限时' : formatGameTime(gameTimeLeft)}
                      </span>}
                      <span className="text-xs font-extrabold text-slate-700">得分: <strong className="text-m3-primary">{isContest ? Math.ceil(gameScore) : gameScore}</strong></span>
                      {confirmQuitGame ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={returnToMinigameMenu}
                            className="text-[11px] font-black text-white bg-red-500 hover:bg-red-600 px-2 py-0.5 rounded-lg transition-colors"
                          >
                            确认退出
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmQuitGame(false)}
                            className="text-[11px] font-bold text-slate-500 hover:text-slate-800 px-1.5 py-0.5"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmQuitGame(true)}
                          className="text-xs font-bold text-red-500 hover:underline"
                        >
                          退出
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex sm:hidden items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50/90 border border-amber-200/70 text-amber-900 text-[11px] font-bold">
                    <Shield className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span className="truncate">{gameQuestionData.promptText}</span>
                  </div>

                  {isAdminVerified && !isContest && (
                    <div role="status" className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs">
                      <Shield className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span className="font-black">管理员测试答案</span>
                      {adminQuizAnswer ? <strong className="font-black break-all">{adminQuizAnswer}</strong> :
                        <button type="button" onClick={() => {
                          const question = currentGameQuestionRef.current;
                          if (question) setAdminQuizAnswer(question.correctAnswer);
                        }}>显示答案</button>}
                    </div>
                  )}

                  {(gameHintLimit) > 0 && <div className="flex items-center justify-between gap-3 flex-wrap">
                    <span className="text-[11px] font-medium text-slate-500">每局共 {gameHintLimit} 次提示</span>
                    <motion.button
                      type="button"
                      onClick={handleGameHint}
                      disabled={gameLoading || gameFeedback !== null || gameHints.remaining === 0 || gameHint?.complete}
                      whileTap={{ scale: 0.94 }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-m3-primary-container text-m3-on-primary-container text-xs font-bold transition-colors hover:bg-m3-primary/20 disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {gameHints.remaining === 0 ? '提示已用完' : gameHint?.complete ? (gameMode === 'accessibility' ? '本题地图提示已用完' : '本题已全部揭示') : '提示'}
                      <span className="tabular-nums">{gameHints.remaining}/{gameHintLimit}</span>
                    </motion.button>
                  </div>}
                  <AnimatePresence>
                    {gameHints.usedOnQuestion > 0 && !gameLoading && (
                      <motion.div
                        key={gameQuestionNum}
                        initial={{ opacity: 0, y: 8, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 4 }}
                        transition={{ type: 'spring', damping: 24, stiffness: 260 }}
                        role="status"
                        aria-live="polite"
                        className="px-3 py-2.5 rounded-2xl bg-m3-primary-container/50 border border-m3-outline-variant/40"
                      >
                        <div className="text-[10px] font-bold text-m3-primary mb-1">
                          {gameMode === 'accessibility' ? '地图提示' : `答案提示 · ${Array.from(gameHint?.text ?? '').length} 个字符`}
                        </div>
                        <motion.p
                          key={gameHints.usedOnQuestion}
                          initial={{ opacity: 0, y: 3 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="text-sm font-black tracking-widest text-m3-on-primary-container break-all"
                        >
                          {gameHint?.text}
                        </motion.p>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {gameDataError && <p role="alert" className="text-xs text-red-700">{gameDataError}</p>}
                  {gameFeedback && (
                    <div className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold text-center ${gameFeedback.correct ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
                      {gameFeedback.msg}
                    </div>
                  )}

                  {!gameQuestionData.isFillIn && gameQuestionData.options && gameQuestionData.options.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(gameQuestionData.options || []).map((opt, idx) => (
                        <button
                          key={idx}
                          type="button"
                          title={opt}
                          disabled={gameFeedback !== null}
                          onClick={() => handleMinigameSubmit(opt)}
                          className="px-3 py-2 rounded-xl border border-m3-outline-variant/30 bg-m3-surface-container-low hover:bg-m3-primary-container/30 hover:border-m3-primary text-slate-800 font-bold text-xs transition-all shadow-xs text-left truncate flex items-center gap-2"
                        >
                          <span className="w-5 h-5 rounded-full bg-m3-surface-container flex items-center justify-center text-[10px] font-black text-slate-600 shrink-0">
                            {['A', 'B', 'C', 'D'][idx]}
                          </span>
                          <span className="truncate">{opt}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="hidden sm:inline text-[11px] font-bold text-slate-500 shrink-0">填空作答:</span>
                      <input
                        type="text"
                        disabled={gameFeedback !== null}
                        placeholder={
                          gameMode === 'county'
                            ? '输入县城名称（如：桐庐 / 桐庐县）'
                            : gameMode === 'city'
                            ? '输入城市名称（如：北京 / 北京市）'
                            : gameMode === 'station' || gameMode === 'accessibility'
                            ? '输入站点名称（如：西单）'
                            : '输入线路名称（如：1路 / 环一线外环）'
                        }
                        value={gameUserInput}
                        onChange={(e) => setGameUserInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && gameUserInput.trim()) {
                            handleMinigameSubmit(gameUserInput);
                          }
                        }}
                        className="flex-1 px-3.5 py-2 rounded-xl bg-m3-surface border border-m3-outline-variant/30 text-xs font-bold text-slate-800 outline-none focus:border-m3-primary"
                      />
                      <button
                        type="button"
                        disabled={gameFeedback !== null || !gameUserInput.trim()}
                        onClick={() => handleMinigameSubmit(gameUserInput)}
                        className="px-5 py-2 rounded-xl bg-m3-primary text-m3-on-primary font-black text-xs shadow-sm hover:opacity-95 transition-all disabled:opacity-50 shrink-0"
                      >
                        提交
                      </button>
                    </div>
                  )}
                </div>
              )}

              {gameState === 'playing' && !gameLoading && !gameQuestionData && (
                <div className="p-6 flex flex-col items-center text-center gap-4 bg-m3-surface">
                  <p className="text-xs font-bold text-slate-600">题目生成遇到网络波动，请重试或返回菜单。</p>
                  <div className="flex gap-2.5">
                    <button
                      type="button"
                      onClick={retryQuestion}
                      className="px-4 py-2 rounded-xl bg-m3-primary text-m3-on-primary text-xs font-black shadow-sm"
                    >
                      重新出题
                    </button>
                    <button
                      type="button"
                      onClick={returnToMinigameMenu}
                      className="px-4 py-2 rounded-xl bg-m3-surface-container text-slate-700 text-xs font-black"
                    >
                      返回菜单
                    </button>
                  </div>
                </div>
              )}

              {gameState === 'gameover' && (
                <div className="p-8 flex flex-col items-center text-center gap-5 relative">
                  <button
                    type="button"
                    onClick={returnToMinigameMenu} aria-label="返回游戏大厅"
                    disabled={contestResultLocked}
                    className="absolute top-5 right-5 w-8 h-8 flex items-center justify-center rounded-full bg-m3-surface-container enabled:hover:bg-m3-surface-container-high text-slate-500 enabled:hover:text-slate-800 transition-colors disabled:opacity-45"
                  >
                    <X className="w-5 h-5" />
                  </button>
                  <div className="w-16 h-16 rounded-3xl bg-amber-100 text-amber-600 flex items-center justify-center shadow-lg">
                    <Trophy className="w-8 h-8" />
                  </div>

                  <div>
                    <h2 className="text-xl font-black text-slate-900">{gameTimedOut ? '时间到，挑战结束！' : '挑战结束！'}</h2>
                    <p className="text-xs text-slate-500 font-medium mt-1">本次挑战最终得分</p>
                    <div className="text-4xl font-black text-m3-primary mt-2">{isContest ? Math.ceil(gameScore) : gameScore} <span className="text-sm font-bold text-slate-400">分</span></div>
                  </div>

                  <dl className="w-full space-y-3 rounded-2xl bg-m3-surface p-4 text-left text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-slate-600">总用时</dt>
                      <dd className="font-black tabular-nums text-slate-900">{formatGameTime(Math.floor(gameElapsedMs / 1000))}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-slate-600">答对题数</dt>
                      <dd className="font-black tabular-nums text-slate-900">{gameHistory.filter(item => item.isCorrect).length} 题</dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-slate-600">已用提示</dt>
                      <dd className="font-black tabular-nums text-slate-900">{gameHintLimit - gameHints.remaining} 次</dd>
                    </div>
                    <div className="space-y-2">
                      <dt className="text-slate-600">本局标签</dt>
                      <dd className="flex flex-wrap gap-1.5">
                        {playedContestTags.length ? playedContestTags.map(tag => (
                          <span key={tag.id} className="rounded-lg bg-m3-primary-container px-2 py-1 text-xs font-bold text-m3-on-primary-container">
                            {tag.label} {tag.factor}×
                          </span>
                        )) : <span className="text-xs text-slate-500">未添加标签</span>}
                      </dd>
                    </div>
                  </dl>

                  {isAdminVerified && <p className="text-xs font-bold text-m3-primary">管理员模式已启用</p>}
                  {(gameAuthMessage || contestResultLocked) && <p role="status" className="text-xs text-slate-500">
                    {gameAuthMessage || '正在记录排行榜成绩…'}
                  </p>}
                  {contestSubmissionFailed && <button type="button" onClick={saveContestResult}
                    className="rounded-xl bg-m3-primary-container px-3 py-2 text-xs font-bold text-m3-primary">重试提交成绩</button>}
                  <div className="flex gap-2.5 w-full pt-2">
                    {gameHistory.length > 0 && (
                      <button
                        type="button"
                        onClick={startMinigameReview}
                        disabled={contestResultLocked}
                        className="flex-1 py-3 rounded-2xl bg-amber-50 enabled:hover:bg-amber-100 border border-amber-200 text-amber-800 font-black text-xs transition-all flex items-center justify-center gap-1.5 disabled:opacity-45"
                      >
                        <History className="w-4 h-4" />
                        复盘本局 ({gameHistory.length}题)
                      </button>
                    )}
                    {!isContest && <button
                      type="button"
                      onClick={() => !blocked(lobby.mode) && lobby.onStart()}
                      disabled={contestResultLocked}
                      className="flex-1 py-3 rounded-2xl bg-m3-primary text-m3-on-primary font-black text-xs shadow-md enabled:hover:opacity-95 transition-all disabled:opacity-45"
                    >
                      再玩一次
                    </button>}
                    <button
                      type="button"
                      onClick={returnToMinigameMenu}
                      disabled={contestResultLocked}
                      className="flex-1 py-3 rounded-2xl bg-m3-surface-container enabled:hover:bg-m3-surface-container-high text-slate-700 font-black text-xs transition-all disabled:opacity-45"
                    >
                      返回菜单
                    </button>
                  </div>
                </div>
              )}

              {gameState === 'review' && gameHistory[reviewIndex] && (() => {
                const item = gameHistory[reviewIndex];
                const reviewedLine = item.mode === 'line' ? item.lineInfos?.[0] : undefined;
                const lineMeta = reviewedLine
                  ? (contestRouteEndpoints(reviewedLine.name) ?? {
                    start: reviewedLine.start_stop || reviewedLine.via_stops?.[0]?.name,
                    end: reviewedLine.end_stop || reviewedLine.via_stops?.at(-1)?.name,
                  })
                  : null;
                const modeLabel = item.drawingMode ? challengeNames[item.drawingMode] : gameNames[item.mode];

                return (
                  <div className="px-4 py-3 flex flex-col gap-2.5 bg-m3-surface">
                    {reviewNetworkStatus && <p role="status" className="text-xs text-slate-500">{reviewNetworkStatus}</p>}
                    {/* Top Header */}
                    <div className="flex items-center justify-between gap-2 border-b border-m3-outline-variant/20 pb-2 flex-wrap">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-black flex items-center gap-1 shrink-0">
                          <History className="w-3 h-3" />
                          题目复盘
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-m3-primary-container text-m3-on-primary-container text-[11px] font-bold shrink-0">
                          {modeLabel}
                        </span>
                        <span className="text-[11px] font-black text-slate-700 shrink-0">
                          第 {reviewIndex + 1} / {gameHistory.length} 题
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-m3-surface-container text-slate-600 text-[11px] font-bold shrink-0">
                          {item.province ? `${item.province} · ${item.targetCity}` : item.targetCity}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-black shrink-0 ${item.isCorrect ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                          {item.isCorrect ? '回答正确' : '回答错误'}
                        </span>
                        {reviewHoveredStop && (
                          <span className="px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[11px] font-bold truncate max-w-[200px]">
                            {reviewHoveredStop}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0 ml-auto">
                        <button
                          type="button"
                          onClick={() => {
                            setReviewAutoPlay(false);
                            restoreMapAfterMinigame();
                            setGameState('gameover');
                          }}
                          className="text-xs font-bold text-slate-600 hover:text-slate-900 px-2 py-0.5 rounded-lg hover:bg-m3-surface-container transition-colors"
                        >
                          返回结算
                        </button>
                        <button
                          type="button"
                          onClick={returnToMinigameMenu}
                          className="text-xs font-bold text-red-500 hover:underline"
                        >
                          返回菜单
                        </button>
                      </div>
                    </div>

                    {/* Answer Summary Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-m3-surface-container-low border border-m3-outline-variant/20 text-xs">
                      <div className="flex flex-wrap items-center gap-3 min-w-0">
                        <span className="font-bold text-slate-600">
                          你的答案：<strong className={item.isCorrect ? 'text-emerald-700' : 'text-red-600'}>{item.timedOut ? '超时未作答' : item.userAnswer || '（未填）'}</strong>
                        </span>
                        <span className="font-bold text-slate-700">
                          正确答案：<strong className="text-m3-primary">{item.correctAnswer}</strong>
                        </span>
                        {lineMeta?.start && lineMeta.end && lineMeta.start !== '-' && lineMeta.end !== '-' && (
                          <span className="text-[11px] font-medium text-slate-500">
                            （<span className="text-emerald-600 font-bold">●</span> {lineMeta.start} → <span className="text-red-500 font-bold">●</span> {lineMeta.end}）
                          </span>
                        )}
                      </div>
                      {item.mode === 'line' && (
                        <div className="flex items-center gap-2.5 text-[11px] font-bold text-slate-500 shrink-0">
                          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-green-600 inline-block" /> 始发站</span>
                          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" /> 终点站</span>
                        </div>
                      )}
                    </div>

                    {/* Controls Row: Sequence Stepper + Basemap & Stops Toggles */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          disabled={reviewIndex <= 0}
                          onClick={() => { setReviewAutoPlay(false); setReviewIndex(i => Math.max(0, i - 1)); }}
                          className="px-2.5 py-1.5 rounded-xl bg-m3-surface-container hover:bg-m3-surface-container-high disabled:opacity-40 text-xs font-bold text-slate-700 flex items-center gap-1 transition-colors"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          上一题
                        </button>
                        <div className="flex items-center gap-1 overflow-x-auto max-w-[260px] sm:max-w-[340px] py-0.5">
                          {gameHistory.map((h, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => { setReviewAutoPlay(false); setReviewIndex(idx); }}
                              className={`w-6 h-6 rounded-lg text-[11px] font-black transition-all shrink-0 border ${
                                idx === reviewIndex
                                  ? 'bg-m3-primary text-m3-on-primary border-m3-primary shadow-sm'
                                  : h.isCorrect
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                  : 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100'
                              }`}
                            >
                              {idx + 1}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          disabled={reviewIndex >= gameHistory.length - 1}
                          onClick={() => { setReviewAutoPlay(false); setReviewIndex(i => Math.min(gameHistory.length - 1, i + 1)); }}
                          className="px-2.5 py-1.5 rounded-xl bg-m3-surface-container hover:bg-m3-surface-container-high disabled:opacity-40 text-xs font-bold text-slate-700 flex items-center gap-1 transition-colors"
                        >
                          下一题
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                        {gameHistory.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!reviewAutoPlay && reviewIndex >= gameHistory.length - 1) {
                                setReviewIndex(0);
                              }
                              setReviewAutoPlay(v => !v);
                            }}
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 border transition-colors ${
                              reviewAutoPlay
                                ? 'bg-m3-primary text-m3-on-primary border-m3-primary'
                                : 'bg-m3-surface border-m3-outline-variant/30 text-slate-700 hover:bg-m3-surface-container'
                            }`}
                          >
                            {reviewAutoPlay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            {reviewAutoPlay ? '暂停播放' : '依次播放'}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2 ml-auto">
                        <button
                          type="button"
                          onClick={() => setReviewShowBasemap(v => !v)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-all ${
                            reviewShowBasemap
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                              : 'bg-m3-surface border-m3-outline-variant/30 text-slate-600 hover:bg-m3-surface-container'
                          }`}
                        >
                          <MapIcon className="w-3.5 h-3.5" />
                          底图：{reviewShowBasemap ? '开' : '关'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setReviewShowStops(v => !v)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-all ${
                            reviewShowStops
                              ? 'bg-blue-50 text-blue-800 border-blue-300'
                              : 'bg-m3-surface border-m3-outline-variant/30 text-slate-600 hover:bg-m3-surface-container'
                          }`}
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          站点：{reviewShowStops ? '开' : '关'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    <WechatAccountLink
      account={gameAccount} accessToken={gameAccessToken} authLoading={gameAuthLoading}
      hideTrigger profileOnly open={showSettings} tab="profile" onTabChange={() => {}}
      onOpen={() => setShowSettings(true)} onClose={() => setShowSettings(false)}
      onSignedIn={(account, token) => { setGameAccount(account); setGameAccessToken(token); setGameAuthLoading(false); }}
      onLogout={() => { setGameAccount(null); setGameAccessToken(''); setGameAuthLoading(false); }}
    >{null}</WechatAccountLink>
  </div>;
}
