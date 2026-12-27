import { contestLineDataset } from './contestLineDataset';
import { gameCityCenter, gameUrbanArea } from './gameUrbanArea';
import { drawMemoryRoute, memoryPool } from './memoryRoute';
import { scopedDataset } from './scopedDataset';
import type { CityDataset } from './cityDataset';
import type { Scope } from './challengeScope';

export async function drawingQuestion(city:string,load:(city:string)=>Promise<CityDataset>,signal:AbortSignal,previous:string,scope?:Scope) {
  if (!gameCityCenter(city)) throw Error('暂无该城市的市区边界');
  const raw = await load(city);
  signal.throwIfAborted();
  const data = await contestLineDataset(scope ? await scopedDataset(raw,scope,'line') : raw);
  const polygons = await gameUrbanArea(city);
  signal.throwIfAborted();
  const pool = memoryPool(data.lines,polygons);
  if (!pool.size) throw Error('暂无足够的绘制线路');
  const route = drawMemoryRoute(pool,previous);
  return {targetCity:city,correctAnswer:route.name,promptText:route.name,options:[],isFillIn:false,
    lineInfos:[{id:'',name:route.name,path:route.path,via_stops:route.stops.map(({name,point})=>({name,location:{lng:point[0],lat:point[1]}}))}],
    route};
}
