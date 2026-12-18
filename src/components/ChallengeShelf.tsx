import {ChallengeBoard} from './ChallengeBoard';
import {scopedCatalog} from '../utils/challengeQuestion';
import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, Clock, SlidersHorizontal, Trophy } from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { gameNames, testChallenge } from '../utils/contestRules';
import {
  availableGroups, startingTags, cover, stageAt,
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
  const [settings, set] = useState<Settings>({ tags: startingTags(item), excluded: [] });
  const [tab, setTab] = useState<'setup' | 'board'>(open ? 'setup' : 'board');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reducedMotion = useReducedMotion();
  const { closed } = useMaintenance();
  const blocked = item.modes.find(m => closed.includes(m));
  const provinces = challengeProvinces(item);
  const provinceText = challengeProvinceLabel(item);
  const allCities = challengeCities(item);
  const pool=scopedCatalog(item,catalog);
  const selectable=item.design?.scope?.allowExclude!==false;
  const cities = [...new Set(pool.map(row => cityLabel(row.city)))];
  const exclusionFactor = challengeExclusionFactor(settings.excluded.length, allCities.length);
  const totalMultiplier = challengeMultiplier(item, settings, allCities.length);
  const missingCounty = item.modes.includes('county') && new Set(
    pool
      .filter(row => !settings.excluded.includes(cityLabel(row.city)))
      .flatMap(row => row.countySeats.map(seat => seat.name)),
  ).size < 2;

  const toggleCity = (city: string) => {
    if(!selectable||!cities.includes(city)) return;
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
      const run = await routeEditRequest<Run>('/challenges/' + item.id + '/start', { method: 'POST', body: { ...settings, rulesVersion:1, scopeVersion:1,prefixVersion:1, expectedMultiplier: totalMultiplier } });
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
      className="overflow-clip rounded-[30px] bg-[linear-gradient(118deg,#deecfb,#f8fbff_57%,#f4f8fd)] shadow-[0_24px_60px_-28px_rgba(22,39,67,0.22)]"
    >
      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white/45 px-5 py-3.5 backdrop-blur-xl sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          {showBack && (
            <motion.button
              type="button"
              whileHover={reducedMotion ? undefined : { x: -2 }}
              whileTap={reducedMotion ? undefined : { scale: 0.96 }}
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/70 px-3.5 py-1.5 text-xs font-bold text-[#162743] transition hover:border-[#2b5fa3] hover:text-[#2b5fa3]"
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
        <div className="relative inline-flex rounded-full bg-[#204f82]/[.07] p-1 text-xs font-bold">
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
          className="p-3 lg:p-5"
        >
          <ChallengeRegionMap
            provinces={provinces}
            catalog={pool}
            allowedCities={item.design?.scope ? allCities : undefined}
            excluded={settings.excluded}
            variant="detail"
            open={open}
            onToggleCity={selectable && open && allCities.length > 1 ? toggleCity : undefined}
            canExcludeMore={settings.excluded.length < cities.length - 1}
          />
        </motion.div>

        {/* Right: Configuration & Start CTA / Leaderboard */}
        <div className="flex min-w-0 flex-col justify-between bg-white/45 p-5 backdrop-blur-xl sm:p-6">
          <AnimatePresence mode="wait">
            {tab === 'setup' && open ? (
              <motion.div
                key="setup"
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="space-y-4"
              >
                {/* Compact header summary */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-slate-500">{provinceText} · {shortDate(item.end)} 截止</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.modes.map(m => (
                        <span key={m} className="py-0.5 mr-2 text-xs font-bold text-[#2b5fa3]">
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
                      <span className="inline-flex items-center gap-1 py-1 font-semibold text-[#162743]">
                        <Clock size={12} />
                        每局 {item.design?.minutes ?? 30} 分钟
                      </span>
                      <span>每题 {item.design?.seconds ?? 300} 秒{item.design?.limit ? ` · 共 ${item.design.limit} 题` : null}</span>
                      <span>答错或超时结束</span>
                    </div>

                    {!!item.design?.stages.length && <div className="grid gap-2 text-xs text-slate-600">
                      <strong>难度推进 · 阶段指定标签不重复加倍</strong>
                      {item.design.stages.map(s=><div key={s.from}>第 {s.from} 题起　{s.name} · {s.seconds} 秒 · {stageAt(item,settings,s.from).multiplier}×　{availableGroups(item).flatMap(g=>g.tags).filter(t=>s.force.includes(t.id)).map(t=>t.label).join('、')}</div>)}
                    </div>}
                    {item.design?.scope && <div className="text-xs leading-5 text-slate-600">
                      {cities.length} 个可用城市 · {selectable?'可调整范围':'固定范围'} {item.design.scope.custom?' · 自定义线路库':''}
                      {item.design.scope.custom && item.modes.some(m=>m!=='county') && Object.entries(item.design.scope.prefixes??{}).map(([city,list])=><p className="break-all" key={'prefix'+city}>{city} · 仅考前缀「{list.join('」「')}」</p>)}
                      {Object.entries(item.design.scope.districts).map(([city,list])=><p key={city}>{city} · {list.join('、')}</p>)}
                    </div>}
                    {/* Tag groups */}
                    <div className="grid gap-x-3 gap-y-4 xl:grid-cols-2">
                      {availableGroups(item).map(group => (
                        <fieldset key={group.label} className={group.tags.length > 1 && group.label !== '底图' ? "min-w-0 space-y-2 xl:col-span-2" : "min-w-0 space-y-2"}>
                          <legend className="text-xs font-bold text-[#475569]">{group.label}</legend>
                          <div className="flex flex-wrap gap-2">
                            {group.tags.map(t => {
                              const active = settings.tags.includes(t.id);
                              const applicable = item.modes.filter(m => t.applies.includes(m));
                              return (
                                <motion.button
                                  type="button"
                                  key={t.id}
                                  disabled={group.tags.some(tag=>item.design?.tags[tag.id]?.state==='locked')}
                                  whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                                  aria-pressed={active}
                                  onClick={() => {
                                    const tags = settings.tags.filter(id => !group.tags.some(tag => tag.id === id));
                                    set({ ...settings, tags: active ? tags : [...tags, t.id] });
                                  }}
                                  className={`rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                                    active
                                      ? 'bg-[#255eaa] text-white shadow-[0_6px_14px_-6px_#255eaa]'
                                      : 'bg-[#3269a7]/[.07] text-[#162743] hover:bg-[#3269a7]/15'
                                  }`}
                                >
                                  <span>{t.label}{item.design?.tags[t.id]?.state==='locked' ? ' · 固定' : ''}</span>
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
                      {selectable && allCities.length > 1 && cities.length > 1 && (
                        <fieldset className="min-w-0 space-y-2 xl:col-span-2">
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
                                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-40 ${
                                    off
                                      ? 'bg-slate-200/50 text-slate-500 line-through'
                                      : 'bg-[#3269a7]/[.07] text-[#162743] hover:bg-[#3269a7]/15'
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
                <ChallengeBoard item={item}/>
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
  const [total,setTotal]=useState(0);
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
    routeEditRequest<{ entries: BoardEntry[];total:number }>(`/challenges/${id}/board`, undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) {setBoard(result.entries);setTotal(result.total??result.entries.length);} })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id]);
  return { board, failed,total };
}

function ChallengeCard({
  item, id, open, status, provinces, catalog, reducedMotion, onSelect, clock,
}: {
  clock: number;
  item: Challenge | null;
  id: string;
  open: boolean;
  status: string;
  provinces: string[];
  catalog: PublishedCity[];
  reducedMotion: boolean;
  onSelect: () => void;
}) {
  const { board, failed,total } = useChallengeBoard(item?.id);
  const elapsed = item && open && item.end > item.start
    ? Math.max(0, Math.min(100, ((clock - item.start) / (item.end - item.start)) * 100))
    : null;
  const entries = board?.slice(0, 3) ?? [];
  return (
    <motion.button
      type="button"
      layoutId={reducedMotion ? undefined : `challenge-card-${id}`}
      transition={SPRING}
      whileTap={reducedMotion ? undefined : { scale: 0.985 }}
      style={open && item && (item.design || item.legacyColors) ? {background:cover(item.design ?? {colors:item.legacyColors!})} : undefined}
      title={item?.name ?? testChallenge.title}
      onClick={onSelect}
      className={`group flex min-h-[25rem] w-[min(82vw,19rem)] shrink-0 snap-start flex-col overflow-hidden rounded-[26px] text-left focus-visible:outline-offset-[-4px] focus-visible:outline-white transition-shadow ${
        open
          ? 'bg-[radial-gradient(ellipse_at_80%_30%,#458fc4,transparent_56%),linear-gradient(155deg,#235fb0,#143766_86%)] text-white shadow-[0_14px_28px_-18px_#173d70] hover:shadow-[0_18px_30px_-16px_#173d70]'
          : 'bg-white/65 text-[#162743] shadow-sm hover:shadow-md'
      }`}
    >
      <span className="flex w-full items-center justify-between gap-2 px-6 pt-6 text-xs font-bold">
        <span className={`truncate ${open ? 'text-blue-100' : 'text-slate-500'}`}>
          {item ? [challengeProvinceLabel(item),...(item.labels??[])].join(' · ') : '历史归档'}
        </span>
        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
          open
            ? 'bg-[#143766]/40 text-white backdrop-blur-md before:mr-1.5 before:inline-block before:size-1.5 before:rounded-full before:bg-emerald-200'
            : status === '已结束'
              ? 'bg-slate-200/70 text-slate-600'
              : 'bg-blue-100 text-blue-800'
        }`}>
          {status}
        </span>
      </span>

      <span className="mt-3 w-full truncate px-6 text-2xl font-black leading-tight tracking-tight">
        {item?.name ?? testChallenge.title}
      </span>

      <motion.span
        layoutId={reducedMotion ? undefined : `challenge-map-${id}`}
        transition={SPRING}
        className="flex h-40 w-full shrink-0 items-center justify-center [&>svg]:h-full [&>svg]:p-2"
      >
        <ChallengeRegionMap
          provinces={provinces}
          catalog={catalog}
          allowedCities={item?.design?.scope?challengeCities(item):undefined}
          variant="card"
          open={open}
          compact
          archive={!item}
        />
      </motion.span>

      <span className={`relative flex w-full flex-1 flex-col px-6 pt-4 ${open ? 'bg-gradient-to-b from-transparent to-[#12325b]/20' : ''}`}>
        <span className={`flex items-center justify-between pb-2 text-xs font-bold ${open ? 'text-blue-100/85' : 'text-slate-500'}`}>
          <span>{item ? '前三名' : '历史榜单'}</span>
          <span>{item ? (board ? `${total} 人` : failed ? '读取失败' : '读取中') : '历史归档'}</span>
        </span>
        <span className="block">
          {item ? (
            entries.length ? entries.map((entry, index) => (
              <span key={`${entry.name}-${index}`} className="flex h-6 items-center gap-2 text-[13px] tabular-nums">
                <span className={`w-4 shrink-0 text-center text-xs font-bold ${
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
                  {Math.ceil(entry.score)}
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

      <span className="flex w-full items-center justify-between gap-2 px-6 py-5 text-xs font-bold">
        <span className={open ? 'flex-1 text-blue-100' : 'text-slate-500'}>
          {item
            ? open
              ? `${shortDate(item.end)} 截止`
              : status === '未开始'
                ? `${shortDate(item.start)} 开始`
                : '查看排行榜'
            : '查看榜单'}
          {elapsed !== null && (
            <span role="progressbar" aria-label="挑战时间已过" aria-valuenow={Math.floor(elapsed)}
              className="mt-2 block h-1 overflow-hidden rounded-full bg-white/20">
              <span className="block h-full rounded-full bg-white/85" style={{width: elapsed + '%'}} />
            </span>
          )}
        </span>
        <ArrowUpRight size={17} className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </span>
    </motion.button>
  );
}

export function ChallengeShelf(props: Props) {
  const [selected, select] = useState(props.archive ? (testChallenge.id as string) : '');
  const [category,choose]=useState('');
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
    let pending = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const key = 'busline-game-shelf-v1';
    let available = false;
    async function load(second = false) {
      if (pending || controller.signal.aborted) return;
      pending = true;
      const request = new AbortController();
      const cancel = () => request.abort();
      controller.signal.addEventListener('abort', cancel);
      const deadline = setTimeout(cancel, 10000);
      try {
        const data = await routeEditRequest<{ challenges: Challenge[]; now: number }>('/challenges', undefined, request.signal);
        if (controller.signal.aborted) return;
        available = true;
        try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), data })); } catch {}
        offset = data.now - Date.now();
        setItems(data.challenges);
        setClock(data.now);
        setError(false);
      } catch {
        if (controller.signal.aborted) return;
        if (!available) {
          try {
            const saved = JSON.parse(sessionStorage.getItem(key) || 'null');
            if (saved && Date.now() - saved.at < 300000 && Array.isArray(saved.data.challenges)) {
              offset = saved.data.now - saved.at;
              setItems(saved.data.challenges);
              available = true;
            }
          } catch {}
        }
        if (!second) retry = setTimeout(() => void load(true), 1200);
        else setError(!available);
      } finally {
        pending = false;
        clearTimeout(deadline);
        controller.signal.removeEventListener('abort', cancel);
      }
    }
    void load();
    const timer = setInterval(() => setClock(Date.now() + offset), 1000);
    const refresh = setInterval(() => { if (!document.hidden) void load(); }, 30000);
    return () => { controller.abort(); clearTimeout(retry); clearInterval(timer); clearInterval(refresh); };
  }, []);

  const active = items.find(c => c.id === selected);
  const old = selected === testChallenge.id;
  const order = ['进行中', '未开始', '已结束'];
  const labels=[...new Set(items.flatMap(c=>c.labels??[]))];
  const filter=labels.includes(category)?category:'';
  const sorted = items.filter(c=>!filter||c.labels?.includes(filter)).sort((a, b) => order.indexOf(phase(a, clock)) - order.indexOf(phase(b, clock)) || b.start - a.start);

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
                className="mb-5 inline-flex items-center gap-2 rounded-full bg-white/70 px-4 py-1.5 text-sm font-bold text-[#162743] transition hover:border-[#2b5fa3] hover:text-[#2b5fa3]"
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
            <div className="mb-5 flex flex-wrap items-center gap-2">
              <h2 className="mr-auto shrink-0 text-xl font-black tracking-tight text-[#162743]">全部挑战</h2>
              {!!labels.length&&<nav aria-label="挑战类型" className="order-last flex w-full gap-1 overflow-x-auto py-1 sm:order-none sm:w-auto sm:min-w-0 sm:flex-1">
                {['',...labels].map(x=><button key={x} aria-pressed={filter===x} className={'shrink-0 rounded-full px-3 py-1.5 text-xs font-bold '+(filter===x?'bg-[#3068aa] text-white':'text-slate-600 hover:bg-white/70')} onClick={()=>choose(x)}>{x||'全部'}</button>)}
              </nav>}
              {props.review && (
                <button
                  type="button"
                  className="rounded-full bg-white/70 px-3.5 py-1.5 text-xs font-bold text-[#2b5fa3] transition hover:border-[#2b5fa3]"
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
                  className="rounded-full bg-white/75 shadow-sm p-2 text-[#162743] transition hover:border-[#2b5fa3] hover:text-[#2b5fa3]"
                  onClick={() => rail.current?.scrollBy({ left: d * ((rail.current.firstElementChild?.clientWidth ?? 300) + 16), behavior: 'smooth' })}
                >
                  {d < 0 ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
                </button>
              ))}
            </div>

            <div key={filter||"all"} ref={rail} className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-7 pt-1">
              {(filter?sorted:[...sorted, null]).map(c => {
                const id = c?.id ?? testChallenge.id;
                const status = c ? phase(c, clock) : '已结束';
                const open = status === '进行中';
                const provinces = c ? challengeProvinces(c) : [];
                return (
                  <ChallengeCard
                    clock={clock}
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
