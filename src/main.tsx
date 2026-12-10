import React from 'react';
import ReactDOM from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import App from './App';
import { PublicContributorPage } from './components/PublicContributorPage';
import { RouteAdminPage } from './components/RouteAdminPage';
import './index.css';
import './workspace.css';

const contributorId = window.location.pathname === '/' ? new URLSearchParams(window.location.search).get('contributor') : null;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      {contributorId ? <PublicContributorPage id={contributorId} /> : /^\/admin(?:\/|$)/.test(window.location.pathname) ? <RouteAdminPage /> : <App />}
    </MotionConfig>
  </React.StrictMode>
);
