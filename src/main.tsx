import { UpdateNotice } from './components/UpdateNotice';
import { ErrorBoundary } from './components/ErrorBoundary';
import React, { lazy, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import { pageForPath } from './pages/pagePath';
import './index.css';
import './workspace.css';

const pages = {
  map: lazy(() => import('./pages/MapView')),
  game: lazy(() => import('./pages/GamePage')),
  admin: lazy(() => import('./pages/AdminView')),
};
const Page = pages[pageForPath(window.location.pathname)];

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      {import.meta.env.PROD && <UpdateNotice />}
      <ErrorBoundary name="巴士线路图">
        <Suspense fallback={null}>
          <Page />
        </Suspense>
      </ErrorBoundary>
    </MotionConfig>
  </React.StrictMode>
);
