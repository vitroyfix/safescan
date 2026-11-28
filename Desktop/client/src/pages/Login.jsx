import React, { useId, useState } from 'react';
import { ShieldCheck, Eye, EyeOff, Printer, ScanLine, GitMerge, ScrollText, CircleAlert, WifiOff, LogIn } from 'lucide-react';
import { post, setSession } from '../api.js';
import { Field } from '../components.jsx';

const DEVICE_STATION = 'safescan.station';
const FALLBACK_STATIONS = ['Reception', 'Triage', 'Lab', 'Consultation 1', 'Ward A'];

const PRINCIPLES = [
  { icon: ScanLine, title: 'Scan, then read back', text: 'Every patient carries a code. Staff confirm name and date of birth before acting.' },
  { icon: GitMerge, title: 'Flag, never merge', text: 'Similar names raise an alert. Records are only linked after a second person confirms.' },
  { icon: ScrollText, title: 'Everything is audited', text: 'Every view, scan, change and override is logged with user and station.' },
];

// Friendlier wording for the errors people actually hit at the login screen.
function loginMessage(err) {
  if (!err) return null;
  if (err.status === 0) return 'Cannot reach the SafeScan server. Check the network, or use the downtime sheet.';
  if (err.status === 401) return 'Username or password is incorrect.';
  if (err.status === 429) return 'Too many login attempts. Wait a few minutes and try again.';
  return err.message || 'Login failed. Please try again.';
}

function PasswordInput({ id, value, onChange, autoComplete, autoFocus }) {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const onKey = (e) => setCaps(!!(e.getModifierState && e.getModifierState('CapsLock')));
  return (
    <>
      <div className="input-affix">
        <input
          id={id}
          type={show ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          onKeyDown={onKey}
          onKeyUp={onKey}
          onBlur={() => setCaps(false)}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          spellCheck={false}
        />
        {/* Name comes from the hidden text (not aria-label) so it is not mistaken for the field label. */}
        <button type="button" className="affix-btn" onClick={() => setShow((v) => !v)} aria-pressed={show}>
          {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          <span className="sr-only">{show ? 'Hide characters' : 'Show characters'}</span>
        </button>
      </div>
      {caps && (
        <div className="hint caps-hint" role="status">
          <CircleAlert size={14} aria-hidden="true" /> Caps Lock is on
        </div>
      )}
    </>
  );
}

function FormError({ message }) {
  if (!message) return null;
  return (
    <div className="form-error" role="alert">
      <CircleAlert size={18} aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

function AuthCard({ title, subtitle, children }) {
  return (
    <div className="auth-card">
      <div className="auth-card-head">
        <span className="auth-logo" aria-hidden="true">
          <ShieldCheck size={26} />
        </span>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

export default function Login({ health, onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [station, setStation] = useState(localStorage.getItem(DEVICE_STATION) || '');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mustChange, setMustChange] = useState(null);
  const pwId = useId();
  const stations = (health && health.stations) || FALLBACK_STATIONS;
  const offline = health === null; // undefined = still checking

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await post('/auth/login', { username: username.trim(), password, station });
      localStorage.setItem(DEVICE_STATION, station);
      if (res.user.must_change_password) {
        setSession(res);
        setMustChange(res);
      } else onLogin(res);
    } catch (x) {
      setErr(x);
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  const content = mustChange ? (
    <ChangePassword
      session={mustChange}
      onDone={() => onLogin({ ...mustChange, user: { ...mustChange.user, must_change_password: false } })}
      onCancel={() => {
        setSession(null);
        setMustChange(null);
        setPassword('');
      }}
    />
  ) : (
    <AuthCard title="Sign in to SafeScan" subtitle={(health && health.hospital) || 'Right patient, right record'}>
      {offline && (
        <div className="form-error" role="status">
          <WifiOff size={18} aria-hidden="true" />
          <span>The SafeScan server is not responding. You can still print the downtime sheet.</span>
        </div>
      )}
      <form onSubmit={submit} noValidate>
        <Field label="Username">
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" autoCapitalize="none" spellCheck={false} />
        </Field>
        <Field label="Password" htmlFor={pwId}>
          <PasswordInput id={pwId} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </Field>
        <Field label="Station" hint="Where you are working now. It is recorded on every scan and record you make.">
          <select value={station} onChange={(e) => setStation(e.target.value)}>
            <option value="">Choose station...</option>
            {stations.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        <FormError message={loginMessage(err)} />
        <button type="submit" className="big block" disabled={busy || !username || !password || !station}>
          {busy ? <span className="spinner on-accent" aria-hidden="true" /> : <LogIn size={19} aria-hidden="true" />}
          {busy ? 'Logging in...' : 'Log in'}
        </button>
      </form>
    </AuthCard>
  );

  return (
    <div className="auth-split">
      <aside className="auth-brand" aria-hidden="true">
        <div className="auth-brand-inner">
          <div className="auth-brand-mark">
            <ShieldCheck size={28} /> SafeScan
          </div>
          <h2>Right patient, right record.</h2>
          <ul className="principles">
            {PRINCIPLES.map(({ icon: Icon, title, text }) => (
              <li key={title}>
                <span className="principle-icon">
                  <Icon size={20} />
                </span>
                <span>
                  <strong>{title}</strong>
                  <span>{text}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="auth-brand-foot">{health && health.hospital}</div>
        </div>
      </aside>
      <main id="main" className="auth-form-side">
        {content}
        <a className="downtime-link" href="#/downtime">
          <Printer size={17} aria-hidden="true" />
          Server or network down? Print the downtime sheet
        </a>
      </main>
    </div>
  );
}

function ChangePassword({ session, onDone, onCancel }) {
  const [cur, setCur] = useState('');
  const [n1, setN1] = useState('');
  const [n2, setN2] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const ids = { cur: useId(), n1: useId(), n2: useId() };
  const tooShort = n1.length > 0 && n1.length < 8;
  const mismatch = n2.length > 0 && n1 !== n2;

  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    if (n1 !== n2) return setErr(new Error('New passwords do not match.'));
    setBusy(true);
    try {
      await post('/auth/change-password', { current_password: cur, new_password: n1 });
      onDone();
    } catch (x) {
      setErr(x);
      setBusy(false);
    }
  };
  return (
    <AuthCard title="Choose a new password" subtitle={`Welcome, ${session.user.full_name}. You need a new password before continuing.`}>
      <form onSubmit={submit} noValidate>
        <Field label="Current password" htmlFor={ids.cur}>
          <PasswordInput id={ids.cur} value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" autoFocus />
        </Field>
        <Field label="New password" htmlFor={ids.n1} hint="At least 8 characters, different from the current one." error={tooShort ? 'Too short: use at least 8 characters.' : null}>
          <PasswordInput id={ids.n1} value={n1} onChange={(e) => setN1(e.target.value)} autoComplete="new-password" />
        </Field>
        <Field label="Repeat new password" htmlFor={ids.n2} error={mismatch ? 'Does not match the new password.' : null}>
          <PasswordInput id={ids.n2} value={n2} onChange={(e) => setN2(e.target.value)} autoComplete="new-password" />
        </Field>
        <FormError message={err ? err.message : null} />
        <button type="submit" className="big block" disabled={busy || !cur || n1.length < 8 || n1 !== n2}>
          {busy ? 'Saving...' : 'Save new password'}
        </button>
        <button type="button" className="link block-link" onClick={onCancel}>
          Use a different account
        </button>
      </form>
    </AuthCard>
  );
}
