import React from 'react';
import ReactDOM from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import App from './App';
import { RouteAdminPage } from './components/RouteAdminPage';
import './index.css';
import './workspace.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      {/^\/admin(?:\/|$)/.test(window.location.pathname) ? <RouteAdminPage /> : <App />}
    </MotionConfig>
  </React.StrictMode>
);
