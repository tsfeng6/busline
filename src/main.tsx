import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { RouteAdminPage } from './components/RouteAdminPage';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/^\/admin(?:\/index\.html|\/)?$/.test(window.location.pathname) ? <RouteAdminPage /> : <App />}
  </React.StrictMode>
);
