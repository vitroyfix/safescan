// SQLite access layer.
// Uses Node's built-in `node:sqlite` (no native build step, works the same in
// plain Node and inside Electron). Exposes a tiny better-sqlite3-like API.
'use strict';

// node:sqlite prints an ExperimentalWarning on load; silence only that one.
const origEmit = process.emitWarning;
process.emitWarning = function (warning, ...rest) {
  const msg = typeof warning === 'string' ? warning : warning && warning.message;
  if (msg && msg.includes('SQLite')) return;
  return origEmit.call(process, warning, ...rest);
};
const { DatabaseSync } = require('node:sqlite');
process.emitWarning = origEmit;

const fs = require('fs');
const path = require('path');
const config = require('./config');

function clean(params) {
  return params.map((p) => {
    if (p === undefined) return null;
    if (p === true) return 1;
    if (p === false) return 0;
    if (p !== null && typeof p === 'object' && !Buffer.isBuffer(p)) return JSON.stringify(p);
    return p;
  });
}

class DB {
  constructor(file) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.file = file;
    this.raw = new DatabaseSync(file);
    this.raw.exec('PRAGMA journal_mode = WAL');
    this.raw.exec('PRAGMA foreign_keys = ON');
    this.raw.exec('PRAGMA busy_timeout = 5000');
    this.cache = new Map();
    this.depth = 0;
  }
  stmt(sql) {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.raw.prepare(sql);
      this.cache.set(sql, s);
    }
    return s;
  }
  get(sql, ...params) {
    return this.stmt(sql).get(...clean(params));
  }
  all(sql, ...params) {
    return this.stmt(sql).all(...clean(params));
  }
  run(sql, ...params) {
    const r = this.stmt(sql).run(...clean(params));
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  }
  exec(sql) {
    this.raw.exec(sql);
  }
  // Runs fn inside a transaction (nested calls use savepoints).
  tx(fn) {
    const top = this.depth === 0;
    const sp = `sp${this.depth}`;
    this.raw.exec(top ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
    this.depth++;
    try {
      const result = fn();
      this.depth--;
      this.raw.exec(top ? 'COMMIT' : `RELEASE ${sp}`);
      return result;
    } catch (e) {
      this.depth--;
      this.raw.exec(top ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
      throw e;
    }
  }
  close() {
    this.raw.close();
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('reception','nurse','doctor','lab','admin','pharmacist')),
  must_change_password INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Station is chosen at login, per session/device, not fixed per user.
CREATE TABLE IF NOT EXISTS login_sessions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  station TEXT NOT NULL,
  ip TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS patients (
  id INTEGER PRIMARY KEY,
  patient_number TEXT NOT NULL UNIQUE,
  first_name TEXT,
  middle_name TEXT,
  last_name TEXT,
  sex TEXT NOT NULL DEFAULT 'unknown' CHECK (sex IN ('male','female','unknown')),
  date_of_birth TEXT,
  dob_is_estimated INTEGER NOT NULL DEFAULT 0,
  estimated_age_range TEXT,
  phone TEXT,
  national_id_number TEXT,
  birth_certificate_number TEXT,
  guardian_name TEXT,
  guardian_phone TEXT,
  next_of_kin_name TEXT,
  next_of_kin_phone TEXT,
  allergy_status TEXT NOT NULL DEFAULT 'not_recorded' CHECK (allergy_status IN ('known','none_known','not_recorded')),
  allergies TEXT,
  patient_type TEXT NOT NULL DEFAULT 'outpatient' CHECK (patient_type IN ('outpatient','inpatient')),
  is_temporary_identity INTEGER NOT NULL DEFAULT 0,
  temporary_label TEXT,
  found_location TEXT,
  brought_by TEXT,
  arrival_time TEXT,
  identity_notes TEXT,
  consent_to_store INTEGER NOT NULL DEFAULT 1,
  data_delete_after TEXT,
  anonymised_at TEXT,
  is_synthetic INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','discharged')),
  created_at TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_patients_last_name ON patients(last_name);
CREATE INDEX IF NOT EXISTS idx_patients_phone ON patients(phone);
CREATE INDEX IF NOT EXISTS idx_patients_national_id ON patients(national_id_number);
CREATE INDEX IF NOT EXISTS idx_patients_bc ON patients(birth_certificate_number);

-- Where each identifying detail came from (who said it, when).
CREATE TABLE IF NOT EXISTS identity_sources (
  id INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  field TEXT NOT NULL,
  value TEXT,
  source TEXT NOT NULL,
  recorded_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS patient_aliases (
  id INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  alias_name TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('marriage','spelling','other')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS patient_links (
  id INTEGER PRIMARY KEY,
  patient_a INTEGER NOT NULL REFERENCES patients(id),
  patient_b INTEGER NOT NULL REFERENCES patients(id),
  link_type TEXT NOT NULL CHECK (link_type IN ('same_person','reconciled_temporary','siblings','twins','shared_guardian')),
  proposed_by INTEGER NOT NULL REFERENCES users(id),
  confirmed_by INTEGER REFERENCES users(id),
  reversed_by INTEGER REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','confirmed','reversed')),
  reason TEXT,
  reverse_reason TEXT,
  created_at TEXT NOT NULL,
  confirmed_at TEXT,
  reversed_at TEXT
);

-- Decisions taken in the name-alert / duplicate queue (Different / Not sure).
CREATE TABLE IF NOT EXISTS alert_decisions (
  id INTEGER PRIMARY KEY,
  patient_a INTEGER NOT NULL REFERENCES patients(id),
  patient_b INTEGER NOT NULL REFERENCES patients(id),
  alert_type TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('same','different','not_sure')),
  note TEXT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  scan_token TEXT UNIQUE,
  expires_at TEXT NOT NULL,
  voided_at TEXT,
  station TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admissions (
  id INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  ward TEXT NOT NULL,
  bed TEXT,
  admitting_doctor TEXT,
  admitted_at TEXT NOT NULL,
  discharged_at TEXT,
  nfc_issued INTEGER NOT NULL DEFAULT 0,
  current_medication TEXT,
  scan_token TEXT UNIQUE,
  created_by INTEGER REFERENCES users(id)
);

-- Every token ever issued (visit or admission). The current token is also
-- mirrored on visits.scan_token / admissions.scan_token.
CREATE TABLE IF NOT EXISTS scan_tokens (
  id INTEGER PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  short_code TEXT NOT NULL UNIQUE,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  visit_id INTEGER REFERENCES visits(id),
  admission_id INTEGER REFERENCES admissions(id),
  kind TEXT NOT NULL CHECK (kind IN ('visit','admission')),
  expires_at TEXT,
  voided_at TEXT,
  void_reason TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);

-- APPEND-ONLY. Triggers below reject UPDATE and DELETE.
CREATE TABLE IF NOT EXISTS records (
  id INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  type TEXT NOT NULL CHECK (type IN ('vitals','lab_test','note','medication','movement')),
  data TEXT NOT NULL,
  amends_record_id INTEGER REFERENCES records(id),
  recorded_without_scan INTEGER NOT NULL DEFAULT 0,
  override_reason TEXT,
  review_required INTEGER NOT NULL DEFAULT 0,
  scan_session_id INTEGER,
  created_by INTEGER REFERENCES users(id),
  created_by_name TEXT,
  role TEXT,
  station TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_records_patient ON records(patient_id);
CREATE INDEX IF NOT EXISTS idx_records_amends ON records(amends_record_id);
CREATE TRIGGER IF NOT EXISTS records_no_update BEFORE UPDATE ON records
BEGIN SELECT RAISE(ABORT, 'records are append-only'); END;
CREATE TRIGGER IF NOT EXISTS records_no_delete BEFORE DELETE ON records
BEGIN SELECT RAISE(ABORT, 'records are append-only'); END;

-- Review of entries made while a patient was unidentified (append-only too).
CREATE TABLE IF NOT EXISTS record_reviews (
  id INTEGER PRIMARY KEY,
  record_id INTEGER NOT NULL REFERENCES records(id),
  reviewed_by INTEGER NOT NULL REFERENCES users(id),
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scan_sessions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  token_id INTEGER REFERENCES scan_tokens(id),
  station TEXT,
  readback_mode TEXT NOT NULL CHECK (readback_mode IN ('patient','guardian','band_only')),
  name_confirmed INTEGER,
  dob_confirmed INTEGER,
  reason TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  closed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_scan_sessions ON scan_sessions(user_id, patient_id);

CREATE TABLE IF NOT EXISTS near_misses (
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  station TEXT,
  patient_id INTEGER REFERENCES patients(id),
  kind TEXT NOT NULL CHECK (kind IN ('wrong_patient','failed_readback','wrong_receipt','override_used','other')),
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  user_id INTEGER,
  user_name TEXT,
  station TEXT,
  action TEXT NOT NULL,
  patient_id INTEGER,
  detail TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_patient ON audit_log(patient_id);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;

-- Optional camera verification (DEMO, off by default). Templates only, never images.
CREATE TABLE IF NOT EXISTS face_enrolments (
  id INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  template_encrypted BLOB,
  model_version TEXT NOT NULL,
  consent_recorded_by INTEGER NOT NULL REFERENCES users(id),
  consent_given_by TEXT NOT NULL CHECK (consent_given_by IN ('patient','guardian')),
  consent_given_at TEXT NOT NULL,
  withdrawn_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_face_active ON face_enrolments(patient_id) WHERE withdrawn_at IS NULL;

CREATE TABLE IF NOT EXISTS face_verifications (
  id INTEGER PRIMARY KEY,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  scan_session_id INTEGER REFERENCES scan_sessions(id),
  user_id INTEGER REFERENCES users(id),
  station TEXT,
  result TEXT NOT NULL CHECK (result IN ('match','no_match','unsure','liveness_failed','quality_rejected','camera_unavailable')),
  score REAL,
  liveness TEXT CHECK (liveness IN ('passed','failed','not_available')),
  provider TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS job_runs (
  id INTEGER PRIMARY KEY,
  job TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);
`;

let instance = null;

function open(file = config.dbFile) {
  const db = new DB(file);
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

// Upgrades databases created by older versions in place (no reseed needed).
function migrate(db) {
  // v2: 'pharmacist' role. SQLite cannot alter a CHECK constraint, so the users table is
  // rebuilt from its own CREATE statement with the new role list (all rows and columns kept).
  const row = db.get("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'");
  if (row && !row.sql.includes("'pharmacist'")) {
    const newSql = row.sql
      .replace(/CREATE TABLE\s+("?users"?)/i, 'CREATE TABLE users_v2')
      .replace(/role IN \(([^)]*)\)/, (m, list) => `role IN (${list},'pharmacist')`);
    const cols = db.all('PRAGMA table_info(users)').map((c) => `"${c.name}"`).join(', ');
    db.exec('PRAGMA foreign_keys = OFF');
    try {
      db.tx(() => {
        db.exec(newSql);
        db.exec(`INSERT INTO users_v2 (${cols}) SELECT ${cols} FROM users`);
        db.exec('DROP TABLE users');
        db.exec('ALTER TABLE users_v2 RENAME TO users');
      });
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
    }
    db.cache.clear();
  }
}

function getDb() {
  if (!instance) instance = open();
  return instance;
}

// Used by tests and the seed script to swap databases.
function setDb(db) {
  instance = db;
}

module.exports = { open, getDb, setDb, DB };
