import type { DatabaseSync } from 'node:sqlite';

const templates = {
  route_approved: { label: '线路提交通过', title: '线路提交已通过', body: '你在{city}的线路提交（{reference}）已通过审核。', variables: ['city', 'reference'] },
  route_rejected: { label: '线路提交驳回', title: '线路提交已驳回', body: '你在{city}的线路提交（{reference}）未通过审核。', variables: ['city', 'reference'] },
  reviewer_approved: { label: '审核员申请通过', title: '审核员申请已通过', body: '你已获得{city}的线路审核权限。', variables: ['city'] },
  reviewer_rejected: { label: '审核员申请驳回', title: '审核员申请已驳回', body: '你的{city}审核员申请未通过。', variables: ['city'] },
  account_warning: { label: '账号违规', title: '账号违规提醒', body: '你的账号收到一条违规提醒。', variables: [] },
  account_banned: { label: '账号封禁', title: '账号已封禁', body: '你的账号已被封禁。', variables: [] },
} as const;

export type NotificationType = keyof typeof templates;

export function createAccountNotifications(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS account_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient TEXT NOT NULL REFERENCES edit_users(id), type TEXT NOT NULL,
      title TEXT NOT NULL, body TEXT NOT NULL, reason TEXT NOT NULL,
      reference TEXT, created INTEGER NOT NULL, read_at INTEGER, sender TEXT
    );
    CREATE INDEX IF NOT EXISTS account_notifications_recipient ON account_notifications(recipient,id DESC);
    CREATE INDEX IF NOT EXISTS account_notifications_unread ON account_notifications(recipient) WHERE read_at IS NULL;
    CREATE TABLE IF NOT EXISTS account_notification_templates (
      type TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS account_bans (
      user_id TEXT PRIMARY KEY REFERENCES edit_users(id), created INTEGER NOT NULL,
      administrator TEXT NOT NULL
    );
  `);
  const getTemplate = (type: NotificationType) => {
    const custom = db.prepare('SELECT title,body FROM account_notification_templates WHERE type=?')
      .get(type) as { title: string; body: string } | undefined;
    return { ...templates[type], ...custom, type };
  };
  const unread = (recipient: string) => Number(db.prepare(
    'SELECT count(*) AS count FROM account_notifications WHERE recipient=? AND read_at IS NULL',
  ).get(recipient)?.count ?? 0);
  return {
    unread,
    list(recipient: string, before?: number) {
      const messages = db.prepare(`
        SELECT id,type,title,body,reason,reference,created,read_at AS readAt FROM account_notifications
        WHERE recipient=? AND id<? ORDER BY id DESC LIMIT 21
      `).all(recipient, before ?? Number.MAX_SAFE_INTEGER);
      const page = messages.slice(0, 20);
      return { messages: page, unread: unread(recipient), next: messages.length > 20 ? page.at(-1)?.id : null };
    },
    markRead(recipient: string, id?: number) {
      if (id === undefined) {
        db.prepare('UPDATE account_notifications SET read_at=? WHERE recipient=? AND read_at IS NULL').run(Date.now(), recipient);
      } else {
        db.prepare('UPDATE account_notifications SET read_at=? WHERE recipient=? AND id=? AND read_at IS NULL').run(Date.now(), recipient, id);
      }
      return unread(recipient);
    },
    templates: () => (Object.keys(templates) as NotificationType[]).map(getTemplate),
    saveTemplate(type: string, title: unknown, body: unknown) {
      if (!Object.hasOwn(templates, type) || typeof title !== 'string' || typeof body !== 'string'
        || !title.trim() || !body.trim() || title.length > 100 || body.length > 2000) return false;
      const allowed: readonly string[] = templates[type as NotificationType].variables;
      if ([...title.matchAll(/\{([^{}]+)\}/g), ...body.matchAll(/\{([^{}]+)\}/g)].some(match => !allowed.includes(match[1]))) return false;
      db.prepare(`INSERT INTO account_notification_templates(type,title,body) VALUES(?,?,?)
        ON CONFLICT(type) DO UPDATE SET title=excluded.title,body=excluded.body`).run(type, title.trim(), body.trim());
      return true;
    },
    send(recipient: string, type: NotificationType, { city = '', reference = '', reason = '', sender }: {
      city?: string; reference?: string; reason?: string; sender: string;
    }) {
      const template = getTemplate(type);
      const values: Record<string, string> = { city, reference: reference.slice(0, 8) };
      const render = (text: string) => text.replace(/\{(city|reference)\}/g, (_, key: string) => values[key]);
      db.prepare(`INSERT INTO account_notifications(recipient,type,title,body,reason,reference,created,sender)
        VALUES(?,?,?,?,?,?,?,?)`).run(recipient, type, render(template.title), render(template.body), reason, reference || null, Date.now(), sender);
    },
  };
}
