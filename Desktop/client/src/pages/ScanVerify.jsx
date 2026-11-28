import React, { useState } from 'react';
import { get, post } from '../api.js';
import { ErrorBox, AllergyBanner, fmtDate, ago, cap, Field, alertLabel, PageHeader } from '../components.jsx';

// Desktop scan + read-back (same flow as the mobile app: GET /api/scan/:token).
export default function ScanVerify({ user }) {
  const [token, setToken] = useState('');
  const [scan, setScan] = useState(null);
  const [err, setErr] = useState(null);
  const [mode, setMode] = useState('patient');
  const [nameOk, setNameOk] = useState(false);
  const [dobOk, setDobOk] = useState(false);
  const [reason, setReason] = useState('');
  const [session, setSession] = useState(null);
  const [result, setResult] = useState(null);
  const [showRaw, setShowRaw] = useState(false);

  const reset = () => {
    setScan(null);
    setSession(null);
    setResult(null);
    setErr(null);
    setNameOk(false);
    setDobOk(false);
    setReason('');
  };

  const doScan = async (e) => {
    e.preventDefault();
    reset();
    try {
      const s = await get(`/scan/${encodeURIComponent(token.trim())}`);
      setScan(s);
      setMode(s.patient.is_temporary_identity ? 'band_only' : s.patient.is_minor ? 'guardian' : 'patient');
    } catch (x) {
      setErr(x);
    }
  };
  const confirm = async () => {
    setErr(null);
    try {
      const r = await post(`/scan/${encodeURIComponent(token.trim())}/confirm`, { mode, name_confirmed: nameOk, dob_confirmed: dobOk, reason: reason || undefined });
      setSession(r.scan_session);
    } catch (x) {
      setErr(x);
      if (x.code === 'FAILED_READBACK') setResult('failed');
    }
  };
  const wrong = async () => {
    setErr(null);
    await post(`/scan/${encodeURIComponent(token.trim())}/wrong-patient`, { detail: reason || 'Not the right patient (desktop scan)' });
    setResult('wrong');
    setScan(null);
    setSession(null);
  };

  const p = scan && scan.patient;
  const dobOptional = p && (!p.date_of_birth || p.dob_is_estimated);

  return (
    <div>
      <PageHeader
        title="Scan / Verify"
        description={`Scan a receipt with a barcode scanner, paste a token, or type the printed fallback code, then confirm the patient with a read-back. Scans are logged as ${user.full_name} at ${user.station}.`}
      />
      <form onSubmit={doScan} className="btn-row">
        <input style={{ flex: 1, fontSize: '1.1rem' }} className="mono" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste token or type code like K7QM-3XHP" autoFocus />
        <button type="submit" className="big" disabled={!token.trim()}>
          Scan
        </button>
      </form>

      {result === 'wrong' && (
        <div className="notice">
          <strong>Near-miss recorded.</strong> The scan was discarded. Find the right patient and scan their own receipt or band.
        </div>
      )}
      <ErrorBox error={err} />

      {p && (
        <div className="phone">
          {p.reconciled_to && (
            <div className="notice">
              <strong>Now identified as {p.reconciled_to.name}</strong> ({p.reconciled_to.patient_number}). Use their record. Allergies: {p.reconciled_to.allergy_status === 'known' ? p.reconciled_to.allergies : cap(p.reconciled_to.allergy_status)}
            </div>
          )}
          <AllergyBanner p={p} compact />
          {p.name_alerts.map((a) => (
            <div className="alert small" key={a.other.id}>
              <strong className="tag">⚠ {alertLabel(a.type)}:</strong> another patient called <strong>{a.other.name}</strong> ({a.other.patient_number}, DOB {fmtDate(a.other.date_of_birth, false)}
              {a.other.ward ? `, ${a.other.ward} ${a.other.bed || ''}` : ''}) is here today. {a.what_would_settle_it}
            </div>
          ))}
          {p.family_alerts.map((a) => (
            <div className="plain-box small" key={`f${a.other.id}`}>
              <span className="badge">{alertLabel(a.type, a.family_kind)}</span> {a.other.name} ({a.other.patient_number}). Confirm first name and DOB.
            </div>
          ))}
          <div className="big-name">{p.name}</div>
          <div>
            <span className="mono">{p.patient_number}</span> · {cap(p.sex)} · {p.age != null ? `${p.age} y` : p.estimated_age_range ? `~${p.estimated_age_range}` : ''} · {cap(p.patient_type)}
          </div>
          {p.ward && (
            <div style={{ fontWeight: 700 }}>
              {p.ward} {p.bed}
            </div>
          )}
          {p.is_temporary_identity && <div className="small">Description: {p.identity_notes || '-'}</div>}
          <div className="small" style={{ marginTop: '0.5rem' }}>
            <strong>Last seen by:</strong>{' '}
            {p.last_seen_by ? `${p.last_seen_by.name} (${p.last_seen_by.role}), ${p.last_seen_by.station}, ${ago(p.last_seen_by.at)}` : 'nobody yet'}
          </div>
          {p.clinical_visible && (
            <div className="small" style={{ marginTop: '0.5rem' }}>
              {p.current_medication && (
                <div>
                  <strong>Current medication:</strong> {p.current_medication}
                </div>
              )}
              {p.latest_vitals && (
                <div>
                  <strong>Latest vitals:</strong> {p.latest_vitals.temperature != null && `T ${p.latest_vitals.temperature}°C `}
                  {p.latest_vitals.bp_systolic != null && `BP ${p.latest_vitals.bp_systolic}/${p.latest_vitals.bp_diastolic} `}
                  {p.latest_vitals.pulse != null && `P ${p.latest_vitals.pulse}`} ({ago(p.latest_vitals.at)})
                </div>
              )}
              {p.lab_tests && p.lab_tests.length > 0 && (
                <div>
                  <strong>Lab:</strong>{' '}
                  {p.lab_tests.map((l) => (
                    <span key={l.id} style={{ marginRight: 8 }}>
                      {l.test_name}: {cap(l.status)} {l.stale && <span className="badge red">STALE</span>}
                      {l.flagged && <span className="badge red">abnormal</span>}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <hr />
          {session ? (
            <div>
              <div className="notice">
                <strong>✓ Identity confirmed</strong> ({session.readback_mode.replace('_', ' ')}). You can add records for this patient until {fmtDate(session.expires_at)} (10 minutes).
              </div>
              <div className="btn-row">
                <a className="btn" href={`#/patients/${p.patient_id}`}>
                  Open patient / add records
                </a>
                <button className="secondary" onClick={reset}>
                  Next scan
                </button>
              </div>
            </div>
          ) : (
            <div>
              <h3 style={{ marginTop: 0 }}>Read-back</h3>
              <p className="small">{scan.instructions}</p>
              {[
                ['patient', 'Patient answered'],
                ['guardian', 'Guardian answered'],
                ['band_only', 'Band only (unconscious / cannot answer)'],
              ].map(([m, label]) => (
                <label key={m} className="check">
                  <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} disabled={p.is_temporary_identity && m !== 'band_only'} /> {label}
                </label>
              ))}
              {mode !== 'band_only' ? (
                <div className="card soft" style={{ marginTop: '0.5rem' }}>
                  <label className="check">
                    <input type="checkbox" checked={nameOk} onChange={(e) => setNameOk(e.target.checked)} /> {mode === 'guardian' ? 'Guardian' : 'Patient'} said the full name and it matches
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={dobOk} onChange={(e) => setDobOk(e.target.checked)} /> Date of birth matches {p.date_of_birth ? `(${fmtDate(p.date_of_birth, false)})` : ''}
                    {dobOptional && <span className="muted small">&nbsp;(estimated DOB: optional)</span>}
                  </label>
                </div>
              ) : (
                <Field label="Reason for band-only (required)">
                  <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Unconscious" />
                </Field>
              )}
              <div className="btn-row">
                <button className="big" onClick={confirm} disabled={mode === 'band_only' && reason.trim().length < 3}>
                  Confirm
                </button>
                <button className="danger big" onClick={wrong}>
                  Not the right patient
                </button>
              </div>
              {mode !== 'band_only' && (!nameOk || (!dobOk && !dobOptional)) && <p className="small muted">Pressing Confirm with an unticked box records a failed read-back.</p>}
            </div>
          )}
        </div>
      )}
      {scan && (
        <p className="small" style={{ textAlign: 'center' }}>
          <button className="link" onClick={() => setShowRaw(!showRaw)}>
            {showRaw ? 'Hide' : 'Show'} raw JSON (what the mobile app receives)
          </button>
        </p>
      )}
      {showRaw && scan && <pre className="card small" style={{ overflow: 'auto', maxHeight: 400 }}>{JSON.stringify(scan, null, 2)}</pre>}
    </div>
  );
}
