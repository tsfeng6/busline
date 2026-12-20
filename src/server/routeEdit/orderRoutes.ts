import { mountDirectionCorrection } from './directionCorrection';
import { taggedSubmission } from '../../utils/stopTags';
import { rebuildCollectedLine } from '../collectedLine';
import { uploadConsents, submissionConsent } from '../uploadConsent';
import type { Request, Router } from 'express';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BusLine } from '../../types';
import { reviewerContributionVersion } from '../../utils/contributionAgreement';
import { routeFamilyIdentity } from '../../utils/lineIdentity';
import { compareLine, fingerprints, lineHash, type RouteDelta } from '../routeEditBaseline';
import {
  canReviewCity,
  cityKey,
  cleanReason,
  decodeReviewPhoto,
  fail,
  idPattern,
  nameKey,
  readContribution,
  type Role,
  type Row,
  type User,
} from './auth';
import type { RouteEditContext } from './context';

function metadataOnly(fields: string[]) {
  return fields.length > 0 && fields.every(field => ['name','routeNote','routeTags'].includes(field));
}

type WriteItemInput = {
  id: unknown;
  reason?: unknown;
  line?: unknown;
  target?: unknown;
  action?: unknown;
  base?: unknown;
  roadVerified?: unknown; confirmedRenameFrom?: unknown;
  source?: { orderId?: unknown; itemId?: unknown };
};

export function mountOrderRoutes(router: Router, ctx: RouteEditContext) {
  mountDirectionCorrection(router, ctx);
  const {
    routeAttribution,
    baseline,
    evidenceRoot,
    owners,
    db,
    notifications,
    one,
    poolFor,
    readRole,
    orderFor,
    draftOf,
    shownOrder,
    assertClean,
    restricted,
    mayReview,
    sameName,
    route,
    proposed,
    recordContribution,
    evidenceName,
    media,
    mayReadOrder,
    returnedItem,
  } = ctx;

  const uploadConsent = uploadConsents(db);
  router.get('/upload-consent', route((_req, res, user) => res.json(uploadConsent(user.id))));
  router.post('/upload-consent', route((req, res, user) => res.json(uploadConsent(user.id, req.body ?? null))));

  router.post('/orders', route(async (req, res, user) => {
    const city = cityKey(req.body?.city);
    const mode = req.body?.mode;
    if (!['batch', 'draw', 'edit', 'mixed'].includes(mode)) throw fail(400, '提交类型无效。');
    const catalog = await baseline.get(city);
    // Editor drafts carry a per-line base hash; writeItems validates that against
    // the current catalog. Only batch imports need the whole-city revision gate.
    if (mode !== 'mixed' && req.body.revision && req.body.revision !== catalog.revision) {
      throw fail(409, '城市数据已更新，请重新比对。');
    }
    const id = randomUUID();
    const now = Date.now();
    db.prepare('INSERT INTO edit_orders(id,author,city,mode,revision,state,created,updated) VALUES(?,?,?,?,?,?,?,?)')
      .run(id, user.id, city, mode, catalog.revision, 'draft', now, now);
    res.status(201).json({ id });
  }));

  async function writeItems(req: Request, user: User, items: WriteItemInput[]) {
    const order = draftOf(req, user);
    if (!Array.isArray(items) || !items.length || items.length > 32 || (['draw', 'edit'].includes(order.mode) && items.length > 1)) {
      throw fail(400, '提交条目数量无效。');
    }
    const catalog = await baseline.get(order.city);
    if (order.mode !== 'mixed' && catalog.revision !== order.revision) {
      throw fail(409, '城市数据已更新，请重新比对。');
    }
    const originals = new Map<string, BusLine>();
    if (order.mode === 'mixed' || order.mode === 'edit') {
      const parts = new Map<number, { lines: BusLine[] }>();
      for (const input of items) {
        if (typeof input?.target !== 'string') continue;
        const target = baseline.findSubmittedTarget(catalog, input.target, (input.line as BusLine)?.id, input.base);
        const entry = target && catalog.byTarget.get(target);
        if (!entry) continue;
        const part = parts.get(entry.part) ?? await catalog.readPart(entry.part);
        parts.set(entry.part, part);
        originals.set(entry.target, part.lines[entry.index]);
      }
    }
    draftOf(req, user);
    if (readRole(user.id).suspended) throw fail(403, '该账号已暂停线路编辑。');
    const newDirectionKey = (line: BusLine) => {
      const fp = fingerprints(line);
      const via = line.via_stops ?? [];
      const start = nameKey(line.start_stop || via[0]?.name || '');
      const end = nameKey(line.end_stop || via.at(-1)?.name || '');
      if (start && end && start !== end) {
        return `${fp.name}\0${start}\0${end}`;
      }
      return `${fp.name}\0${fp.stops}\0${fp.geometry}`;
    };
    const write = db.prepare(`INSERT INTO edit_items(order_id,item_id,target,name,kind,fields,before,reason,line) VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(order_id,item_id) DO UPDATE SET target=excluded.target,name=excluded.name,kind=excluded.kind,
      fields=excluded.fields,before=excluded.before,reason=excluded.reason,line=excluded.line`);
    db.exec('BEGIN IMMEDIATE');
    try {
      const newNames = new Map(
        db.prepare("SELECT name,line,item_id FROM edit_items WHERE order_id=? AND kind='new'").all(order.id)
          .map(row => {
            try {
              const parsed = JSON.parse(String(row.line)) as BusLine;
              return [newDirectionKey(parsed), row.item_id] as const;
            } catch {
              return [nameKey(String(row.name)), row.item_id] as const;
            }
          }),
      );
      const updated = items.map(input => {
        const item = input?.id;
        if (typeof item !== 'string' || !idPattern.test(item)) throw fail(400, '提交条目无效。');
        const reason = cleanReason(input.reason ?? '');
        assertClean(reason, '变更理由');
        if (order.mode === 'batch' && !reason) throw fail(400, '批量新增和修改每条都需要理由。');
        let line = proposed(order.city, input.line);
        if (input.action !== 'delete' && order.mode !== 'replace' && !(line.suspended && input.target && !line.busCategory && !line.stopMode)) {
          try {
            const tagged = taggedSubmission(input.line as BusLine);
            line.busCategory = tagged.busCategory;
            line.stopMode = tagged.stopMode;
          } catch { throw fail(400, '请检查线路和站点标签。'); }
        }
        const requestedTarget = typeof input.target === 'string' ? input.target : undefined;
        let target = requestedTarget;
        if (requestedTarget && ['edit', 'mixed'].includes(order.mode)) {
          target = baseline.findSubmittedTarget(catalog, requestedTarget, line.id, input.base);
          if (!target || (target !== requestedTarget && poolFor(order.city, requestedTarget))) {
            throw fail(409, '提交 #' + item.slice(0,8).toUpperCase() + '「' + line.name + '」原方向已更新，请重新核对。工作区修改已保留。');
          }
        }
        const source = input.source;
        if (source !== undefined) {
          const previous = returnedItem(source?.orderId, source?.itemId, user);
          const saved = JSON.parse(previous.line);
          const originalId = saved.collectedBase?.id ?? saved.id;
          if (
            previous.city !== order.city
            || (previous.target
              ? !target || baseline.returnedDraftTarget(catalog, previous.target, previous.before, originalId,
                { id: line.id, base: input.base }) !== target
              : Boolean(target))
          ) {
            throw fail(409, '提交 #' + item.slice(0,8).toUpperCase() + '「' + line.name + '」无法匹配退回的原方向，请重新核对。工作区修改已保留。');
          }
          if (one(
            'SELECT 1 FROM edit_resubmission_items WHERE order_id=? AND source_order=? AND source_item=? AND item_id!=?',
            order.id, previous.order_id, previous.item_id, item,
          )) {
            throw fail(409, '退回线路不能重复提交。');
          }
        }
        const action = input.action === 'delete' ? 'delete' : undefined;
        if (order.mode === 'edit' && !target) throw fail(400, '请选择要修改的线路方向。');
        if (!['edit', 'mixed'].includes(order.mode) && target) throw fail(400, '该提交方式不支持指定替换目标。');
        if (action === 'delete' && (!target || !['edit', 'mixed'].includes(order.mode))) {
          throw fail(400, '仅支持对已有线路提交不存在删除。');
        }
        let delta: RouteDelta = order.mode === 'draw' || (order.mode === 'mixed' && !target)
          ? { kind: 'new', name: line.name, fields: [], target: undefined, before: undefined }
          : baseline.compare(catalog, line, target, action, { skipSuspended: order.mode === 'batch' });
        if (delta.target && ['modified', 'deleted', 'unchanged'].includes(delta.kind)) {
          const pool = poolFor(order.city, delta.target);
          const originalName = pool?.line.name ?? catalog.byTarget.get(delta.target)?.name;
          if (pool) {
            if (typeof input.base === 'string' && input.base !== pool.hash) {
              throw fail(409, '提交 #' + item.slice(0,8).toUpperCase() + '「' + line.name + '」方向版本已更新，请重新核对。工作区修改已保留。');
            }
            delta = compareLine(pool.line, line, delta.target, action);
          } else if (typeof input.base === 'string' && delta.before && input.base !== delta.before) {
            throw fail(409, '提交 #' + item.slice(0,8).toUpperCase() + '「' + line.name + '」方向版本已更新，请重新核对。工作区修改已保留。');
          }
          if (
            order.mode !== 'batch'
            && delta.kind === 'modified'
            && originalName
            && routeFamilyIdentity(originalName) !== routeFamilyIdentity(line.name)
            && input.confirmedRenameFrom !== originalName
          ) {
            throw Object.assign(
              fail(409, `这次提交会把「${originalName}」改为「${line.name}」。如需另建，请使用「基于此线路新建」。`),
              { routeRename: { item, from: originalName, to: line.name } },
            );
          }
        }
        if (delta.kind === 'new') {
          const key = newDirectionKey(line);
          if (newNames.has(key) && newNames.get(key) !== item) throw fail(409, '同一方向不能重复提交。');
          newNames.set(key, item);
        }
        if (delta.kind === 'ambiguous') throw fail(409, '线路匹配不明确，请单独选择线路方向后修改。');
        if (delta.kind === 'unchanged') throw fail(400, '线路没有变化。');
        if (order.mode === 'edit' && !['modified', 'deleted'].includes(delta.kind)) {
          throw fail(409, '原线路已改变，请重新打开线路详情。');
        }
        if (['draw', 'edit'].includes(order.mode) && one('SELECT item_id FROM edit_items WHERE order_id=? AND item_id!=?', order.id, item)) {
          throw fail(409, '单线路提交只能包含一个方向。');
        }
        if (delta.target && one('SELECT item_id FROM edit_items WHERE order_id=? AND target=? AND item_id!=?', order.id, delta.target, item)) {
          throw fail(409, '一次提交只能修改同一方向一次。');
        }
        const existing = delta.target && originals.get(delta.target);
        if (existing && delta.target && delta.kind === 'modified' && metadataOnly(delta.fields) && !poolFor(order.city, delta.target)) {
          // Metadata edits must not replace station IDs, source attribution or geometry.
          line = { ...existing, name: line.name, routeNote: line.routeNote, busCategory: line.busCategory, stopMode: line.stopMode };
        }
        const isCollectedTarget = Boolean(delta.target && routeAttribution.collected(catalog, delta.target));
        const redraw = delta.kind === 'modified' && delta.target
          && !(line.suspended && delta.fields.length === 1 && delta.fields[0] === 'status')
          && isCollectedTarget && (!metadataOnly(delta.fields) || Boolean(poolFor(order.city, delta.target)));
        if (redraw && input.roadVerified === true) Object.assign(line, { roadVerified: true });
        write.run(
          order.id,
          item,
          delta.target ?? null,
          delta.name ?? line.name,
          delta.kind,
          JSON.stringify(delta.fields),
          delta.before ?? null,
          reason,
          JSON.stringify(line),
        );
        db.prepare('DELETE FROM edit_resubmission_items WHERE order_id=? AND item_id=?').run(order.id, item);
        if (source) {
          db.prepare('INSERT INTO edit_resubmission_items VALUES(?,?,?,?)')
            .run(order.id, item, source.orderId as string, source.itemId as string);
        }
        return { item, kind: delta.kind, fields: delta.fields, redraw: Boolean(redraw) };
      });
      if (one('SELECT count(*) AS count FROM edit_items WHERE order_id=?', order.id)!.count > 10000) {
        throw fail(400, '一次提交最多包含 10000 个方向。');
      }
      db.exec('COMMIT');
      return updated;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  router.put('/orders/:id/items/:item', route(async (req, res, user) => {
    const [item] = await writeItems(req, user, [{ ...req.body, id: req.params.item }]);
    res.json(item);
  }));

  router.put('/orders/:id/items', route(async (req, res, user) => {
    res.json({ items: await writeItems(req, user, req.body?.items) });
  }));

  router.post('/orders/:id/evidence', route((req, res, user) => {
    const order = draftOf(req, user);
    const photo = req.body?.image;
    const { bytes, extension } = decodeReviewPhoto(photo);
    const folder = join(evidenceRoot, order.id);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const item = req.body?.item;
    if (
      item !== undefined
      && (typeof item !== 'string' || !idPattern.test(item)
        || !one('SELECT 1 FROM edit_items WHERE order_id=? AND item_id=?', order.id, item))
    ) {
      throw fail(400, '请选择图片所属线路。');
    }
    const prefix = item ? item + '_' : '';
    const files = readdirSync(folder);
    if (files.filter(file => item ? file.startsWith(prefix) : !file.includes('_')).length >= 5 || files.length >= 500) {
      throw fail(400, '每条线路最多上传五张审核图片，一次提交最多五百张。');
    }
    const name = prefix + randomUUID() + '.' + extension;
    writeFileSync(join(folder, name), bytes, { mode: 0o600, flag: 'wx' });
    res.status(201).json({ name });
  }));

  router.get('/orders/:id/evidence/:file', route((req, res, user, role) => {
    const order = orderFor(req.params.id);
    mayReadOrder(order, user, role);
    const file = String(req.params.file);
    if (!['draft', 'pending'].includes(order.state) || !evidenceName.test(file)) {
      throw fail(404, '图片已过期。');
    }
    try {
      const data = readFileSync(join(evidenceRoot, order.id, file));
      res.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }).type(media(file)).send(data);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw fail(404, '图片已过期。');
      throw error;
    }
  }));

  router.post('/orders/:id/submit', route(async (req, res, user) => {
    const order = draftOf(req, user);
    const contribution = submissionConsent(db, user.id, req.body?.contribution, readContribution);
    const catalog = await baseline.get(order.city);
    if (order.mode !== 'mixed' && catalog.revision !== order.revision) {
      throw fail(409, '城市数据已更新，请重新比对。');
    }
    if (!one('SELECT 1 FROM edit_items WHERE order_id=? LIMIT 1', order.id)) {
      throw fail(400, '请先添加要提交的线路。');
    }
    const retargeted: { item: string; target: string; previousTarget: string }[] = [];
    if (order.mode === 'mixed') {
      const items = db.prepare(`SELECT item_id,target,kind,before,json_extract(line,'$.id') AS line_id FROM edit_items
        WHERE order_id=? AND target IS NOT NULL AND kind IN ('modified','deleted')`).all(order.id) as {
        item_id: string;
        target: string;
        kind: string;
        before: string | null;
        line_id?: string;
      }[];
      const usedTargets = new Set<string>();
      for (const item of items) {
        const target = baseline.findSubmittedTarget(catalog, item.target, item.line_id ?? '', item.before);
        if (!target) {
          if (item.kind === 'deleted' && !catalog.byId.has(item.line_id ?? '')) continue;
          throw fail(409, '该线路已有新的修改，请重新打开线路后再提交。');
        }
        if (usedTargets.has(target)) throw fail(409, '一次提交只能修改同一方向一次。');
        usedTargets.add(target);
        if (target !== item.target) retargeted.push({ item: item.item_id, target, previousTarget: item.target });
        // A pending pool is the merge base; its own check below validates it.
        if (poolFor(order.city, target)) continue;
        const entry = catalog.byTarget.get(target)!;
        const current = lineHash((await catalog.readPart(entry.part)).lines[entry.index]);
        if (item.before && current !== item.before) {
          throw fail(409, '该线路已有新的修改，请重新打开线路后再提交。');
        }
      }
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      const sources = db.prepare('SELECT source_order,source_item FROM edit_resubmission_items WHERE order_id=?').all(order.id);
      for (const source of sources) returnedItem(source.source_order, source.source_item, user);
      for (const { item, target, previousTarget } of retargeted) {
        if (poolFor(order.city, previousTarget)) {
          throw fail(409, '该线路已有新的待审修改，请重新打开线路后再提交。');
        }
        db.prepare('UPDATE edit_items SET target=? WHERE order_id=? AND item_id=?').run(target, order.id, item);
      }
      const now = Date.now();
      const pooled = db.prepare(`SELECT item_id,target,name,kind,line,before,fields FROM edit_items
        WHERE order_id=? AND target IS NOT NULL AND kind IN ('modified','deleted') ORDER BY rowid`).all(order.id) as Row[];
      for (const [index, item] of pooled.entries()) {
        const pool = poolFor(order.city, String(item.target));
        if (pool && item.before !== pool.hash) {
          throw fail(409, '该线路已有新的待审修改，请重新打开线路后再提交。');
        }
        if (item.kind === 'modified') {
          const proposedLine = JSON.parse(String(item.line));
          const verified = proposedLine.roadVerified === true;
          delete proposedLine.roadVerified;
          const suspensionOnly = proposedLine.suspended && item.fields === '["status"]';
          if (!suspensionOnly && (pool || !metadataOnly(JSON.parse(String(item.fields)))) && routeAttribution.collected(catalog, String(item.target))) {
            if (!verified) throw fail(409, '请刷新绘制页并核实重新规划的走向。');
            const original = catalog.byTarget.get(String(item.target))!;
            const replacement = rebuildCollectedLine(proposedLine, original.id, original.hashes!);
            // Preserve the contribution chain across revisions of the same pending replacement.
            if (pool) {
              const prior = one("SELECT line FROM edit_items WHERE order_id=? AND item_id=? AND kind='new'",
                String(pool.row.order_id), String(pool.row.item_id));
              const previous = prior && JSON.parse(String(prior.line));
              if (previous?.collectedBase?.id === original.id && previous.collectedBase.hash === replacement.collectedBase?.hash)
                replacement.id = previous.id;
            }
            db.prepare("UPDATE edit_items SET kind='new',line=? WHERE order_id=? AND item_id=?")
              .run(JSON.stringify(replacement), order.id, item.item_id);
          } else if (verified) throw fail(409, '线路来源已变化，请重新核实。');
          item.line = JSON.stringify(proposedLine);
        }
        if (pool && pool.row.order_id !== order.id) {
          const owner = one('SELECT state FROM edit_orders WHERE id=?', String(pool.row.order_id));
          if (owner?.state === 'pending') {
            db.prepare("UPDATE edit_orders SET state='merged',superseded_by=?,updated=? WHERE id=? AND state='pending'")
              .run(order.id, now, String(pool.row.order_id));
          }
        }
        db.prepare('DELETE FROM edit_pool WHERE order_id=? AND item_id=?').run(order.id, String(item.item_id));
        db.prepare(`INSERT INTO edit_pool(id,city,target,name,action,line,order_id,item_id,author,created)
          VALUES(?,?,?,?,?,?,?,?,?,?)`).run(
          `${order.id}:${item.item_id}`,
          order.city,
          String(item.target),
          String(item.name),
          item.kind === 'deleted' ? 'delete' : 'modify',
          String(item.line),
          order.id,
          String(item.item_id),
          user.id,
          now + index,
        );
      }
      const result = db.prepare("UPDATE edit_orders SET state='pending',updated=? WHERE id=? AND state='draft'").run(now, order.id);
      if (!result.changes) throw fail(409, '已送审。');
      recordContribution.run(order.id, contribution.version, contribution.acceptedAt ?? now, contribution.source, contribution.sourceNote);
      db.prepare('INSERT INTO edit_submission_details(order_id,author_name,manager_only) VALUES(?,?,?)')
        .run(order.id, user.nickname || '未设置昵称', Number(restricted(order)));
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    res.json({ id: order.id, state: 'pending' });
  }));

  router.get('/reviewer-contribution', route((_req, res, user) => {
    const row = one('SELECT version,accepted_at AS acceptedAt FROM edit_reviewer_contributions WHERE reviewer=?', user.id);
    res.json({ accepted: row?.version === reviewerContributionVersion, version: row?.version, acceptedAt: row?.acceptedAt });
  }));

  router.post('/reviewer-contribution', route((req, res, user) => {
    if (req.body?.accepted !== true || req.body?.version !== reviewerContributionVersion) {
      throw fail(400, '请确认当前版本的审核贡献署名说明。');
    }
    const now = Date.now();
    db.prepare(`INSERT INTO edit_reviewer_contributions(reviewer,version,accepted_at) VALUES(?,?,?)
      ON CONFLICT(reviewer) DO UPDATE SET version=excluded.version,accepted_at=excluded.accepted_at`)
      .run(user.id, reviewerContributionVersion, now);
    res.json({ accepted: true, version: reviewerContributionVersion, acceptedAt: now });
  }));

  router.delete('/orders/:id', route((req, res, user) => {
    const order = draftOf(req, user);
    db.prepare("DELETE FROM edit_orders WHERE id=? AND state='draft'").run(order.id);
    rmSync(join(evidenceRoot, order.id), { recursive: true, force: true });
    res.json({ deleted: true });
  }));

  router.get('/orders', route((req, res, user, role) => {
    if (req.query.review === '1') {
      const manager = owners.has(user.id);
      if (!manager && (!role.admin || !role.cities.length)) throw fail(403, '暂无审核权限。');
      const selected = req.query.city === undefined ? '' : cityKey(req.query.city);
      if (selected && !manager && !canReviewCity(role, selected)) throw fail(403, '你无权审核这个城市。');
      const cities = selected ? [selected] : role.cities;
      const scope = manager && !selected ? '' : ' AND o.city IN (' + cities.map(() => '?').join(',') + ')';
      const restriction = manager || !owners.size ? '' : `AND o.author NOT IN (${[...owners].map(() => '?').join(',')})`;
      const offset = Math.max(0, Number.parseInt(String(req.query.offset), 10) || 0);
      const rows = db.prepare(`SELECT o.*,(SELECT count(*) FROM edit_items WHERE order_id=o.id) AS count FROM edit_orders o
        WHERE o.state='pending' ${scope} ${restriction} ORDER BY updated DESC,id DESC LIMIT 51 OFFSET ?`)
        .all(...(scope ? cities : []), ...(manager ? [] : [...owners]), offset);
      return res.json({ orders: rows.slice(0, 50).map(shownOrder), hasMore: rows.length > 50 });
    }
    const rows = db.prepare(`SELECT o.*,(SELECT count(*) FROM edit_items WHERE order_id=o.id) AS count FROM edit_orders o
      WHERE author=? AND state!='draft' ORDER BY updated DESC LIMIT 100`).all(user.id);
    res.json({ orders: rows.map(shownOrder) });
  }));

  router.get('/orders/:id', route(async (req, res, user, role) => {
    const order = orderFor(req.params.id);
    mayReadOrder(order, user, role);
    const offset = Math.max(0, Math.min(10000, Number.parseInt(String(req.query.offset), 10) || 0));
    const kind = ['new', 'modified', 'deleted'].includes(String(req.query.kind)) ? String(req.query.kind) : '';
    const field = ['name', 'geometry', 'stops', 'schedule', 'status', 'routeNote', 'routeTags'].includes(String(req.query.field)) ? String(req.query.field) : '';
    const where = "order_id=? AND (?='' OR kind=?) AND (?='' OR EXISTS(SELECT 1 FROM json_each(edit_items.fields) WHERE value=?))";
    const filters = [order.id, kind, kind, field, field];
    const catalog = order.state === 'pending' ? await baseline.get(order.city) : undefined;
    mayReadOrder(orderFor(order.id), user, readRole(user.id));
    const items = db.prepare(`SELECT item_id,name,kind,fields,reason,(kind='new' AND target IS NOT NULL) AS fromCollected FROM edit_items WHERE ${where} ORDER BY rowid LIMIT 100 OFFSET ?`)
      .all(...filters, offset)
      .map(row => ({
        ...row,
        fields: JSON.parse(String(row.fields)),
        sameName: catalog && row.kind === 'new' && !row.fromCollected ? sameName(catalog, String(row.name)).length : 0,
      }));
    let evidence: string[] = [];
    if (order.state === 'pending') {
      try {
        evidence = readdirSync(join(evidenceRoot, order.id));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    const contribution = one(
      'SELECT version,accepted_at AS acceptedAt,source,source_note AS sourceNote FROM edit_contributions WHERE order_id=?',
      order.id,
    );
    res.set('Cache-Control', 'private, no-store').json({
      order: shownOrder(order),
      contribution,
      canReview: mayReview(order, user, role),
      items,
      evidence,
      total: one(`SELECT count(*) AS count FROM edit_items WHERE ${where}`, ...filters)?.count,
    });
  }));

  router.get('/orders/:id/items/:item', route(async (req, res, user, role) => {
    const order = orderFor(req.params.id);
    mayReadOrder(order, user, role);
    const item = one(`SELECT i.line,i.name,i.kind,i.target,i.before,i.reason,
      r.target AS replacement,r.before AS replacementBefore
      FROM edit_items i LEFT JOIN edit_replacements r USING(order_id,item_id)
      WHERE i.order_id=? AND i.item_id=?`, order.id, String(req.params.item));
    if (!item) throw fail(404, '提交条目不存在。');
    const catalog = await baseline.get(order.city);
    const proposedLine = JSON.parse(item.line);
    const replacementTarget = item.replacement
      ? (catalog.byTarget.has(item.replacement)
        ? item.replacement
        : baseline.findReturnedTarget(catalog, item.replacement, item.replacementBefore || ''))
      : undefined;
    let entry = replacementTarget ? catalog.byTarget.get(replacementTarget) : undefined;
    if (!entry && item.target) {
      const target = baseline.findReturnedTarget(catalog, item.target, item.before || '');
      entry = target ? catalog.byTarget.get(target) : undefined;
    }
    if (!entry && proposedLine?.id) {
      const sameId = catalog.byId.get(proposedLine.id) ?? [];
      if (sameId.length === 1) entry = sameId[0];
    }
    const valid = entry && (!item.replacement
      || baseline.compare(catalog, proposedLine, entry.target).before === item.replacementBefore);
    const old = valid && entry ? (await catalog.readPart(entry.part)).lines[entry.index] : null;
    const fresh = orderFor(order.id);
    const currentRole = readRole(user.id);
    mayReadOrder(fresh, user, currentRole);
    const options = fresh.state === 'pending' && item.kind === 'new' && !item.target && mayReview(fresh, user, currentRole)
      ? sameName(catalog, item.name).map(({ target, name }) => ({ target, name }))
      : [];
    res.json({
      old,
      proposed: item.kind === 'deleted' ? null : proposedLine,
      kind: item.kind,
      baselineChanged: catalog.revision !== order.revision,
      options,
      replacement: item.replacement ?? null,
      revision: catalog.revision,
    });
  }));

  router.put('/orders/:id/items/:item/replacement', route(async (req, res, user) => {
    const order = orderFor(req.params.id);
    const catalog = await baseline.get(order.city);
    const fresh = orderFor(order.id);
    if (!mayReview(fresh, user, readRole(user.id))) throw fail(403, '你无权审核此提交。');
    if (fresh.state !== 'pending' || req.body?.revision !== catalog.revision) {
      throw fail(409, '提交或城市线路已更新，请重新打开。');
    }
    const item = one('SELECT item_id,name,kind,line,target FROM edit_items WHERE order_id=? AND item_id=?', order.id, String(req.params.item));
    if (!item || item.target || item.kind !== 'new') throw fail(404, '新增线路不存在。');
    const target = req.body?.target;
    if (target === null) {
      db.prepare('DELETE FROM edit_replacements WHERE order_id=? AND item_id=?').run(order.id, item.item_id);
    } else {
      if (typeof target !== 'string' || !sameName(catalog, item.name).some(entry => entry.target === target)) {
        throw fail(400, '请选择同名线路的覆盖方向。');
      }
      if (
        one('SELECT 1 FROM edit_replacements WHERE order_id=? AND target=? AND item_id!=?', order.id, target, item.item_id)
        || one('SELECT 1 FROM edit_items WHERE order_id=? AND target=?', order.id, target)
      ) {
        throw fail(409, '该方向已在本次提交中被修改或覆盖。');
      }
      const delta = baseline.compare(catalog, JSON.parse(item.line), target);
      db.prepare(`INSERT INTO edit_replacements(order_id,item_id,target,before) VALUES(?,?,?,?)
        ON CONFLICT(order_id,item_id) DO UPDATE SET target=excluded.target,before=excluded.before`)
        .run(order.id, item.item_id, target, delta.before!);
    }
    res.json({ ok: true });
  }));

  async function reviewOrders(user: User, role: Role, ids: unknown, decision: unknown, reason: unknown) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 50) throw fail(400, '请选择 1 到 50 条审核记录。');
    if (decision !== 'approved' && decision !== 'rejected') throw fail(400, '审核结论无效。');
    const note = cleanReason(reason ?? '');
    if (decision === 'rejected' && !note) throw fail(400, '请填写拒绝理由。');
    const orders = [...new Set(ids)].map(orderFor);
    for (const order of orders) {
      if (!mayReview(order, user, role)) throw fail(403, '你无权审核其中一项提交。');
      if (order.state !== 'pending') throw fail(409, '其中一项提交已审核。');
    }
    const reviewedAt = Date.now();
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const order of orders) {
        if (!mayReview(order, user, readRole(user.id))) throw fail(403, '审核权限已变更。');
        const result = db.prepare("UPDATE edit_orders SET state=?,reviewer=?,decision=?,updated=? WHERE id=? AND state='pending'")
          .run(decision, user.id, note, reviewedAt, order.id);
        if (!result.changes) throw fail(409, '其中一项提交已审核。');
        db.prepare(`INSERT INTO edit_submission_details(order_id,author_name,manager_only,reviewer_name,publish_requested) VALUES(?,?,?,?,?)
          ON CONFLICT(order_id) DO UPDATE SET reviewer_name=excluded.reviewer_name,publish_requested=excluded.publish_requested`)
          .run(
            order.id,
            one('SELECT nickname FROM edit_users WHERE id=?', order.author)?.nickname || '未设置昵称',
            Number(restricted(order)),
            user.nickname || '未设置昵称',
            decision === 'approved' ? reviewedAt : null,
          );
        notifications.send(order.author, decision === 'approved' ? 'route_approved' : 'route_rejected', {
          city: order.city,
          reference: order.id,
          reason: decision === 'rejected' ? note : '',
          sender: user.id,
        });
        if (decision === 'approved') {
          db.prepare('INSERT INTO edit_change_history(order_id,city,approved_at) VALUES(?,?,?)').run(order.id, order.city, reviewedAt);
          db.prepare(`DELETE FROM edit_change_history WHERE city=? AND order_id NOT IN (
            SELECT order_id FROM edit_change_history WHERE city=? ORDER BY approved_at DESC,order_id DESC LIMIT 5
          )`).run(order.city, order.city);
        } else {
          const superseded = db.prepare(`SELECT o.id,
            (SELECT publish_requested FROM edit_submission_details WHERE order_id=o.id) AS publish_requested
            FROM edit_orders o WHERE o.superseded_by=? AND o.state='merged'`).all(order.id) as Row[];
          for (const row of superseded) {
            db.prepare("UPDATE edit_orders SET state=?,superseded_by=NULL,updated=? WHERE id=? AND state='merged'")
              .run(row.publish_requested != null ? 'approved' : 'pending', reviewedAt, row.id);
          }
          db.prepare('DELETE FROM edit_pool WHERE order_id=?').run(order.id);
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    if (decision === 'approved') {
      for (const order of orders) {
        try {
          rmSync(join(evidenceRoot, order.id), { recursive: true, force: true });
        } catch (error) {
          console.error('Could not remove review evidence', order.id, error);
        }
      }
    }
    return { state: decision, count: orders.length };
  }

  router.post('/orders/review', route(async (req, res, user, role) =>
    res.json(await reviewOrders(user, role, req.body?.ids, 'approved', ''))));

  router.post('/orders/:id/review', route(async (req, res, user, role) =>
    res.json(await reviewOrders(user, role, [req.params.id], req.body?.decision, req.body?.reason))));

  router.get('/applications', route((_req, res, user) =>
    res.json({
      applications: db.prepare('SELECT id,city,status,created FROM reviewer_applications WHERE author=? ORDER BY created DESC LIMIT 100')
        .all(user.id),
    })));

  router.post('/applications', route(async (req, res, user, role) => {
    const city = cityKey(req.body?.city);
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const reason = cleanReason(req.body?.reason);
    if (!reason || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw fail(400, '请填写有效的联系邮箱和申请理由。');
    }
    if (owners.has(user.id) || canReviewCity(role, city)) {
      throw fail(409, '此账号已拥有该城市的审核权限。');
    }
    if (!(await baseline.get(city)).byTarget.size) throw fail(400, '请选择已收录线路的城市。');
    if (one("SELECT 1 FROM reviewer_applications WHERE author=? AND city=? AND status='pending'", user.id, city)) {
      throw fail(409, '该城市已有待处理的申请。');
    }
    if (one("SELECT count(*) AS count FROM reviewer_applications WHERE author=? AND status='pending'", user.id)!.count >= 10) {
      throw fail(409, '请等待已有申请处理完成。');
    }
    const id = randomUUID();
    db.prepare("INSERT INTO reviewer_applications(id,author,city,email,reason,status,created) VALUES(?,?,?,?,?,'pending',?)")
      .run(id, user.id, city, email, reason, Date.now());
    res.status(201).json({ id });
  }));
}
