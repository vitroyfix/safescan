'use strict';
// Core patient/visit/token domain logic, shared by routes and the seed script.
const { getDb } = require('../db');
const config = require('../config');
const { nowIso, endOfToday, startOfToday, newToken, newShortCode, normalisePhone, audit, HttpError, ageFromDob, fullName } = require('../util');

const PATIENT_FIELDS = [
  'first_name', 'middle_name', 'last_name', 'sex', 'date_of_birth', 'dob_is_estimated', 'estimated_age_range', 'phone',
  'national_id_number', 'birth_certificate_number', 'guardian_name', 'guardian_phone', 'next_of_kin_name', 'next_of_kin_phone',
  'allergy_status', 'allergies', 'identity_notes', 'consent_to_store',
];
const IDENTIFYING_FIELDS = ['first_name', 'middle_name', 'last_name', 'date_of_birth', 'national_id_number', 'birth_certificate_number', 'phone', 'guardian_name'];

// Allocate the next patient number inside the caller's transaction.
// The UPSERT ... RETURNING is atomic, so concurrent registrations cannot collide;
// patient_number is also UNIQUE in the schema as a second guard.
function nextPatientNumber(db) {
  const year = new Date().getFullYear();
  const row = db.get(
    `INSERT INTO counters (name, value) VALUES (?, 1)
     ON CONFLICT(name) DO UPDATE SET value = value + 1 RETURNING value`,
    `patient_${year}`
  );
  return `${config.patientNumberPrefix}-${year}-${String(row.value).padStart(6, '0')}`;
}

function cleanStr(v, max = 200) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}

function normaliseInput(input) {
  const out = {};
  for (const f of PATIENT_FIELDS) {
    if (!(f in input)) continue;
    let v = input[f];
    if (f === 'dob_is_estimated' || f === 'consent_to_store') v = v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0;
    else if (f.endsWith('phone')) v = normalisePhone(cleanStr(v, 30));
    else if (f === 'date_of_birth') v = cleanStr(v, 10);
    else if (f === 'allergies' || f === 'identity_notes') v = cleanStr(v, 1000);
    else if (f === 'national_id_number' || f === 'birth_certificate_number') v = cleanStr(v, 40) && cleanStr(v, 40).toUpperCase();
    else v = cleanStr(v, 100);
    out[f] = v;
  }
  return out;
}

// Validation rules for normal registration.
function validateRegistration(p) {
  const errors = {};
  if (!p.first_name) errors.first_name = 'First name is required';
  if (!p.last_name) errors.last_name = 'Last name is required';
  if (!['male', 'female', 'unknown'].includes(p.sex)) errors.sex = 'Choose sex';
  if (!p.date_of_birth) errors.date_of_birth = 'Date of birth is required (tick "estimated" if unsure)';
  else {
    const d = new Date(p.date_of_birth);
    if (isNaN(d) || !/^\d{4}-\d{2}-\d{2}$/.test(p.date_of_birth)) errors.date_of_birth = 'Use a valid date';
    else if (d > new Date()) errors.date_of_birth = 'Date of birth is in the future';
    else if (d.getFullYear() < 1900) errors.date_of_birth = 'Date of birth is too early';
  }
  const age = ageFromDob(p.date_of_birth);
  if (age !== null && age < 18) {
    if (!p.guardian_name) errors.guardian_name = 'Guardian name is required for under 18';
    if (!p.guardian_phone) errors.guardian_phone = 'Guardian phone is required for under 18';
    if (!p.birth_certificate_number) errors.birth_certificate_number = 'Birth certificate number is required for under 18';
  } else if (age !== null) {
    if (!p.phone) errors.phone = 'Phone is required for adults';
  }
  for (const f of ['phone', 'guardian_phone', 'next_of_kin_phone']) {
    if (p[f] && !/^\+?\d{9,13}$/.test(p[f])) errors[f] = 'Phone number looks wrong';
  }
  if (p.allergy_status && !['known', 'none_known', 'not_recorded'].includes(p.allergy_status)) errors.allergy_status = 'Invalid allergy status';
  if (p.allergy_status === 'known' && !p.allergies) errors.allergies = 'List the allergies';
  if (p.consent_to_store === undefined) errors.consent_to_store = 'Consent answer is required';
  return errors;
}

function insertPatient(db, user, p, extra = {}) {
  const number = nextPatientNumber(db);
  const consent = p.consent_to_store === 0 ? 0 : 1;
  const deleteAfter = consent ? null : new Date(Date.now() + config.consentRetentionDays * 86400000).toISOString();
  const now = extra.created_at || nowIso();
  const cols = {
    patient_number: number,
    first_name: p.first_name || null,
    middle_name: p.middle_name || null,
    last_name: p.last_name || null,
    sex: p.sex || 'unknown',
    date_of_birth: p.date_of_birth || null,
    dob_is_estimated: p.dob_is_estimated ? 1 : 0,
    estimated_age_range: p.estimated_age_range || null,
    phone: p.phone || null,
    national_id_number: p.national_id_number || null,
    birth_certificate_number: p.birth_certificate_number || null,
    guardian_name: p.guardian_name || null,
    guardian_phone: p.guardian_phone || null,
    next_of_kin_name: p.next_of_kin_name || null,
    next_of_kin_phone: p.next_of_kin_phone || null,
    allergy_status: p.allergy_status || 'not_recorded',
    allergies: p.allergies || null,
    patient_type: 'outpatient',
    is_temporary_identity: extra.is_temporary_identity ? 1 : 0,
    temporary_label: extra.temporary_label || null,
    found_location: extra.found_location || null,
    brought_by: extra.brought_by || null,
    arrival_time: extra.arrival_time || null,
    identity_notes: p.identity_notes || null,
    consent_to_store: consent,
    data_delete_after: extra.data_delete_after !== undefined ? extra.data_delete_after : deleteAfter,
    is_synthetic: extra.is_synthetic ? 1 : 0,
    status: 'active',
    created_at: now,
    created_by: user ? user.id : null,
  };
  const keys = Object.keys(cols);
  const id = db.run(`INSERT INTO patients (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => cols[k])).lastInsertRowid;
  // Record where each identifying detail came from.
  const source = cleanStr(extra.identity_source, 200) || 'Patient (self-reported at registration)';
  for (const f of IDENTIFYING_FIELDS) {
    if (cols[f]) db.run('INSERT INTO identity_sources (patient_id, field, value, source, recorded_by, created_at) VALUES (?,?,?,?,?,?)', id, f, String(cols[f]), source, user ? user.id : null, now);
  }
  return id;
}

// Issue a token row. kind = 'visit' | 'admission'.
function createToken(db, user, { patientId, visitId = null, admissionId = null, kind, expiresAt = null, createdAt = null }) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = newToken();
    const short = newShortCode();
    try {
      const id = db.run(
        `INSERT INTO scan_tokens (token, short_code, patient_id, visit_id, admission_id, kind, expires_at, created_by, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        token, short, patientId, visitId, admissionId, kind, expiresAt, user ? user.id : null, createdAt || nowIso()
      ).lastInsertRowid;
      return { id, token, short_code: short, expires_at: expiresAt, kind };
    } catch (e) {
      if (!/UNIQUE/.test(e.message)) throw e;
    }
  }
  throw new Error('Could not allocate a unique token');
}

// New outpatient visit with its own token that expires at the end of the day.
function createVisit(db, user, patientId, { createdAt = null, expiresAt = null } = {}) {
  const now = createdAt || nowIso();
  const exp = expiresAt || endOfToday();
  // One live visit code per patient: a new live visit supersedes earlier ones.
  if (exp > nowIso()) {
    db.run("UPDATE scan_tokens SET voided_at = ?, void_reason = 'superseded by new visit' WHERE patient_id = ? AND kind = 'visit' AND voided_at IS NULL AND expires_at > ?", now, patientId, nowIso());
  }
  const visitId = db.run('INSERT INTO visits (patient_id, expires_at, station, created_by, created_at) VALUES (?,?,?,?,?)', patientId, exp, user ? user.station : null, user ? user.id : null, now).lastInsertRowid;
  const t = createToken(db, user, { patientId, visitId, kind: 'visit', expiresAt: exp, createdAt: now });
  db.run('UPDATE visits SET scan_token = ? WHERE id = ?', t.token, visitId);
  db.run("UPDATE patients SET status = 'active' WHERE id = ? AND status = 'discharged'", patientId);
  return { visit_id: visitId, ...t };
}

function activeAdmission(db, patientId) {
  return db.get('SELECT * FROM admissions WHERE patient_id = ? AND discharged_at IS NULL ORDER BY id DESC LIMIT 1', patientId);
}

// The token currently valid for a patient (admission token wins over visit token).
function currentToken(db, patientId) {
  const now = nowIso();
  return db.get(
    `SELECT * FROM scan_tokens WHERE patient_id = ? AND voided_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
     ORDER BY CASE kind WHEN 'admission' THEN 0 ELSE 1 END, id DESC LIMIT 1`,
    patientId, now
  );
}

// Void the current token (lost receipt / lost tag) and issue a new one.
function reissueToken(db, user, patientId, reason) {
  return db.tx(() => {
    const adm = activeAdmission(db, patientId);
    const now = nowIso();
    const old = currentToken(db, patientId);
    if (old) db.run('UPDATE scan_tokens SET voided_at = ?, void_reason = ? WHERE id = ?', now, reason, old.id);
    let t;
    if (adm) {
      t = createToken(db, user, { patientId, admissionId: adm.id, kind: 'admission' });
      db.run('UPDATE admissions SET scan_token = ?, nfc_issued = 0 WHERE id = ?', t.token, adm.id);
    } else if (old && old.visit_id) {
      t = createToken(db, user, { patientId, visitId: old.visit_id, kind: 'visit', expiresAt: old.expires_at });
      db.run('UPDATE visits SET scan_token = ? WHERE id = ?', t.token, old.visit_id);
    } else {
      t = createVisit(db, user, patientId);
    }
    audit(user, 'reissue_token', patientId, { reason, old_token_id: old ? old.id : null, new_token_id: t.id, kind: t.kind });
    return { ...t, voided_token_id: old ? old.id : null };
  });
}

// Patients considered "active today" for name alerts: visit today, admitted, or seen today.
function activeTodayIds(db) {
  const since = startOfToday();
  const rows = db.all(
    `SELECT patient_id AS id FROM visits WHERE created_at >= ?
     UNION SELECT patient_id FROM admissions WHERE discharged_at IS NULL
     UNION SELECT patient_id FROM scan_sessions WHERE created_at >= ?`,
    since, since
  );
  return new Set(rows.map((r) => r.id));
}

function lastVisit(db, patientId) {
  const r = db.get('SELECT created_at FROM visits WHERE patient_id = ? ORDER BY id DESC LIMIT 1', patientId);
  return r ? r.created_at : null;
}

// Everything the matcher needs, for all patients (aliases attached).
function loadMatchablePatients(db) {
  const patients = db.all('SELECT * FROM patients WHERE anonymised_at IS NULL');
  const aliases = db.all('SELECT patient_id, alias_name FROM patient_aliases');
  const byId = new Map(patients.map((p) => [p.id, { ...p, aliases: [] }]));
  for (const a of aliases) if (byId.has(a.patient_id)) byId.get(a.patient_id).aliases.push(a.alias_name);
  return [...byId.values()];
}

// Side-by-side summary of a patient for alert screens (no clinical data).
function alertSummary(db, p) {
  const adm = activeAdmission(db, p.id);
  return {
    id: p.id,
    patient_number: p.patient_number,
    name: fullName(p),
    sex: p.sex,
    date_of_birth: p.date_of_birth,
    dob_is_estimated: !!p.dob_is_estimated,
    age: ageFromDob(p.date_of_birth),
    estimated_age_range: p.estimated_age_range,
    phone_last4: p.phone ? p.phone.slice(-4) : null,
    national_id_last4: p.national_id_number ? p.national_id_number.slice(-4) : null,
    has_birth_certificate: !!p.birth_certificate_number,
    guardian_name: p.guardian_name,
    last_visit: lastVisit(db, p.id),
    ward: adm ? adm.ward : null,
    bed: adm ? adm.bed : null,
    is_temporary_identity: !!p.is_temporary_identity,
  };
}

function getPatient(db, id) {
  const p = db.get('SELECT * FROM patients WHERE id = ?', Number(id));
  if (!p) throw new HttpError(404, 'Patient not found', 'NOT_FOUND');
  return p;
}

module.exports = {
  PATIENT_FIELDS,
  nextPatientNumber,
  normaliseInput,
  validateRegistration,
  insertPatient,
  createToken,
  createVisit,
  currentToken,
  reissueToken,
  activeAdmission,
  activeTodayIds,
  loadMatchablePatients,
  alertSummary,
  lastVisit,
  getPatient,
  cleanStr,
  getDb,
};
