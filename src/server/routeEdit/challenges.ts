import { dailyPaper, dailyConfig, gradeDailyAnswer, randomDailyPlan } from './dailyChallenge';
import { DAILY_MAX_SCORE, type DailyPlan, type DailyQuestion } from '../../utils/dailyPlan';
import {challengeLibrary} from './challengeLibrary';
import type { Router } from 'express';
import { randomUUID } from 'node:crypto';
import {
  CHALLENGE_TOTAL_TIME_SECONDS,
  challengeMultiplier,
  challengeProvinces,
  phase,
  challengeScore,
  validChallenge,
  validSettings,
  type Challenge,
  type CommunitySubmission,
  type CommunitySubmissionKind,
  type Run,
} from '../../utils/provinceChallenge';
import { fail } from './auth';
import type { RouteEditContext } from './context';

export function mountChallenges(router: Router, { db, route, isManager, baseline }: RouteEditContext) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS province_challenges (id TEXT PRIMARY KEY, config TEXT NOT NULL, deleted INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS province_best_details (
      challenge TEXT, player TEXT, settings TEXT, correct INTEGER, multiplier REAL, achieved INTEGER,
      PRIMARY KEY(challenge,player));
    CREATE TABLE IF NOT EXISTS province_runs (player TEXT PRIMARY KEY, token TEXT, challenge TEXT, settings TEXT, started INTEGER);
    CREATE TABLE IF NOT EXISTS province_scores (challenge TEXT, player TEXT, score REAL, achieved INTEGER, PRIMARY KEY(challenge,player));
  `);
  db.exec('CREATE TABLE IF NOT EXISTS daily_plans(id TEXT PRIMARY KEY, plan TEXT NOT NULL, paper TEXT NOT NULL)');
  db.exec(`
    CREATE TABLE IF NOT EXISTS community_challenge_submissions (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT 'community',
      author_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      config TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      review_note TEXT,
      reviewer_id TEXT,
      reviewer_name TEXT,
      published_id TEXT,
      created_at INTEGER NOT NULL,
      reviewed_at INTEGER
    );
  `);
  try {
    db.exec("ALTER TABLE community_challenge_submissions ADD COLUMN kind TEXT NOT NULL DEFAULT 'community'");
  } catch { /* column already exists */ }
  const parseSubmission = (row: Record<string, unknown>): CommunitySubmission => {
    const rawConfig = JSON.parse(String(row.config));
    const rawKind = String(row.kind || 'community');
    const kind: CommunitySubmissionKind = rawKind === 'daily' || rawKind === 'monthly' ? rawKind : 'community';
    const isDailyEnvelope = kind === 'daily' && rawConfig && typeof rawConfig === 'object' && 'dailyPlan' in rawConfig;
    return {
      id: String(row.id),
      kind,
      authorId: String(row.author_id),
      authorName: String(row.author_name),
      config: isDailyEnvelope ? rawConfig.config : rawConfig,
      dailyPlan: isDailyEnvelope ? rawConfig.dailyPlan : undefined,
      status: row.status as CommunitySubmission['status'],
      reviewNote: row.review_note ? String(row.review_note) : undefined,
      reviewerName: row.reviewer_name ? String(row.reviewer_name) : undefined,
      publishedId: row.published_id ? String(row.published_id) : undefined,
      createdAt: Number(row.created_at),
      reviewedAt: row.reviewed_at ? Number(row.reviewed_at) : undefined,
    };
  };
  const listCommunitySubmissions = () => {
    const publishedRows = new Map<string, { config: Challenge; deleted: number }>();
    for (const r of db.prepare('SELECT id, config, deleted FROM province_challenges').all()) {
      publishedRows.set(String(r.id), { config: JSON.parse(String(r.config)), deleted: Number(r.deleted) });
    }
    const now = Date.now();
    return db
      .prepare(
        `SELECT * FROM community_challenge_submissions
         ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC LIMIT 200`,
      )
      .all()
      .map((r) => {
        const sub = parseSubmission(r as Record<string, unknown>);
        if (sub.publishedId) {
          const pub = publishedRows.get(sub.publishedId);
          sub.publishedStatus = !pub || pub.deleted ? '已删除' : phase(pub.config, now);
        }
        return sub;
      });
  };
  const library = challengeLibrary(db);
  const find = (id: string): Challenge => {
    const row = db.prepare('SELECT config FROM province_challenges WHERE id=? AND deleted=0').get(id);
    if (!row) throw fail(404, '挑战不存在或已删除。');
    return JSON.parse(String(row.config));
  };
  const list = () => ({
    now: Date.now(),
    challenges: db
      .prepare('SELECT config FROM province_challenges WHERE deleted=0')
      .all()
      .map((row) => JSON.parse(String(row.config))),
  });
  router.get('/challenges', (_req, res) => res.set('Cache-Control', 'no-store').json(list()));
  router.get(
    '/challenges/community/mine',
    route((_req, res, user) => {
      const rows = db
        .prepare('SELECT * FROM community_challenge_submissions WHERE author_id=? ORDER BY created_at DESC LIMIT 30')
        .all(user.id)
        .map((r) => parseSubmission(r as Record<string, unknown>));
      res.set('Cache-Control', 'no-store').json({ submissions: rows });
    }),
  );
  router.post(
    '/challenges/community/submit',
    route(async (req, res, user) => {
      const pendingCount = Number(
        db.prepare("SELECT count(*) AS n FROM community_challenge_submissions WHERE author_id=? AND status='pending'").get(user.id)?.n ?? 0,
      );
      if (pendingCount >= 5) throw fail(429, '最多同时保留 5 个待审核的挑战投稿，请等待审核后再提交。');
      const rawKind = req.body?.kind;
      const kind: CommunitySubmissionKind = rawKind === 'daily' || rawKind === 'monthly' ? rawKind : 'community';
      const now = Date.now();
      const authorName = user.nickname || '巴士玩家';
      const id = randomUUID();

      if (kind === 'daily') {
        const planInput = req.body?.dailyPlan ?? req.body?.config ?? req.body;
        const description = typeof planInput?.description === 'string' ? planInput.description.trim().slice(0, 200) : undefined;
        const placeholderPlan: DailyPlan = {
          date: '2099-01-01',
          city: typeof planInput?.city === 'string' ? planInput.city : '',
          picks: Array.isArray(planInput?.picks) ? planInput.picks : [],
          description: description || undefined,
        };
        const previewConfig = dailyConfig(placeholderPlan, now);
        // Validate that all 5 selected routes/stops resolve cleanly against published data.
        await dailyPaper(baseline, placeholderPlan);
        const storedPayload = {
          config: { ...previewConfig, id, communityAuthor: authorName },
          dailyPlan: { city: placeholderPlan.city, picks: placeholderPlan.picks, description: description || undefined },
        };
        db.prepare(
          `INSERT INTO community_challenge_submissions (id, kind, author_id, author_name, config, status, created_at)
           VALUES (?, 'daily', ?, ?, ?, 'pending', ?)`,
        ).run(id, user.id, authorName, JSON.stringify(storedPayload), now);
        return res.json({
          submission: parseSubmission(
            db.prepare('SELECT * FROM community_challenge_submissions WHERE id=?').get(id) as Record<string, unknown>,
          ),
        });
      }

      const raw = req.body?.config ?? req.body;
      if (!raw || typeof raw !== 'object') throw fail(400, '请填写完整的挑战设置。');
      const provinces = challengeProvinces(raw);
      const targetLabel = kind === 'monthly' ? '月度挑战' : '社区挑战';
      const description = typeof raw.description === 'string' && raw.description.trim() ? raw.description.trim().slice(0, 200) : undefined;
      const candidate: Challenge = {
        id: 'community-draft',
        name: typeof raw.name === 'string' ? raw.name.trim() : '',
        description,
        type: 'province',
        province: provinces[0] ?? '',
        provinces,
        modes: Array.isArray(raw.modes) ? raw.modes : [],
        design: raw.design,
        labels: [targetLabel],
        communityAuthor: authorName,
        permanent: kind === 'community',
        // Users cannot choose start/end dates; placeholder timestamps are replaced on approval.
        start: now,
        end: now + 3650 * 86400000,
        ended: false,
      };
      if (!validChallenge(candidate)) throw fail(400, '请检查挑战名称、覆盖地区、游戏模式和题库设置。');
      const stored: Challenge = { ...candidate, id };
      db.prepare(
        `INSERT INTO community_challenge_submissions (id, kind, author_id, author_name, config, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
      ).run(id, kind, user.id, authorName, JSON.stringify(stored), now);
      res.json({
        submission: parseSubmission(
          db.prepare('SELECT * FROM community_challenge_submissions WHERE id=?').get(id) as Record<string, unknown>,
        ),
      });
    }),
  );
  router.delete(
    '/challenges/community/:id',
    route((req, res, user) => {
      const id = String(req.params.id);
      const row = db.prepare('SELECT author_id, status FROM community_challenge_submissions WHERE id=?').get(id);
      if (!row) throw fail(404, '投稿不存在。');
      if (String(row.author_id) !== user.id) throw fail(403, '只能撤回自己提交的挑战。');
      if (String(row.status) !== 'pending') throw fail(409, '仅待审核的投稿可以撤回。');
      db.prepare('DELETE FROM community_challenge_submissions WHERE id=?').run(id);
      res.json({ ok: true });
    }),
  );
  router.post(
    '/admin/challenges',
    route(async (req, res, user) => {
      if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
      const { action, id, config } = req.body ?? {};
      if (action==='dailyRead') {
        const row=db.prepare('SELECT plan FROM daily_plans WHERE id=?').get(id);
        return res.json({plan:row?JSON.parse(String(row.plan)):null});
      }
      if (action==='dailyRandom') {
        const requestedCity = typeof config?.city === 'string' ? config.city : undefined;
        const recentCities = list()
          .challenges.filter((c: Challenge) => c.dailyCity)
          .sort((a: Challenge, b: Challenge) => b.start - a.start)
          .slice(0, 14)
          .map((c: Challenge) => c.dailyCity!);
        const generated = await randomDailyPlan(baseline, requestedCity, recentCities);
        return res.json(generated);
      }
      if (action==='dailyBatchRandom') {
        const dates = Array.isArray(config?.dates)
          ? config.dates.filter((d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d)).slice(0, 14)
          : [];
        if (!dates.length) throw fail(400, '请选择要批量排期的日期。');
        const usedCities = list()
          .challenges.filter((c: Challenge) => c.dailyCity)
          .map((c: Challenge) => c.dailyCity!);
        const created: string[] = [];
        for (const date of dates) {
          const dailyId = 'daily-' + date;
          const existing = db.prepare('SELECT id, deleted FROM province_challenges WHERE id=?').get(dailyId);
          if (existing && !existing.deleted) continue;
          const generated = await randomDailyPlan(baseline, undefined, usedCities);
          const plan: DailyPlan = { date, city: generated.city, picks: generated.picks };
          const daily: Challenge = { ...dailyConfig(plan), communityAuthor: 'TsFeng' };
          if (daily.end <= Date.now()) continue;
          const paper = await dailyPaper(baseline, plan);
          db.exec('BEGIN IMMEDIATE');
          try {
            const again = db.prepare('SELECT id, deleted FROM province_challenges WHERE id=?').get(daily.id);
            if (!again || again.deleted) {
              db.prepare('INSERT OR REPLACE INTO daily_plans VALUES(?,?,?)').run(daily.id, JSON.stringify(plan), JSON.stringify(paper));
              db.prepare('INSERT OR REPLACE INTO province_challenges(id,config,deleted) VALUES(?,?,0)').run(daily.id, JSON.stringify(daily));
              created.push(`${date}（${generated.city}）`);
              usedCities.push(generated.city);
            }
            db.exec('COMMIT');
          } catch (error) {
            db.exec('ROLLBACK');
            throw error;
          }
        }
        return res.json({ ...list(), created });
      }
      if (action==='dailyPublish') {
        const daily: Challenge = { ...dailyConfig(config), communityAuthor: user.nickname || 'TsFeng' };
        const check=()=>{
          const existing=db.prepare('SELECT id,deleted FROM province_challenges WHERE id=?').get(daily.id);
          if (existing && (daily.start<=Date.now() || (!existing.deleted && id!==daily.id)))
            throw fail(409,'当日挑战已发布，请刷新后查看排期。');
          if (daily.end<=Date.now()) throw fail(409,'该日期已过。');
        };
        check();
        const paper=await dailyPaper(baseline,config);
        db.exec('BEGIN IMMEDIATE');
        try {
          check();
          db.prepare('INSERT OR REPLACE INTO daily_plans VALUES(?,?,?)').run(daily.id,JSON.stringify(config),JSON.stringify(paper));
          db.prepare('INSERT OR REPLACE INTO province_challenges(id,config,deleted) VALUES(?,?,0)').run(daily.id,JSON.stringify(daily));
          db.exec('COMMIT');
        } catch(error) {db.exec('ROLLBACK');throw error;}
        return res.json(list());
      }
      if (action === 'communityList') {
        return res.json({ submissions: listCommunitySubmissions() });
      }
      if (action === 'communityApprove') {
        if (typeof id !== 'string') throw fail(400, '请选择要审核的投稿。');
        const row = db.prepare('SELECT * FROM community_challenge_submissions WHERE id=?').get(id) as Record<string, unknown> | undefined;
        if (!row) throw fail(404, '投稿不存在。');
        if (String(row.status) !== 'pending') throw fail(409, '该投稿已被处理。');
        const sub = parseSubmission(row);
        const now = Date.now();
        const note = typeof config?.note === 'string' ? config.note.trim().slice(0, 200) : '';

        if (sub.kind === 'daily') {
          if (!sub.dailyPlan) throw fail(400, '每日挑战投稿内容不完整。');
          const date = typeof config?.date === 'string' ? config.date.trim() : '';
          const plan: DailyPlan = {
            date,
            city: sub.dailyPlan.city,
            picks: sub.dailyPlan.picks,
            description: sub.config.description,
          };
          const daily: Challenge = { ...dailyConfig(plan, now), communityAuthor: sub.authorName };
          const checkDaily = () => {
            const existing = db.prepare('SELECT id, deleted FROM province_challenges WHERE id=?').get(daily.id);
            if (existing && !existing.deleted) throw fail(409, `${date} 已有排期，请选择其他日期。`);
            if (daily.end <= Date.now()) throw fail(409, '该日期已过。');
          };
          checkDaily();
          const paper = await dailyPaper(baseline, plan);
          db.exec('BEGIN IMMEDIATE');
          try {
            checkDaily();
            db.prepare('INSERT OR REPLACE INTO daily_plans VALUES(?,?,?)').run(daily.id, JSON.stringify(plan), JSON.stringify(paper));
            db.prepare('INSERT OR REPLACE INTO province_challenges(id,config,deleted) VALUES(?,?,0)').run(daily.id, JSON.stringify(daily));
            db.prepare(
              `UPDATE community_challenge_submissions
               SET status='approved', review_note=?, reviewer_id=?, reviewer_name=?, published_id=?, reviewed_at=?
               WHERE id=?`,
            ).run(note || null, user.id, user.nickname || '管理员', daily.id, now, id);
            db.exec('COMMIT');
          } catch (error) {
            db.exec('ROLLBACK');
            throw error;
          }
          return res.json({ ...list(), submissions: listCommunitySubmissions() });
        }

        const customStart = typeof config?.start === 'number' && Number.isSafeInteger(config.start) ? config.start : undefined;
        const customEnd = typeof config?.end === 'number' && Number.isSafeInteger(config.end) ? config.end : undefined;
        if (sub.kind === 'monthly') {
          if (customStart === undefined || customEnd === undefined || customEnd <= now || customStart >= customEnd) {
            throw fail(400, '请为月度挑战指定有效的开始和结束时间。');
          }
        } else if (customEnd !== undefined && customEnd <= now) {
          throw fail(400, '截止时间必须晚于当前时间。');
        }
        const publishedId = randomUUID();
        const provinces = challengeProvinces(sub.config);
        const customName = typeof config?.name === 'string' && config.name.trim() ? config.name.trim() : sub.config.name;
        const published: Challenge = {
          ...sub.config,
          id: publishedId,
          name: customName,
          province: provinces[0],
          provinces,
          labels: [sub.kind === 'monthly' ? '月度挑战' : '社区挑战'],
          communityAuthor: sub.authorName,
          permanent: sub.kind === 'community' && customEnd === undefined,
          start: sub.kind === 'monthly' ? customStart! : now,
          end: customEnd ?? now + 3650 * 86400000,
          ended: false,
        };
        if (!validChallenge(published)) throw fail(400, '投稿配置无效，无法发布。');
        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare('INSERT INTO province_challenges(id,config,deleted) VALUES(?,?,0)').run(publishedId, JSON.stringify(published));
          db.prepare(
            `UPDATE community_challenge_submissions
             SET status='approved', review_note=?, reviewer_id=?, reviewer_name=?, published_id=?, reviewed_at=?
             WHERE id=?`,
          ).run(note || null, user.id, user.nickname || '管理员', publishedId, now, id);
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
        return res.json({ ...list(), submissions: listCommunitySubmissions() });
      }
      if (action === 'communityReject') {
        if (typeof id !== 'string') throw fail(400, '请选择要审核的投稿。');
        const row = db.prepare('SELECT status FROM community_challenge_submissions WHERE id=?').get(id);
        if (!row) throw fail(404, '投稿不存在。');
        if (String(row.status) !== 'pending') throw fail(409, '该投稿已被处理。');
        const note = typeof config?.note === 'string' ? config.note.trim().slice(0, 200) : '';
        db.prepare(
          `UPDATE community_challenge_submissions
           SET status='rejected', review_note=?, reviewer_id=?, reviewer_name=?, reviewed_at=?
           WHERE id=?`,
        ).run(note || null, user.id, user.nickname || '管理员', Date.now(), id);
        return res.json({ ...list(), submissions: listCommunitySubmissions() });
      }
      if (action === 'communityReopen') {
        if (typeof id !== 'string') throw fail(400, '请选择投稿记录。');
        const row = db.prepare('SELECT status FROM community_challenge_submissions WHERE id=?').get(id);
        if (!row) throw fail(404, '投稿不存在。');
        if (String(row.status) !== 'rejected') throw fail(409, '仅已驳回的投稿可退回待审核。');
        db.prepare(
          `UPDATE community_challenge_submissions
           SET status='pending', review_note=NULL, reviewer_id=NULL, reviewer_name=NULL, reviewed_at=NULL
           WHERE id=?`,
        ).run(id);
        return res.json({ ...list(), submissions: listCommunitySubmissions() });
      }
      if (action === 'communityEndPublished') {
        if (typeof id !== 'string') throw fail(400, '请选择投稿记录。');
        const row = db.prepare('SELECT published_id FROM community_challenge_submissions WHERE id=?').get(id);
        if (!row?.published_id) throw fail(404, '未关联已发布的挑战。');
        const pubId = String(row.published_id);
        const current = find(pubId);
        current.ended = true;
        db.prepare('UPDATE province_challenges SET config=? WHERE id=?').run(JSON.stringify(current), pubId);
        return res.json({ ...list(), submissions: listCommunitySubmissions() });
      }
      if (action === 'communityDelete') {
        if (typeof id !== 'string') throw fail(400, '请选择要删除的记录。');
        const row = db.prepare('SELECT id, kind, published_id FROM community_challenge_submissions WHERE id=?').get(id);
        if (!row) throw fail(404, '记录不存在。');
        const deletePublished = Boolean(config?.deletePublished);
        db.exec('BEGIN IMMEDIATE');
        try {
          if (deletePublished && row.published_id) {
            const pubId = String(row.published_id);
            db.prepare('UPDATE province_challenges SET deleted=1 WHERE id=?').run(pubId);
            if (String(row.kind) === 'daily') {
              db.prepare('DELETE FROM daily_plans WHERE id=?').run(pubId);
            }
          }
          db.prepare('DELETE FROM community_challenge_submissions WHERE id=?').run(id);
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
        return res.json({ ...list(), submissions: listCommunitySubmissions() });
      }
      if (action === 'library') return res.json({entries:library.list(user.id)});
      if (action === 'saveEntry') return res.json(library.save(user.id,config));
      if (action === 'removeEntry') {
        library.remove(user.id,config?.id,config?.revision,config?.kind);
        return res.json({ok:true});
      }
      if (action === 'create') {
        if (!validChallenge(config) || config.end <= Date.now()) throw fail(400, '请检查名称、时间、地区和游戏模式。');
        const provinces = challengeProvinces(config);
        const { name, type, modes, start, end } = config;
        const next: Challenge = {
          id: randomUUID(),
          name: name.trim(),
          description: typeof config.description === 'string' && config.description.trim() ? config.description.trim().slice(0, 200) : undefined,
          communityAuthor: user.nickname || 'TsFeng',
          permanent: config.permanent,
          design: config.design,
          labels: config.labels,
          type,
          province: provinces[0],
          provinces,
          modes,
          start,
          end,
          ended: false,
        };
        const source = req.body.draft;
        db.exec('SAVEPOINT publish_challenge');
        try {
          if (source) library.remove(user.id,source.id,source.revision,'draft');
          db.prepare('INSERT INTO province_challenges(id,config) VALUES(?,?)').run(next.id, JSON.stringify(next));
          db.exec('RELEASE publish_challenge');
        } catch (error) {
          db.exec('ROLLBACK TO publish_challenge; RELEASE publish_challenge');
          throw error;
        }
      } else {
        if (typeof id !== 'string') throw fail(400, '请选择挑战。');
        const current = find(id);
        if (current.dailyCity && action!=='delete' && action!=='end') throw fail(400,'请在每日排期中编辑。');
        if (current.dailyCity && action==='delete' && current.start<=Date.now()) throw fail(409,'已开始的每日挑战只能结束。');
        if (action === 'delete') {
          db.prepare('UPDATE province_challenges SET deleted=1 WHERE id=?').run(id);
        } else {
          if (action === 'edit') {
            if (!validChallenge(config)) throw fail(400, '请检查挑战设置。');
            if (config.labels !== undefined) current.labels = config.labels;
            current.description = typeof config.description === 'string' && config.description.trim()
              ? config.description.trim().slice(0, 200)
              : undefined;
            if (
              current.start <= Date.now() ||
              current.ended ||
              db.prepare('SELECT 1 FROM province_scores WHERE challenge=?').get(id)
            ) {
              current.name = config.name.trim();
              if (current.design && config.design) current.design.colors = config.design.colors;
              else if (config.design) current.legacyColors = config.design.colors;
            } else {
              if (config.end <= Date.now()) throw fail(400, '结束时间已过。');
              const { name, type, modes, start, end, design } = config;
              const provinces = challengeProvinces(config);
              Object.assign(current, { name: name.trim(), type, modes, start, end, design, provinces, province: provinces[0] });
            }
          } else if (action === 'end') current.ended = true;
          else if (action === 'rename' && typeof config?.name === 'string') current.name = config.name.trim();
          else throw fail(400, '无效操作。');
          if (!validChallenge(current)) throw fail(400, '请输入 1 至 48 字的挑战名称。');
          db.prepare('UPDATE province_challenges SET config=? WHERE id=?').run(JSON.stringify(current), id);
        }
      }
      res.json(list());
    }),
  );
  router.get('/challenges/:id/board', (req, res) => {
    const challenge = find(req.params.id);
    const page = Number(req.query.page ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) throw fail(400,'页码无效。');
    const total = Number(db.prepare('SELECT count(*) AS n FROM province_scores WHERE challenge=?').get(challenge.id)?.n);
    if (req.query.page===undefined) {
      const entries=db.prepare(`SELECT coalesce(nullif(u.nickname,''),'巴士玩家') AS name,s.score
        FROM province_scores s LEFT JOIN edit_users u ON u.id=s.player
        WHERE s.challenge=? ORDER BY s.score DESC,s.achieved,s.player LIMIT 10`).all(challenge.id);
      res.set('Cache-Control','no-store').json({entries,total});
      return;
    }
    const entries = db.prepare(`SELECT coalesce(nullif(u.nickname,''),'巴士玩家') AS name,s.score,s.achieved,
      d.correct,d.multiplier,d.settings FROM province_scores s LEFT JOIN edit_users u ON u.id=s.player
      LEFT JOIN province_best_details d ON d.challenge=s.challenge AND d.player=s.player AND d.achieved=s.achieved
      WHERE s.challenge=? ORDER BY s.score DESC,s.achieved,s.player LIMIT 10 OFFSET ?`)
      .all(challenge.id, (page-1)*10).map(({name,score,achieved,correct,multiplier,settings})=>{
        const summary={name,score};
        const detail={...summary,achieved,correct,multiplier};
        if(!settings)return detail;
        try {
          const {tags,excluded}=JSON.parse(String(settings));
          const strings=(xs:unknown)=>Array.isArray(xs)&&xs.every(x=>typeof x==='string');
          if(strings(tags)&&strings(excluded))return {...detail,tags,excluded};
        } catch { /* Older records may have no usable settings. */ }
        return detail;
      });
    res.set('Cache-Control', 'no-store').json({ entries,total });
  });
  router.post(
    '/challenges/:id/start',
    route((req, res, user) => {
      const challenge = find(String(req.params.id));
      if (phase(challenge) !== '进行中') throw fail(409, '挑战未开放。');
      if (challenge.modes.some(m=>m==='memory'||m==='freehand') && req.body?.drawingVersion!==1) throw fail(409,'请刷新后参加绘制挑战。');
      if (challenge.design?.scope?.custom && Object.keys(challenge.design.scope.prefixes??{}).length && req.body?.prefixVersion!==1) throw fail(409,'请刷新页面以加载线路前缀规则。');
      if (challenge.design?.scope && req.body?.scopeVersion!==1) throw fail(409,'请刷新页面以加载新版题库。');
      if (challenge.design && req.body?.rulesVersion !== 1) throw fail(409, '请刷新页面后再参加新版挑战。');
      if (!validSettings(challenge, req.body)) throw fail(400, '请检查挑战标签和排除城市。');
      if (
        !isManager(req, user) &&
        db
          .prepare('SELECT feature FROM maintenance_flags')
          .all()
          .some((r) => r.feature === 'game' || challenge.modes.some((m) => m === r.feature))
      )
        throw fail(503, '挑战项目正在维护。');
      const { tags, excluded } = req.body;
      const multiplier = challengeMultiplier(challenge, { tags, excluded });
      if (req.body.expectedMultiplier !== undefined && req.body.expectedMultiplier !== multiplier)
        throw fail(409, '计分规则已更新，请刷新后重新选择。');
      if (challenge.dailyCity && req.body.dailyVersion!==2) throw fail(409,'请刷新后参加每日挑战。');
      let dailyQuestions: unknown;
      if (challenge.dailyCity) {
        const paperRow = db.prepare('SELECT paper FROM daily_plans WHERE id=?').get(challenge.id);
        if (!paperRow?.paper) throw fail(404, '今日题目未就绪，请稍后再试。');
        dailyQuestions = JSON.parse(String(paperRow.paper));
      }
      const token = randomUUID();
      db.prepare('INSERT OR REPLACE INTO province_runs VALUES(?,?,?,?,?)').run(
        user.id,
        token,
        challenge.id,
        JSON.stringify({ tags, excluded, multiplier, design: challenge.design }),
        Date.now(),
      );
      res.json({ challenge, token, tags, excluded, multiplier, dailyQuestions });
    }),
  );
  router.post(
    '/challenges/:id/daily-grade',
    route(async (req, res, user) => {
      const challenge = find(String(req.params.id));
      if (!challenge.dailyCity) throw fail(400, '仅每日挑战支持分题评分。');
      const { token, questionIndex, answer, pick, drawingScore, elapsedMs } = req.body ?? {};
      const row = db.prepare('SELECT * FROM province_runs WHERE player=? AND challenge=?').get(user.id, challenge.id);
      if (!row || token !== row.token || phase(challenge) !== '进行中') throw fail(409, '本局已失效或挑战已结束。');
      if (!Number.isInteger(questionIndex) || questionIndex < 0 || questionIndex > 4) throw fail(400, '题号无效。');
      const paperRow = db.prepare('SELECT paper FROM daily_plans WHERE id=?').get(challenge.id);
      if (!paperRow?.paper) throw fail(404, '今日题目未就绪。');
      const paper = JSON.parse(String(paperRow.paper)) as DailyQuestion[];
      const question = paper[questionIndex];
      if (!question) throw fail(400, '题目不存在。');
      const graded = await gradeDailyAnswer(baseline, challenge.dailyCity, question, questionIndex, {
        answer: typeof answer === 'string' ? answer : '',
        pick,
        drawingScore: typeof drawingScore === 'number' ? drawingScore : undefined,
        elapsedMs: typeof elapsedMs === 'number' ? elapsedMs : 0,
      });
      const settings = JSON.parse(String(row.settings));
      const dailyScores: number[] = Array.isArray(settings.dailyScores) ? [...settings.dailyScores] : [0, 0, 0, 0, 0];
      dailyScores[questionIndex] = graded.score;
      const totalScore = Math.min(DAILY_MAX_SCORE, dailyScores.reduce((sum, v) => sum + (Number.isFinite(v) ? v : 0), 0));
      settings.dailyScores = dailyScores;
      db.prepare('UPDATE province_runs SET settings=? WHERE player=? AND challenge=?').run(
        JSON.stringify(settings),
        user.id,
        challenge.id,
      );
      res.json({ ...graded, totalScore });
    }),
  );
  router.post(
    '/challenges/:id/finish',
    route((req, res, user) => {
      const challenge = find(String(req.params.id));
      const { token, correct } = req.body ?? {};
      const row = db.prepare('SELECT * FROM province_runs WHERE player=? AND challenge=?').get(user.id, challenge.id);
      if (!row || token !== row.token || phase(challenge) !== '进行中') throw fail(409, '本局已失效或挑战已结束。');
      const elapsedMs = Date.now() - Number(row.started);
      const duration = challenge.design ? challenge.design.minutes * 60 : CHALLENGE_TOTAL_TIME_SECONDS;
      if (elapsedMs > (duration + 45) * 1000) throw fail(409, '本局已超过总时长限制。');
      if (challenge.design?.limit && correct > challenge.design.limit) throw fail(400, '超出题数限制。');
      if (!Number.isSafeInteger(correct) || correct < 0 || correct > elapsedMs / 450 + 1) throw fail(400, '答题记录无效。');
      const savedSettings = JSON.parse(String(row.settings));
      const run: Run = { ...savedSettings, challenge, token };
      // Older in-progress games have no saved multiplier.
      const multiplier = run.multiplier ?? challengeMultiplier(challenge, run);
      const dailyScores: number[] | undefined = challenge.dailyCity && Array.isArray(savedSettings.dailyScores)
        ? savedSettings.dailyScores
        : undefined;
      const score = dailyScores
        ? Math.min(DAILY_MAX_SCORE, dailyScores.reduce((sum, v) => sum + (Number.isFinite(v) ? v : 0), 0))
        : challengeScore(run, correct);
      const achieved = Date.now();
      db.exec('BEGIN IMMEDIATE');
      try {
        const best =
          score > 0 &&
          db
            .prepare(`INSERT INTO province_scores VALUES(?,?,?,?) ON CONFLICT(challenge,player)
        DO UPDATE SET score=excluded.score, achieved=excluded.achieved WHERE excluded.score>province_scores.score`)
            .run(challenge.id, user.id, score, achieved);
        if (best && best.changes)
          db.prepare('INSERT OR REPLACE INTO province_best_details VALUES(?,?,?,?,?,?)').run(
            challenge.id,
            user.id,
            row.settings,
            correct,
            multiplier,
            achieved,
          );
        db.prepare('DELETE FROM province_runs WHERE player=?').run(user.id);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      res.json({ score });
    }),
  );
}
