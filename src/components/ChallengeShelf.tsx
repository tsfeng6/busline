import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, Clock, SlidersHorizontal, Trophy } from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { gameNames, testChallenge } from '../utils/contestRules';
import {
  availableGroups,
  challengeCities,
  challengeExclusionFactor,
  challengeMultiplier,
  challengeProvinceLabel,
  challengeProvinces,
  cityLabel,
  dateText,
  phase,
  rounded,
  type Challenge,
  type Run,
  type Settings,
} from '../utils/provinceChallenge';
import { routeEditRequest } from '../utils/routeEditClient';
import type { PublishedCity } from '../utils/localTransit';
import { ChallengeRegionMap } from './ChallengeRegionMap';
import { MaintenanceNotice, useMaintenance } from './MaintenanceGate';

type Props = {
  catalog: PublishedCity[];
  children: ReactNode;
  onStart: (run: Run) => void;
  loggedIn: boolean;
  login: () => void;
  error: string;
  archive: boolean;
  review?: () => void;
};

const SPRING = { type: 'spring' as const, stiffness: 360, damping: 32, mass: 0.85 };
const shortDate = (time: number) => dateText(time).slice(5);

function ChallengeSetup({
  item,
  open,
  catalog,
  onStart,
  loggedIn,
  login,
  onBack,
  showBack,
}: Omit<Props, 'children' | 'archive' | 'error'> & {
  item: Challenge;
  open: boolean;
  onBack: () => void;
  showBack: boolean;
}) {
  const [settings, set] = useState<Settings>({ tags: [], excluded: [] });
  const [tab, setTab] = useState<'setup' | 'board'>(open ? 'setup' : 'board');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [board, setBoard] = useState<{ name: string; score: number }[]>();
  const [failed, setFailed] = useState(false);
  const reducedMotion = useReducedMotion();
  const { closed } = useMaintenance();
  const blocked = item.modes.find(m => closed.includes(m));
  const provinces = challengeProvinces(item);
  const provinceText = challengeProvinceLabel(item);
  const allCities = challengeCities(item);
  const cities = [...new Set(catalog.filter(row => provinces.includes(row.province)).map(row => cityLabel(row.city)))];
  const exclusionFactor = challengeExclusionFactor(settings.excluded.length, allCities.length);
  const totalMultiplier = challengeMultiplier(item, settings, allCities.length);
  const missingCounty = item.modes.includes('county') && new Set(
    catalog
      .filter(row => provinces.includes(row.province) && !settings.excluded.includes(cityLabel(row.city)))
      .flatMap(row => row.countySeats.map(seat => seat.name)),
  ).size < 2;

  useEffect(() => {
    const controller = new AbortController();
    routeEditRequest<{ entries: typeof board }>('/challenges/' + item.id + '/board', undefined, controller.signal)
      .then(result => setBoard(result.entries))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [item.id]);

  const toggleCity = (city: string) => {
    set(prev => {
      const off = prev.excluded.includes(city);
      if (!off && prev.excluded.length >= cities.length - 1) return prev;
      return {
        ...prev,
        excluded: off ? prev.excluded.filter(x => x !== city) : [...prev.excluded, city],
      };
    });
  };

  async function start() {
    if (!loggedIn) return login();
    setBusy(true);
    setError('');
    try {
      const run = await routeEditRequest<Run>('/challenges/' + item.id + '/start', { method: 'POST', body: { ...settings, expectedMultiplier: totalMultiplier } });
      if (run.multiplier !== totalMultiplier) throw Error('计分规则已更新，请刷新后重新选择。');
      onStart(run);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <motion.div
      layoutId={reducedMotion ? undefined : `challenge-card-${item.id}`}
      transition={SPRING}
      className="overflow-hidden rounded-[30px] border border-[#ddd5c5] bg-[#faf7f0] shadow-[0_24px_60px_-28px_rgba(22,39,67,0.22)]"
    >
      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5decb] bg-white/70 px-5 py-3.5 backdrop-blur-xs sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          {showBack && (
            <motion.button
              type="button"
              whileHover={reducedMotion ? undefined : { x: -2 }}
              whileTap={reducedMotion ? undefined : { scale: 0.96 }}
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#d8d1c2] bg-white px-3.5 py-1.5 text-xs font-bold text-[#162743] transition hover:border-[#2b5fa3] hover:text-[#2b5fa3]"
            >
              <ArrowLeft size={14} />
              返回
            </motion.button>
          )}
          <div className="min-w-0">
            <h2 className="truncate text-lg font-black tracking-tight text-[#162743] sm:text-xl">{item.name}</h2>
          </div>
          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${
            open ? 'bg-[#2b5fa3] text-white' : 'bg-slate-200 text-slate-600'
          }`}>
            {open ? '进行中' : phase(item)}
          </span>
        </div>

        {/* Segmented tab switcher */}
        <div className="relative inline-flex rounded-full border border-[#dfd8c8] bg-[#f1ecdf] p-1 text-xs font-bold">
          {([
            ...(open ? [{ id: 'setup' as const, label: '挑战配置', icon: SlidersHorizontal }] : []),
            { id: 'board' as const, label: '排行榜', icon: Trophy },
          ]).map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`relative z-10 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition-colors ${
                  active ? 'text-[#162743]' : 'text-slate-500 hover:text-[#162743]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={reducedMotion ? undefined : `challenge-tab-${item.id}`}
                    transition={SPRING}
                    className="absolute inset-0 -z-10 rounded-full bg-white shadow-xs"
                  />
                )}
                <Icon size={13} />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Split layout matching Sketch 1: Left = Region Map & Bus Network, Right = Tags / CTA / Board */}
      <div className="grid lg:grid-cols-[minmax(0,46%)_minmax(0,54%)]">
        {/* Left: Geographic map + live bus network */}
        <motion.div
          layoutId={reducedMotion ? undefined : `challenge-map-${item.id}`}
          transition={SPRING}
          className="border-b border-[#e5decb] p-4 sm:p-5 lg:border-b-0 lg:border-r"
        >
          <ChallengeRegionMap
            provinces={provinces}
            catalog={catalog}
            excluded={settings.excluded}
            variant="detail"
            open={open}
            onToggleCity={open && allCities.length > 1 ? toggleCity : undefined}
            canExcludeMore={settings.excluded.length < cities.length - 1}
          />
        </motion.div>

        {/* Right: Configuration & Start CTA / Leaderboard */}
        <div className="flex flex-col justify-between p-5 sm:p-6">
          <AnimatePresence mode="wait">
            {tab === 'setup' && open ? (
              <motion.div
                key="setup"
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="space-y-5"
              >
                {/* Compact header summary */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e3dccb] bg-white px-4 py-3">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-slate-500">{provinceText} · {shortDate(item.end)} 截止</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.modes.map(m => (
                        <span key={m} className="rounded-md bg-[#eef4fc] px-2 py-0.5 text-xs font-bold text-[#2b5fa3]">
                          {gameNames[m]}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-[11px] font-semibold text-slate-500">当前倍率</span>
                    <motion.span
                      key={totalMultiplier}
                      initial={reducedMotion ? false : { scale: 0.86, opacity: 0.6 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={SPRING}
                      className="text-2xl font-black tabular-nums tracking-tight text-[#2b5fa3]"
                    >
                      {rounded(totalMultiplier)}×
                    </motion.span>
                  </div>
                </div>

                {blocked ? (
                  <MaintenanceNotice feature={blocked} />
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-600">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#efeae0] px-2.5 py-1 font-semibold text-[#162743]">
                        <Clock size={12} />
                        每局 30 分钟
                      </span>
                      <span>每题限时 5 分钟</span>
                      <span>答错或超时结束</span>
                    </div>

                    {/* Tag groups */}
                    <div className="space-y-4">
                      {availableGroups(item).map(group => (
                        <fieldset key={group.label} className="space-y-2">
                          <legend className="text-xs font-bold text-[#475569]">{group.label}</legend>
                          <div className="flex flex-wrap gap-2">
                            {group.tags.map(t => {
                              const active = settings.tags.includes(t.id);
                              const applicable = item.modes.filter(m => t.applies.includes(m));
                              return (
                                <motion.button
                                  type="button"
                                  key={t.id}
                                  whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                                  aria-pressed={active}
                                  onClick={() => {
                                    const tags = settings.tags.filter(id => !group.tags.some(tag => tag.id === id));
                                    set({ ...settings, tags: active ? tags : [...tags, t.id] });
                                  }}
                                  className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                                    active
                                      ? 'border-[#2b5fa3] bg-[#2b5fa3] text-white shadow-xs'
                                      : 'border-[#dfd8c8] bg-white text-[#162743] hover:border-[#2b5fa3]'
                                  }`}
                                >
                                  <span>{t.label}</span>
                                  <strong className={`ml-1.5 tabular-nums ${active ? 'text-blue-100' : 'text-[#2b5fa3]'}`}>
                                    {t.factor}×
                                  </strong>
                                  {applicable.length < item.modes.length && (
                                    <span className={`mt-0.5 block text-[11px] font-normal ${active ? 'text-blue-100/90' : 'text-slate-500'}`}>
                                      {applicable.map(m => gameNames[m]).join('、')}
                                    </span>
                                  )}
                                </motion.button>
                              );
                            })}
                          </div>
                        </fieldset>
                      ))}

                      {/* City exclusion */}
                      {allCities.length > 1 && cities.length > 1 && (
                        <fieldset className="space-y-2">
                          <legend className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#475569]">
                            <span>排除城市</span>
                            <span className="font-semibold tabular-nums text-[#2b5fa3]">
                              当前 {rounded(exclusionFactor)}×（最低 0.5×）
                            </span>
                            <span className="font-normal text-slate-500">
                              剩余 {cities.length - settings.excluded.length} 城
                            </span>
                          </legend>
                          <div className="flex flex-wrap gap-1.5">
                            {cities.map(city => {
                              const off = settings.excluded.includes(city);
                              return (
                                <motion.button
                                  key={city}
                                  type="button"
                                  whileTap={reducedMotion ? undefined : { scale: 0.95 }}
                                  aria-pressed={off}
                                  disabled={!off && settings.excluded.length === cities.length - 1}
                                  onClick={() => toggleCity(city)}
                                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-40 ${
                                    off
                                      ? 'border-[#d6cfc0] bg-[#ece6d8] text-slate-500 line-through'
                                      : 'border-[#dfd8c8] bg-white text-[#162743] hover:border-[#2b5fa3]'
                                  }`}
                                >
                                  {city}
                                </motion.button>
                              );
                            })}
                          </div>
                        </fieldset>
                      )}
                    </div>

                    {missingCounty && !!cities.length && (
                      <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                        猜县城至少需要两个有数据的县城，请调整排除范围。
                      </p>
                    )}
                    {error && <p role="alert" className="text-xs font-semibold text-red-700">{error}</p>}

                    <div className="pt-2">
                      <motion.button
                        type="button"
                        whileHover={reducedMotion ? undefined : { scale: 1.015 }}
                        whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                        disabled={busy || !cities.length || missingCounty}
                        onClick={start}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#2b5fa3] px-6 py-3.5 text-sm font-black text-white shadow-[0_12px_28px_-10px_rgba(43,95,163,0.65)] transition hover:bg-[#234f89] disabled:opacity-50"
                      >
                        {busy ? '准备中…' : loggedIn ? `开始挑战（${rounded(totalMultiplier)}×）` : '登录参加挑战'}
                        {!busy && <ArrowUpRight size={17} />}
                      </motion.button>
                    </div>
                  </>
                )}
              </motion.div>
            ) : (
              <motion.div
                key="board"
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-base font-black text-[#162743]">
                    <Trophy size={18} className="text-[#2b5fa3]" />
                    {open ? '挑战排行榜' : '历史排行榜'}
                  </h3>
                  <span className="text-xs font-medium text-slate-500">
                    {shortDate(item.start)} — {shortDate(item.end)}
                  </span>
                </div>
                <div className="divide-y divide-[#e8e1d2] rounded-2xl border border-[#e3dccb] bg-white px-4">
                  {board?.map((r, i) => (
                    <div key={i} className="flex items-center gap-3 py-3 text-sm tabular-nums">
                      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-black ${
                        i === 0 ? 'bg-amber-100 text-amber-800'
                          : i === 1 ? 'bg-slate-200 text-slate-700'
                            : i === 2 ? 'bg-orange-100 text-orange-800'
                              : 'text-slate-400'
                      }`}>
                        {i + 1}
                      </span>
                      <span className="flex-1 truncate font-semibold text-[#162743]">{r.name}</span>
                      <strong className="font-black text-[#2b5fa3]">{r.score}</strong>
                    </div>
                  ))}
                  {!board?.length && (
                    <p className="py-10 text-center text-sm text-slate-500">
                      {failed ? '榜单读取失败' : board ? '暂无成绩，等你来开局' : '正在读取…'}
                    </p>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  );
}

type BoardEntry = { name: string; score: number };

function useChallengeBoard(id?: string) {
  const [board, setBoard] = useState<BoardEntry[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!id) {
      setBoard(undefined);
      setFailed(false);
      return;
    }
    const controller = new AbortController();
    setBoard(undefined);
    setFailed(false);
    routeEditRequest<{ entries: BoardEntry[] }>(`/challenges/${id}/board`, undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setBoard(result.entries); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id]);
  return { board, failed };
}

function ChallengeCard({
  item, id, open, status, provinces, catalog, reducedMotion, onSelect,
}: {
  item: Challenge | null;
  id: string;
  open: boolean;
  status: string;
  provinces: string[];
  catalog: PublishedCity[];
  reducedMotion: boolean;
  onSelect: () => void;
}) {
  const { board, failed } = useChallengeBoard(item?.id);
  const entries = board?.slice(0, 10) ?? [];
  return (
    <motion.button
      type="button"
      layoutId={reducedMotion ? undefined : `challenge-card-${id}`}
      transition={SPRING}
      whileHover={reducedMotion ? undefined : { y: -4 }}
      whileTap={reducedMotion ? undefined : { scale: 0.985 }}
      onClick={onSelect}
      className={`group flex h-[35rem] w-[min(88vw,22rem)] shrink-0 snap-start flex-col overflow-hidden rounded-[28px] border text-left transition-shadow ${
        open
          ? 'border-[#23528f] bg-gradient-to-b from-[#2f66ad] to-[#23508c] text-white shadow-[0_18px_40px_-20px_rgba(35,80,140,0.65)] hover:shadow-[0_24px_48px_-18px_rgba(35,80,140,0.75)]'
          : 'border-[#dfd8c8] bg-[#faf7f0] text-[#162743] shadow-xs hover:border-[#2b5fa3]/50 hover:shadow-md'
      }`}
    >
      <span className="flex w-full items-center justify-between gap-2 px-6 pt-6 text-xs font-bold">
        <span className={`truncate ${open ? 'text-blue-100' : 'text-slate-500'}`}>
          {item ? challengeProvinceLabel(item) : '历史归档'}
        </span>
        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
          open
            ? 'bg-white text-[#23508c]'
            : status === '已结束'
              ? 'bg-[#e9e3d5] text-slate-600'
              : 'bg-blue-100 text-blue-800'
        }`}>
          {status}
        </span>
      </span>

      <span className="mt-3 line-clamp-2 break-words px-6 text-2xl font-black leading-tight tracking-tight">
        {item?.name ?? testChallenge.title}
      </span>

      <motion.span
        layoutId={reducedMotion ? undefined : `challenge-map-${id}`}
        transition={SPRING}
        className="flex w-full items-center justify-center px-5 pb-4 pt-2"
      >
        <ChallengeRegionMap
          provinces={provinces}
          catalog={catalog}
          variant="card"
          open={open}
          compact
          archive={!item}
        />
      </motion.span>

      <span className={`relative -mt-4 mx-3 mb-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border px-3 pb-1 pt-2 backdrop-blur-md ${
        open
          ? 'border-white/15 bg-[#173b6c]/55 text-white shadow-[0_18px_30px_-24px_rgba(0,0,0,0.55)]'
          : 'border-[#e3dccb] bg-[#f4efe3]/95 text-[#162743]'
      }`}>
        <span className={`flex items-center justify-between pb-1 text-[10px] font-bold ${open ? 'text-blue-100/85' : 'text-slate-500'}`}>
          <span>排行榜前十</span>
          <span>{item ? (board ? `${entries.length} 人` : failed ? '读取失败' : '读取中') : '历史归档'}</span>
        </span>
        <span className="min-h-0 flex-1 overflow-y-auto pr-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {item ? (
            entries.length ? entries.map((entry, index) => (
              <span key={`${entry.name}-${index}`} className={`flex h-[1.2rem] items-center gap-2 border-b text-[11px] tabular-nums last:border-0 ${
                open ? 'border-white/8' : 'border-[#e8e1d2]'
              }`}>
                <span className={`w-4 shrink-0 text-center text-[10px] font-black ${
                  index === 0
                    ? open ? 'text-amber-200' : 'text-amber-700'
                    : index === 1
                      ? open ? 'text-slate-200' : 'text-slate-500'
                      : index === 2
                        ? open ? 'text-orange-200' : 'text-orange-700'
                        : open ? 'text-white/45' : 'text-slate-400'
                }`}>
                  {index + 1}
                </span>
                <span className={`min-w-0 flex-1 truncate font-semibold ${open ? 'text-white/95' : 'text-[#162743]'}`}>
                  {entry.name}
                </span>
                <strong className={`shrink-0 font-black ${open ? 'text-white' : 'text-[#2b5fa3]'}`}>
                  {entry.score}
                </strong>
              </span>
            )) : (
              <span className={`flex h-full items-center justify-center px-3 text-center text-[11px] font-semibold ${
                open ? 'text-blue-100/70' : 'text-slate-500'
              }`}>
                {failed ? '榜单读取失败' : board ? '暂无成绩，等你来开局' : '正在读取榜单…'}
              </span>
            )
          ) : (
            <span className={`flex h-full items-center justify-center px-3 text-center text-[11px] font-semibold ${
              open ? 'text-blue-100/70' : 'text-slate-500'
            }`}>
              进入查看历史榜单
            </span>
          )}
        </span>
      </span>

      <span className="flex w-full items-center justify-between gap-2 border-t border-current/12 px-6 py-4 text-xs font-bold">
        <span className={open ? 'text-blue-100' : 'text-slate-500'}>
          {item
            ? open
              ? `${shortDate(item.end)} 截止`
              : status === '未开始'
                ? `${shortDate(item.start)} 开始`
                : '查看排行榜'
            : '查看榜单'}
        </span>
        <ArrowUpRight size={17} className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </span>
    </motion.button>
  );
}

export function ChallengeShelf(props: Props) {
  const [selected, select] = useState(props.archive ? (testChallenge.id as string) : '');
  const [items, setItems] = useState<Challenge[]>([]);
  const [error, setError] = useState(false);
  const [clock, setClock] = useState(Date.now);
  const rail = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();

  useLayoutEffect(() => {
    if (selected) return;
    if (rail.current) rail.current.scrollLeft = 0;
  }, [selected, props.archive]);

  useEffect(() => {
    const controller = new AbortController();
    let offset = 0;
    async function load() {
      try {
        const data = await routeEditRequest<{ challenges: Challenge[]; now: number }>('/challenges', undefined, controller.signal);
        offset = data.now - Date.now();
        setItems(data.challenges);
        setClock(data.now);
        setError(false);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void load();
    const timer = setInterval(() => setClock(Date.now() + offset), 1000);
    const refresh = setInterval(() => { if (!document.hidden) void load(); }, 30000);
    return () => { controller.abort(); clearInterval(timer); clearInterval(refresh); };
  }, []);

  const active = items.find(c => c.id === selected);
  const old = selected === testChallenge.id;
  const order = ['进行中', '未开始', '已结束'];
  const sorted = [...items].sort((a, b) => order.indexOf(phase(a, clock)) - order.indexOf(phase(b, clock)) || b.start - a.start);

  return (
    <LayoutGroup>
      {props.error && <p role="alert" className="mb-3 text-sm font-semibold text-red-700">{props.error}</p>}
      {error && <p role="alert" className="mb-3 text-sm font-semibold text-amber-800">暂时无法更新挑战列表。</p>}
      <AnimatePresence mode="wait">
        {old ? (
          <motion.div
            key="archive"
            initial={reducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
            transition={{ duration: 0.22 }}
          >
            {!props.archive && (
              <button
                type="button"
                className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#d8d1c2] bg-white px-4 py-1.5 text-sm font-bold text-[#162743] transition hover:border-[#2b5fa3] hover:text-[#2b5fa3]"
                onClick={() => select('')}
              >
                <ArrowLeft size={15} />
                全部挑战
              </button>
            )}
            {props.children}
          </motion.div>
        ) : active ? (
          <ChallengeSetup
            key={active.id}
            {...props}
            item={active}
            open={phase(active, clock) === '进行中'}
            showBack={!props.archive}
            onBack={() => select('')}
          />
        ) : (
          <motion.div
            key="rail"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            <div className="mb-5 flex items-center gap-2">
              <h2 className="mr-auto text-xl font-black tracking-tight text-[#162743]">全部挑战</h2>
              {props.review && (
                <button
                  type="button"
                  className="rounded-full border border-[#d8d1c2] bg-white px-3.5 py-1.5 text-xs font-bold text-[#2b5fa3] transition hover:border-[#2b5fa3]"
                  onClick={props.review}
                >
                  复盘上局
                </button>
              )}
              {!!items.length && [-1, 1].map(d => (
                <button
                  key={d}
                  type="button"
                  aria-label={d < 0 ? '向左浏览' : '向右浏览'}
                  className="rounded-full border border-[#dfd8c8] bg-white p-2 text-[#162743] transition hover:border-[#2b5fa3] hover:text-[#2b5fa3]"
                  onClick={() => rail.current?.scrollBy({ left: d * ((rail.current.firstElementChild?.clientWidth ?? 300) + 16), behavior: 'smooth' })}
                >
                  {d < 0 ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
                </button>
              ))}
            </div>

            <div ref={rail} className="flex snap-x snap-mandatory gap-5 overflow-x-auto pb-6 pt-1">
              {[...sorted, null].map(c => {
                const id = c?.id ?? testChallenge.id;
                const status = c ? phase(c, clock) : '已结束';
                const open = status === '进行中';
                const provinces = c ? challengeProvinces(c) : [];
                return (
                  <ChallengeCard
                    key={id}
                    item={c}
                    id={id}
                    open={open}
                    status={status}
                    provinces={provinces}
                    catalog={props.catalog}
                    reducedMotion={Boolean(reducedMotion)}
                    onSelect={() => select(id)}
                  />
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </LayoutGroup>
  );
}
