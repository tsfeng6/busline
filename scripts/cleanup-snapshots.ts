import { buslineDataRoot } from './scriptRuntime';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { clearCityHistorySnapshots } from '../src/server/citySnapshots';

const root = buslineDataRoot();
const repo = join(root, 'snapshots');
if (!existsSync(join(repo, '.git'))) {
  console.log('cleanup-snapshots: no git repository, skip');
  process.exit(0);
}

const base = join(repo, 'city-data', 'v1');
let cleared = 0, failed = 0, removed = 0;
for (const entry of readdirSync(base, { withFileTypes: true })) {
  if (!entry.isDirectory() || !existsSync(join(base, entry.name, 'history'))) continue;
  try {
    const result = clearCityHistorySnapshots(repo, entry.name);
    removed += result.deleted;
    cleared++;
  } catch (error) {
    failed++;
    console.error('cleanup-snapshots: failed', entry.name, error instanceof Error ? error.message : error);
  }
}

const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
const branch = git('rev-parse', '--abbrev-ref', 'HEAD').trim();
if (!branch || branch === 'HEAD') throw new Error('cleanup-snapshots: detached HEAD');
const orphan = `history-reset-${Date.now()}`;
git('checkout', '--orphan', orphan);
git('add', '-A', 'city-data');
execFileSync('git', ['-C', repo, '-c', 'user.name=Busline Cleanup', '-c', 'user.email=admin@busline.cc',
  'commit', '-m', 'Reset snapshot history'], { stdio: 'inherit' });
git('branch', '-D', branch);
git('branch', '-m', branch);
git('reflog', 'expire', '--expire=now', '--all');
git('gc', '--prune=now');
console.log(JSON.stringify({ cleared, failed, removed, branch, commits: Number(git('rev-list', '--count', 'HEAD').trim()) }));
