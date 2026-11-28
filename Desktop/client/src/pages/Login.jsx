import React, { useState } from 'react';
import { post, setSession } from '../api.js';
import { Field, ErrorBox } from '../components.jsx';

const DEVICE_STATION = 'safescan.station';

export default function Login({ health, onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [station, setStation] = useState(localStorage.getItem(DEVICE_STATION) || '');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mustChange, setMustChange] = useState(null);
  const stations = (health && health.stations) || ['Reception', 'Triage', 'Lab', 'Consultation 1', 'Ward A'];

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
    } finally {
      setBusy(false);
    }
  };

  if (mustChange) return <ChangePassword session={mustChange} onDone={() => onLogin({ ...mustChange, user: { ...mustChange.user, must_change_password: false } })} />;

  return (
    <div className="login-wrap">
      <h1>Log in</h1>
      <p className="muted">{health ? health.hospital : 'SafeScan'}</p>
      <form onSubmit={submit} className="card">
        <Field label="Username">
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" />
        </Field>
        <Field label="Password">
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </Field>
        <Field label="Station (where you are working now)" hint="Chosen per session. It is stored on every scan and record you make.">
          <select value={station} onChange={(e) => setStation(e.target.value)}>
            <option value="">Choose station...</option>
            {stations.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        <ErrorBox error={err} />
        <button type="submit" className="big" style={{ width: '100%' }} disabled={busy || !username || !password || !station}>
          {busy ? 'Logging in...' : 'Log in'}
        </button>
      </form>
      {health && health.demo && (
        <div className="plain-box small">
          <strong>Demo logins</strong> (synthetic data only): reception1, nurse1, nurse2, doctor1, lab1, admin. Password: <span className="mono">demo1234</span>
        </div>
      )}
      <p className="small">
        Server or network down? Print the <a href="#/downtime">downtime sheet</a>.
      </p>
    </div>
  );
}

function ChangePassword({ session, onDone }) {
  const [cur, setCur] = useState('');
  const [n1, setN1] = useState('');
  const [n2, setN2] = useState('');
  const [err, setErr] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    if (n1 !== n2) return setErr(new Error('New passwords do not match'));
    try {
      await post('/auth/change-password', { current_password: cur, new_password: n1 });
      onDone();
    } catch (x) {
      setErr(x);
    }
  };
  return (
    <div className="login-wrap">
      <h1>Change your password</h1>
      <p>Welcome {session.user.full_name}. You must choose a new password before continuing.</p>
      <form onSubmit={submit} className="card">
        <Field label="Current password">
          <input type="password" value={cur} onChange={(e) => setCur(e.target.value)} />
        </Field>
        <Field label="New password (at least 8 characters)">
          <input type="password" value={n1} onChange={(e) => setN1(e.target.value)} />
        </Field>
        <Field label="Repeat new password">
          <input type="password" value={n2} onChange={(e) => setN2(e.target.value)} />
        </Field>
        <ErrorBox error={err} />
        <button type="submit" className="big">
          Save new password
        </button>
      </form>
    </div>
  );
}
