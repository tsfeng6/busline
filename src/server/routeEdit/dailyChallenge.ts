import type { RouteEditBaseline } from '../routeEditBaseline';
import type { BusLine } from '../../types';
import { dailyModes, dailyStart, type DailyPlan, type DailyQuestion } from '../../utils/dailyPlan';
import { dateText, freshDesign, type Challenge } from '../../utils/provinceChallenge';
import { fullContestRouteName } from '../../utils/contestRouteName';
import { orientPublishedRoute } from '../../utils/routeDirectionOrder';
import { clipRouteToRadius, distanceMeters, provinceForCity, type Point } from '../../utils/localTransit';
import { platformNameKey } from '../../utils/stopIdentity';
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
  return {id:'daily-'+date,name:city,type:'province',province,dailyCity:city,labels:['每日挑战'],modes:[...dailyModes],
    start,end:start+86400000,ended:false,design:{...freshDesign(),limit:5,minutes:46}};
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
