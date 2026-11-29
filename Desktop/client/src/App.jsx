import React, { useEffect, useState, useCallback } from 'react';
import { getSession, setSession, setUnauthorizedHandler, get } from './api.js';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Register from './pages/Register.jsx';
import Receipt from './pages/Receipt.jsx';
import Search from './pages/Search.jsx';
import Profile from './pages/Profile.jsx';
import ScanVerify from './pages/ScanVerify.jsx';
import Audit from './pages/Audit.jsx';
import Shell from './layout/Shell.jsx';

function parseHash() {
  const h = window.location.hash.replace(/^#/, '') || '/';
  const [path, qs] = h.split('?');
  return { path, query: Object.fromEntries(new URLSearchParams(qs || '')) };
}
export const go = (to) => {
  window.location.hash = to;
};

export default function App() {
  const [route, setRoute] = useState(parseHash());
  const [session, setSess] = useState(getSession());
  const [health, setHealth] = useState(undefined); // undefined = checking, null = unreachable

  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const loadHealth = useCallback(() => {
    get('/health').then(setHealth).catch(() => setHealth(null));
  }, []);
  useEffect(() => {
    loadHealth();
    const t = setInterval(loadHealth, 30000);
    return () => clearInterval(t);
  }, [loadHealth]);

  const logout = useCallback(() => {
    setSession(null);
    setSess(null);
    go('/login');
  }, []);
  useEffect(() => setUnauthorizedHandler(logout), [logout]);

  const onLogin = (s) => {
    setSession(s);
    setSess(s);
    go('/');
  };

  const { path, query } = route;
  if (!session || path === '/login') return <Login health={health} onLogin={onLogin} />;
  const user = session.user;
  const props = { user, query, health };
  let page;
  let m;
  if (path === '/') page = <Dashboard {...props} />;
  else if (path === '/register') page = <Register {...props} />;
  else if (path === '/search') page = <Search {...props} />;
  else if ((m = path.match(/^\/patients\/(\d+)\/receipt$/))) page = <Receipt {...props} id={m[1]} />;
  else if ((m = path.match(/^\/patients\/(\d+)$/))) page = <Profile {...props} id={m[1]} key={m[1]} />;
  else if (path === '/scan') page = <ScanVerify {...props} />;
  else if (path === '/audit') page = <Audit {...props} />;
  else page = <NotFound />;

  return (
    <Shell user={user} health={health} logout={logout} path={path}>
      {page}
    </Shell>
  );
}

function NotFound() {
  return (
    <div className="empty-state">
      <h1>Page not found</h1>
      <p className="muted">The page you asked for does not exist or you do not have access to it.</p>
      <a className="btn" href="#/">
        Go to dashboard
      </a>
    </div>
  );
}
