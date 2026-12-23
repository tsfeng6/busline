import {mercatorY, overviewStrokeWidth} from '../src/utils/cityOverview';
import { inferBusCategory } from '../src/utils/autoRouteTags';
import { BUS_CATEGORY_DRAW_ORDER, type BusCategory } from '../src/utils/routeTags';
import {cityOverviewPNG} from './city-overview-png';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createGzip,createGunzip,gzipSync,gunzipSync} from 'node:zlib';
import {Readable} from 'node:stream';
import {dirname,join} from 'node:path';
export function overviewCategory(line: {name?: string; busCategory?: BusCategory}): BusCategory {
 return line.busCategory ?? inferBusCategory(line.name) ?? '城市城乡公交';
}

export const TILE_MIN_ZOOM=2,TILE_MAX_ZOOM=13,TILE_SIZE=256,TILE_PIXEL_RATIO=3;
export const LOW_ZOOM_MAX=7;
export const OVERVIEW_RASTER_SIZE=TILE_SIZE*TILE_PIXEL_RATIO;
const RASTER_SIZE=OVERVIEW_RASTER_SIZE;
export const tileZoom=(key:string)=>{const raw=key.startsWith('s/')?key.slice(2):key;return Number(raw.slice(0,raw.indexOf('/')));};
const baseTileKey=(key:string)=>key.startsWith('s/')?key.slice(2):key;
const compareTileKeys=(a:string,b:string)=>(tileZoom(a)-tileZoom(b))||(a<b?-1:a>b?1:0);

export async function serializeTileRecords(entries:Iterable<[string,Uint8Array]>,count:number):Promise<Buffer>{
 function* records(){
  const header=Buffer.alloc(4);header.writeUInt32BE(count);
  yield header;
  for(const [key,pixels] of entries){
   const name=Buffer.from(key,'utf8'),length=Buffer.alloc(4);
   length.writeUInt32BE(name.length);
   yield length;
   yield name;
   yield pixels;
  }
 }
 const source=Readable.from(records());
 const gzip=createGzip();
 source.on('error',error=>gzip.destroy(error));
 const compressed:Buffer[]=[];
 try {
  for await(const chunk of source.pipe(gzip)) compressed.push(chunk);
  return Buffer.concat(compressed);
 } finally {source.destroy();gzip.destroy();}
}
export function worldPixel(point:[number,number],zoom:number):[number,number]{
 const size=TILE_SIZE*2**zoom;return [(point[0]+180)/360*size,(180-mercatorY(point[1]))/360*size];
}
/** One byte per coverage pixel, with optional bounded disk-backed working storage. */
export class CityOverviewTiles{
 private tiles=new Map<string,{pixels:Uint8Array;dirty:boolean}>();
 private tileKeys=new Set<string>();
 constructor(private options:{cacheDirectory?:string;maxResidentTiles?:number;maxTiles?:number}={}){
  if(options.maxTiles!==undefined&&(!Number.isSafeInteger(options.maxTiles)||options.maxTiles<1))throw Error('Invalid tile count limit');
  if(options.maxResidentTiles!==undefined&&(!Number.isInteger(options.maxResidentTiles)||options.maxResidentTiles<1))throw Error('Invalid resident tile limit');
 }
 get residentBytes(){return this.tiles.size*RASTER_SIZE*RASTER_SIZE;}
 private cachePath(key:string){return join(this.options.cacheDirectory!,`${key}.raw.gz`);}
 private readPixels(key:string){
  return gunzipSync(readFileSync(this.cachePath(key)),{maxOutputLength:RASTER_SIZE*RASTER_SIZE});
 }
 private pixels(key:string){
  let tile=this.tiles.get(key);
  if(tile)return tile;
  if(this.options.cacheDirectory&&this.tiles.size>=(this.options.maxResidentTiles??128)){
   const oldest=this.tiles.keys().next().value!;
   const entry=this.tiles.get(oldest)!;
   if(entry.dirty){const path=this.cachePath(oldest);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,gzipSync(entry.pixels,{level:1}));}
   this.tiles.delete(oldest);
  }
  const existed=this.tileKeys.has(key);
  if(!existed&&this.tileKeys.size>=(this.options.maxTiles??100000))throw Error('City tile publication budget exceeded');
  const pixels=existed?this.readPixels(key):new Uint8Array(RASTER_SIZE*RASTER_SIZE);
  if(pixels.length!==RASTER_SIZE*RASTER_SIZE)throw Error('Invalid tile working file');
  tile={pixels,dirty:!existed};this.tiles.set(key,tile);this.tileKeys.add(key);return tile;
 }
 private paint(z:number,x:number,y:number,alpha:number,suspended=false,catIdx=1){
  if(alpha<=0)return;
  const tx=Math.floor(x/RASTER_SIZE),ty=Math.floor(y/RASTER_SIZE);
  if(tx<0||ty<0||tx>=2**z||ty>=2**z)return;
  const key=suspended?`s/${z}/${tx}/${ty}`:`${z}/${tx}/${ty}`;
  const tile=this.pixels(key),pixels=tile.pixels;
  const index=(((y%RASTER_SIZE)+RASTER_SIZE)%RASTER_SIZE)*RASTER_SIZE+((x%RASTER_SIZE)+RASTER_SIZE)%RASTER_SIZE;
  if(suspended){
   if(alpha>pixels[index]){pixels[index]=alpha;tile.dirty=true;}
   return;
  }
  const a5=Math.max(1,Math.min(31,Math.round((alpha/255)*31)));
  const cur=pixels[index],curCat=cur>>5,curA5=cur&31;
  if(catIdx>curCat){
   // Avoid faint anti-alias fringes of specialty lines punching holes in solid backbone strokes
   if(curCat>0&&a5<10&&curA5>=16)return;
   pixels[index]=(catIdx<<5)|a5;tile.dirty=true;
  }else if(catIdx===curCat&&a5>curA5){
   pixels[index]=(catIdx<<5)|a5;tile.dirty=true;
  }
 }
 add(data:{lines?:{name?:string;path:[number,number][];suspended?:boolean;busCategory?:BusCategory}[]}){
  for(let z=TILE_MIN_ZOOM;z<=TILE_MAX_ZOOM;z++){
   const radius=overviewStrokeWidth(z)*TILE_PIXEL_RATIO/2;
   const support=Math.ceil(radius+.5);
   for(const line of data.lines||[]){
   const suspended=line.suspended===true;
   const category=overviewCategory(line);
   const catIdx=Math.max(1,BUS_CATEGORY_DRAW_ORDER.indexOf(category)+1);
   let prev:[number,number]|null=null;
   for(const point of line.path||[]){
    if(!point.every(Number.isFinite)||Math.abs(point[0])>180||Math.abs(point[1])>85){prev=null;continue;}
    const p=worldPixel(point,z).map(v=>v*TILE_PIXEL_RATIO) as [number,number];
    if(prev&&p[0]===prev[0]&&p[1]===prev[1])continue;
    const a=prev||p,dx=p[0]-a[0],dy=p[1]-a[1],major=Math.max(Math.abs(dx),Math.abs(dy));
    if(major>RASTER_SIZE*2**z/2){prev=p;continue;}
    // Coverage is scaled from a CSS-pixel width, so changing raster density or
    // map zoom affects sharpness, not the visual line weight.
    const steep=Math.abs(dy)>Math.abs(dx),count=Math.max(1,Math.ceil(major));
    for(let i=0;i<=count;i++){
     const t=i/count,x=a[0]+dx*t,y=a[1]+dy*t;
     const primary=Math.round(steep?y:x),secondary=steep?x:y,base=Math.floor(secondary);
     for(let offset=-support;offset<=support;offset++){
      const side=base+offset,alpha=Math.round(Math.max(0,Math.min(1,radius+.5-Math.abs(side-secondary)))*255);
      this.paint(z,steep?side:primary,steep?primary:side,alpha,suspended,catIdx);
     }
    }
    prev=p;
   }
   }
  }
 }
 get keys(){return [...new Set([...this.tileKeys].map(baseTileKey))].sort();}
 private get allRawKeys(){return [...this.tileKeys].sort();}
 *files(prefix:string){
  for(const key of this.keys){
   const pixels=this.tileKeys.has(key)?this.rawPixels(key):new Uint8Array(RASTER_SIZE*RASTER_SIZE);
   const suspKey=`s/${key}`;
   const suspended=this.tileKeys.has(suspKey)?this.rawPixels(suspKey):undefined;
   yield {path:`${prefix}/${key}.png`,content:cityOverviewPNG({width:RASTER_SIZE,height:RASTER_SIZE,pixels,suspended,alpha:true})};
  }
 }
 /** Raw coverage for a single tile (resident or disk-backed). */
 rawPixels(key:string){return this.tiles.get(key)?.pixels??this.readPixels(key);}
 private mergeTile(key:string,source:Uint8Array){
  const entry=this.pixels(key),target=entry.pixels;let changed=false;
  const isSuspended=key.startsWith('s/');
  for(let i=0;i<source.length;i++){
   const s=source[i];
   if(!s)continue;
   const t=target[i];
   if(isSuspended){
    if(s>t){target[i]=s;changed=true;}
    continue;
   }
   const sCat=s>>5,sA=s&31,tCat=t>>5,tA=t&31;
   if(sCat>tCat){
    if(tCat>0&&sA<10&&tA>=16)continue;
    target[i]=s;changed=true;
   }else if(sCat===tCat&&sA>tA){
    target[i]=s;changed=true;
   }
  }
  if(changed)entry.dirty=true;
 }
 /** Max-merge another (disk-backed) layer into this instance, tile by tile. */
 mergeLayer(other:CityOverviewTiles){for(const key of other.allRawKeys)this.mergeTile(key,other.rawPixels(key));}
 /** Keep the existing gzip format while encoding one tile at a time, zoom-ascending so low-zoom reads finish first. */
 async serializeLayer(onTile?:(key:string,pixels:Uint8Array)=>void,filter?:(key:string)=>boolean):Promise<Buffer>{
  const rawKeys=(filter?this.allRawKeys.filter(k=>filter(baseTileKey(k))):this.allRawKeys).sort(compareTileKeys);
  const coverage=this;
  function* entries():Generator<[string,Uint8Array]> {
   for(const key of rawKeys){
    const pixels=coverage.rawPixels(key);
    onTile?.(key,pixels);
    yield [key,pixels];
   }
  }
  return serializeTileRecords(entries(),rawKeys.length);
 }
 /** Read cached coverage in bounded records, including gzip produced before streaming. */
 async mergeSerializedLayer(buffer:Buffer,onlyKeys?:ReadonlySet<string>,wantedCount?:number,capture?:{match:(key:string)=>boolean;onTile:(key:string,pixels:Uint8Array)=>void}){
  const stream=Readable.from([buffer]).pipe(createGunzip());
  const chunks=stream[Symbol.asyncIterator]();
  let remaining=Buffer.alloc(0);
  const read=async(size:number)=>{
   const part=Buffer.allocUnsafe(size);
   let written=0;
   while(written<size){
    if(!remaining.length){
     const next=await chunks.next();
     if(next.done)throw Error('Truncated overview coverage');
     remaining=next.value;
    }
    const count=Math.min(size-written,remaining.length);
    part.set(remaining.subarray(0,count),written);
    written+=count;
    remaining=remaining.subarray(count);
   }
   return part;
  };
  const skip=async(size:number)=>{
   let skipped=0;
   while(skipped<size){
    if(!remaining.length){
     const next=await chunks.next();
     if(next.done)throw Error('Truncated overview coverage');
     remaining=next.value;
    }
    const count=Math.min(size-skipped,remaining.length);
    skipped+=count;
    remaining=remaining.subarray(count);
   }
  };
  let stoppedEarly=false;
  try {
   const count=(await read(4)).readUInt32BE();
   if(count>100000)throw Error('Invalid overview tile count');
   let matched=0;
   for(let i=0;i<count;i++){
    const length=(await read(4)).readUInt32BE();
    if(length<1||length>40)throw Error('Invalid overview tile key length');
    const key=(await read(length)).toString('utf8');
    if(!/^(?:s\/)?\d+\/\d+\/\d+$/.test(key))throw Error('Invalid overview tile key');
    const base=baseTileKey(key);
    const wantMerge=!onlyKeys||onlyKeys.has(base);
    const wantCapture=Boolean(capture?.match(base));
    if(!wantMerge&&!wantCapture){
     await skip(RASTER_SIZE*RASTER_SIZE);
     continue;
    }
    const pixels=await read(RASTER_SIZE*RASTER_SIZE);
    if(wantCapture)capture!.onTile(key,pixels);
    if(wantMerge){
     this.mergeTile(key,pixels);
     // Only count active tiles toward early-exit if no suspended records can follow;
     // since s/<key> sorts after <key> within the same zoom, skip early-exit when wantedCount is set and suspended records may exist.
    }
   }
   if(!stoppedEarly&&(remaining.length||!(await chunks.next()).done))throw Error('Unexpected trailing overview coverage');
  } finally {stream.destroy();}
 }
}
