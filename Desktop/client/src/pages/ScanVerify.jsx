import React, { useState } from 'react';
import { ScanLine, CircleCheck } from 'lucide-react';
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

  const READBACK_MODES = [
    ['patient', 'Patient answered'],
    ['guardian', 'Guardian answered'],
    ['band_only', 'Band only (cannot answer)'],
  ];

  return (
    <div className="scan-page">
      <PageHeader
        title="Scan / Verify"
        description="Scan a receipt or band with a barcode scanner, paste a token, or type the printed fallback code. Then confirm the patient with a read-back."
      />
      <form onSubmit={doScan} className="card scan-bar">
        <div className="search-field">
          <ScanLine size={20} aria-hidden="true" />
          <input className="mono" aria-label="Scan token or fallback code" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Scan, paste a token, or type a code like K7QM-3XHP" autoFocus />
        </div>
        <button type="submit" className="big" disabled={!token.trim()}>
          Scan
        </button>
        <p className="hint scan-hint">
          Logged as <strong>{user.full_name}</strong> at <strong>{user.station}</strong>.
        </p>
      </form>

      {result === 'wrong' && (
        <div className="notice">
          <strong>Near-miss recorded.</strong> The scan was discarded. Find the right patient and scan their own receipt or band.
        </div>
      )}
      <ErrorBox error={err} />

      {p && (
        <div className="card scan-result">
          {p.reconciled_to && (
            <div className="notice">
              <strong>Now identified as {p.reconciled_to.name}</strong> ({p.reconciled_to.patient_number}). Use their record. Allergies: {p.reconciled_to.allergy_status === 'known' ? p.reconciled_to.allergies : cap(p.reconciled_to.allergy_status)}
            </div>
          )}

          <div className="scan-identity">
            <div>
              <div className="big-name">{p.name}</div>
              <div className="meta-list">
                <span className="mono">{p.patient_number}</span>
                <span>{cap(p.sex)}</span>
                {(p.age != null || p.estimated_age_range) && <span>{p.age != null ? `${p.age} y` : `~${p.estimated_age_range}`}</span>}
                <span>{cap(p.patient_type)}</span>
                {p.ward && (
                  <strong>
                    {p.ward} {p.bed}
                  </strong>
                )}
              </div>
            </div>
            {session && (
              <span className="badge accent badge-lg">
                <CircleCheck size={16} aria-hidden="true" /> Confirmed
              </span>
            )}
          </div>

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

          <dl className="kv scan-facts">
            <dt>Last seen by</dt>
            <dd>{p.last_seen_by ? `${p.last_seen_by.name} (${p.last_seen_by.role}), ${p.last_seen_by.station}, ${ago(p.last_seen_by.at)}` : 'Nobody yet'}</dd>
            {p.is_temporary_identity && (
              <>
                <dt>Description</dt>
                <dd>{p.identity_notes || '–'}</dd>
              </>
            )}
            {p.clinical_visible && p.current_medication && (
              <>
                <dt>Current medication</dt>
                <dd>{p.current_medication}</dd>
              </>
            )}
            {p.clinical_visible && p.latest_vitals && (
              <>
                <dt>Latest vitals</dt>
                <dd>
                  {p.latest_vitals.temperature != null && `T ${p.latest_vitals.temperature}°C `}
                  {p.latest_vitals.bp_systolic != null && `BP ${p.latest_vitals.bp_systolic}/${p.latest_vitals.bp_diastolic} `}
                  {p.latest_vitals.pulse != null && `P ${p.latest_vitals.pulse}`} <span className="muted">({ago(p.latest_vitals.at)})</span>
                </dd>
              </>
            )}
            {p.clinical_visible && p.lab_tests && p.lab_tests.length > 0 && (
              <>
                <dt>Lab</dt>
                <dd>
                  {p.lab_tests.map((l) => (
                    <span key={l.id} style={{ marginRight: 10 }}>
                      {l.test_name}: {cap(l.status)} {l.stale && <span className="badge red">STALE</span>} {l.flagged && <span className="badge red">abnormal</span>}
                    </span>
                  ))}
                </dd>
              </>
            )}
          </dl>

          <div className="scan-step">
            {session ? (
              <>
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
              </>
            ) : (
              <>
                <h2>Read-back</h2>
                <p className="muted small">{scan.instructions}</p>
                <div className="radio-pills" role="radiogroup" aria-label="Who answered">
                  {READBACK_MODES.map(([m, label]) => (
                    <label key={m} className={`radio-pill${mode === m ? ' selected' : ''}${p.is_temporary_identity && m !== 'band_only' ? ' disabled' : ''}`}>
                      <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} disabled={p.is_temporary_identity && m !== 'band_only'} /> {label}
                    </label>
                  ))}
                </div>
                {mode !== 'band_only' ? (
                  <div className="checklist">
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
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
