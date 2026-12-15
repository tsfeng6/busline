import { createHash } from 'node:crypto';
import { brotliDecompressSync } from 'node:zlib';
import type { CityDataset } from '../utils/cityDataset';
import {
  readCityV2BrPayload,
  v2ToLegacyCityDataset,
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
