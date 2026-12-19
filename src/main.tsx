import { MaintenanceGate } from './components/MaintenanceGate';
import { UpdateNotice } from './components/UpdateNotice';
import { ErrorBoundary } from './components/ErrorBoundary';
import React, { lazy, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import { isEditPath, pageForPath } from './pages/pagePath';
import { prefetchMapIndices } from './utils/indexCache';
import './index.css';
import './workspace.css';
import './features/editor/studio.css';

const pages = {
  map: lazy(() => import('./pages/MapView')),
  game: lazy(() => import('./pages/GamePage')),
  admin: lazy(() => import('./pages/AdminView')),
};
const pageKey = pageForPath(window.location.pathname);
if (pageKey === 'map') {
  prefetchMapIndices(import.meta.env.BASE_URL);
}
const Page = pages[pageKey];

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      {import.meta.env.PROD && <UpdateNotice />}
      <ErrorBoundary name="巴士线路图">
        <Suspense fallback={null}>
          {pageKey === 'admin' ? <Page /> :
            <MaintenanceGate initialPage={isEditPath(window.location.pathname) ? 'edit' : pageKey}>
              <Page />
            </MaintenanceGate>}
        </Suspense>
      </ErrorBoundary>
    </MotionConfig>
  </React.StrictMode>
);
