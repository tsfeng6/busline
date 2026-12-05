import { execFile, execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, readdir, readlink, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { mirrorCitySnapshots } from './publish-city-static';
import { validateProvinceOverrides, writeCityProvinceIndex } from './city-province-index';
import { syncSearchIndex } from '../src/server/searchIndex';

const dataPath = 'city-data/v1';
export const git = (repo: string, ...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
const commit = (repo: string, message: string) =>
  git(repo, '-c', 'user.name=Busline', '-c', 'user.email=busline@localhost', 'commit', '-m', message);

export async function optionalRead(path: string) {
  try { return await readFile(path); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
}

async function currentRelease(root: string) {
  return readlink(join(root, 'current')).catch(error => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
}

async function publishRelease(root: string, build: (output: string) => Promise<void>, expectedPrevious?: string) {
  await mkdir(join(root, 'releases'), { recursive: true });
  const previous = expectedPrevious ?? await currentRelease(root);
  const id = randomUUID();
  const release = join(root, 'releases', id);
  const temporaryLink = join(root, `.current-${id}`);
  let activated = false;
  try {
    await mkdir(release);
    await build(release);
    const data = join(release, dataPath);
    const manifest = JSON.parse(await readFile(join(data, 'publication.json'), 'utf8'));
    const overrides = JSON.parse((await optionalRead(join(root, 'province-overrides.json')))?.toString() ?? '{}');
    await rm(join(data, 'provinces.json'), { force: true });
    const provinces = await writeCityProvinceIndex(data, overrides);
    if (!provinces.length || provinces.reduce((sum, province) => sum + province.count, 0) !== manifest.cities) {
      throw Error('Province index count does not match the publication manifest');
    }
    await symlink(join('releases', id), temporaryLink);
    if (await currentRelease(root) !== previous) throw Error('Active release changed during publication');
    await rename(temporaryLink, join(root, 'current'));
    activated = true;
    // Keep the last active generation for rollback. Clean only directories
    // created by this publisher and only after the new release is in service.
    const releases = join(root, 'releases');
    try {
      for (const entry of await readdir(releases, { withFileTypes: true })) {
        if (entry.isDirectory() && /^[a-f0-9-]{36}$/.test(entry.name)
          && entry.name !== id && join('releases', entry.name) !== previous) {
          const oldRelease = join(releases, entry.name);
          if (process.platform === 'win32') await rm(oldRelease, { recursive: true });
          else await new Promise<void>(resolve => execFile('rm', ['-rf', '--', oldRelease], () => resolve()));
        }
      }
    } catch (error) { console.warn('Could not remove old data releases', error); }
  } finally {
    await rm(temporaryLink, { force: true });
    if (!activated) await rm(release, { recursive: true, force: true });
  }
}

export async function seedTokyoData(root: string, source: string) {
  const repo = join(root, 'snapshots');
  const initialized = await stat(join(repo, '.git')).then(() => true, error => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });
  if (initialized && await optionalRead(join(root, 'current', dataPath, 'publication.json')))
    throw Error('Snapshot repository already initialized');
  await mkdir(root, { recursive: true });
  const seed = join(root, `.seed-${randomUUID()}`);
  try {
    await mkdir(join(seed, dataPath), { recursive: true });
    const data = join(source, dataPath);
    if (!initialized) {
      git(seed, 'init', '-q');
      for (const entry of await readdir(data, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const isSnapshot = await stat(join(data, entry.name, 'latest.json')).then(() => true, error => {
          if (error.code === 'ENOENT') return false;
          throw error;
        });
        if (isSnapshot) await cp(join(data, entry.name), join(seed, dataPath, entry.name), { recursive: true });
      }
      git(seed, 'add', '--', dataPath);
      commit(seed, 'Import existing Busline snapshots');
      await rename(seed, repo);
    }
    await publishRelease(root, async release => {
      await mkdir(dirname(join(release, dataPath)), { recursive: true });
      await cp(data, join(release, dataPath), { recursive: true, verbatimSymlinks: true });
    });
  } finally { await rm(seed, { recursive: true, force: true }); }
}

export async function reorganizeTokyoData(root: string) {
  const active = await readlink(join(root, 'current'));
  const data = join(root, active, dataPath);
  await publishRelease(root, async release => {
    await mkdir(dirname(join(release, dataPath)), { recursive: true });
    await cp(data, join(release, dataPath), { recursive: true, verbatimSymlinks: true });
  }, active);
}

export async function commitTokyoSnapshot(repo: string, files: { path: string; content: string | Buffer }[]) {
  if (!files.length) return;
  for (const { path, content } of files) {
    const file = join(repo, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  git(repo, 'add', '--', dataPath);
  if (git(repo, 'diff', '--cached', '--name-only')) commit(repo, 'Save uploaded Busline snapshot');
}

export async function publishTokyoData(root: string) {
  const repo = join(root, 'snapshots');
  const head = git(repo, 'rev-parse', 'HEAD');
  const active = JSON.parse((await optionalRead(join(root, 'current', dataPath, 'publication.json')))?.toString() ?? '{}');
  const output = join(root, 'builds', head);
  if (active.commit === head) {
    await rm(output, { recursive: true, force: true });
    return;
  }
  const currentTarget = await currentRelease(root);
  const activeDir = currentTarget ? join(root, currentTarget) : '';
  const hasLiveStatic = Boolean(activeDir
    && await optionalRead(join(activeDir, dataPath, 'transit.json'))
    && await optionalRead(join(activeDir, dataPath, 'overview.json')));
  if (hasLiveStatic) {
    const overrides = JSON.parse((await optionalRead(join(root, 'province-overrides.json')))?.toString() ?? '{}');
    validateProvinceOverrides(overrides);
    // True in-place dirty-tile incremental update: atomically replace only
    // modified tiles/packs and indexes directly in the live release directory
    // without copying or deleting 300k unchanged static files.
    await mirrorCitySnapshots(head, activeDir, repo, join(root, 'layers'), join(root, 'cache'),
      { siteLimit: Infinity, resume: false, inPlace: true });
    const data = join(activeDir, dataPath);
    const manifest = JSON.parse(await readFile(join(data, 'publication.json'), 'utf8'));
    const provinces = await writeCityProvinceIndex(data, overrides);
    if (!provinces.length || provinces.reduce((sum, province) => sum + province.count, 0) !== manifest.cities) {
      throw Error('Province index count does not match the publication manifest');
    }
    try {
      const stats = await syncSearchIndex(root);
      if (stats.updatedCities || stats.removedCities) {
        console.log(`Search index synced: ${stats.updatedCities} updated, ${stats.removedCities} removed (${stats.totalCities} cities)`);
      }
    } catch (error) {
      console.error('Search index sync warning:', error);
    }
    return;
  }
  await mirrorCitySnapshots(head, output, repo, join(root, 'layers'), join(root, 'cache'), { siteLimit: Infinity, resume: true });
  await publishRelease(root, async release => {
    try {
      await rename(join(output, 'city-data'), join(release, 'city-data'));
    } catch (error: any) {
      if (error?.code !== 'EXDEV') throw error;
      await cp(join(output, 'city-data'), join(release, 'city-data'), { recursive: true });
    }
  });
  await rm(output, { recursive: true, force: true });
  try {
    const stats = await syncSearchIndex(root);
    console.log(`Search index synced: ${stats.updatedCities} updated, ${stats.removedCities} removed (${stats.totalCities} cities)`);
  } catch (error) {
    console.error('Search index sync warning:', error);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(process.env.BUSLINE_DATA_ROOT || '/srv/busline-data');
  try {
    if (process.argv[2] === 'seed' && process.argv[3]) await seedTokyoData(root, resolve(process.argv[3]));
    else if (process.argv[2] === 'publish') await publishTokyoData(root);
    else if (process.argv[2] === 'reorganize') await reorganizeTokyoData(root);
    else if (process.argv[2] === 'sync-search') {
      const stats = await syncSearchIndex(root, { force: process.argv.includes('--force'), log: msg => console.log(msg) });
      console.log(`Done: ${stats.totalCities} cities (${stats.updatedCities} updated, ${stats.removedCities} removed)`);
    }
    else throw Error('Usage: tokyo-city-data.ts seed EXISTING_WEB_ROOT | publish | reorganize | sync-search [--force]');
  } catch (error) { console.error(error); process.exitCode = 1; }
}
