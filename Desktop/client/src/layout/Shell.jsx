import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck, Printer, Smartphone, PanelLeftClose, PanelLeftOpen, MapPin, ChevronDown, LogOut, ChevronRight } from 'lucide-react';
import { navForRole, isActive, crumbsFor } from './nav.js';

const COLLAPSE_KEY = 'safescan.sidebar.collapsed';

function initialCollapsed() {
  const saved = localStorage.getItem(COLLAPSE_KEY);
  if (saved !== null) return saved === '1';
  return window.innerWidth < 1100;
}

const roleLabel = (r) => (r ? r.charAt(0).toUpperCase() + r.slice(1) : '');
const initials = (name) =>
  (name || '?')
    .replace(/^Dr\.?\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

// Layout for logged-out screens (login, downtime sheet without a session).
export function AuthLayout({ children, path }) {
  return (
    <div className="auth-layout">
      <header className="auth-top no-print">
        <a className="brand" href="#/login">
          <ShieldCheck size={22} aria-hidden="true" /> SafeScan
        </a>
        {path === '/downtime' && (
          <a className="btn secondary" href="#/login">
            Back to log in
          </a>
        )}
      </header>
      <main id="main" className="auth-main">
        {children}
      </main>
    </div>
  );
}

export default function Shell({ user, health, counts, path, logout, children }) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const toggle = () =>
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      return !c;
    });

  // The content pane scrolls, not the window: reset it on navigation.
  const mainRef = useRef(null);
  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [path]);

  const groups = navForRole(user.role);
  const crumbs = crumbsFor(path);
  const online = !!health;
  const checking = health === undefined;
  const server = health ? health.server_url : null;

  return (
    <div className={`app-shell${collapsed ? ' collapsed' : ''}`}>
      <button type="button" className="skip-link" onClick={() => mainRef.current && mainRef.current.focus()}>
        Skip to content
      </button>
      <aside className="sidebar no-print" aria-label="Main navigation">
        <a className="sidebar-brand" href="#/" title="SafeScan">
          <span className="logo">
            <ShieldCheck size={20} aria-hidden="true" />
          </span>
          <span className="sidebar-text">
            <strong>SafeScan</strong>
            <small title={health ? health.hospital : undefined}>{(health && health.hospital) || 'Right patient, right record'}</small>
          </span>
        </a>

        <nav className="sidebar-nav">
          {groups.map((g, gi) => (
            <div className="nav-group" key={g.label || gi}>
              {g.label && <div className="nav-group-label sidebar-text">{g.label}</div>}
              {g.items.map((item) => {
                const active = isActive(item.to, path);
                const n = item.badge && counts ? item.badge(counts) : 0;
                const Icon = item.icon;
                return (
                  <a
                    key={item.to}
                    href={`#${item.to}`}
                    className={`nav-item${active ? ' active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    title={collapsed ? (n ? `${item.label} (${n})` : item.label) : undefined}
                  >
                    <Icon size={19} aria-hidden="true" className="nav-icon" />
                    <span className="sidebar-text nav-label">{item.label}</span>
                    {n > 0 && (
                      <span className="nav-badge" aria-label={`${n} open`}>
                        {n > 99 ? '99+' : n}
                      </span>
                    )}
                  </a>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <a href="#/downtime" className={`nav-item${path === '/downtime' ? ' active' : ''}`} title={collapsed ? 'Downtime sheet' : undefined}>
            <Printer size={19} aria-hidden="true" className="nav-icon" />
            <span className="sidebar-text nav-label">Downtime sheet</span>
          </a>
          <div className="server-info sidebar-text" title={health && health.addresses ? health.addresses.map((a) => `${a.name}: ${a.address}`).join('\n') : undefined}>
            <Smartphone size={15} aria-hidden="true" />
            <span>
              <small>Mobile app server</small>
              <span className="mono" title={server || undefined}>{server ? server.replace(/^https?:\/\//, '') : 'Not reachable'}</span>
            </span>
          </div>
          <button type="button" className="collapse-btn" onClick={toggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {collapsed ? <PanelLeftOpen size={19} aria-hidden="true" /> : <PanelLeftClose size={19} aria-hidden="true" />}
            <span className="sidebar-text">Collapse</span>
          </button>
        </div>
      </aside>

      <div className="main-col">
        <header className="topbar no-print">
          <nav className="crumbs" aria-label="Breadcrumb">
            {crumbs.map((c, i) => (
              <React.Fragment key={c}>
                {i > 0 && <ChevronRight size={15} aria-hidden="true" className="crumb-sep" />}
                <span className={i === crumbs.length - 1 ? 'crumb-current' : 'crumb'}>{c}</span>
              </React.Fragment>
            ))}
          </nav>
          <div className="topbar-right">
            <span className="chip" title="Station for this session">
              <MapPin size={15} aria-hidden="true" />
              {user.station}
            </span>
            <span className={`status ${online ? 'ok' : checking ? 'checking' : 'down'}`} title={server ? `Server: ${server}` : checking ? 'Checking the server...' : 'The SafeScan server is not reachable'}>
              <span className="dot" aria-hidden="true" />
              {online ? 'Online' : checking ? 'Connecting' : 'Offline'}
            </span>
            <UserMenu user={user} logout={logout} />
          </div>
        </header>
        <main id="main" className="content" tabIndex={-1} ref={mainRef}>
          <div className="content-inner">{children}</div>
        </main>
      </div>
    </div>
  );
}

function UserMenu({ user, logout }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="user-menu" ref={ref}>
      <button type="button" className="user-btn" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <span className="avatar" aria-hidden="true">
          {initials(user.full_name)}
        </span>
        <span className="user-meta">
          <strong>{user.full_name}</strong>
          <small>{roleLabel(user.role)}</small>
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-head">
            <strong>{user.full_name}</strong>
            <small>
              {roleLabel(user.role)} · {user.station}
            </small>
          </div>
          <button type="button" role="menuitem" className="menu-item" onClick={logout}>
            <LogOut size={16} aria-hidden="true" /> Log out
          </button>
        </div>
      )}
    </div>
  );
}
