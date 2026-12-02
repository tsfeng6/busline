import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const releaseFormat = /^[a-f0-9]{40}-[a-z0-9-]{1,70}$/;

/** Upload a complete, immutable release before switching the bucket's active pointer. */
export function publishCityR2(env: NodeJS.ProcessEnv = process.env, run = execFileSync) {
  const bucket = env.CITY_R2_BUCKET ?? '';
  const account = env.CLOUDFLARE_ACCOUNT_ID ?? '';
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) || !/^[a-f0-9]{32}$/.test(account)) {
    throw Error('Set CITY_R2_BUCKET and CLOUDFLARE_ACCOUNT_ID before publishing.');
  }
  if (!env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) throw Error('R2 upload credentials are missing.');
  const output = resolve(env.CITY_STATIC_OUTPUT_DIR || '.r2-publication', 'city-data/v1');
  for (const path of ['publication.json', 'overview-map.json', 'transit-map.json', 'planner-v1/index.json']) {
    if (!existsSync(join(output, path))) throw Error(`R2 publication is missing ${path}.`);
  }
  const metadata = JSON.parse(readFileSync(join(output, 'publication.json'), 'utf8'));
  const label = env.CITY_R2_RELEASE_LABEL || 'v1';
  const release = `${metadata.commit}-${label}`;
  if (!releaseFormat.test(release) || !Number.isInteger(metadata.cities) || metadata.cities < 1) throw Error('City publication metadata is invalid.');
  const base = 's3://' + bucket;
  const endpoint = `https://${account}.r2.cloudflarestorage.com`;
  const aws = (args: string[]) => run('aws', ['--endpoint-url', endpoint, '--region', 'auto', ...args], {
    env: { ...env, AWS_PAGER: '', AWS_REQUEST_CHECKSUM_CALCULATION: 'WHEN_REQUIRED',
      AWS_RESPONSE_CHECKSUM_VALIDATION: 'WHEN_REQUIRED' },
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  const readJson = (key: string) => {
    try { return JSON.parse(aws(['s3', 'cp', `${base}/${key}`, '-', '--only-show-errors'])); }
    catch (error: any) {
      if (!/(?:\(404\)|NoSuchKey)/i.test(String(error?.stderr || ''))) throw error;
      return null;
    }
  };
  const active = readJson('active.json');
  if (active && !releaseFormat.test(active.release)) throw Error('The existing R2 active release is invalid.');
  if (active?.release === release) return { release, alreadyActive: true };
  const previous = active?.release;
  const prefix = `releases/${release}`;
  const marker = `${prefix}/_complete.json`;
  const complete = readJson(marker);
  if (complete && complete.release !== release) throw Error('The existing R2 release marker is invalid.');
  const dir = mkdtempSync(join(tmpdir(), 'busline-r2-'));
  try {
    const pointer = join(dir, 'active.json');
    const putJson = (path: string, key: string) =>
      aws(['s3', 'cp', path, `${base}/${key}`, '--content-type', 'application/json', '--cache-control', 'no-store', '--only-show-errors']);
    if (!complete) {
      aws(['s3', 'sync', output, `${base}/${prefix}/city-data/v1/`, '--only-show-errors', '--no-progress']);
      const completed = join(dir, 'complete.json');
      writeFileSync(completed, JSON.stringify({ release }));
      putJson(completed, marker);
    }
    writeFileSync(pointer, JSON.stringify({ release, previous }));
    putJson(pointer, 'active.json');
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return { release, previous };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(publishCityR2()); }
  catch (error) { console.error(error instanceof Error ? error.message : 'R2 publication failed.'); process.exitCode = 1; }
}
