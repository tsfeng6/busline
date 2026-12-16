import { createHash } from 'node:crypto';
import { brotliDecompressSync } from 'node:zlib';
import type { CityDataset } from '../utils/cityDataset';
import {
  isCityV2BrManifest,
  readCityV2BrPayload,
  v2ToLegacyCityDataset,
  type CityDatasetV2,
  type CityV2BrManifest,
} from '../utils/cityDatasetV2';

export async function readNodeCityV2Br(
  manifest: CityV2BrManifest,
  readBytes: (path: string) => Promise<Uint8Array>,
): Promise<CityDataset> {
  const v2 = await readCityV2BrPayload(
    manifest,
    readBytes,
    bytes => new Uint8Array(brotliDecompressSync(bytes)),
    bytes => createHash('sha256').update(bytes).digest('hex'),
  );
  return v2ToLegacyCityDataset(v2);
}

/** Fast verified reader for trusted on-disk city-v2-br snapshots (skips re-copying path vertices). */
export async function readNodeCityV2BrFast(
  manifest: CityV2BrManifest,
  readBytes: (path: string) => Promise<Uint8Array>,
): Promise<CityDataset> {
  if (!isCityV2BrManifest(manifest)) throw new Error('v2 Brotli 清单无效。');
  const bytes = await readBytes(manifest.file);
  if (bytes.byteLength !== manifest.bytes || createHash('sha256').update(bytes).digest('hex') !== manifest.sha256) {
    throw new Error('v2 Brotli 分片校验失败。');
  }
  const v2 = JSON.parse(brotliDecompressSync(bytes).toString('utf8')) as CityDatasetV2;
  return v2ToLegacyCityDataset(v2);
}
