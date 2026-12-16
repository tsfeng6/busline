import { deflateSync } from 'node:zlib';
import { BUS_CATEGORY_DRAW_ORDER, BUS_CATEGORY_MAP_STYLES } from '../src/utils/routeTags';

function crc32(bytes: Buffer) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer) {
  const tag = Buffer.from(type);
  const head = Buffer.alloc(4);
  const tail = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  tail.writeUInt32BE(crc32(Buffer.concat([tag, data])));
  return Buffer.concat([head, tag, data, tail]);
}

function hexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

// 8-bit indexed palette (256 entries):
// 0 = transparent
// 1..31 = suspended gray (#94a3b8)
// (catIdx << 5) | alpha5 for catIdx 1..7 (matching BUS_CATEGORY_DRAW_ORDER), alpha5 1..31
const PLTE = Buffer.alloc(256 * 3);
const TRNS_ALPHA = Buffer.alloc(256);
const TRNS_OPAQUE = Buffer.alloc(256);

// catIdx = 0 -> suspended gray
for (let a = 1; a <= 31; a++) {
  PLTE[a * 3] = 0x94;
  PLTE[a * 3 + 1] = 0xa3;
  PLTE[a * 3 + 2] = 0xb8;
  TRNS_ALPHA[a] = Math.max(1, Math.min(255, Math.round((a / 31) * 0.65 * 255)));
  TRNS_OPAQUE[a] = 255;
}

// catIdx = 1..7 -> BUS_CATEGORY_DRAW_ORDER
BUS_CATEGORY_DRAW_ORDER.forEach((category, idx) => {
  const catIdx = idx + 1;
  const style = BUS_CATEGORY_MAP_STYLES[category];
  const [r, g, b] = hexRgb(style.color);
  // Slightly boost overview raster alpha so thin nationwide lines stay crisp while preserving color hierarchy
  const maxAlpha = Math.min(0.95, style.alpha + 0.13);
  for (let a = 1; a <= 31; a++) {
    const pal = (catIdx << 5) | a;
    PLTE[pal * 3] = r;
    PLTE[pal * 3 + 1] = g;
    PLTE[pal * 3 + 2] = b;
    TRNS_ALPHA[pal] = Math.max(1, Math.min(255, Math.round((a / 31) * maxAlpha * 255)));
    TRNS_OPAQUE[pal] = 255;
  }
});

/** Transparent 8-bit indexed PNG supporting 7 bus categories + suspended gray with 5-bit anti-aliased alpha. */
export function cityOverviewPNG({
  width,
  height,
  pixels,
  suspended,
  alpha = false,
}: {
  width: number;
  height: number;
  pixels: Uint8Array;
  suspended?: Uint8Array;
  alpha?: boolean;
}) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // 8-bit indexed
  header[9] = 3; // color type 3 (palette)
  const rows = Buffer.alloc(height * (1 + width));
  for (let y = 0; y < height; y++) {
    const srcOffset = y * width;
    const dstOffset = y * (1 + width) + 1;
    for (let x = 0; x < width; x++) {
      const idx = srcOffset + x;
      const p = pixels[idx];
      if (p) {
        const cat = p >> 5;
        const a5 = p & 31;
        // Handle legacy single-channel 0..255 buffers gracefully as catIdx 1 (blue)
        if (cat === 0) {
          const scaled = alpha ? Math.max(1, Math.min(31, Math.round((p / 255) * 31))) : 31;
          rows[dstOffset + x] = (1 << 5) | scaled;
        } else {
          rows[dstOffset + x] = alpha ? p : ((cat << 5) | 31);
        }
        continue;
      }
      const s = suspended ? suspended[idx] : 0;
      if (!s) continue;
      rows[dstOffset + x] = alpha ? Math.max(1, Math.min(31, Math.round((s / 255) * 31))) : 31;
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('PLTE', PLTE),
    chunk('tRNS', alpha ? TRNS_ALPHA : TRNS_OPAQUE),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
