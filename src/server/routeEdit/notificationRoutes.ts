import type { Router } from 'express';
import { fail } from './auth';
import type { RouteEditContext } from './context';

export function mountNotificationRoutes(router: Router, ctx: RouteEditContext) {
  const { notifications, isManager, route } = ctx;

  router.get('/notifications/unread', route((_req, res, user) =>
    res.json({ unread: notifications.unread(user.id) }), true));

  router.get('/notifications', route((req, res, user) => {
    const before = req.query.before === undefined ? undefined : Number(req.query.before);
    if (before !== undefined && (!Number.isSafeInteger(before) || before < 1)) throw fail(400, '通知分页无效。');
    res.json(notifications.list(user.id, before));
  }, true));

  router.post('/notifications/read', route((req, res, user) => {
    const id = req.body?.id;
    if (id !== undefined && (!Number.isSafeInteger(id) || id === 0)) throw fail(400, '通知编号无效。');
    if (id === undefined && req.body?.all !== true) throw fail(400, '请选择要标记的通知。');
    res.json({ unread: notifications.markRead(user.id, id) });
  }, true));

  router.get('/admin/announcements', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    res.json({ announcements: notifications.listAnnouncements() });
  }));

  router.post('/admin/announcements', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const announcement = notifications.broadcastAnnouncement(req.body?.title, req.body?.body, user.id);
    if (!announcement) throw fail(400, '请填写公告标题和正文。标题最多 100 字，正文最多 2000 字。');
    res.status(201).json({ announcement });
  }));

  router.delete('/admin/announcements/:id', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) throw fail(400, '公告编号无效。');
    if (!notifications.deleteAnnouncement(id)) throw fail(404, '公告不存在或已删除。');
    res.json({ deleted: true });
  }));

  router.get('/admin/notification-templates', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    res.json({ templates: notifications.templates() });
  }));

  router.put('/admin/notification-templates/:type', route((req, res, user) => {
    if (!isManager(req, user)) throw fail(403, '请先验证管理员密钥。');
    if (!notifications.saveTemplate(String(req.params.type), req.body?.title, req.body?.body)) {
      throw fail(400, '请填写标题和正文，并使用该模板支持的变量。标题最多 100 字，正文最多 2000 字。');
    }
    res.json({ saved: true });
  }));
}
