import type { RouteEditBaseline } from '../routeEditBaseline';
import type { BusLine } from '../../types';
import {
  dailyDistanceQuality,
  dailyModes,
  dailyQuestionScore,
  dailySeconds,
  dailyStart,
  routeDistanceBetween,
  type DailyGradeResult,
  type DailyPick,
  type DailyPlan,
  type DailyQuestion,
} from '../../utils/dailyPlan';
import { dateText, freshDesign, type Challenge } from '../../utils/provinceChallenge';
import { fullContestRouteName } from '../../utils/contestRouteName';
import { isGameAnswerCorrect } from '../../utils/gameAnswers';
import { orientPublishedRoute } from '../../utils/routeDirectionOrder';
import { clipRouteToRadius, distanceMeters, provinceForCity, regularGameRoute, routeName, type Point } from '../../utils/localTransit';
import { isRailRoute } from '../../utils/lineIdentity';
import { platformNameKey } from '../../utils/stopIdentity';
import { PROVINCE_CITIES } from '../../data/provinceCities';
import { fail } from './auth';

export function dailyConfig(plan:DailyPlan,now=Date.now()):Challenge {
  const {date,city,picks}=plan??{};
  const start=dailyStart(date);
  const province=typeof city==='string' && provinceForCity(city);
  if (!province || !/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(start) || dateText(start).slice(0,10)!==date || start+86400000<=now)
    throw fail(400,'请选择今天或之后的日期和已收录的城市。');
  if (!Array.isArray(picks)||picks.length!==5) throw fail(400,'请指定五道题的答案。');
  picks.forEach((pick,i)=>{
    if (!pick || pick.city!==city || typeof pick.name!=='string'||!pick.name.trim() ||
      (i===1||i===2 ? pick.type!=='busstop'||!point(pick.location) : pick.type!=='busline'||typeof pick.id!=='string'||!pick.id))
      throw fail(400,'请从搜索结果选择第 '+(i+1)+' 题的答案。');
  });
  const description = typeof plan?.description === 'string' && plan.description.trim()
    ? plan.description.trim().slice(0, 200)
    : undefined;
  return {id:'daily-'+date,name:city,type:'province',province,dailyCity:city,description,labels:['每日挑战'],modes:[...dailyModes],
    start,end:start+86400000,ended:false,design:{...freshDesign(),limit:5,minutes:150,seconds:dailySeconds[0]}};
}

const point = (p:Point)=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
const stops = (l:BusLine)=>(l.via_stops??[]).map(s=>({name:s.name,lngLat:[s.location?.lng,s.location?.lat] as Point})).filter(s=>s.name&&point(s.lngLat));
function clean(line:BusLine):BusLine {
  const l=orientPublishedRoute(line);
  return {id:l.id,name:l.name,path:l.path,via_stops:stops(l).map(s=>({name:s.name,location:{lng:s.lngLat[0],lat:s.lngLat[1]}}))};
}

// Resolve the selected directions and platforms once, before publishing. Never reroll on a missing answer.
export async function dailyPaper(baseline:Pick<RouteEditBaseline,'get'>,plan:DailyPlan):Promise<DailyQuestion[]> {
  const {city,picks}=plan;
  const catalog=await baseline.get(city,{needHashes:false});
  const lines:BusLine[]=[];
  let part=-1;
  let data:BusLine[]=[];
  for (const entry of catalog.byTarget.values()) {
    if (entry.suspended) continue;
    if (part!==entry.part) {part=entry.part;data=(await catalog.readPart(part)).lines;}
    const line=data[entry.index];
    if (!line.suspended && line.path?.length>=2 && line.path.every(point)) lines.push(line);
  }
  const result:DailyQuestion[]=[];
  for (const [i,pick] of picks.entries()) {
    const base={targetCity:city,options:[],isFillIn:i<3,showBasemap:i===3,showStops:i!==1};
    const message='第 '+(i+1)+' 题未找到可用的线路或站点，请重新选择。';
    if (pick.type==='busline') {
      const source=lines.find(l=>l.id===pick.id&&l.name===pick.name);
      if (!source) throw fail(400,message);
      const line=clean(source);
      const name=fullContestRouteName(line.name);
      const points=stops(line);
      if (!name || (i>0 && points.length<2)) throw fail(400,message);
      result.push({...base,correctAnswer:name,promptText:i===0?'请根据线路走向猜出线路名称（'+city+'）。':name,
        lineInfos:[line],networkStops:points,route:i===0?undefined:{name,path:line.path,stops:points.map(s=>({name:s.name,point:s.lngLat}))}});
    } else {
      const serving=lines.filter(l=>l.via_stops?.some(s=>platformNameKey(s.name)===platformNameKey(pick.name)&&s.location&&
        distanceMeters([s.location.lng,s.location.lat],pick.location)<=150));
      if (!serving.length) throw fail(400,message);
      const targetPoint={name:pick.name,lngLat:pick.location};
      const lineInfos=i===2?serving.map(clean):undefined;
      const contextPaths=lines.flatMap(line=>clipRouteToRadius(line.path,pick.location,4400));
      if (!contextPaths.length) throw fail(400,message);
      result.push({...base,correctAnswer:pick.name,targetPoint,fallbackCenter:pick.location,contextPaths,
        promptText:(i===1?'请根据标记位置猜公交站':'请根据经过目标站的线路猜公交站')+'（'+city+'）。',
        lineInfos,networkStops:lineInfos?.flatMap(stops)});
    }
  }
  return result;
}

async function loadActiveCityLines(baseline: Pick<RouteEditBaseline, 'get'>, city: string): Promise<BusLine[]> {
  const catalog = await baseline.get(city, { needHashes: false });
  const lines: BusLine[] = [];
  let part = -1;
  let data: BusLine[] = [];
  for (const entry of catalog.byTarget.values()) {
    if (entry.suspended) continue;
    if (part !== entry.part) {
      part = entry.part;
      data = (await catalog.readPart(part)).lines;
    }
    const line = data[entry.index];
    if (!line.suspended && line.path?.length >= 2 && line.path.every(point)) lines.push(line);
  }
  return lines;
}

export async function gradeDailyAnswer(
  baseline: Pick<RouteEditBaseline, 'get'>,
  city: string,
  question: DailyQuestion,
  questionIndex: number,
  input: { answer: string; pick?: DailyPick; drawingScore?: number; elapsedMs: number },
): Promise<DailyGradeResult> {
  const elapsedMs = Number.isFinite(input.elapsedMs) ? Math.max(0, input.elapsedMs) : 0;
  const limitSeconds = dailySeconds[questionIndex] ?? dailySeconds[0];

  // Q4 & Q5: drawing modes reuse existing 0..100 score + time bonus (out of 200)
  if (questionIndex >= 3) {
    const raw = Number.isFinite(input.drawingScore) ? Number(input.drawingScore) : Number(input.answer);
    const quality = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw / 100)) : 0;
    const { score, qualityScore, speedBonus } = dailyQuestionScore(quality, elapsedMs, limitSeconds);
    return { score, qualityScore, speedBonus, exact: raw >= 100, distanceMeters: null };
  }

  const rawAnswer = (input.answer ?? '').trim();
  if (!rawAnswer) {
    return { score: 0, qualityScore: 0, speedBonus: 0, exact: false, distanceMeters: null };
  }

  // Q1: guess bus line (no basemap fill-in)
  if (questionIndex === 0) {
    const exact = isGameAnswerCorrect(rawAnswer, question.correctAnswer, true, 'line', true);
    if (exact) {
      return { ...dailyQuestionScore(1, elapsedMs, limitSeconds), exact: true, distanceMeters: 0 };
    }
    const targetPath = question.lineInfos?.[0]?.path;
    if (!targetPath?.length) {
      return { score: 0, qualityScore: 0, speedBonus: 0, exact: false, distanceMeters: null };
    }
    const lines = await loadActiveCityLines(baseline, city);
    const matched: BusLine[] = [];
    if (input.pick?.type === 'busline' && input.pick.id) {
      const pickId = input.pick.id;
      const byId = lines.find((l) => l.id === pickId);
      if (byId) matched.push(byId);
    }
    if (!matched.length) {
      const targetFull = fullContestRouteName(rawAnswer).toLowerCase();
      const targetBase = routeName(rawAnswer).toLowerCase();
      for (const line of lines) {
        const full = fullContestRouteName(line.name).toLowerCase();
        const base = routeName(line.name).toLowerCase();
        if (full === targetFull || base === targetBase) matched.push(line);
      }
    }
    if (!matched.length) {
      return { score: 0, qualityScore: 0, speedBonus: 0, exact: false, distanceMeters: null };
    }
    let bestDist = Infinity;
    for (const candidate of matched) {
      const d = routeDistanceBetween(candidate.path, targetPath);
      if (d < bestDist) bestDist = d;
    }
    const quality = dailyDistanceQuality(bestDist, 'line');
    return {
      ...dailyQuestionScore(quality, elapsedMs, limitSeconds),
      exact: false,
      distanceMeters: Number.isFinite(bestDist) ? Math.round(bestDist) : null,
    };
  }

  // Q2 & Q3: guess station (network context / accessibility fill-in)
  const exact = isGameAnswerCorrect(rawAnswer, question.correctAnswer, true, 'station', false);
  if (exact) {
    return { ...dailyQuestionScore(1, elapsedMs, limitSeconds), exact: true, distanceMeters: 0 };
  }
  const targetLoc = question.targetPoint?.lngLat;
  if (!targetLoc || !point(targetLoc)) {
    return { score: 0, qualityScore: 0, speedBonus: 0, exact: false, distanceMeters: null };
  }
  let bestDist = Infinity;
  if (input.pick?.type === 'busstop' && point(input.pick.location)) {
    bestDist = distanceMeters(input.pick.location, targetLoc);
  } else {
    const key = platformNameKey(rawAnswer);
    if (key) {
      const lines = await loadActiveCityLines(baseline, city);
      for (const line of lines) {
        for (const s of line.via_stops ?? []) {
          if (!s.name || !s.location) continue;
          const loc: Point = [s.location.lng, s.location.lat];
          if (!point(loc)) continue;
          if (platformNameKey(s.name) === key) {
            const d = distanceMeters(loc, targetLoc);
            if (d < bestDist) bestDist = d;
          }
        }
      }
    }
  }
  if (!Number.isFinite(bestDist)) {
    return { score: 0, qualityScore: 0, speedBonus: 0, exact: false, distanceMeters: null };
  }
  const quality = dailyDistanceQuality(bestDist, 'station');
  return {
    ...dailyQuestionScore(quality, elapsedMs, limitSeconds),
    exact: false,
    distanceMeters: Math.round(bestDist),
  };
}

const NICHE_ROUTE_RE = /区间|支线|专线|定制|微循环|摆渡|接驳|通勤|校车|机场|旅游|班线|快线|快车|慢车|夜\d|夜班|高峰|临\d|短线|加班|环岛|观光|社区|微巴|助学/;
const HAIL_STOP_RE = /^招呼站\d*$|^招手停/;

function pathLengthMeters(path: Point[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += distanceMeters(path[i - 1], path[i]);
  return total;
}

function shuffled<T>(list: T[], random = Math.random): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function toLinePick(city: string, line: BusLine): DailyPick {
  const validStops = stops(line);
  return {
    type: 'busline',
    city,
    id: line.id,
    name: line.name,
    baseName: routeName(line.name),
    startStop: line.start_stop || validStops[0]?.name || '',
    endStop: line.end_stop || validStops.at(-1)?.name || '',
    stime: line.stime || '',
    etime: line.etime || '',
    suspended: false,
  };
}

async function tryBuildRandomDailyForCity(
  baseline: Pick<RouteEditBaseline, 'get'>,
  city: string,
  requireMajorCity: boolean,
  random = Math.random,
): Promise<{ city: string; picks: DailyPick[] } | null> {
  let lines: BusLine[];
  try {
    lines = await loadActiveCityLines(baseline, city);
  } catch {
    return null;
  }
  if (requireMajorCity && lines.length < 40) return null;

  const regularLines = lines.filter((l) => !isRailRoute(l.name) && regularGameRoute(l.name) && !NICHE_ROUTE_RE.test(l.name));
  const mainstreamLines = regularLines
    .map((line) => ({ line, base: routeName(line.name), len: pathLengthMeters(line.path), stopCount: stops(line).length }))
    .filter((item) => item.stopCount >= 6 && item.len >= 4000 && item.base.length > 0);

  // Deduplicate by base route name, keeping one random direction per route
  const byBase = new Map<string, (typeof mainstreamLines)[number]>();
  for (const item of shuffled(mainstreamLines, random)) {
    if (!byBase.has(item.base)) byBase.set(item.base, item);
  }
  const uniqueRoutes = [...byBase.values()];
  if (uniqueRoutes.length < 3) return null;

  // Prefer 6-35km routes with >=8 stops for Q4 & Q5 drawing rounds
  const drawingCandidates = shuffled(
    uniqueRoutes.filter((r) => r.len >= 6000 && r.len <= 35000 && r.stopCount >= 8),
    random,
  );
  const allCandidates = shuffled(uniqueRoutes, random);
  const pickedLines: (typeof uniqueRoutes)[number][] = [];
  const takeLine = (pool: (typeof uniqueRoutes)[number][]) => {
    const found = pool.find((r) => !pickedLines.some((p) => p.base === r.base));
    if (found) pickedLines.push(found);
  };
  takeLine(drawingCandidates.length >= 2 ? drawingCandidates : allCandidates);
  takeLine(drawingCandidates.length >= 2 ? drawingCandidates : allCandidates);
  takeLine(allCandidates);
  if (pickedLines.length < 3) return null;
  const [draw1, draw2, quizLine] = pickedLines;

  // Aggregate busy stops served by multiple distinct regular routes
  type StopCluster = { name: string; loc: Point; routes: Set<string> };
  const clusters = new Map<string, StopCluster[]>();
  const stopSource = regularLines.length >= 10 ? regularLines : lines.filter((l) => !isRailRoute(l.name));
  for (const line of stopSource) {
    const base = routeName(line.name);
    if (!base) continue;
    for (const s of stops(line)) {
      const cleanName = s.name.replace(/(?:公交车站|公交站)$/, '').trim();
      if (!cleanName || HAIL_STOP_RE.test(cleanName)) continue;
      const key = platformNameKey(cleanName);
      if (!key) continue;
      const group = clusters.get(key) ?? [];
      let cluster = group.find((c) => distanceMeters(c.loc, s.lngLat) <= 150);
      if (!cluster) {
        cluster = { name: cleanName, loc: s.lngLat, routes: new Set() };
        group.push(cluster);
        clusters.set(key, group);
      }
      cluster.routes.add(base);
    }
  }
  const allClusters = [...clusters.values()].flat();
  let busyStops: StopCluster[] = [];
  for (const minRoutes of [4, 3, 2]) {
    const tier = allClusters.filter((c) => c.routes.size >= minRoutes);
    if (tier.length >= 2) {
      busyStops = tier;
      break;
    }
  }
  if (busyStops.length < 2) return null;

  const orderedStops = shuffled(busyStops, random);
  const stop1 = orderedStops[0];
  const stop2 = orderedStops.find((s) => s.name !== stop1.name && distanceMeters(s.loc, stop1.loc) >= 500)
    ?? orderedStops.find((s) => s.name !== stop1.name);
  if (!stop2) return null;

  const toStopPick = (c: StopCluster): DailyPick => ({
    type: 'busstop',
    city,
    name: c.name,
    location: c.loc,
    lineCount: c.routes.size,
    sampleLines: [...c.routes].slice(0, 5).join('、'),
  });

  return {
    city,
    picks: [
      toLinePick(city, quizLine.line),
      toStopPick(stop1),
      toStopPick(stop2),
      toLinePick(city, draw1.line),
      toLinePick(city, draw2.line),
    ],
  };
}

export async function randomDailyPlan(
  baseline: Pick<RouteEditBaseline, 'get'>,
  requestedCity?: string,
  excludeCities: string[] = [],
  random = Math.random,
): Promise<{ city: string; picks: DailyPick[] }> {
  if (requestedCity && requestedCity.trim()) {
    const city = requestedCity.trim();
    const built = await tryBuildRandomDailyForCity(baseline, city, false, random);
    if (!built) throw fail(400, `「${city}」暂无足够的大众常规线路或多线路站点可用于随机出题，请更换城市或手动挑选。`);
    return built;
  }
  const allCities = [...new Set(Object.values(PROVINCE_CITIES).flat())].filter((c) => Boolean(provinceForCity(c)));
  const excluded = new Set(excludeCities);
  const preferred = shuffled(allCities.filter((c) => !excluded.has(c)), random);
  const fallback = shuffled(allCities.filter((c) => excluded.has(c)), random);
  const candidates = [...preferred, ...fallback];
  for (const city of candidates.slice(0, 35)) {
    const built = await tryBuildRandomDailyForCity(baseline, city, true, random);
    if (built) return built;
  }
  for (const city of candidates.slice(0, 35)) {
    const built = await tryBuildRandomDailyForCity(baseline, city, false, random);
    if (built) return built;
  }
  throw fail(400, '未能随机抽取到合适的城市，请稍后重试或手动选择城市。');
}
