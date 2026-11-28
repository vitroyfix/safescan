import React, { useEffect, useState, useCallback } from 'react';
import { getSession, setSession, setUnauthorizedHandler, get } from './api.js';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Register from './pages/Register.jsx';
import Unidentified from './pages/Unidentified.jsx';
import Receipt from './pages/Receipt.jsx';
import Search from './pages/Search.jsx';
import Profile from './pages/Profile.jsx';
import ScanSimulator from './pages/ScanSimulator.jsx';
import Alerts from './pages/Alerts.jsx';
import Reconcile from './pages/Reconcile.jsx';
import NearMisses from './pages/NearMisses.jsx';
import Audit from './pages/Audit.jsx';
import Downtime from './pages/Downtime.jsx';

function parseHash() {
  const h = window.location.hash.replace(/^#/, '') || '/';
  const [path, qs] = h.split('?');
  return { path, query: Object.fromEntries(new URLSearchParams(qs || '')) };
}
export const go = (to) => {
  window.location.hash = to;
};

const NAV = [
  { to: '/', label: 'Dashboard', roles: null },
  { to: '/register', label: 'Register', roles: ['reception', 'admin'] },
  { to: '/unidentified', label: 'Unidentified', roles: ['reception', 'nurse', 'doctor', 'admin'] },
  { to: '/search', label: 'Search', roles: null },
  { to: '/scan', label: 'Scan simulator', roles: null },
  { to: '/alerts', label: 'Name alerts', roles: ['reception', 'nurse', 'doctor', 'admin'] },
  { to: '/reconcile', label: 'Reconciliation', roles: null },
  { to: '/near-misses', label: 'Near-misses', roles: null },
  { to: '/audit', label: 'Audit log', roles: ['admin'] },
];

export default function App() {
  const [route, setRoute] = useState(parseHash());
  const [session, setSess] = useState(getSession());
  const [health, setHealth] = useState(null);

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
  // Downtime sheet works without logging in (for when things are broken).
  if (path === '/downtime') return <Shell session={session} health={health} logout={logout} path={path}><Downtime /></Shell>;
  if (!session || path === '/login') {
    return (
      <Shell session={null} health={health} path={path}>
        <Login health={health} onLogin={onLogin} />
      </Shell>
    );
  }
  const user = session.user;
  const props = { user, query, health };
  let page;
  let m;
  if (path === '/') page = <Dashboard {...props} />;
  else if (path === '/register') page = <Register {...props} />;
  else if (path === '/unidentified') page = <Unidentified {...props} />;
  else if (path === '/search') page = <Search {...props} />;
  else if ((m = path.match(/^\/patients\/(\d+)\/receipt$/))) page = <Receipt {...props} id={m[1]} />;
  else if ((m = path.match(/^\/patients\/(\d+)$/))) page = <Profile {...props} id={m[1]} key={m[1]} />;
  else if (path === '/scan') page = <ScanSimulator {...props} />;
  else if (path === '/alerts') page = <Alerts {...props} />;
  else if (path === '/reconcile') page = <Reconcile {...props} />;
  else if (path === '/near-misses') page = <NearMisses {...props} />;
  else if (path === '/audit') page = <Audit {...props} />;
  else page = <p>Page not found. <a href="#/">Go to dashboard</a></p>;

  return (
    <Shell session={session} health={health} logout={logout} path={path}>
      {page}
    </Shell>
  );
}

function Shell({ session, health, logout, path, children }) {
  const user = session && session.user;
  const server = health ? health.server_url : null;
  return (
    <div className="app">
      <header className="top">
        <a className="brand" href="#/">
          SafeScan<span>Right patient, right record</span>
        </a>
        {user && (
          <nav className="main">
            {NAV.filter((n) => !n.roles || n.roles.includes(user.role)).map((n) => (
              <a key={n.to} href={`#${n.to}`} className={(n.to === '/' ? path === '/' : path.startsWith(n.to)) ? 'active' : ''}>
                {n.label}
              </a>
            ))}
          </nav>
        )}
        {user && (
          <button className="secondary" onClick={logout}>
            Log out
          </button>
        )}
      </header>
      <main>{children}</main>
      <footer className="bottom">
        <strong>DEMO - synthetic data only</strong>
        <span>
          Mobile app server: <strong className="mono">{server || 'server not reachable'}</strong>
          {health && health.addresses && health.addresses.length > 1 && (
            <span title={health.addresses.map((a) => `${a.name}: ${a.address}`).join('\n')}> (+{health.addresses.length - 1} other)</span>
          )}
        </span>
        {user ? (
          <span>
            Logged in: <strong>{user.full_name}</strong> ({user.role}) at station <strong>{user.station}</strong>
          </span>
        ) : (
          <span>Not logged in</span>
        )}
        <a href="#/downtime">Downtime sheet</a>
      </footer>
    </div>
  );
}
