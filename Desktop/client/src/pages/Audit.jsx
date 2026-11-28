import React, { useState } from 'react';
import { get, post } from '../api.js';
import { useLoad, ErrorBox, fmtDate, PageHeader, Loading } from '../components.jsx';

export default function Audit({ user }) {
  const [filters, setFilters] = useState({ user: '', patient: '', action: '' });
  const [applied, setApplied] = useState(filters);
  const qs = new URLSearchParams(Object.entries(applied).filter(([, v]) => v)).toString();
  const { data, error, reload } = useLoad(() => get(`/audit?${qs}`), [qs]);
  const jobs = useLoad(() => get('/admin/jobs'), []);
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);

  if (user.role !== 'admin') return <ErrorBox error={new Error('Only admin can see the audit log.')} />;

  const runConsent = async () => {
    setErr(null);
    try {
      const r = await post('/admin/consent-job');
      setMsg(`Consent job ran: ${r.anonymised} record(s) anonymised${r.patient_numbers.length ? ': ' + r.patient_numbers.join(', ') : ''}.`);
      reload();
      jobs.reload();
    } catch (x) {
      setErr(x);
    }
  };
  const backup = async () => {
    setErr(null);
    try {
      const r = await post('/admin/backup');
      setMsg(`Backup written to ${r.file}`);
      jobs.reload();
    } catch (x) {
      setErr(x);
    }
  };
  const set = (k) => (e) => setFilters({ ...filters, [k]: e.target.value });

  return (
    <div>
      <PageHeader title="Audit log" description="Every login, search, view, scan, change, override, near-miss and link, with user and station. Append-only." />
      {msg && <div className="notice">{msg}</div>}
      <ErrorBox error={error || err} />
      {!data && !error && <Loading />}
      <div className="card soft">
        <h3 style={{ marginTop: 0 }}>Jobs</h3>
        {jobs.data && (
          <p className="small">
            Consent job last ran: <strong>{jobs.data.consent ? fmtDate(jobs.data.consent.created_at) : 'never'}</strong> · Patients without consent: {jobs.data.pending_consent_deletions} (due now:{' '}
            {jobs.data.due_now}) · Last backup: <strong>{jobs.data.backup ? fmtDate(jobs.data.backup.created_at) : 'never'}</strong> · Backup folder: <span className="mono">{jobs.data.backup_dir}</span>
          </p>
        )}
        <div className="btn-row">
          <button onClick={runConsent}>Run consent-deletion job now</button>
          <button className="secondary" onClick={backup}>
            Back up database now
          </button>
        </div>
      </div>
      <form
        className="grid3"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied(filters);
        }}
      >
        <div className="field">
          <label htmlFor="f-user">User</label>
          <select id="f-user" value={filters.user} onChange={set('user')}>
            <option value="">All users</option>
            {data && data.users.map((u) => <option key={u.username} value={u.username}>{u.username} ({u.full_name})</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-patient">Patient number</label>
          <input id="f-patient" value={filters.patient} onChange={set('patient')} placeholder="GN-2026-000001" />
        </div>
        <div className="field">
          <label htmlFor="f-action">Action</label>
          <select id="f-action" value={filters.action} onChange={set('action')}>
            <option value="">All actions</option>
            {data && data.actions.map((a) => <option key={a}>{a}</option>)}
          </select>
        </div>
        <div>
          <button type="submit">Apply filters</button>
        </div>
      </form>
      {data && (
        <>
          <p className="muted small">Showing the latest {data.entries.length} entries. The audit log is append-only.</p>
          <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>User</th>
                <th>Station</th>
                <th>Action</th>
                <th>Patient</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((a) => (
                <tr key={a.id}>
                  <td className="nowrap">{fmtDate(a.created_at)}</td>
                  <td>{a.user_name || '-'}</td>
                  <td>{a.station || '-'}</td>
                  <td>
                    <span className="badge">{a.action}</span>
                  </td>
                  <td className="nowrap">{a.patient_id ? <a href={`#/patients/${a.patient_id}`}>{a.patient_number}</a> : '-'}</td>
                  <td className="small mono" style={{ wordBreak: 'break-word', maxWidth: 420 }}>
                    {a.detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </>
      )}
    </div>
  );
}
