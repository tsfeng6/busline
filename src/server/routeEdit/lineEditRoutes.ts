import { stopTags } from '../../utils/stopTags';
import { rebuildCollectedLine } from '../collectedLine';
import { submissionConsent } from '../uploadConsent';
import type { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BusLine } from '../../types';
import { lineBaseIdentity } from '../../utils/lineIdentity';
import { renameStationOnLine, type StationToRename } from '../../utils/stationRename';
import { stopNameKey } from '../../utils/stopIdentity';
import { nextWorkspaceBranchNumber, workspaceBranchBase } from '../../utils/workspaceBranch';
import { compareLine, lineHash } from '../routeEditBaseline';
import { cityKey, cleanReason, decodeReviewPhoto, digest, fail, readContribution } from './auth';
import type { RouteEditContext } from './context';

export function mountLineEditRoutes(router: Router, ctx: RouteEditContext) {
  const {
    baseline,
    evidenceRoot,
    owners,
    db,
    routeAttribution,
    isBanned,
    poolFor,
    readRole,
    assertClean,
    route,
    proposed,
    recordContribution,
    evidenceName,
    media,
    alreadyResubmitted,
    notDismissed,
    returnedItem,
  } = ctx;

  router.get('/line/source', async (req, res, next) => {
    try {
      const city = cityKey(req.query.city);
      const id = typeof req.query.id === 'string' ? req.query.id : '';
      const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
      if (!name || name.length > 200 || id.length > 200) throw fail(400, '线路信息无效。');
      const source = await routeAttribution(city, id, name);
      res.set('Cache-Control', 'public, max-age=120').json(source);
    } catch (error) {
      next(error);
    }
  });

  router.get('/line/branch-number', route(async (req, res, user) => {
    const city = cityKey(req.query.city);
    const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
    const base = workspaceBranchBase(name);
    if (!base || name.length > 200) throw fail(400, '请填写有效的线路名称。');
    const catalog = await baseline.get(city, { needHashes: false }).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    const names = (catalog?.byBaseName.get(lineBaseIdentity(base)) ?? []).map(line => line.name);
    const submissions = db.prepare(`SELECT i.name FROM edit_items i JOIN edit_orders o ON o.id=i.order_id
      WHERE o.city=? AND i.kind='new'
        AND (o.state IN ('pending','approved','merged','published') OR (o.state='draft' AND o.author=?))`).all(city, user.id);
    for (const row of submissions) names.push(String(row.name));
    res.set('Cache-Control', 'private, no-store').json({ number: nextWorkspaceBranchNumber(base, names) });
  }));

  router.get('/line', route(async (req, res) => {
    const city = cityKey(req.query.city);
    const catalog = await baseline.get(city, { needHashes: false });
    const id = String(req.query.id ?? '');
    const candidates = req.query.byId === '1' && id ? catalog.byId.get(id) : undefined;
    const result = await baseline.route(catalog, id, candidates?.length === 1 ? candidates[0].name : String(req.query.name ?? ''));
    if (!result) throw fail(404, '无法确定要编辑的线路方向。');
    const overlay = (line: BusLine, target: string, lineCity: string) => {
      const pool = poolFor(lineCity, target);
      const next = pool ? pool.line : line;
      return {
        line: next,
        baseHash: lineHash(next),
        pool: pool ? {
          orderId: String(pool.row.order_id),
          itemId: String(pool.row.item_id),
          authorName: pool.row.author_name ?? '',
          updated: Number(pool.row.created),
          action: String(pool.row.action),
        } : undefined,
      };
    };
    const main = overlay(result.line, result.target, city);
    const fromCollected = (await routeAttribution(city, result.line.id, result.line.name)).type === 'map_base';
    const siblings = result.siblings.map(sibling => ({
      ...sibling,
      ...overlay(sibling.line, sibling.target, sibling.city ? cityKey(sibling.city) : city),
    }));
    return res.json({
      ...result,
      fromCollected, line: main.line,
      baseHash: main.baseHash,
      pool: main.pool,
      siblings,
      revision: catalog.revision,
    });
  }));

  async function stationPlan(input: any) {
    const city = cityKey(input?.city);
    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    const location = input?.location;
    if (
      !stopNameKey(name)
      || name.length > 200
      || !Array.isArray(location)
      || location.length !== 2
      || !location.every(Number.isFinite)
      || Math.abs(location[0]) > 180
      || Math.abs(location[1]) > 90
    ) {
      throw fail(400, '站点信息无效。');
    }
    const station: StationToRename = { city, name, location: [location[0], location[1]] };
    const groups = await baseline.stationRoutes(station);
    if (!groups.length) throw fail(404, '已收录线网中找不到这个站点。');
    const version = digest(JSON.stringify(groups.map(group =>
      [group.city, group.revision, group.lines.map(line => [line.target, line.indices])]))).toString('hex');
    return { station, groups, version };
  }

  function stationRenameName(value: unknown) {
    const newName = typeof value === 'string' ? value.trim() : '';
    if (!stopNameKey(newName) || newName.length > 100 || /[\u0000-\u001f\u007f]/u.test(newName)) {
      throw fail(400, '请输入有效的站名，最多 100 字。');
    }
    return newName;
  }

  router.post('/station-rename/preview', route(async (req, res) => {
    const { groups, version } = await stationPlan(req.body);
    const tags = groups.flatMap(group => group.lines.flatMap(({ line, indices }) =>
      indices.map(index => stopTags(line.via_stops![index]))));
    const mixed = tags.some(tag => JSON.stringify(tag) !== JSON.stringify(tags[0]));
    res.json({ version, mixed, tags: mixed ? undefined : tags[0], cities: groups.map(group => ({ city: group.city, directions: group.lines.length })) });
  }));

  router.post('/station-rename/workspace', route(async (req, res) => {
    stationRenameName(req.body?.newName);
    const { groups } = await stationPlan(req.body);
    if (!Array.isArray(req.body?.cities) || !Array.isArray(req.body?.completedCities)) {
      throw fail(400, '请先核对途经城市。');
    }
    const expected = new Map<string, unknown>(
      req.body.cities.map((entry: { city?: unknown; directions?: unknown }) => [cityKey(entry?.city), entry?.directions]),
    );
    const completed = new Set<string>(req.body.completedCities.map(cityKey));
    const selected = groups.filter(group => !completed.has(group.city));
    if (selected.length !== expected.size || selected.some(group => expected.get(group.city) !== group.lines.length)) {
      throw fail(409, '站点途经线路已变化，请在工作区重新核对站名修改。');
    }
    res.json({
      groups: selected.map(group => ({
        city: group.city,
        lines: group.lines.map(({ line, target }) => ({ line, target, base: lineHash(line) })),
      })),
    });
  }));

  router.post('/station-rename', route(async (req, res, user) => {
    const contribution = submissionConsent(db, user.id, req.body?.contribution, readContribution);
    const newName = stationRenameName(req.body?.newName);
    const reason = cleanReason(req.body?.reason ?? '');
    assertClean(newName, '站名');
    assertClean(reason, '变更理由');
    if (!reason) throw fail(400, '请填写修改理由。');
    const inputPhotos: unknown = req.body?.photos ?? [];
    if (!Array.isArray(inputPhotos) || inputPhotos.length > 5) throw fail(400, '最多上传五张审核图片。');
    const photos = inputPhotos.map(decodeReviewPhoto);
    const { groups, version } = await stationPlan(req.body);
    if (req.body?.version !== version) throw fail(409, '站点线路已更新，请重新确认后提交。');
    const collected = new Set<string>();
    for (const group of groups) {
      const catalog = await baseline.get(group.city);
      if (catalog.revision !== group.revision) throw fail(409, '站点线路已更新，请重新核实。');
      for (const { target } of group.lines) {
        if (routeAttribution.collected(catalog, target)) collected.add(group.city + ':' + target);
      }
    }
    const ready = groups.map(group => ({
      ...group,
      changes: group.lines.flatMap(({ line, target, indices }) => {
        const proposedLine = renameStationOnLine(line, indices, newName);
        if (proposedLine.name.length > 200) throw fail(400, '新站名会使部分线路名称超过 200 字，请缩短站名。');
        const key = group.city + ':' + target;
        const redraw = collected.has(key);
        if (redraw) {
          const verified = req.body?.verifiedRoads?.[key];
          if (!Array.isArray(verified)) throw fail(409, '请在工作区逐条核实走向后提交站名修改。');
          proposedLine.path = proposed(group.city, { ...proposedLine, path: verified }).path;
        }
        const changed = compareLine(line, proposedLine, target);
        return changed.kind === 'modified'
          ? [{
            target,
            lineName: changed.name,
            fields: JSON.stringify(changed.fields),
            before: changed.before!,
            kind: redraw ? 'new' : 'modified',
            poolData: JSON.stringify(proposedLine),
            data: JSON.stringify(redraw ? rebuildCollectedLine(proposedLine, line.id, changed.before!) : proposedLine),
          }]
          : [];
      }),
    })).filter(group => group.changes.length);
    if (!ready.length) throw fail(400, '站名没有变化。');
    const now = Date.now();
    const orders: string[] = [];
    const insertOrder = db.prepare("INSERT INTO edit_orders(id,author,city,mode,revision,state,created,updated) VALUES(?,?,?,'mixed',?,'pending',?,?)");
    const insertDetails = db.prepare('INSERT INTO edit_submission_details(order_id,author_name,manager_only) VALUES(?,?,?)');
    const insertItem = db.prepare("INSERT INTO edit_items(order_id,item_id,target,name,kind,fields,before,reason,line) VALUES(?,?,?,?,?,?,?,?,?)");
    const insertPool = db.prepare("INSERT INTO edit_pool(id,city,target,name,action,line,order_id,item_id,author,created) VALUES(?,?,?,?,'modify',?,?,?,?,?)");
    const pending = db.prepare('SELECT 1 FROM edit_pool WHERE city=? AND target=? LIMIT 1');
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!owners.has(user.id) && (isBanned(user.id) || readRole(user.id).suspended)) {
        throw fail(403, '该账号无法提交线路修改。');
      }
      for (const group of ready) {
        if (group.changes.some(item => pending.get(group.city, item.target))) {
          throw fail(409, '部分方向已有待审修改。请等审核完成后，再一起提交该站的更名。');
        }
        const id = randomUUID();
        insertOrder.run(id, user.id, group.city, group.revision, now, now);
        recordContribution.run(id, contribution.version, contribution.acceptedAt ?? now, contribution.source, contribution.sourceNote);
        insertDetails.run(id, user.nickname || '未设置昵称', Number(owners.has(user.id)));
        for (const item of group.changes) {
          const itemId = randomUUID();
          insertItem.run(id, itemId, item.target, item.lineName, item.kind, item.fields, item.before, reason, item.data);
          insertPool.run(id + ':' + itemId, group.city, item.target, item.lineName, item.poolData, id, itemId, user.id, now);
        }
        orders.push(id);
        if (photos.length) {
          const folder = join(evidenceRoot, id);
          mkdirSync(folder, { recursive: true, mode: 0o700 });
          for (const { bytes, extension } of photos) {
            writeFileSync(join(folder, randomUUID() + '.' + extension), bytes, { mode: 0o600, flag: 'wx' });
          }
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      if (photos.length) {
        for (const id of orders) {
          rmSync(join(evidenceRoot, id), { recursive: true, force: true });
        }
      }
      throw error;
    }
    res.status(201).json({ orders, directions: ready.reduce((count, group) => count + group.changes.length, 0) });
  }));

  router.post('/preview', route(async (req, res) => {
    const city = cityKey(req.body?.city);
    const lines = req.body?.lines;
    if (!Array.isArray(lines) || !lines.length || lines.length > 32) {
      throw fail(400, '每组比对可包含 1 到 32 个方向。');
    }
    const catalog = await baseline.get(city);
    res.json({
      revision: catalog.revision,
      changes: lines.map(line => {
        const parsed = proposed(city, line);
        const delta = baseline.compare(catalog, parsed, undefined, undefined, { skipSuspended: true });
        if (delta.target && (delta.kind === 'modified' || delta.kind === 'deleted')) {
          const pool = poolFor(city, delta.target);
          if (pool) return compareLine(pool.line, parsed, delta.target);
        }
        return delta;
      }),
    });
  }));

  router.get('/returned-drafts', route((req, res, user) => {
    const offset = Number(req.query.offset ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0) throw fail(400, '分页无效。');
    const rows = db.prepare(`SELECT o.id AS orderId,i.item_id AS itemId,o.city,i.name,o.decision AS rejectionReason,i.kind
      FROM edit_orders o JOIN edit_items i ON i.order_id=o.id
      WHERE o.author=? AND o.state='rejected' AND NOT EXISTS (${alreadyResubmitted}) AND ${notDismissed}
      ORDER BY o.updated DESC,o.id DESC,i.rowid LIMIT 31 OFFSET ?`).all(user.id, offset);
    res.json({ drafts: rows.slice(0, 30), next: rows.length > 30 ? offset + 30 : null });
  }));

  router.get('/returned-drafts/:id/:item', route(async (req, res, user) => {
    const { id, item } = req.params;
    const initial = returnedItem(id, item, user);
    const catalog = await baseline.get(initial.city);
    const row = returnedItem(id, item, user);
    const line = JSON.parse(row.line);
    const fromCollected = Boolean(line.collectedBase);
    if (fromCollected) {
      line.id = line.collectedBase.id;
      delete line.collectedBase;
    }
    // Target identifiers depend on the published part order. Match the original
    // direction by its saved fingerprint when its identifier has moved.
    const target = row.target ? baseline.returnedDraftTarget(catalog, row.target, row.before, line.id) : undefined;
    const folder = join(evidenceRoot, row.order_id);
    let photos: string[] = [];
    try {
      photos = readdirSync(folder)
        .filter(file => evidenceName.test(file) && (file.startsWith(row.item_id + '_') || !file.includes('_')))
        .sort((a, b) => Number(b.includes('_')) - Number(a.includes('_')))
        .slice(0, 5)
        .map(file => `data:${media(file)};base64,${readFileSync(join(folder, file)).toString('base64')}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    let base: string | undefined;
    if (target) {
      const entry = catalog.byTarget.get(target);
      base = poolFor(row.city, target)?.hash
        ?? (entry ? lineHash((await catalog.readPart(entry.part)).lines[entry.index]) : undefined);
    }
    res.json({
      city: row.city,
      line,
      target,
      base,
      fromCollected, missingTarget: Boolean(row.target && !target),
      action: row.kind === 'deleted' ? 'delete' : undefined,
      revision: target ? catalog.revision : undefined,
      reason: row.reason,
      photos,
      rejectionReason: target && base && row.before && row.before !== base
        ? [row.decision, '原方向已更新，请核对后再提交。'].filter(Boolean).join(' · ')
        : row.decision,
      source: { orderId: id, itemId: item },
    });
  }));

  router.post('/returned-drafts/:id/:item/dismiss', route((req, res, user) => {
    const row = returnedItem(req.params.id, req.params.item, user);
    db.prepare(`INSERT OR IGNORE INTO edit_returned_dismissals(order_id,item_id,author,dismissed_at)
      VALUES(?,?,?,?)`).run(row.order_id, row.item_id, user.id, Date.now());
    res.json({ dismissed: true });
  }));
}
