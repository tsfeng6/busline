import { buslineDataRoot } from './scriptRuntime';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readlinkSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const mode = process.argv[2] === 'weekly' ? 'weekly' : 'daily';
const root = buslineDataRoot();
const dbPath = join(root, 'route-edits.sqlite');
const log = (...args: unknown[]) => console.log(new Date().toISOString(), mode, ...args);
const run = (command: string, args: string[], options: Record<string, unknown> = {}) => execFileSync(command, args, { encoding: 'utf8', ...options });

function publishBusy() {
  try {
    const count = String(execFileSync('bash', ['-c', "pgrep -fc '[t]okyo-city-data.ts publish|[p]ublish-route-edits.ts prepare' || true"], { encoding: 'utf8' })).trim();
    return Number(count) > 0;
  } catch { return false; }
}

function approvedQueue() {
  if (!existsSync(dbPath)) return 0;
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const row = db.prepare(`select count(*) as count from edit_orders o
      join edit_submission_details d on d.order_id=o.id
      where o.state='approved' and d.publish_requested is not null`).get() as { count: number } | undefined;
    return Number(row?.count ?? 0);
  } finally { db.close(); }
}

if (publishBusy() || approvedQueue() > 0) {
  log('skip: publish worker running or approved queue is not empty');
  process.exit(0);
}

try {
  for (const entry of readdirSync(join(root, 'tmp'), { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith('busline-tile-work-')) {
      rmSync(join(root, 'tmp', entry.name), { recursive: true, force: true });
    }
  }
} catch (error) { log('tmp cleanup failed', error instanceof Error ? error.message : error); }

try {
  const front = '/var/www/busline-frontend';
  const current = readlinkSync(join(front, 'current')).split('/').pop();
  const releases = join(front, 'releases');
  const entries = readdirSync(releases, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => ({ name: entry.name, mtime: statSync(join(releases, entry.name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  let keptOther = false, kept = 0;
  for (const entry of entries) {
    if (entry.name === current) { kept++; continue; }
    if (!keptOther) { keptOther = true; kept++; continue; }
    rmSync(join(releases, entry.name), { recursive: true, force: true });
  }
  log('frontend releases kept', kept);
} catch (error) { log('frontend cleanup failed', error instanceof Error ? error.message : error); }

try {
  if (statSync('/var/log/nginx/access.log').size > 200 * 1024 * 1024) {
    try {
      run('logrotate', ['-f', '/etc/logrotate.d/nginx']);
      log('nginx access log rotated');
    } catch {
      run('truncate', ['-s', '0', '/var/log/nginx/access.log']);
      log('nginx access log truncated');
    }
  }
} catch (error) { log('nginx cleanup failed', error instanceof Error ? error.message : error); }

const cutoff = Date.now() - 7 * 86400000;
const deleteBatch = `import sqlite3
con = sqlite3.connect(${JSON.stringify(dbPath)})
con.execute('PRAGMA foreign_keys=ON')
cur = con.execute("delete from edit_items where order_id in (select id from edit_orders where mode='batch' and state='published' and updated<?)", (${cutoff},))
con.commit()
print(cur.rowcount)
con.close()`;
try {
  log('deleted published batch items', run('sudo', ['-u', 'busline-data', 'python3', '-c', deleteBatch]).trim());
} catch (error) { log('database cleanup failed', error instanceof Error ? error.message : error); }

if (mode === 'weekly') {
  if (publishBusy() || approvedQueue() > 0) { log('skip weekly: publish became busy'); process.exit(0); }
  log('weekly cleanup: stopping service');
  try {
    execFileSync('systemctl', ['stop', 'busline-data'], { stdio: 'inherit' });
    const script = join(dirname(fileURLToPath(import.meta.url)), 'cleanup-snapshots.ts');
    execFileSync('sudo', ['-u', 'busline-data', 'node', '--import', 'tsx', script], { cwd: '/opt/busline-server', stdio: 'inherit' });
    const vacuum = `import sqlite3
con = sqlite3.connect(${JSON.stringify(dbPath)})
con.execute('VACUUM')
con.close()
print('vacuum ok')`;
    log(run('sudo', ['-u', 'busline-data', 'python3', '-c', vacuum]).trim());
  } finally {
    execFileSync('systemctl', ['start', 'busline-data'], { stdio: 'inherit' });
  }
}

log('done');
