'use strict';
// Append-only clinical records. Never UPDATE or DELETE (DB triggers enforce it).
const config = require('../config');
const { nowIso, minutesAgo, HttpError } = require('../util');

const RECORD_TYPES = ['vitals', 'lab_test', 'note', 'medication', 'movement'];
const LAB_STATUSES = ['ordered', 'sample_taken', 'processing', 'resulted'];

// Which roles may add which record types.
const ROLE_RECORD_TYPES = {
  nurse: ['vitals', 'note', 'medication', 'lab_test'],
  doctor: ['vitals', 'note', 'medication', 'lab_test'],
  lab: ['lab_test', 'note'],
  pharmacist: ['medication', 'note'],
  reception: [],
  admin: [],
};

// Medication journey: the doctor prescribes, the pharmacist dispenses, the nurse gives it.
const MED_ACTIONS = ['prescribed', 'dispensed', 'administered'];
const DEFAULT_MED_ACTION = { doctor: 'prescribed', pharmacist: 'dispensed', nurse: 'administered' };
const MED_ACTION_ROLES = { prescribed: ['doctor'], dispensed: ['pharmacist', 'doctor'], administered: ['nurse', 'doctor'] };
const MED_ACTION_HINT = {
  prescribed: 'Only doctors prescribe.',
  dispensed: 'Dispensing is done by the pharmacy.',
  administered: 'Giving medication is recorded by nurses or doctors.',
};
// Notes can be tagged so the care summary can pick out diagnoses and plans.
const NOTE_CATEGORIES = ['general', 'diagnosis', 'plan', 'referral'];

const num = (v, min, max) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) return NaN;
  return n;
};

// Validate and normalise the JSON data for a record type.
function validateData(type, data, { isAmendment = false, role = null } = {}) {
  data = data && typeof data === 'object' ? data : {};
  const str = (v, max = 2000) => (v === undefined || v === null ? null : String(v).trim().slice(0, max) || null);
  if (type === 'vitals') {
    const out = {
      temperature: num(data.temperature, 25, 45),
      bp_systolic: num(data.bp_systolic, 40, 300),
      bp_diastolic: num(data.bp_diastolic, 20, 200),
      pulse: num(data.pulse, 20, 250),
      weight: num(data.weight, 0.3, 400),
      resp_rate: num(data.resp_rate, 4, 80),
      spo2: num(data.spo2, 40, 100),
    };
    for (const [k, v] of Object.entries(out)) if (Number.isNaN(v)) throw new HttpError(400, `Vital sign "${k}" is out of range`);
    if (Object.values(out).every((v) => v === null)) throw new HttpError(400, 'Enter at least one vital sign');
    for (const k of Object.keys(out)) if (out[k] === null) delete out[k];
    if (data.note) out.note = str(data.note, 500);
    return out;
  }
  if (type === 'lab_test') {
    const status = data.status || 'ordered';
    if (!LAB_STATUSES.includes(status)) throw new HttpError(400, `Lab status must be one of ${LAB_STATUSES.join(', ')}`);
    const test_name = str(data.test_name, 200);
    if (!test_name && !isAmendment) throw new HttpError(400, 'Test name is required');
    const out = { test_name, status };
    if (data.result !== undefined && data.result !== null && data.result !== '') out.result = str(data.result, 2000);
    if (status === 'resulted' && !out.result) throw new HttpError(400, 'A resulted lab test needs a result');
    out.flagged = !!data.flagged;
    if (data.note) out.note = str(data.note, 500);
    return out;
  }
  if (type === 'note') {
    const text = str(data.text, 4000);
    if (!text) throw new HttpError(400, 'Note text is required');
    const category = data.category || 'general';
    if (!NOTE_CATEGORIES.includes(category)) throw new HttpError(400, `Note category must be one of ${NOTE_CATEGORIES.join(', ')}`);
    return { text, category };
  }
  if (type === 'medication') {
    const drug = str(data.drug, 200);
    if (!drug) throw new HttpError(400, 'Drug name is required');
    // Older clients send only `given`; map that onto the medication journey.
    const fromGiven = data.given === false ? 'prescribed' : data.given === true ? (role === 'pharmacist' ? 'dispensed' : 'administered') : null;
    const action = data.action || fromGiven || DEFAULT_MED_ACTION[role] || 'administered';
    if (!MED_ACTIONS.includes(action)) throw new HttpError(400, `Medication action must be one of ${MED_ACTIONS.join(', ')}`);
    if (role && MED_ACTION_ROLES[action] && !MED_ACTION_ROLES[action].includes(role)) {
      throw new HttpError(403, `A ${role} cannot record medication as "${action}". ${MED_ACTION_HINT[action]}`, 'FORBIDDEN');
    }
    const given = action === 'administered';
    return { drug, dose: str(data.dose, 100), route: str(data.route, 50), frequency: str(data.frequency, 100), action, given, note: str(data.note, 500) };
  }
  if (type === 'movement') return data;
  throw new HttpError(400, `Unknown record type "${type}"`);
}

function insertRecord(db, user, { patientId, type, data, amendsId = null, scanSessionId = null, overrideReason = null, reviewRequired = false }) {
  const id = db.run(
    `INSERT INTO records (patient_id, type, data, amends_record_id, recorded_without_scan, override_reason, review_required, scan_session_id,
       created_by, created_by_name, role, station, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    patientId, type, JSON.stringify(data), amendsId, overrideReason ? 1 : 0, overrideReason, reviewRequired ? 1 : 0, scanSessionId,
    user.id, user.full_name, user.role, user.station, nowIso()
  ).lastInsertRowid;
  return db.get('SELECT * FROM records WHERE id = ?', id);
}

// A valid scan session for this user + patient (optionally confirmed within N minutes).
function validScanSession(db, user, patientId, withinMinutes = null) {
  const now = nowIso();
  let sql = 'SELECT * FROM scan_sessions WHERE user_id = ? AND patient_id = ? AND closed_at IS NULL AND expires_at > ?';
  const params = [user.id, patientId, now];
  if (withinMinutes) {
    sql += ' AND created_at >= ?';
    params.push(minutesAgo(withinMinutes));
  }
  return db.get(sql + ' ORDER BY id DESC LIMIT 1', ...params);
}

const parse = (r) => ({ ...r, data: typeof r.data === 'string' ? JSON.parse(r.data) : r.data, recorded_without_scan: !!r.recorded_without_scan, review_required: !!r.review_required });

// Root of an amendment chain (amendments always point at the original record).
function rootOf(db, recordId) {
  let r = db.get('SELECT * FROM records WHERE id = ?', recordId);
  if (!r) return null;
  const seen = new Set();
  while (r.amends_record_id && !seen.has(r.id)) {
    seen.add(r.id);
    r = db.get('SELECT * FROM records WHERE id = ?', r.amends_record_id);
  }
  return r;
}

// Group lab tests by chain; "current" state = latest amendment.
function labTests(records) {
  const chains = new Map();
  for (const r of records.filter((x) => x.type === 'lab_test').sort((a, b) => a.id - b.id)) {
    const root = r.amends_record_id || r.id;
    if (!chains.has(root)) chains.set(root, []);
    chains.get(root).push(r);
  }
  const out = [];
  for (const [rootId, chain] of chains) {
    const latest = chain[chain.length - 1];
    const first = chain[0];
    const status = latest.data.status;
    // When did the current status start?
    let since = latest.created_at;
    for (let i = chain.length - 1; i >= 0 && chain[i].data.status === status; i--) since = chain[i].created_at;
    const hours = (Date.now() - Date.parse(since)) / 3600000;
    const testName = chain.map((c) => c.data.test_name).filter(Boolean).pop() || first.data.test_name;
    out.push({
      id: rootId,
      latest_record_id: latest.id,
      test_name: testName,
      status,
      result: [...chain].reverse().find((c) => c.data.result)?.data.result || null,
      flagged: !!latest.data.flagged,
      status_since: since,
      stale: (status === 'ordered' || status === 'processing') && hours > config.staleLabHours,
      ordered_at: first.created_at,
      ordered_by: first.created_by_name,
      history: chain.map((c) => ({ id: c.id, status: c.data.status, result: c.data.result || null, by: c.created_by_name, role: c.role, station: c.station, at: c.created_at, recorded_without_scan: c.recorded_without_scan })),
    });
  }
  return out.sort((a, b) => b.id - a.id);
}

module.exports = { RECORD_TYPES, LAB_STATUSES, ROLE_RECORD_TYPES, MED_ACTIONS, DEFAULT_MED_ACTION, NOTE_CATEGORIES, validateData, insertRecord, validScanSession, parse, rootOf, labTests };
