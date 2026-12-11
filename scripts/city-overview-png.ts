import {deflateSync} from 'node:zlib';
function crc32(bytes:Buffer){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
function chunk(type:string,data:Buffer){const tag=Buffer.from(type),head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);tail.writeUInt32BE(crc32(Buffer.concat([tag,data])));return Buffer.concat([head,tag,data,tail]);}

// 4-bit indexed palette (16 entries): 0 = transparent, 1..8 = active blue (8 alpha levels),
// 9..15 = suspended gray (7 alpha levels). Cuts tile size by ~70% vs 32-bit RGBA PNG.
const PLTE = Buffer.alloc(16 * 3);
const TRNS_ALPHA = Buffer.alloc(16);
const TRNS_OPAQUE = Buffer.alloc(16);
for (let i = 1; i <= 8; i++) {
  PLTE[i * 3] = 0x34; PLTE[i * 3 + 1] = 0x6d; PLTE[i * 3 + 2] = 0xb3;
  TRNS_ALPHA[i] = Math.min(255, Math.round((i / 8) * 255));
  TRNS_OPAQUE[i] = 255;
}
for (let i = 1; i <= 7; i++) {
  const j = 8 + i;
  PLTE[j * 3] = 0x94; PLTE[j * 3 + 1] = 0xa3; PLTE[j * 3 + 2] = 0xb8;
  TRNS_ALPHA[j] = Math.min(255, Math.round((i / 7) * 255));
  TRNS_OPAQUE[j] = 255;
}

/** Transparent 4-bit indexed PNG; all pixels outside the observed network remain fully transparent. */
export function cityOverviewPNG({width,height,pixels,suspended,alpha=false}:{width:number;height:number;pixels:Uint8Array;suspended?:Uint8Array;alpha?:boolean}){
 const header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=4;header[9]=3;
 const rowBytes=Math.ceil(width/2);
 const rows=Buffer.alloc(height*(1+rowBytes));
 for(let y=0;y<height;y++){
  const dstRow=y*(1+rowBytes)+1;
  for(let x=0;x<width;x++){
   const idx=y*width+x,a=pixels[idx],s=suspended?suspended[idx]:0;
   if(!a&&!s)continue;
   const pal=a
     ? (alpha ? Math.max(1,Math.min(8,Math.round((a/255)*8))) : 8)
     : (8 + (alpha ? Math.max(1,Math.min(7,Math.round((s/255)*7))) : 7));
   if((x&1)===0)rows[dstRow+(x>>1)]|=(pal<<4);
   else rows[dstRow+(x>>1)]|=pal;
  }
 }
 return Buffer.concat([
  Buffer.from([137,80,78,71,13,10,26,10]),
  chunk('IHDR',header),
  chunk('PLTE',PLTE),
  chunk('tRNS',alpha?TRNS_ALPHA:TRNS_OPAQUE),
  chunk('IDAT',deflateSync(rows,{level:9})),
  chunk('IEND',Buffer.alloc(0)),
 ]);
}
