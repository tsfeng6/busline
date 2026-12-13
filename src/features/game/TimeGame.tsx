import { useEffect, useState } from 'react';
import { Check, Clock3, Minus, Plus, Shield, Trophy, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { loadGameCity } from '../../utils/publishedTransit';
import { validTimelineCities } from '../../utils/transitTiles';
import { formatTimelineMinute as clock } from '../../utils/timeline';
import { drawTimes, gradeTime, pathsAt, prepareNetwork, slots, supportsTimeGame } from '../../utils/timeGame';

const control = 'mt-1 block w-full rounded-xl border border-m3-outline-variant/40 bg-m3-surface px-3 py-2.5 text-sm';

type RoundRecord = { answer: number; guess: number; error: number; points: number };

export function TimeGameSetup({ city, start }: { city: string; start: (city: string) => void }) {
  const [cities, setCities] = useState<string[]>([]);
  const [selection, select] = useState(city);
  const [status, setStatus] = useState('正在读取城市…');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/city-data/v1/transit-timeline.json', { signal: controller.signal }).then(async response => {
      const { timelineCities } = await response.json();
      if (!response.ok || !validTimelineCities(timelineCities)) throw Error();
      const names = timelineCities.filter(supportsTimeGame).map(item => item.city).sort((a, b) => a.localeCompare(b, 'zh-CN'));
      setCities(names);
      select(current => (names.includes(current) ? current : names[0]));
      setStatus(names.length ? '' : '暂无可用城市');
    }).catch(() => {
      if (!controller.signal.aborted) setStatus('城市加载失败，请重新选择项目。');
    });
    return () => controller.abort();
  }, []);

  return (
    <motion.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-4 rounded-2xl border border-m3-outline-variant/30 bg-m3-surface p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-black">看线网猜运营时间</h2>
        <span className="contest-multiplier contest-multiplier-blue"><strong>有底图 · 积分倍率 1×</strong></span>
      </div>
      <p className="text-xs leading-relaxed text-slate-600">
        观察当前仍在运营的公交线网，拖动时间轴猜测对应时刻 · 每局 5 题 · 每 5 分钟一格（跳过 09:00–17:00 日间平峰）
      </p>

      {status ? (
        <p role="status" className="text-sm text-slate-600">{status}</p>
      ) : (
        <div className="max-w-xs">
          <label className="block text-xs font-bold">
            城市
            <select className={control} value={selection} onChange={e => select(e.target.value)}>
              {cities.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
        </div>
      )}

      <fieldset className="min-w-0">
        <legend className="mb-1.5 text-xs font-bold text-slate-600">计分规则</legend>
        <div className="grid grid-cols-5 gap-1.5">
          {[
            ['完全猜中', '5 分'],
            ['≤ 5 分钟', '3 分'],
            ['≤ 10 分钟', '2.5 分'],
            ['≤ 15 分钟', '2 分'],
            ['≤ 30 分钟', '1 分'],
          ].map(([label, pts]) => (
            <div
              key={label}
              className="rounded-xl border border-m3-outline-variant/40 bg-m3-surface-container-low/75 px-1.5 py-2.5 text-center"
            >
              <span className="block text-[11px] font-medium text-slate-600">{label}</span>
              <strong className="mt-1 block text-xs font-black text-m3-primary tabular-nums sm:text-sm">{pts}</strong>
            </div>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-2 pt-1">
        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          disabled={!cities.length}
          onClick={() => start(selection)}
          className="rounded-xl bg-m3-primary px-5 py-2.5 text-sm font-bold text-m3-on-primary transition-colors hover:bg-[var(--color-m3-on-primary-container)] disabled:opacity-50"
        >
          开始模拟
        </motion.button>
      </div>
    </motion.section>
  );
}

export type TimeMap = {
  add(line: unknown): void;
  remove(line: unknown): void;
  setFitView(lines: unknown[], immediate: boolean, padding: number[]): void;
};
type Network = ReturnType<typeof prepareNetwork>;
type Session = { network: Network; times: number[] };

export function TimeGame({ city, map, exit }: { city: string; map: TimeMap | null; exit: () => void }) {
  const [session, setSession] = useState<Session>();
  const [status, setStatus] = useState('正在出题');
  const [errorMsg, setErrorMsg] = useState('');
  const [game, setGame] = useState(0);
  const [round, setRound] = useState(0);
  const [score, setScore] = useState(0);
  const [history, setHistory] = useState<RoundRecord[]>([]);
  const [finished, setFinished] = useState(false);
  const [confirmQuit, setConfirmQuit] = useState(false);

  useEffect(() => {
    let active = true;
    setStatus('正在出题');
    setErrorMsg('');
    loadGameCity(city).then(data => {
      if (!active) return;
      const network = prepareNetwork(data.lines);
      const times = drawTimes(network);
      if (!times.length) setErrorMsg('该城市暂无可出题的运营线路，请更换城市。');
      else setSession({ network, times });
    }).catch(() => {
      if (active) setErrorMsg('线网加载失败，请返回重试。');
    });
    return () => { active = false; };
  }, [city]);

  const restartGame = () => {
    if (!session) return;
    setGame(g => g + 1);
    setRound(0);
    setScore(0);
    setHistory([]);
    setFinished(false);
    setConfirmQuit(false);
    setSession({ network: session.network, times: drawTimes(session.network) });
  };

  const isLoading = !session || !map;
  const avgError = history.length
    ? Math.round(history.reduce((sum, item) => sum + item.error, 0) / history.length)
    : 0;
  const exactCount = history.filter(item => item.error === 0).length;

  return (
    <AnimatePresence>
      {/* Loading or Gameover dark blurred backdrop — identical to GameView */}
      {(isLoading || finished) && (
        <motion.div
          key="time-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={finished ? exit : undefined}
          className="fixed inset-0 z-[120] flex flex-col items-center justify-center gap-3 bg-slate-950/80 text-white backdrop-blur-md pointer-events-auto"
        >
          {isLoading && (
            errorMsg ? (
              <motion.div
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                className="mx-4 max-w-sm rounded-2xl border border-white/15 bg-slate-900/90 p-6 text-center shadow-2xl"
              >
                <p role="alert" className="text-sm font-bold text-white">{errorMsg}</p>
                <button
                  type="button"
                  onClick={exit}
                  className="mt-4 rounded-xl bg-m3-primary px-5 py-2 text-xs font-black text-white transition hover:opacity-90"
                >
                  返回游戏大厅
                </button>
              </motion.div>
            ) : (
              <>
                <motion.div
                  initial={{ scale: 0.4, opacity: 0, rotate: -40 }}
                  animate={{ scale: 1, opacity: 1, rotate: 0 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 18 }}
                  className="relative flex h-24 w-24 items-center justify-center rounded-[30px] bg-m3-primary text-white shadow-[0_0_70px_rgba(52,109,179,0.75)]"
                >
                  <motion.div
                    animate={{ scale: [1, 1.28, 1], opacity: [0.8, 0.15, 0.8] }}
                    transition={{ duration: 1.05, repeat: Infinity }}
                    className="absolute inset-[-18px] rounded-[40px] border-2 border-m3-primary"
                  />
                  <Clock3 className="h-10 w-10" />
                </motion.div>
                <motion.p
                  key="loading-label"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-sm font-black tracking-wide"
                >
                  {session ? '正在加载底图' : status}
                </motion.p>
                <button
                  type="button"
                  onClick={exit}
                  className="mt-2 rounded-xl border border-white/35 px-4 py-2 text-xs font-black text-white transition-colors hover:bg-white/10"
                >
                  取消并返回菜单
                </button>
              </>
            )
          )}
        </motion.div>
      )}

      {/* Playing bottom panel — exact same card shell & spring animation as GameView */}
      {!isLoading && !finished && session && map && (
        <motion.div
          key="time-playing-card"
          initial={{ opacity: 0, scale: 0.92, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.92, y: 16 }}
          transition={{ type: 'spring', damping: 24, stiffness: 220 }}
          className="fixed bottom-3 left-1/2 z-[121] flex w-[860px] max-w-[96vw] -translate-x-1/2 flex-col overflow-hidden rounded-[22px] border border-m3-outline-variant/40 bg-m3-surface/95 shadow-2xl backdrop-blur-xl pointer-events-auto"
        >
          <Question
            key={game + '-' + round}
            city={city}
            round={round}
            totalRounds={session.times.length}
            score={score}
            confirmQuit={confirmQuit}
            setConfirmQuit={setConfirmQuit}
            exit={exit}
            map={map}
            network={session.network}
            answer={session.times[round]}
            last={round === session.times.length - 1}
            onRecord={rec => {
              setScore(prev => Number((prev + rec.points).toFixed(1)));
              setHistory(prev => [...prev, rec]);
            }}
            next={() => {
              if (round + 1 < session.times.length) {
                setRound(round + 1);
              } else {
                setFinished(true);
              }
            }}
          />
        </motion.div>
      )}

      {/* Gameover celebration modal — identical to GameView gameover */}
      {finished && session && (
        <motion.div
          key="time-gameover-card"
          initial={{ opacity: 0, scale: 0.92, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.92, y: 16 }}
          transition={{ type: 'spring', damping: 24, stiffness: 220 }}
          className="fixed top-1/2 left-1/2 z-[121] flex max-h-[85vh] w-[540px] max-w-[94vw] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[32px] border border-m3-outline-variant/30 bg-m3-surface-container-high shadow-2xl pointer-events-auto"
        >
          <div className="relative flex flex-col items-center gap-5 overflow-y-auto p-7 text-center sm:p-8">
            <button
              type="button"
              onClick={exit}
              aria-label="返回游戏大厅"
              className="absolute top-5 right-5 flex h-8 w-8 items-center justify-center rounded-full bg-m3-surface-container text-slate-500 transition-colors hover:bg-m3-surface-container-high hover:text-slate-800"
            >
              <X className="h-5 w-5" />
            </button>

            <motion.div
              initial={{ scale: 0.6, rotate: -14 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 300, damping: 18 }}
              className="flex h-16 w-16 items-center justify-center rounded-3xl bg-amber-100 text-amber-600 shadow-lg"
            >
              <Trophy className="h-8 w-8" />
            </motion.div>

            <div>
              <h2 className="text-xl font-black text-slate-900">挑战结束！</h2>
              <p className="mt-1 text-xs font-medium text-slate-500">{city} · 看线网猜运营时间</p>
              <div className="mt-2 text-4xl font-black text-m3-primary tabular-nums">
                {score} <span className="text-sm font-bold text-slate-400">/ {session.times.length * 5} 分</span>
              </div>
            </div>

            <dl className="w-full space-y-2.5 rounded-2xl bg-m3-surface p-4 text-left text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-600">精确猜中</dt>
                <dd className="font-black tabular-nums text-slate-900">{exactCount} / {history.length} 题</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-600">平均误差</dt>
                <dd className="font-black tabular-nums text-slate-900">{avgError} 分钟</dd>
              </div>
              <div className="border-t border-m3-outline-variant/25 pt-2.5">
                <dt className="mb-2 text-xs font-bold text-slate-500">逐题记录</dt>
                <dd className="space-y-1.5">
                  {history.map((item, idx) => (
                    <div key={idx} className="flex items-center justify-between rounded-xl bg-m3-surface-container-low/70 px-3 py-1.5 text-xs tabular-nums">
                      <span className="font-bold text-slate-700">第 {idx + 1} 题</span>
                      <span className="text-slate-600">猜 {clock(item.guess)} · 答案 <strong className="text-slate-900">{clock(item.answer)}</strong></span>
                      <span className={`font-black ${item.points >= 3 ? 'text-emerald-600' : item.points > 0 ? 'text-amber-700' : 'text-slate-400'}`}>
                        +{item.points} 分
                      </span>
                    </div>
                  ))}
                </dd>
              </div>
            </dl>

            <div className="flex w-full gap-2.5 pt-1">
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={restartGame}
                className="flex-1 rounded-2xl bg-m3-primary py-3 text-xs font-black text-m3-on-primary shadow-md transition-all hover:opacity-95"
              >
                再玩一次
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={exit}
                className="flex-1 rounded-2xl bg-m3-surface-container py-3 text-xs font-black text-slate-700 transition-all hover:bg-m3-surface-container-high"
              >
                返回菜单
              </motion.button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Question({
  city, round, totalRounds, score, confirmQuit, setConfirmQuit, exit,
  map, network, answer, last, onRecord, next,
}: {
  city: string;
  round: number;
  totalRounds: number;
  score: number;
  confirmQuit: boolean;
  setConfirmQuit: (v: boolean) => void;
  exit: () => void;
  map: TimeMap;
  network: Network;
  answer: number;
  last: boolean;
  onRecord: (rec: RoundRecord) => void;
  next: () => void;
}) {
  const [index, setIndex] = useState(slots.indexOf(0));
  const [locked, lock] = useState(false);
  const [failed, fail] = useState(false);

  useEffect(() => {
    const sdk = (window as Window & { AMap?: { Polyline: new (options: Record<string, unknown>) => object } }).AMap;
    if (!sdk) { fail(true); return; }
    let overlay: object | undefined;
    try {
      overlay = new sdk.Polyline({
        path: pathsAt(network, answer),
        strokeColor: '#346DB3',
        strokeWeight: 2,
        strokeOpacity: 0.88,
        lineJoin: 'round',
        lineCap: 'round',
        bubble: true,
        zIndex: 45,
      });
      map.add(overlay);
      map.setFitView([overlay], true, [36, 220, 24, 24]);
    } catch { fail(true); }
    return () => { if (overlay) map.remove(overlay); };
  }, [map, network, answer]);

  const guess = slots[index];
  const { error, points } = gradeTime(answer, guess);
  const max = slots.length - 1;
  const guessPct = (index / max) * 100;
  const answerPct = (slots.indexOf(answer) / max) * 100;

  return (
    <div className="relative flex flex-col gap-2.5 bg-m3-surface px-4 py-3 tabular-nums">
      {/* Header row — mirrors GameView playing header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-m3-outline-variant/20 pb-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="shrink-0 rounded-full bg-m3-primary-container px-2.5 py-0.5 text-[11px] font-black text-m3-on-primary-container">
            看线网猜运营时间
          </span>
          <span className="shrink-0 text-[11px] font-bold text-slate-500">
            {city} · 第 {round + 1}/{totalRounds} 题
          </span>
          <div className="hidden min-w-0 items-center gap-1.5 truncate rounded-full border border-amber-200/70 bg-amber-50/90 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 sm:flex">
            <Shield className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span className="truncate">观察当前运营中的公交线网，拖动时间轴猜测时刻</span>
          </div>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2.5">
          <span className="text-xs font-extrabold text-slate-700">
            得分: <strong className="text-m3-primary">{score}</strong>
          </span>
          {confirmQuit ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={exit}
                className="rounded-lg bg-red-500 px-2 py-0.5 text-[11px] font-black text-white transition-colors hover:bg-red-600"
              >
                确认退出
              </button>
              <button
                type="button"
                onClick={() => setConfirmQuit(false)}
                className="px-1.5 py-0.5 text-[11px] font-bold text-slate-500 hover:text-slate-800"
              >
                取消
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmQuit(true)}
              className="text-xs font-bold text-red-500 hover:underline"
            >
              退出
            </button>
          )}
        </div>
      </div>

      {failed ? (
        <p role="alert" className="py-3 text-center text-sm font-bold text-m3-error">线网显示失败，请返回重试。</p>
      ) : (
        <>
          {/* Time readout + step controls + confirm CTA */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                aria-label="减五分钟"
                disabled={locked || !index}
                onClick={() => setIndex(index - 1)}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-m3-outline-variant/50 bg-m3-surface-container-low text-slate-700 transition-colors hover:bg-m3-primary-container hover:text-m3-primary disabled:opacity-30"
              >
                <Minus size={16} />
              </motion.button>
              <output className="min-w-[5.2rem] text-center text-2xl font-black tracking-tight text-m3-primary sm:text-3xl">
                {clock(guess)}
              </output>
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                aria-label="加五分钟"
                disabled={locked || index === max}
                onClick={() => setIndex(index + 1)}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-m3-outline-variant/50 bg-m3-surface-container-low text-slate-700 transition-colors hover:bg-m3-primary-container hover:text-m3-primary disabled:opacity-30"
              >
                <Plus size={16} />
              </motion.button>
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => {
                if (locked) {
                  next();
                } else {
                  lock(true);
                  onRecord({ answer, guess, error, points });
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-m3-primary px-5 py-2.5 text-sm font-black text-m3-on-primary shadow-sm transition-colors hover:opacity-95"
            >
              {!locked && <Check size={16} />}
              <span>{locked ? (last ? '查看结算' : '下一题') : '确认猜测'}</span>
            </motion.button>
          </div>

          {/* Animated feedback banner after locking guess */}
          <AnimatePresence>
            {locked && (
              <motion.div
                role="status"
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ type: 'spring', stiffness: 360, damping: 26 }}
                className={`flex flex-wrap items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold sm:text-sm ${
                  points >= 3
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : points > 0
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'border-rose-200 bg-rose-50 text-rose-900'
                }`}
              >
                <span>正确答案 <strong>{clock(answer)}</strong></span>
                <span aria-hidden="true">·</span>
                <span>{error ? `相差 ${error} 分钟` : '完全命中！'}</span>
                <span aria-hidden="true">·</span>
                <span className="rounded-full bg-white/80 px-2 py-0.5 font-black text-m3-primary">+{points} 分</span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Range slider + answer indicator */}
          <div className="relative pt-1">
            <input
              type="range"
              aria-label="猜测运营时间"
              aria-valuetext={clock(guess)}
              min={0}
              max={max}
              step={1}
              disabled={locked}
              value={index}
              onChange={e => setIndex(e.target.valueAsNumber)}
              className="block h-7 w-full cursor-pointer accent-m3-primary disabled:cursor-default"
            />
            {locked && (
              <div className="pointer-events-none absolute inset-x-2 top-1.5">
                <motion.span
                  initial={{ scaleY: 0, opacity: 0 }}
                  animate={{ scaleY: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                  className="absolute h-6 w-1.5 -translate-x-1/2 rounded-full bg-emerald-600 shadow-sm"
                  style={{ left: `${answerPct}%` }}
                />
                {error > 0 && (
                  <span
                    className="absolute top-2.5 h-1 rounded-full bg-emerald-500/45"
                    style={{
                      left: `${Math.min(guessPct, answerPct)}%`,
                      width: `${Math.abs(guessPct - answerPct)}%`,
                    }}
                  />
                )}
              </div>
            )}
          </div>

          <div className="relative mx-2 h-4 text-[11px] font-semibold text-m3-secondary">
            {[slots[0], 1260, 0, 240, slots[max]].map(time => (
              <span
                key={time}
                className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full"
                style={{ left: `${(slots.indexOf(time) / max) * 100}%` }}
              >
                {clock(time)}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
