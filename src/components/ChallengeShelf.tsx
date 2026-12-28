import { isDrawing, drawingPass, challengeNames as gameNames } from '../utils/provinceChallenge';
import { dailyTitles,dailySeconds } from '../utils/dailyPlan';
import { CommunityChallengeCreator } from './CommunityChallengeCreator';
import { LobbyGrid } from './LobbyGrid';
import {ChallengeBoard} from './ChallengeBoard';
import {scopedCatalog} from '../utils/challengeQuestion';
import { ArrowLeft, ArrowUpRight, Clock, SlidersHorizontal, Trophy } from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { testChallenge } from '../utils/contestRules';
import {
  availableGroups, startingTags, stageAt,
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
  showBack, boardFirst,
}: Omit<Props, 'children' | 'archive' | 'error'> & {
  item: Challenge;
  open: boolean;
  onBack: () => void;
  showBack: boolean; boardFirst: boolean;
}) {
  const [settings, set] = useState<Settings>({ tags: startingTags(item), excluded: [] });
  const [tab, setTab] = useState<'setup' | 'board'>(open && !boardFirst ? 'setup' : 'board');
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
      const run = await routeEditRequest<Run>('/challenges/' + item.id + '/start', { method: 'POST', body: { ...settings, dailyVersion:2,drawingVersion:1,rulesVersion:1, scopeVersion:1,prefixVersion:1, expectedMultiplier: totalMultiplier } });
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
            <h2 className="truncate text-lg font-black tracking-tight text-[#162743] sm:text-xl">{item.dailyCity?'每日挑战 · ':''}{item.name}</h2>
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
            allowedCities={item.dailyCity || item.design?.scope ? allCities : undefined}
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
                {item.modes.some(isDrawing) && <p className="text-xs font-bold text-m3-primary">绘制题达到 {drawingPass} 分过关</p>}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-slate-500">
                      {provinceText} · {item.permanent || item.end - item.start > 365 * 86400000 ? '长期开放' : `${shortDate(item.end)} 截止`}
                      {item.communityAuthor ? ` · 投稿人：${item.communityAuthor}` : ''}
                    </p>
                    {item.description && (
                      <p className="rounded-xl bg-white/70 px-3 py-2 text-xs leading-relaxed text-slate-700 border border-slate-200/60">
                        {item.description}
                      </p>
                    )}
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
                      {item.dailyCity?<span>共 5 题 · 每题 30 分钟 · 满分 1000 分（答案距离/绘制得分与用时综合计分）</span>:<><span>每题 {item.design?.seconds ?? 300} 秒{item.design?.limit ? ` · 共 ${item.design.limit} 题` : null}</span>
                      <span>答错或超时结束</span></>}
                    </div>

                    {item.dailyCity&&<ol className="grid gap-1 text-sm">{dailyTitles.map((title,i)=>
                      <li key={title} className="flex justify-between gap-3"><span>{i+1}. {title}</span><span>{dailySeconds[i]/60} 分钟</span></li>)}</ol>}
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
                        disabled={busy || (!item.dailyCity&&!cities.length) || missingCounty}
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
                    {item.permanent || item.end - item.start > 365 * 86400000 ? `${shortDate(item.start)} 起长期开放` : `${shortDate(item.start)} — ${shortDate(item.end)}`}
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

export function ChallengeShelf(props: Props) {
  const [selected, select] = useState(props.archive ? (testChallenge.id as string) : '');
  const [creatingCommunity, setCreatingCommunity] = useState(false);
  const [category,choose]=useState('');
  const [search,setSearch]=useState('');
  const [boardFirst,showBoard]=useState(false);
  const [items, setItems] = useState<Challenge[]>([]);
  const [error, setError] = useState(false);
  const [clock, setClock] = useState(Date.now);
  const anchor = useRef<HTMLDivElement>(null);
  const scroll = useRef(0);
  const reducedMotion = useReducedMotion();

  useLayoutEffect(() => {
    const pane=anchor.current?.closest('.game-lobby');
    if (pane) pane.scrollTop=selected?0:scroll.current;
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
  return (
    <LayoutGroup>
      <div ref={anchor} />
      {props.error && <p role="alert" className="mb-3 text-sm font-semibold text-red-700">{props.error}</p>}
      {error && <p role="alert" className="mb-3 text-sm font-semibold text-amber-800">暂时无法更新挑战列表。</p>}
      <div className="grid [&>*]:col-start-1 [&>*]:row-start-1 [&>*]:min-w-0">
      <AnimatePresence mode="sync">
        {creatingCommunity ? (
          <motion.div
            key="community-creator"
            initial={reducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
            transition={{ duration: 0.22 }}
          >
            <CommunityChallengeCreator catalog={props.catalog} onBack={() => setCreatingCommunity(false)} />
          </motion.div>
        ) : old ? (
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
            showBack={!props.archive} boardFirst={boardFirst}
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
            <LobbyGrid items={items} catalog={props.catalog} clock={clock} category={category} choose={choose}
              search={search} setSearch={setSearch} review={props.review}
              onCreateCommunity={() => {
                if (!props.loggedIn) return props.login();
                setCreatingCommunity(true);
              }}
              select={(id,board=false)=>{
                scroll.current=anchor.current?.closest('.game-lobby')?.scrollTop??0;
                showBoard(board);
                select(id);
              }}/>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </LayoutGroup>
  );
}
