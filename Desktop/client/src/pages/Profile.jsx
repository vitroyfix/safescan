import React, { useState } from 'react';
import { get, post, put } from '../api.js';
import { useLoad, ErrorBox, AllergyBanner, fmtDate, fmtDob, fmtAge, ago, cap, Modal, Field, ReasonModal, PersonCard, WhyFlagged, alertLabel, Loading } from '../components.jsx';
import { go } from '../App.jsx';

const CLINICAL = ['nurse', 'doctor', 'lab'];
const RECORD_ROLES = { vitals: ['nurse', 'doctor'], lab_test: ['nurse', 'doctor', 'lab'], note: ['nurse', 'doctor', 'lab'], medication: ['nurse', 'doctor'] };

const initialsOf = (name) =>
  (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

export function describeRecord(r) {
  const d = r.data || {};
  if (r.type === 'vitals') {
    const parts = [];
    if (d.temperature != null) parts.push(`Temp ${d.temperature}°C`);
    if (d.bp_systolic != null) parts.push(`BP ${d.bp_systolic}/${d.bp_diastolic ?? '?'}`);
    if (d.pulse != null) parts.push(`Pulse ${d.pulse}`);
    if (d.resp_rate != null) parts.push(`Resp ${d.resp_rate}`);
    if (d.spo2 != null) parts.push(`SpO2 ${d.spo2}%`);
    if (d.weight != null) parts.push(`Weight ${d.weight} kg`);
    return `Vitals: ${parts.join(' · ')}`;
  }
  if (r.type === 'lab_test') return `Lab test: ${d.test_name || ''} - ${cap(d.status)}${d.result ? `. Result: ${d.result}` : ''}${d.flagged ? ' (ABNORMAL)' : ''}`;
  if (r.type === 'note') return `Note: ${d.text}`;
  if (r.type === 'medication') return `Medication: ${[d.drug, d.dose, d.route, d.frequency].filter(Boolean).join(' ')}${d.given === false ? ' (not given)' : ''}`;
  if (r.type === 'movement') {
    if (d.action === 'admit') return `Admitted to ${d.ward} ${d.bed || ''}${d.admitting_doctor ? ` under ${d.admitting_doctor}` : ''}`;
    if (d.action === 'transfer') return `Transferred from ${d.from_ward} ${d.from_bed || ''} to ${d.ward} ${d.bed || ''}${d.reason ? ` (${d.reason})` : ''}`;
    if (d.action === 'discharge') return `Discharged from ${d.ward} ${d.bed || ''}${d.notes ? `. ${d.notes}` : ''}`;
  }
  return `${cap(r.type)}`;
}

export default function Profile({ id, user }) {
  const { data, error, reload } = useLoad(() => get(`/patients/${id}`), [id]);
  const [modal, setModal] = useState(null);
  const [msg, setMsg] = useState(null);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading label="Loading patient..." />;
  const p = data.patient;
  const role = user.role;
  const clinical = CLINICAL.includes(role);
  const adm = data.admission;
  const done = (text) => {
    setModal(null);
    if (text) setMsg(text);
    reload();
  };
  const can = (type) => RECORD_ROLES[type].includes(role);
  const sessionLeft = data.my_scan_session ? Math.max(0, Math.round((Date.parse(data.my_scan_session.expires_at) - Date.now()) / 60000)) : 0;

  const alerts = [...data.alerts.possible_duplicates, ...data.alerts.name_alerts];

  // Journey: records + visits + read-backs, in order.
  const items = [
    ...data.timeline.map((r) => ({ kind: 'record', at: r.created_at, r })),
    ...data.events.map((e) => ({ kind: e.kind, at: e.at, e })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));

  return (
    <div>
      {msg && <div className="notice">{msg}</div>}
      <div className="patient-header">
        <span className="patient-avatar" aria-hidden="true">
          {initialsOf(p.name)}
        </span>
        <div className="patient-head-main">
          <h1>
            {p.name} {p.is_temporary_identity && <span className="badge">temporary identity</span>} {p.anonymised_at && <span className="badge">anonymised</span>}
            {p.status === 'discharged' && <span className="badge">discharged</span>}
          </h1>
          <dl className="patient-meta">
            <div>
              <dt>Patient no.</dt>
              <dd className="mono">{p.patient_number}</dd>
            </div>
            <div>
              <dt>Sex</dt>
              <dd>{cap(p.sex)}</dd>
            </div>
            <div>
              <dt>Age</dt>
              <dd>{fmtAge(p)}</dd>
            </div>
            <div>
              <dt>Date of birth</dt>
              <dd>{fmtDob(p)}</dd>
            </div>
            <div>
              <dt>Type</dt>
              <dd>{cap(p.patient_type)}</dd>
            </div>
            {adm && (
              <div>
                <dt>Ward / bed</dt>
                <dd>
                  {adm.ward} {adm.bed}
                </dd>
              </div>
            )}
          </dl>
        </div>
      </div>

      <AllergyBanner p={p} />
      {['nurse', 'doctor'].includes(role) && p.allergy_status === 'not_recorded' && (
        <div className="btn-row" style={{ marginTop: '-0.5rem' }}>
          <button className="secondary" onClick={() => setModal('allergy')}>
            Record allergies now
          </button>
        </div>
      )}

      {p.is_temporary_identity && (
        <div className="plain-box">
          <strong>Unidentified patient ({p.temporary_label}).</strong> Found: {p.found_location || '-'}. Brought by: {p.brought_by || '-'}. Arrived: {fmtDate(p.arrival_time)}.
          <div>Description: {p.identity_notes || '-'}</div>
          <div className="small muted">Entries made while unidentified are flagged for review before they appear in a real patient's history.</div>
        </div>
      )}
      {p.consent_to_store === false && !p.anonymised_at && (
        <div className="notice">
          <strong>Temporary record:</strong> no consent to store. Personal details will be anonymised after {fmtDate(p.data_delete_after, false)}.
        </div>
      )}

      {alerts.map((a) => (
        <div className="alert" key={a.other.id}>
          <strong className="tag">⚠ {alertLabel(a.type)}:</strong> similar to <a href={`#/patients/${a.other.id}`}>{a.other.name}</a> ({a.other.patient_number}, DOB {fmtDob(a.other)}
          {a.other.ward ? `, ${a.other.ward} ${a.other.bed || ''}` : ''}).
          <WhyFlagged item={a} />
        </div>
      ))}
      {data.alerts.family_alerts.map((a) => (
        <div className="plain-box small" key={`f${a.other.id}`}>
          <span className="badge">{alertLabel(a.type, a.family_kind)}</span> with <a href={`#/patients/${a.other.id}`}>{a.other.name}</a> ({a.other.patient_number}). {a.why_flagged}
        </div>
      ))}

      <div className="pair">
        <div className="card">
          <h3 className="card-title">Last seen by</h3>
          {data.last_seen_by ? (
            <div>
              <strong>{data.last_seen_by.name}</strong> ({data.last_seen_by.role}) at {data.last_seen_by.station}
              <div className="muted">
                {fmtDate(data.last_seen_by.at)} ({ago(data.last_seen_by.at)}): {data.last_seen_by.action}
              </div>
            </div>
          ) : (
            <span className="muted">Not seen yet</span>
          )}
        </div>
        <div className={`card${data.my_scan_session ? '' : ' soft'}`}>
          <h3 className="card-title">Your scan check</h3>
          {data.my_scan_session ? (
            <div>
              <span className="badge accent">✓ Identity confirmed</span> by you ({data.my_scan_session.readback_mode.replace('_', ' ')}). {sessionLeft} min left to add records.
            </div>
          ) : (
            <div>
              Not scanned by you in the last 10 minutes. Adding records needs a scan + read-back, or an override reason. <a href="#/scan">Open Scan / Verify</a>
            </div>
          )}
        </div>
      </div>

      <div className="action-bar">
        {(can('vitals') || can('lab_test') || can('note') || can('medication')) && (
          <div className="action-group" role="group" aria-label="Add records">
            {can('vitals') && <button onClick={() => setModal('vitals')}>Add vitals</button>}
            {can('lab_test') && <button onClick={() => setModal('lab_test')}>Add lab test / result</button>}
            {can('note') && <button onClick={() => setModal('note')}>Add note</button>}
            {can('medication') && <button onClick={() => setModal('medication')}>Add medication</button>}
          </div>
        )}
        <div className="action-group" role="group" aria-label="Patient actions">
          <a className="btn secondary" href={`#/patients/${p.id}/receipt`}>
            Reprint receipt
          </a>
          {role !== 'lab' && (
            <button className="secondary" onClick={() => setModal('reissue')}>
              Reissue token
            </button>
          )}
          {role !== 'lab' && !adm && (
            <button className="secondary" onClick={() => setModal('admit')}>
              Admit
            </button>
          )}
          {role !== 'lab' && adm && (
            <button className="secondary" onClick={() => setModal('transfer')}>
              Transfer
            </button>
          )}
          {role !== 'lab' && adm && (
            <a className="btn secondary" href={`#/patients/${p.id}/receipt`}>
              Issue NFC
            </a>
          )}
          {['nurse', 'doctor', 'admin'].includes(role) && adm && (
            <button className="secondary" onClick={() => setModal('discharge')}>
              Discharge
            </button>
          )}
          <button className="secondary" onClick={() => setModal('link')}>
            Propose link
          </button>
          {['reception', 'admin'].includes(role) && !p.anonymised_at && (
            <button className="secondary" onClick={() => setModal('edit')}>
              Edit details
            </button>
          )}
          {!data.current_token && role !== 'lab' && (
            <button
              className="secondary"
              onClick={async () => {
                await post(`/patients/${p.id}/visits`);
                go(`/patients/${p.id}/receipt?new=1`);
              }}
            >
              Start new visit
            </button>
          )}
        </div>
      </div>

      {adm && clinical && (
        <div className="card">
          <h3 className="card-title">Inpatient</h3>
          <dl className="kv">
            <dt>Ward / bed</dt>
            <dd>
              {adm.ward} {adm.bed}
            </dd>
            <dt>Admitting doctor</dt>
            <dd>{adm.admitting_doctor || '-'}</dd>
            <dt>Admitted</dt>
            <dd>{fmtDate(adm.admitted_at)}</dd>
            <dt>NFC tag</dt>
            <dd>{adm.nfc_issued ? 'Issued' : 'Not issued'}</dd>
            <dt>Current medication</dt>
            <dd>{adm.current_medication || '-'}</dd>
          </dl>
          {['nurse', 'doctor'].includes(role) && (
            <button className="link" onClick={() => setModal('meds')}>
              Update current medication
            </button>
          )}
        </div>
      )}

      {clinical && data.lab_tests.length > 0 && (
        <section className="card section-card">
          <h2 className="card-title">Lab tests</h2>
          <div className="table-wrap flush">
          <table>
            <thead>
              <tr>
                <th>Test</th>
                <th>Status</th>
                <th>Result</th>
                <th>Since</th>
                <th>Ordered</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.lab_tests.map((l) => (
                <tr key={l.id}>
                  <td>
                    <strong>{l.test_name}</strong>
                  </td>
                  <td>
                    {cap(l.status)} {l.stale && <span className="badge red">⚠ STALE (&gt;24 h)</span>}
                  </td>
                  <td>
                    {l.result || '-'} {l.flagged && <span className="badge red">abnormal</span>}
                  </td>
                  <td className="nowrap">{ago(l.status_since)}</td>
                  <td className="small">
                    {fmtDate(l.ordered_at)} by {l.ordered_by}
                  </td>
                  <td>
                    {can('lab_test') && (
                      <button className="secondary" onClick={() => setModal({ amendLab: l })}>
                        Update
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </section>
      )}

      {data.pending_review.length > 0 && (
        <div className="card">
          <h3 className="card-title">Entries from a temporary identity awaiting review ({data.pending_review.length})</h3>
          <p className="small muted">These were recorded while the patient was unidentified. Check each one belongs to this patient before it joins their history.</p>
          {data.pending_review.map((r) => (
            <div key={r.id} className="plain-box small">
              <div>
                {fmtDate(r.created_at)} - from <strong>{r.from_temporary}</strong> - {r.data ? describeRecord(r) : cap(r.type)}
              </div>
              {['nurse', 'doctor'].includes(role) && (
                <button
                  className="secondary"
                  style={{ marginTop: 6 }}
                  onClick={async () => {
                    await post(`/records/${r.id}/review`, { note: 'Reviewed on profile' });
                    done('Entry reviewed and added to the history.');
                  }}
                >
                  Reviewed: belongs to this patient
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <section className="card section-card">
        <h2 className="card-title">Journey</h2>
        {!clinical && <p className="small muted">Clinical notes and lab results are hidden for your role. Movements, visits and identity checks are shown.</p>}
        <ul className="timeline">
          {items.length === 0 && <li className="muted">Nothing yet.</li>}
          {items.map((it, i) =>
            it.kind === 'record' ? (
              <li key={`r${it.r.id}-${i}`} className={it.r.is_correction && it.r.data && it.r.data.correction_reason ? 'correction' : ''}>
                <div className="when">
                  {fmtDate(it.r.created_at)} · {it.r.created_by_name} ({it.r.role}) at {it.r.station}
                </div>
                <div>
                  {it.r.is_correction && (
                    <span className="badge">
                      {it.r.type === 'lab_test' && !(it.r.data && it.r.data.correction_reason) ? `status update of lab test #${it.r.amends_record_id}` : `correction of entry #${it.r.amends_record_id}`}
                    </span>
                  )}{' '}
                  {describeRecord(it.r)}
                  {it.r.data && it.r.data.correction_reason && <span className="muted"> - reason: {it.r.data.correction_reason}</span>}
                </div>
                <div className="small">
                  {it.r.recorded_without_scan && <span className="badge red">⚠ no scan - override: {it.r.override_reason}</span>}{' '}
                  {it.r.from_temporary && <span className="badge">from {it.r.from_temporary}</span>}{' '}
                  {it.r.review_required && !it.r.from_temporary && <span className="badge">{it.r.reviewed ? 'reviewed' : 'needs review'}</span>}{' '}
                  {clinical && RECORD_ROLES[it.r.type] && can(it.r.type) && !it.r.from_temporary && it.r.type !== 'lab_test' && (
                    <button className="link" onClick={() => setModal({ correct: it.r })}>
                      Correct
                    </button>
                  )}
                </div>
              </li>
            ) : (
              <li key={`e${i}`}>
                <div className="when">
                  {fmtDate(it.at)}
                  {it.e.by ? ` · ${it.e.by} (${it.e.role}) at ${it.e.station}` : ''}
                </div>
                <div className="muted">{it.e.text}</div>
              </li>
            )
          )}
        </ul>
      </section>

      <div className="pair">
        <section className="card section-card">
          <h2 className="card-title">Details</h2>
          <dl className="kv">
            <dt>Phone</dt>
            <dd>{p.phone || '-'}</dd>
            <dt>National ID</dt>
            <dd>{p.national_id_number || '-'}</dd>
            <dt>Birth certificate</dt>
            <dd>{p.birth_certificate_number || '-'}</dd>
            <dt>Guardian</dt>
            <dd>{p.guardian_name ? `${p.guardian_name} (${p.guardian_phone || '-'})` : '-'}</dd>
            <dt>Next of kin</dt>
            <dd>{p.next_of_kin_name ? `${p.next_of_kin_name} (${p.next_of_kin_phone || '-'})` : '-'}</dd>
            <dt>Registered</dt>
            <dd>{fmtDate(p.created_at)}</dd>
            {data.aliases.length > 0 && (
              <>
                <dt>Also known as</dt>
                <dd>{data.aliases.map((a) => `${a.alias_name} (${a.reason})`).join(', ')}</dd>
              </>
            )}
          </dl>
        </section>
        <section className="card section-card">
          <h2 className="card-title">Links to other records</h2>
          {data.links.length === 0 && <p className="muted">None. Records are never merged; links are separate and reversible.</p>}
          {data.links.map((l) => (
            <div key={l.id} className="plain-box small">
              <span className="badge">{cap(l.link_type)}</span> <span className="badge">{l.status}</span> with{' '}
              {l.other ? (
                <a href={`#/patients/${l.other.id}`}>
                  {l.other.name} ({l.other.patient_number})
                </a>
              ) : (
                '?'
              )}
              <div>
                Proposed by {l.proposed_by_name}
                {l.confirmed_by_name ? `, confirmed by ${l.confirmed_by_name}` : ''}
                {l.reversed_by_name ? `, reversed by ${l.reversed_by_name}: ${l.reverse_reason}` : ''}
              </div>
              <div className="muted">Reason: {l.reason}</div>
              {l.status !== 'reversed' && (
                <button className="link" onClick={() => setModal({ reverse: l })}>
                  Reverse link
                </button>
              )}
            </div>
          ))}
        </section>
      </div>

      <section className="card section-card">
        <h2 className="card-title">Where identifying details came from</h2>
        {data.identity_sources.length === 0 ? (
          <p className="muted">No sources recorded.</p>
        ) : (
          <div className="table-wrap flush">
          <table>
            <thead>
              <tr>
                <th>Detail</th>
                <th>Value</th>
                <th>Source</th>
                <th>Recorded by</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {data.identity_sources.map((s) => (
                <tr key={s.id}>
                  <td>{cap(s.field)}</td>
                  <td>{s.value}</td>
                  <td>{s.source}</td>
                  <td>{s.recorded_by_name || '-'}</td>
                  <td className="nowrap">{fmtDate(s.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>

      {['vitals', 'lab_test', 'note', 'medication'].includes(modal) && <RecordModal type={modal} patient={p} onClose={() => setModal(null)} onDone={done} />}
      {modal && modal.amendLab && <AmendLabModal lab={modal.amendLab} role={role} onClose={() => setModal(null)} onDone={done} />}
      {modal && modal.correct && <CorrectModal record={modal.correct} onClose={() => setModal(null)} onDone={done} />}
      {modal === 'admit' && <AdmitModal p={p} onClose={() => setModal(null)} onDone={() => go(`/patients/${p.id}/receipt?admitted=1`)} />}
      {modal === 'transfer' && <TransferModal p={p} adm={adm} onClose={() => setModal(null)} onDone={done} />}
      {modal === 'discharge' && (
        <ReasonModal title={`Discharge ${p.name}`} label="Discharge notes" confirmText="Discharge (NFC tag stops working)" onClose={() => setModal(null)} onSubmit={async (notes) => {
          await post(`/patients/${p.id}/discharge`, { notes });
          done('Patient discharged. The NFC tag/admission code no longer works.');
        }} />
      )}
      {modal === 'reissue' && (
        <ReasonModal title="Reissue token" label="Why? (the old code stops working immediately)" placeholder='e.g. "Receipt lost"' confirmText="Void old code and issue new" onClose={() => setModal(null)} onSubmit={async (reason) => {
          await post(`/patients/${p.id}/reissue-token`, { reason });
          go(`/patients/${p.id}/receipt`);
        }} />
      )}
      {modal && modal.reverse && (
        <ReasonModal title="Reverse link" label="Why is this link wrong?" danger confirmText="Reverse link" onClose={() => setModal(null)} onSubmit={async (reason) => {
          await post('/links/reverse', { link_id: modal.reverse.id, reason });
          done('Link reversed. Nothing was deleted.');
        }} />
      )}
      {modal === 'meds' && (
        <ReasonModal title="Current medication" label="Current medication (replaces the list shown on scans)" confirmText="Save" onClose={() => setModal(null)} onSubmit={async (current_medication) => {
          await put(`/patients/${p.id}/medication`, { current_medication });
          done('Current medication updated.');
        }} />
      )}
      {modal === 'link' && <ProposeLinkModal p={p} onClose={() => setModal(null)} onDone={done} />}
      {modal === 'edit' && <EditModal p={p} onClose={() => setModal(null)} onDone={done} />}
      {modal === 'allergy' && <AllergyModal p={p} onClose={() => setModal(null)} onDone={done} />}
    </div>
  );
}

// Add a record. If the scan gate blocks, offer an override with a reason.
function RecordModal({ type, patient, onClose, onDone }) {
  const [d, setD] = useState(type === 'lab_test' ? { status: 'ordered' } : {});
  const [override, setOverride] = useState('');
  const [blocked, setBlocked] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setD({ ...d, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const title = { vitals: 'Add vitals', lab_test: 'Add lab test', note: 'Add note', medication: 'Add medication' }[type];

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await post(`/patients/${patient.id}/records`, { type, data: d, override_reason: blocked ? override : undefined });
      onDone(`${title.replace('Add ', '')} saved${res.record.recorded_without_scan ? ' WITHOUT a scan (override logged)' : ''}.${res.warnings && res.warnings.length ? ' ' + res.warnings.join(' ') : ''}`);
    } catch (x) {
      if (x.code === 'SCAN_REQUIRED' || x.code === 'RECENT_SCAN_REQUIRED') setBlocked(x);
      else setErr(x);
      setBusy(false);
    }
  };

  return (
    <Modal title={`${title} - ${patient.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        {type === 'vitals' && (
          <div className="grid3">
            <Field label="Temperature (°C)"><input type="number" step="0.1" value={d.temperature || ''} onChange={set('temperature')} autoFocus /></Field>
            <Field label="BP systolic"><input type="number" value={d.bp_systolic || ''} onChange={set('bp_systolic')} /></Field>
            <Field label="BP diastolic"><input type="number" value={d.bp_diastolic || ''} onChange={set('bp_diastolic')} /></Field>
            <Field label="Pulse (/min)"><input type="number" value={d.pulse || ''} onChange={set('pulse')} /></Field>
            <Field label="Weight (kg)"><input type="number" step="0.1" value={d.weight || ''} onChange={set('weight')} /></Field>
            <Field label="SpO2 (%)"><input type="number" value={d.spo2 || ''} onChange={set('spo2')} /></Field>
          </div>
        )}
        {type === 'lab_test' && (
          <>
            <Field label="Test name"><input value={d.test_name || ''} onChange={set('test_name')} placeholder="e.g. Full blood count" autoFocus /></Field>
            <Field label="Status">
              <select value={d.status} onChange={set('status')}>
                <option value="ordered">Ordered</option>
                <option value="sample_taken">Sample taken (needs a scan in the last 5 min)</option>
                <option value="processing">Processing</option>
                <option value="resulted">Resulted</option>
              </select>
            </Field>
            {d.status === 'resulted' && (
              <>
                <Field label="Result"><textarea rows={2} value={d.result || ''} onChange={set('result')} /></Field>
                <label className="check"><input type="checkbox" checked={!!d.flagged} onChange={set('flagged')} /> Abnormal result</label>
              </>
            )}
          </>
        )}
        {type === 'note' && <Field label="Note"><textarea rows={4} value={d.text || ''} onChange={set('text')} autoFocus /></Field>}
        {type === 'medication' && (
          <>
            <AllergyBanner p={patient} compact />
            <div className="grid2">
              <Field label="Drug"><input value={d.drug || ''} onChange={set('drug')} autoFocus /></Field>
              <Field label="Dose"><input value={d.dose || ''} onChange={set('dose')} /></Field>
              <Field label="Route"><input value={d.route || ''} onChange={set('route')} placeholder="oral, IV, IM..." /></Field>
              <Field label="Frequency"><input value={d.frequency || ''} onChange={set('frequency')} /></Field>
            </div>
          </>
        )}
        {blocked && (
          <div className="alert">
            <strong className="tag">⚠ Scan required.</strong> {blocked.message}
            <Field label="Override reason (logged, counted as a near-miss, and flagged on the record)">
              <input value={override} onChange={(e) => setOverride(e.target.value)} placeholder='e.g. "Patient in resuscitation, band unreadable"' />
            </Field>
          </div>
        )}
        <ErrorBox error={err} />
        <div className="btn-row">
          <button type="submit" className={blocked ? 'danger solid' : ''} disabled={busy || (blocked && override.trim().length < 5)}>
            {blocked ? 'Save WITHOUT scan (override)' : 'Save'}
          </button>
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          {blocked && <a className="btn secondary" href="#/scan">Go and scan instead</a>}
        </div>
      </form>
    </Modal>
  );
}

function AmendLabModal({ lab, role, onClose, onDone }) {
  const [status, setStatus] = useState(lab.status === 'ordered' ? 'sample_taken' : lab.status === 'sample_taken' ? 'processing' : 'resulted');
  const [result, setResult] = useState(lab.result || '');
  const [flagged, setFlagged] = useState(lab.flagged);
  const [reason, setReason] = useState('');
  const [override, setOverride] = useState('');
  const [blocked, setBlocked] = useState(null);
  const [err, setErr] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    try {
      await post(`/records/${lab.latest_record_id}/amend`, { data: { status, result: result || undefined, flagged }, reason: reason || undefined, override_reason: blocked ? override : undefined });
      onDone(`Lab test updated to "${status.replace('_', ' ')}". The previous entries are kept.`);
    } catch (x) {
      if (x.code === 'SCAN_REQUIRED' || x.code === 'RECENT_SCAN_REQUIRED') setBlocked(x);
      else setErr(x);
    }
  };
  return (
    <Modal title={`Update lab test: ${lab.test_name}`} onClose={onClose}>
      <p className="muted small">Current status: {cap(lab.status)}. Updates are added as new entries; nothing is overwritten.</p>
      <form onSubmit={submit}>
        <Field label="New status">
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="ordered">Ordered</option>
            <option value="sample_taken">Sample taken (needs a scan in the last 5 min)</option>
            <option value="processing">Processing</option>
            {role !== 'nurse' && <option value="resulted">Resulted</option>}
          </select>
        </Field>
        {status === 'resulted' && (
          <>
            <Field label="Result"><textarea rows={2} value={result} onChange={(e) => setResult(e.target.value)} /></Field>
            <label className="check"><input type="checkbox" checked={flagged} onChange={(e) => setFlagged(e.target.checked)} /> Abnormal result</label>
          </>
        )}
        {status === lab.status && <Field label="Correction reason (required when the status stays the same)"><input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
        {blocked && (
          <div className="alert">
            <strong className="tag">⚠ Scan required.</strong> {blocked.message}
            <Field label="Override reason (logged and counted)"><input value={override} onChange={(e) => setOverride(e.target.value)} /></Field>
          </div>
        )}
        <ErrorBox error={err} />
        <div className="btn-row">
          <button type="submit" className={blocked ? 'danger solid' : ''} disabled={blocked && override.trim().length < 5}>{blocked ? 'Save WITHOUT scan (override)' : 'Save update'}</button>
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

function CorrectModal({ record, onClose, onDone }) {
  const [d, setD] = useState({ ...record.data });
  const [reason, setReason] = useState('');
  const [override, setOverride] = useState('');
  const [blocked, setBlocked] = useState(null);
  const [err, setErr] = useState(null);
  const keys = Object.keys(record.data).filter((k) => !['correction_reason', 'given'].includes(k));
  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    try {
      await post(`/records/${record.id}/amend`, { data: d, reason, override_reason: blocked ? override : undefined });
      onDone('Correction saved. The original entry is kept and shown as corrected.');
    } catch (x) {
      if (x.code === 'SCAN_REQUIRED') setBlocked(x);
      else setErr(x);
    }
  };
  return (
    <Modal title={`Correct entry #${record.id}`} onClose={onClose}>
      <p className="small muted">{describeRecord(record)}</p>
      <form onSubmit={submit}>
        <div className="grid2">
          {keys.map((k) => (
            <Field key={k} label={cap(k)}>
              <input value={d[k] ?? ''} onChange={(e) => setD({ ...d, [k]: e.target.value })} />
            </Field>
          ))}
        </div>
        <Field label="Reason for correction *"><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder='e.g. "Typo: 39.9 should be 36.9"' /></Field>
        {blocked && (
          <div className="alert">
            <strong className="tag">⚠ Scan required.</strong> {blocked.message}
            <Field label="Override reason"><input value={override} onChange={(e) => setOverride(e.target.value)} /></Field>
          </div>
        )}
        <ErrorBox error={err} />
        <div className="btn-row">
          <button type="submit" disabled={reason.trim().length < 3}>Save correction</button>
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

function AdmitModal({ p, onClose, onDone }) {
  const [f, setF] = useState({ ward: 'Ward A', bed: '', admitting_doctor: '', current_medication: '' });
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    try {
      await post(`/patients/${p.id}/admit`, f);
      onDone();
    } catch (x) {
      setErr(x);
    }
  };
  return (
    <Modal title={`Admit ${p.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="grid2">
          <Field label="Ward">
            <select value={f.ward} onChange={set('ward')}>
              {['Ward A', 'Ward B', 'Maternity', 'Paediatric', 'ICU'].map((w) => <option key={w}>{w}</option>)}
            </select>
          </Field>
          <Field label="Bed"><input value={f.bed} onChange={set('bed')} placeholder="e.g. Bed 3" /></Field>
        </div>
        <Field label="Admitting doctor"><input value={f.admitting_doctor} onChange={set('admitting_doctor')} /></Field>
        <Field label="Current medication"><textarea rows={2} value={f.current_medication} onChange={set('current_medication')} /></Field>
        <p className="small muted">A new admission code is issued for the NFC tag. The outpatient receipt code is replaced.</p>
        <ErrorBox error={err} />
        <div className="btn-row">
          <button type="submit">Admit and show NFC payload</button>
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

function TransferModal({ p, adm, onClose, onDone }) {
  const [f, setF] = useState({ ward: adm.ward, bed: '', reason: '' });
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    try {
      await post(`/patients/${p.id}/transfer`, f);
      onDone(`Transferred to ${f.ward} ${f.bed}.`);
    } catch (x) {
      setErr(x);
    }
  };
  return (
    <Modal title={`Transfer ${p.name}`} onClose={onClose}>
      <p>Now in: <strong>{adm.ward} {adm.bed}</strong></p>
      <form onSubmit={submit}>
        <div className="grid2">
          <Field label="New ward">
            <select value={f.ward} onChange={set('ward')}>
              {['Ward A', 'Ward B', 'Maternity', 'Paediatric', 'ICU'].map((w) => <option key={w}>{w}</option>)}
            </select>
          </Field>
          <Field label="New bed"><input value={f.bed} onChange={set('bed')} /></Field>
        </div>
        <Field label="Reason"><input value={f.reason} onChange={set('reason')} /></Field>
        <ErrorBox error={err} />
        <div className="btn-row">
          <button type="submit">Transfer</button>
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

function ProposeLinkModal({ p, onClose, onDone }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [other, setOther] = useState(null);
  const [type, setType] = useState(p.is_temporary_identity ? 'reconciled_temporary' : 'same_person');
  const [reason, setReason] = useState('');
  const [source, setSource] = useState('');
  const [err, setErr] = useState(null);
  const search = async (e) => {
    e.preventDefault();
    const r = await get(`/patients?q=${encodeURIComponent(q)}`);
    setResults(r.results.filter((x) => x.id !== p.id));
  };
  const submit = async () => {
    setErr(null);
    try {
      await post('/links/propose', { patient_a: p.id, patient_b: other.id, link_type: type, reason, source });
      onDone('Link proposed. A DIFFERENT staff member must confirm it in the Reconciliation queue.');
    } catch (x) {
      setErr(x);
    }
  };
  return (
    <Modal title={`Propose link for ${p.name}`} onClose={onClose} wide>
      <p className="small muted">Links never merge records. A second staff member must confirm, and links can be reversed.</p>
      <form onSubmit={search} className="btn-row">
        <input style={{ flex: 1 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find the other record: name, number, phone, ID" autoFocus />
        <button type="submit">Find</button>
      </form>
      {!other &&
        results.map((r) => (
          <div key={r.id} className="plain-box" style={{ cursor: 'pointer' }} onClick={() => setOther(r)}>
            <strong>{r.name}</strong> · <span className="mono">{r.patient_number}</span> · DOB {fmtDob(r)} · phone {r.phone_last4 ? `••• ${r.phone_last4}` : '-'}
          </div>
        ))}
      {other && (
        <>
          <div className="pair">
            <PersonCard p={{ ...p, phone_last4: p.phone ? p.phone.slice(-4) : null }} title="This record" />
            <PersonCard p={other} title="Other record">
              <button className="link" onClick={() => setOther(null)}>Choose a different record</button>
            </PersonCard>
          </div>
          <Field label="Link type">
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="reconciled_temporary">Unidentified patient is this person (reconcile)</option>
              <option value="same_person">Same person (duplicate records)</option>
              <option value="twins">Twins</option>
              <option value="siblings">Siblings</option>
              <option value="shared_guardian">Shared guardian</option>
            </select>
          </Field>
          <Field label="Reason (who identified them and how) *"><textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Field label="Source of the identification" hint="Who said it, e.g. 'Wife, Ann Mueni, in person'"><input value={source} onChange={(e) => setSource(e.target.value)} /></Field>
          <ErrorBox error={err} />
          <div className="btn-row">
            <button onClick={submit} disabled={reason.trim().length < 3}>Propose link</button>
            <button className="secondary" onClick={onClose}>Cancel</button>
          </div>
        </>
      )}
    </Modal>
  );
}

function EditModal({ p, onClose, onDone }) {
  const fields = ['first_name', 'middle_name', 'last_name', 'date_of_birth', 'phone', 'national_id_number', 'birth_certificate_number', 'guardian_name', 'guardian_phone', 'next_of_kin_name', 'next_of_kin_phone'];
  const [f, setF] = useState(Object.fromEntries(fields.map((k) => [k, p[k] || ''])));
  const [source, setSource] = useState('');
  const [err, setErr] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    try {
      const r = await put(`/patients/${p.id}`, { ...f, source });
      onDone(`Saved. ${Object.keys(r.changes).length} field(s) changed; old values are kept in the audit log.`);
    } catch (x) {
      setErr(x);
    }
  };
  return (
    <Modal title="Edit details" onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="grid3">
          {fields.map((k) => (
            <Field key={k} label={cap(k)} error={err && err.body.fields && err.body.fields[k]}>
              <input type={k === 'date_of_birth' ? 'date' : 'text'} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
            </Field>
          ))}
        </div>
        <Field label="Source of the change" hint="e.g. 'Patient showed national ID card'"><input value={source} onChange={(e) => setSource(e.target.value)} /></Field>
        <ErrorBox error={err} />
        <div className="btn-row">
          <button type="submit">Save changes</button>
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

function AllergyModal({ p, onClose, onDone }) {
  const [status, setStatus] = useState('none_known');
  const [allergies, setAllergies] = useState('');
  const [err, setErr] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    try {
      await put(`/patients/${p.id}`, { allergy_status: status, allergies: status === 'known' ? allergies : '' });
      onDone('Allergies recorded.');
    } catch (x) {
      setErr(x);
    }
  };
  return (
    <Modal title="Record allergies" onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Allergy status">
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="none_known">No known allergies</option>
            <option value="known">Has allergies</option>
          </select>
        </Field>
        {status === 'known' && <Field label="Allergies"><input value={allergies} onChange={(e) => setAllergies(e.target.value)} autoFocus /></Field>}
        <ErrorBox error={err} />
        <div className="btn-row">
          <button type="submit">Save</button>
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}
