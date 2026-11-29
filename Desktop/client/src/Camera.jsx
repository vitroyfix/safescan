import React, { useEffect, useState } from 'react';
import { Camera as CameraIcon, ScanFace } from 'lucide-react';
import { get, post, api } from './api.js';

// OPTIONAL camera verification (DEMO). Everything here renders nothing unless the
// server reports the face module enabled. Results are advisory hints only.

let cached = null;
export function useFaceStatus() {
  const [s, setS] = useState(cached);
  useEffect(() => {
    let live = true;
    const load = () => get('/face/status').then((r) => { cached = r; if (live) setS(r); }).catch(() => {});
    load();
    const t = setInterval(load, 15000);
    return () => { live = false; clearInterval(t); };
  }, []);
  return s;
}

/** Sidebar footer line: "Camera: replay · synthetic faces (DEMO)". */
export function CameraFooter() {
  const s = useFaceStatus();
  if (!s || !s.enabled) return null;
  const label = s.provider === 'unavailable' ? 'camera service not running' : `${s.provider}${s.device ? ' · ' + s.device : ''}${s.depth_available ? ' · depth' : ''}`;
  return (
    <div className="small muted sidebar-text" style={{ padding: '6px 10px' }} title={(s.fallback_notes || []).join('\n')}>
      <CameraIcon size={14} aria-hidden="true" style={{ verticalAlign: '-2px' }} /> Camera: {label}
    </div>
  );
}

/** Replay demo only: choose which fictional person is "in front of the camera". */
function ReplayPicker({ s }) {
  const [person, setPerson] = useState(s.replay_person);
  if (s.provider !== 'replay' || !s.replay_people) return null;
  return (
    <label className="small muted" style={{ display: 'block', margin: '6px 0' }}>
      Replay camera (DEMO), person in view:{' '}
      <select value={person} onChange={(e) => { setPerson(e.target.value); post('/face/replay-person', { person: e.target.value }); }}>
        {s.replay_people.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
    </label>
  );
}

const RESULT = {
  match: ['MATCH', 'notice'],
  no_match: ['NO MATCH', 'alert'],
  unsure: ['UNSURE', 'plain-box'],
  liveness_failed: ['LIVENESS FAILED', 'plain-box'],
  quality_rejected: ['PICTURE NOT CLEAR', 'plain-box'],
  camera_unavailable: ['CAMERA UNAVAILABLE', 'plain-box'],
  not_enrolled: ['NOT ENROLLED', 'plain-box'],
};

/** Scan / Verify: "Verify with camera" after the scan. Never shows or saves video. */
export function VerifyCamera({ token, patientId, faceStatus }) {
  const s = useFaceStatus();
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState(null);
  if (!s || !s.enabled || faceStatus === 'disabled') return null;
  const run = async () => {
    setBusy(true); setR(null);
    try {
      setR(await post(`/patients/${patientId}/face/verify`, { token }));
    } catch (e) {
      setR({ result: 'camera_unavailable', message: e.message });
    } finally {
      setBusy(false);
    }
  };
  const [label, cls] = r ? RESULT[r.result] || [r.result, 'plain-box'] : [];
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 className="card-title"><ScanFace size={18} aria-hidden="true" /> Camera check (optional, advisory)</h3>
      {faceStatus === 'not_enrolled' ? (
        <p className="muted small">This patient is not enrolled for camera verification. Use the read-back.</p>
      ) : (
        <>
          <ReplayPicker s={s} />
          <div className="btn-row">
            <button className="secondary" onClick={run} disabled={busy}>{busy ? 'Looking for a face…' : 'Verify with camera'}</button>
          </div>
          {r && (
            <div className={cls} role={r.result === 'no_match' ? 'alert' : undefined} style={{ marginTop: 8 }}>
              <strong>{label}</strong>{r.score != null ? ` (score ${r.score.toFixed(2)})` : ''}{r.liveness ? ` · liveness: ${r.liveness.replace('_', ' ')}` : ''}
              <div>{r.message}</div>
            </div>
          )}
          <p className="muted small">The camera is only a hint. It never confirms identity: the read-back is still required.</p>
        </>
      )}
    </div>
  );
}

/** Patient profile: enrolment with consent, and withdrawal. */
export function CameraPanel({ patient, role }) {
  const s = useFaceStatus();
  const [st, setSt] = useState(null);
  const [consent, setConsent] = useState(false);
  const [by, setBy] = useState(patient.is_minor ? 'guardian' : 'patient');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () => get(`/patients/${patient.id}/face`).then(setSt).catch(() => {});
  useEffect(() => { if (s && s.enabled) load(); }, [s && s.enabled, patient.id]);
  if (!s || !s.enabled || !st) return null;
  const canEnrol = ['reception', 'nurse'].includes(role);
  const canWithdraw = ['reception', 'nurse', 'doctor', 'admin'].includes(role);
  const act = async (fn) => {
    setBusy(true); setMsg(null);
    try { await fn(); await load(); } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  return (
    <section className="card section-card">
      <h2 className="card-title"><ScanFace size={18} aria-hidden="true" /> Camera verification (optional, DEMO)</h2>
      {st.face_status === 'enrolled' ? (
        <>
          <p>Enrolled {new Date(st.enrolled_at).toLocaleString()} (consent given by the {st.consent_given_by}).</p>
          {canWithdraw && (
            <button className="danger" disabled={busy} onClick={() => act(() => api(`/patients/${patient.id}/face`, { method: 'DELETE' }))}>
              Withdraw consent and delete
            </button>
          )}
        </>
      ) : (
        <>
          <p className="small">
            With consent, the camera stores a <strong>numeric template</strong> of this patient's face, <strong>not a photo</strong>. Later scans can then get an extra hint that the face matches the patient the code belongs to.
            It is optional, it never replaces the read-back, and the patient or guardian can withdraw at any time, which deletes the template. Not for children under {st.min_enrol_age}.
            You must have scanned this patient and done the read-back first.
          </p>
          {canEnrol ? (
            <>
              <ReplayPicker s={s} />
              <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> Consent given by the{' '}
                <select value={by} onChange={(e) => setBy(e.target.value)}><option value="patient">patient</option><option value="guardian">guardian</option></select>
              </label>
              <div className="btn-row">
                <button disabled={!consent || busy} onClick={() => act(() => post(`/patients/${patient.id}/face/enrol`, { consent: true, consent_given_by: by }))}>
                  {busy ? 'Looking for a face…' : 'Enrol (with consent)'}
                </button>
              </div>
            </>
          ) : <p className="muted small">Only reception or nurses can enrol.</p>}
        </>
      )}
      {msg && <div className="alert" style={{ marginTop: 8 }}>{msg}</div>}
    </section>
  );
}
