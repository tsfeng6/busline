import {cityThumbnailURL,normalizeQuizCatalog,type OverviewTileIndex} from './cityOverview';
import type {PublishedCity} from './localTransit';
import {cityDataCache} from './spatialLoader';
import type {CityDataset} from './cityDataset';
import {loadSharedCityForGame} from './sharedCityClient';
import {fetchVersionedIndexJson} from './indexCache';
type PublishedOverview = {cities: PublishedCity[]; schemaVersion?: number; tiles?: OverviewTileIndex};
let catalogTask:Promise<PublishedOverview>|undefined;
let catalogAt=0,revision='';
export function loadPublishedOverview(refresh=false):Promise<PublishedOverview>{
 if(catalogTask&&catalogAt&&(refresh||Date.now()-catalogAt>60000)){catalogTask=undefined;catalogAt=0;}
 if(!catalogTask)catalogTask=(async()=>{
  const read = async (file: string) => {
   const controller = new AbortController();
   const timer = setTimeout(() => controller.abort(), 30000);
   try {
    let value: { cities?: unknown[]; schemaVersion?: number; tiles?: OverviewTileIndex };
    if (typeof fetchVersionedIndexJson === 'function') {
     value = await fetchVersionedIndexJson<{ cities?: unknown[]; schemaVersion?: number; tiles?: OverviewTileIndex }>(
      import.meta.env.BASE_URL,
      file,
      { query: '?v=local-games-v1', signal: controller.signal, forceRefresh: refresh },
     );
    } else {
     const base = !import.meta.env.BASE_URL || import.meta.env.BASE_URL === './' ? '/' : import.meta.env.BASE_URL;
     const response = await globalThis.fetch(`${base}city-data/v2/${file}?v=local-games-v1`,
      { cache: 'no-cache', redirect: 'error', signal: controller.signal });
     if (!response.ok) throw Error('暂时无法读取已收录城市，请稍后重试。');
     value = await response.json();
    }
    if(!Array.isArray(value.cities))throw Error('城市目录格式无效。');
    return { ...value, cities: value.cities };
   } finally { clearTimeout(timer); }
  };
  const data=await read('overview-map.json').catch(()=>read('overview.json'));
  const nextRevision=String(data.tiles?.revision||'');if(revision&&nextRevision!==revision)cityDataCache.invalidate();revision=nextRevision;catalogAt=Date.now();
  return {cities:normalizeQuizCatalog(data.cities),schemaVersion:data.schemaVersion,tiles:data.tiles};
 })().catch(error=>{catalogTask=undefined;throw error;});
 return catalogTask;
}
export async function loadPublishedCities(refresh=false):Promise<PublishedCity[]>{
 return (await loadPublishedOverview(refresh)).cities;
}
export async function loadGameCityImage(city: PublishedCity, signal: AbortSignal) {
 if (!city.thumbnail?.endsWith('.png')) throw Error('暂时无法读取城市线网题图。');
 const response = await fetch(cityThumbnailURL(import.meta.env.BASE_URL, city), { signal, cache:'force-cache' });
 if (!response.ok) throw Error('暂时无法读取城市线网题图。');
 const blob = await response.blob();
 if (blob.type !== 'image/png' || blob.size > 2 * 1024 * 1024) throw Error('城市线网题图格式无效。');
 return await new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1]);
  reader.onerror = () => reject(Error('暂时无法读取城市线网题图。'));
  reader.readAsDataURL(blob);
 });
}
export async function loadGameCity(city:string,onPart?:(completed:number,total:number)=>void):Promise<CityDataset>{
 const cached=cityDataCache.peek(city);if(cached)return cached;
 try{
  const data=await loadSharedCityForGame(city,onPart);cityDataCache.remember(data);return data;
 }catch(error:any){
  if(error?.status===404)throw Error('该城市的已保存线路暂时不可用，请选择其他城市。');
  throw Error('读取城市线路超时或网络不稳定，请检查网络后重试。',{cause:error});
 }
}
