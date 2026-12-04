import {mercatorY, overviewStrokeWidth} from '../src/utils/cityOverview';
import {cityOverviewPNG} from './city-overview-png';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createGzip,createGunzip,gzipSync,gunzipSync} from 'node:zlib';
import {Readable} from 'node:stream';
import {dirname,join} from 'node:path';
export const TILE_MIN_ZOOM=2,TILE_MAX_ZOOM=13,TILE_SIZE=256,TILE_PIXEL_RATIO=3;
export const OVERVIEW_RASTER_SIZE=TILE_SIZE*TILE_PIXEL_RATIO;
const RASTER_SIZE=OVERVIEW_RASTER_SIZE;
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
 private paint(z:number,x:number,y:number,alpha:number){
  if(alpha<=0)return;
  const tx=Math.floor(x/RASTER_SIZE),ty=Math.floor(y/RASTER_SIZE);
  if(tx<0||ty<0||tx>=2**z||ty>=2**z)return;
  const key=`${z}/${tx}/${ty}`;
  const tile=this.pixels(key),pixels=tile.pixels;
  const index=(((y%RASTER_SIZE)+RASTER_SIZE)%RASTER_SIZE)*RASTER_SIZE+((x%RASTER_SIZE)+RASTER_SIZE)%RASTER_SIZE;
  // Repeated routes cannot darken or thicken the same edge.
  if(alpha>pixels[index]){pixels[index]=alpha;tile.dirty=true;}
 }
 add(data:{lines?:{path:[number,number][]}[]}){
  for(let z=TILE_MIN_ZOOM;z<=TILE_MAX_ZOOM;z++){
   const radius=overviewStrokeWidth(z)*TILE_PIXEL_RATIO/2;
   const support=Math.ceil(radius+.5);
   for(const line of data.lines||[]){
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
      this.paint(z,steep?side:primary,steep?primary:side,alpha);
     }
    }
    prev=p;
   }
   }
  }
 }
 get keys(){return [...this.tileKeys].sort();}
 *files(prefix:string){
  for(const key of this.tileKeys){const pixels=this.tiles.get(key)?.pixels??this.readPixels(key);
   yield {path:`${prefix}/${key}.png`,content:cityOverviewPNG({width:RASTER_SIZE,height:RASTER_SIZE,pixels,alpha:true})};
  }
 }
 /** Raw coverage for a single tile (resident or disk-backed). */
 rawPixels(key:string){return this.tiles.get(key)?.pixels??this.readPixels(key);}
 private mergeTile(key:string,source:Uint8Array){
  const entry=this.pixels(key),target=entry.pixels;let changed=false;
  for(let i=0;i<source.length;i++)if(source[i]>target[i]){target[i]=source[i];changed=true;}
  if(changed)entry.dirty=true;
 }
 /** Max-merge another (disk-backed) layer into this instance, tile by tile. */
 mergeLayer(other:CityOverviewTiles){for(const key of other.keys)this.mergeTile(key,other.rawPixels(key));}
 /** Keep the existing gzip format while encoding one tile at a time. */
 async serializeLayer(onTile?:(key:string,pixels:Uint8Array)=>void):Promise<Buffer>{
  const keys=this.keys;
  const coverage=this;
  function* records() {
   const count=Buffer.alloc(4);count.writeUInt32BE(keys.length);
   yield count;
   for(const key of keys){
    const name=Buffer.from(key,'utf8'),length=Buffer.alloc(4);
    length.writeUInt32BE(name.length);
    yield length;
    yield name;
    const pixels=coverage.rawPixels(key);
    onTile?.(key,pixels);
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
 /** Read cached coverage in bounded records, including gzip produced before streaming. */
 async mergeSerializedLayer(buffer:Buffer, onlyKeys?:ReadonlySet<string>){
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
  try {
   const count=(await read(4)).readUInt32BE();
   if(count>100000)throw Error('Invalid overview tile count');
   for(let i=0;i<count;i++){
    const length=(await read(4)).readUInt32BE();
    if(length<1||length>40)throw Error('Invalid overview tile key length');
    const key=(await read(length)).toString('utf8');
    if(!/^\d+\/\d+\/\d+$/.test(key))throw Error('Invalid overview tile key');
    const pixels=await read(RASTER_SIZE*RASTER_SIZE);
    if(!onlyKeys||onlyKeys.has(key))this.mergeTile(key,pixels);
   }
   if(remaining.length||!(await chunks.next()).done)throw Error('Unexpected trailing overview coverage');
  } finally {stream.destroy();}
 }
}
