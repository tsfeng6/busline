import { mountChallenges } from './routeEdit/challenges';
import { mountMaintenance } from './routeEdit/maintenance';
import express, { type Request, type Response } from 'express';
import {
  authenticate,
  canReviewCity,
  supabaseDirectory,
  type PublicationActivity,
  type PublicationStatus,
  type User,
} from './routeEdit/auth';
import { createRouteEditContext } from './routeEdit/context';
import { mountAdminRoutes } from './routeEdit/adminRoutes';
import { mountCommunityRoutes } from './routeEdit/communityRoutes';
import { mountLineEditRoutes } from './routeEdit/lineEditRoutes';
import { mountMapConfigRoutes } from './routeEdit/mapConfigRoutes';
import { mountNotificationRoutes } from './routeEdit/notificationRoutes';
import { mountOrderRoutes } from './routeEdit/orderRoutes';
import { mountSearchRoutes } from './routeEdit/searchRoutes';

export { canReviewCity, type PublicationActivity, type PublicationStatus };

export function createRouteEditApi(
  root: string,
  env: NodeJS.ProcessEnv,
  identify: (req: Request, res?: Response) => Promise<User> = (req, res) => authenticate(req, env, res),
  readDirectory = supabaseDirectory(env),
  readPublicationStatus?: () => Promise<PublicationStatus>,
  resolveIpGeo?: (ip: string) => Promise<string>,
  triggerSnapshotPublish?: (city: string) => Promise<void>,
) {
  const router = express.Router();
  router.use(express.json({ limit: '10mb' }));

  const ctx = createRouteEditContext({
    root,
    env,
    identify,
    readDirectory,
    readPublicationStatus,
    resolveIpGeo,
    triggerSnapshotPublish,
  });

  mountMaintenance(router, ctx);
  mountChallenges(router, ctx);
  mountMapConfigRoutes(router, ctx);
  mountNotificationRoutes(router, ctx);
  mountCommunityRoutes(router, ctx);
  mountSearchRoutes(router, ctx);
  mountLineEditRoutes(router, ctx);
  mountOrderRoutes(router, ctx);
  mountAdminRoutes(router, ctx);

  router.use((error: any, _req: Request, res: Response, _next: express.NextFunction) => {
    const status = [400, 401, 403, 404, 409, 413, 429, 503].includes(error.status) ? error.status : 500;
    if (status === 500) console.error('Route edit request failed', error);
    res.status(status).json({
      error: status === 500 ? '线路编辑服务遇到错误。' : error.message,
      ...(status === 409 && error.routeRename ? { routeRename: error.routeRename } : {}),
    });
  });

  return router;
}
