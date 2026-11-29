'use strict';
// "Where is this patient in their care, and what has happened so far?"
// Built from the append-only record, so the phone and the desktop always agree.
// Clinical parts (medication, diagnoses, notes, labs) are only included for clinical roles.
const { isClinical } = require('../auth');
const { ageFromDob, startOfToday } = require('../util');
const svc = require('./patients');
const recs = require('./records');

const ROLE_LABEL = { doctor: 'Doctor', nurse: 'Nurse', lab: 'Lab', pharmacist: 'Pharmacist', reception: 'Reception', admin: 'Admin' };
const ROLE_ORDER = { doctor: 0, nurse: 1, pharmacist: 2, lab: 3, reception: 4, admin: 5 };

// Latest version of each record (amendments replace the original in the summary).
function currentRecords(records) {
  const byRoot = new Map();
  for (const r of records) byRoot.set(r.amends_record_id || r.id, r);
  return [...byRoot.values()].sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id - b.id));
}

// When did the current episode of care start? Inpatients: the admission. Outpatients: the
// start of the day of their latest visit (an outpatient episode is "today's care").
function episodeStart(db, p, adm) {
  if (adm) return adm.admitted_at;
  const v = db.get('SELECT created_at FROM visits WHERE patient_id = ? AND voided_at IS NULL ORDER BY created_at DESC LIMIT 1', p.id);
  const d = new Date(v ? v.created_at : p.created_at);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function medKey(m) {
  return String(m.data.drug || '').trim().toLowerCase();
}

/**
 * Stage of care for the current episode.
 * Outpatients: Registered -> Triage -> Doctor -> Lab -> Pharmacy -> Done.
 * Inpatients: Admitted (ward/bed). Discharged patients without a new visit: Discharged.
 */
function stageOf({ p, adm, episode, sessions, labs, meds }) {
  const roleSeen = (role) => episode.some((r) => r.role === role) || sessions.some((s) => s.role === role);
  const triaged = episode.some((r) => r.type === 'vitals');
  const doctorSeen = roleSeen('doctor');
  const pendingLabs = labs.filter((l) => l.status !== 'resulted');
  const prescribed = meds.filter((m) => m.data.action === 'prescribed');
  const dispensedKeys = new Set(meds.filter((m) => m.data.action !== 'prescribed').map(medKey));
  const waitingPharmacy = prescribed.filter((m) => !dispensedKeys.has(medKey(m)));

  if (adm) {
    const where = [adm.ward, adm.bed].filter(Boolean).join(', ');
    const extra = [pendingLabs.length ? `${pendingLabs.length} lab test${pendingLabs.length === 1 ? '' : 's'} pending` : null, waitingPharmacy.length ? `${waitingPharmacy.length} prescription${waitingPharmacy.length === 1 ? '' : 's'} not yet dispensed` : null].filter(Boolean);
    return {
      key: 'admitted',
      label: `Admitted${where ? ` · ${where}` : ''}`,
      detail: extra.length ? extra.join('; ') : 'On the ward under inpatient care',
      steps: [
        { key: 'registered', label: 'Registered', state: 'done' },
        { key: 'admitted', label: 'Admitted', state: 'current' },
        { key: 'discharged', label: 'Discharged', state: 'todo' },
      ],
    };
  }
  if (p.status === 'discharged' && !episode.length && !sessions.length) {
    return {
      key: 'discharged',
      label: 'Discharged',
      detail: 'No active visit. Send the patient to reception to start a new visit.',
      steps: [
        { key: 'registered', label: 'Registered', state: 'done' },
        { key: 'admitted', label: 'Admitted', state: 'done' },
        { key: 'discharged', label: 'Discharged', state: 'current' },
      ],
    };
  }

  let key;
  let label;
  let detail;
  if (!triaged && !doctorSeen) {
    [key, label, detail] = ['triage', 'Waiting for triage', 'Registered. Vitals not taken yet.'];
  } else if (!doctorSeen) {
    [key, label, detail] = ['doctor', 'Waiting to see the doctor', 'Triage done.'];
  } else if (pendingLabs.length) {
    [key, label, detail] = ['lab', 'Waiting for lab results', pendingLabs.map((l) => `${l.test_name} (${l.status.replace('_', ' ')})`).join(', ')];
  } else if (waitingPharmacy.length) {
    [key, label, detail] = ['pharmacy', 'Waiting at the pharmacy', waitingPharmacy.map((m) => m.data.drug).join(', ')];
  } else {
    [key, label, detail] = ['done', 'Seen: care for this visit complete', 'Doctor seen; no pending tests or prescriptions.'];
  }

  const order = ['registered', 'triage', 'doctor', 'lab', 'pharmacy', 'done'];
  const hadLabs = labs.length > 0;
  const hadMeds = prescribed.length > 0 || meds.length > 0;
  const currentIdx = order.indexOf(key);
  const steps = order.map((k, i) => {
    let state = i < currentIdx ? 'done' : i === currentIdx ? 'current' : 'todo';
    // A step that was never needed is "skipped", not "done".
    if (state === 'done' && ((k === 'lab' && !hadLabs) || (k === 'pharmacy' && !hadMeds))) state = 'skipped';
    if (k === 'triage' && state === 'done' && !triaged) state = 'skipped';
    return { key: k, label: { registered: 'Registered', triage: 'Triage', doctor: 'Doctor', lab: 'Lab', pharmacy: 'Pharmacy', done: 'Done' }[k], state };
  });
  return { key, label, detail, steps };
}

function buildCareSummary(db, user, p) {
  const clinical = isClinical(user);
  const adm = svc.activeAdmission(db, p.id);
  const all = db.all('SELECT * FROM records WHERE patient_id = ? ORDER BY created_at, id', p.id).map(recs.parse);
  const current = currentRecords(all);
  const start = episodeStart(db, p, adm);
  const sessions = db.all('SELECT s.created_at, s.station, u.full_name AS name, u.role FROM scan_sessions s JOIN users u ON u.id = s.user_id WHERE s.patient_id = ? ORDER BY s.created_at', p.id);

  const episode = current.filter((r) => r.created_at >= start && r.type !== 'movement');
  const episodeSessions = sessions.filter((s) => s.created_at >= start);
  const labsAll = recs.labTests(all);
  const episodeLabs = labsAll.filter((l) => l.ordered_at >= start || l.status !== 'resulted');
  const meds = current.filter((r) => r.type === 'medication');
  const episodeMeds = meds.filter((m) => m.created_at >= start);

  // Who has seen the patient (clinical staff first, doctors on top).
  const people = new Map();
  const touch = (name, role, station, at, what) => {
    if (!name) return;
    const k = `${name}|${role}`;
    const e = people.get(k) || { name, role, role_label: ROLE_LABEL[role] || role, stations: [], first_at: at, last_at: at, contacts: 0, last_action: null };
    if (station && !e.stations.includes(station)) e.stations.push(station);
    if (at < e.first_at) e.first_at = at;
    if (at >= e.last_at) {
      e.last_at = at;
      e.last_action = what;
    }
    e.contacts++;
    people.set(k, e);
  };
  for (const r of all) if (r.type !== 'movement') touch(r.created_by_name, r.role, r.station, r.created_at, r.type === 'medication' ? `medication ${r.data.action || ''}`.trim() : r.type.replace('_', ' '));
  for (const s of sessions) touch(s.name, s.role, s.station, s.created_at, 'identity check');
  const clinicians = [...people.values()]
    .filter((c) => c.role !== 'admin')
    .sort((a, b) => (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9) || (a.last_at < b.last_at ? 1 : -1));

  const visitsCount = db.get('SELECT COUNT(*) AS n FROM visits WHERE patient_id = ?', p.id).n;
  const firstVisit = db.get('SELECT MIN(created_at) AS t FROM visits WHERE patient_id = ?', p.id).t;
  const stage = stageOf({ p, adm, episode, sessions: episodeSessions, labs: episodeLabs, meds: episodeMeds });

  const out = {
    stage,
    clinicians,
    doctors_seen: clinicians.filter((c) => c.role === 'doctor').map((c) => c.name),
    visits_count: visitsCount,
    first_visit: firstVisit,
    episode_started: start,
    episode_type: adm ? 'admission' : 'visit',
    admission: adm ? { ward: adm.ward, bed: adm.bed, admitting_doctor: adm.admitting_doctor, admitted_at: adm.admitted_at } : null,
    clinical_visible: clinical,
  };
  if (!clinical) return out;

  const medList = meds
    .slice()
    .reverse()
    .slice(0, 30)
    .map((m) => ({ id: m.id, drug: m.data.drug, dose: m.data.dose, route: m.data.route, frequency: m.data.frequency, action: m.data.action || (m.data.given === false ? 'prescribed' : 'administered'), by: m.created_by_name, role: m.role, station: m.station, at: m.created_at }));
  const notes = current.filter((r) => r.type === 'note');
  const diagnoses = notes.filter((n) => n.data.category === 'diagnosis').reverse().map((n) => ({ text: n.data.text, by: n.created_by_name, at: n.created_at }));
  const latestVitals = [...current].reverse().find((r) => r.type === 'vitals');
  out.medications = medList;
  out.current_medication = adm ? adm.current_medication : null;
  out.diagnoses = diagnoses;
  out.recent_notes = notes.slice(-3).reverse().map((n) => ({ text: n.data.text, category: n.data.category || 'general', by: n.created_by_name, role: n.role, at: n.created_at }));
  out.labs = {
    pending: labsAll.filter((l) => l.status !== 'resulted').map((l) => ({ test_name: l.test_name, status: l.status, stale: l.stale })),
    recent_results: labsAll.filter((l) => l.status === 'resulted').slice(0, 5).map((l) => ({ test_name: l.test_name, result: l.result, flagged: l.flagged, at: l.status_since })),
  };
  out.latest_vitals = latestVitals ? { ...latestVitals.data, at: latestVitals.created_at, by: latestVitals.created_by_name } : null;
  return out;
}

const fmtVitals = (v) =>
  [v.temperature != null && `temp ${v.temperature}°C`, v.bp_systolic != null && `BP ${v.bp_systolic}/${v.bp_diastolic ?? '?'}`, v.pulse != null && `pulse ${v.pulse}`, v.spo2 != null && `SpO2 ${v.spo2}%`].filter(Boolean).join(', ');

// Plain-language summary written by rules (no AI). Always available.
function ruleSummary(cs, p) {
  const who = [p.sex && p.sex !== 'unknown' ? p.sex : null, ageFromDob(p.date_of_birth) != null ? `${ageFromDob(p.date_of_birth)} years` : p.estimated_age_range ? `about ${p.estimated_age_range} years` : null].filter(Boolean).join(', ');
  const parts = [];
  const detail = cs.stage.detail ? cs.stage.detail.charAt(0).toLowerCase() + cs.stage.detail.slice(1).replace(/\.$/, '') : '';
  parts.push(`${who ? who[0].toUpperCase() + who.slice(1) : 'Patient'}. ${cs.stage.label}${detail ? ` (${detail})` : ''}.`);
  if (p.allergy_status === 'known') parts.push(`ALLERGIC TO ${p.allergies}.`);
  else if (p.allergy_status === 'not_recorded') parts.push('Allergies not recorded: ask before giving medication.');
  if (cs.clinical_visible) {
    if (cs.diagnoses && cs.diagnoses.length) parts.push(`Diagnosis: ${cs.diagnoses[0].text}`);
    const given = (cs.medications || []).filter((m) => m.action === 'administered').slice(0, 3);
    const waiting = (cs.medications || []).filter((m) => m.action === 'prescribed').slice(0, 3);
    if (given.length) parts.push(`Medication given: ${given.map((m) => [m.drug, m.dose].filter(Boolean).join(' ')).join('; ')}.`);
    else if (waiting.length) parts.push(`Prescribed: ${waiting.map((m) => [m.drug, m.dose].filter(Boolean).join(' ')).join('; ')}.`);
    if (cs.labs && cs.labs.pending.length) parts.push(`Pending labs: ${cs.labs.pending.map((l) => l.test_name + (l.stale ? ' (STALE)' : '')).join(', ')}.`);
    const abn = cs.labs ? cs.labs.recent_results.filter((l) => l.flagged) : [];
    if (abn.length) parts.push(`Abnormal result: ${abn.map((l) => `${l.test_name} ${l.result}`).join('; ')}.`);
    if (cs.latest_vitals) parts.push(`Latest vitals: ${fmtVitals(cs.latest_vitals)}.`);
  }
  if (cs.doctors_seen.length) parts.push(`Seen by ${cs.doctors_seen.join(', ')}.`);
  return parts.join(' ');
}

module.exports = { buildCareSummary, ruleSummary, currentRecords, startOfToday };
