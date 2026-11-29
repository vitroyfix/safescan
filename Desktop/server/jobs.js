'use strict';
// Background jobs: consent anonymisation and nightly SQLite backup.
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { getDb } = require('./db');
const { nowIso, audit } = require('./util');

// Anonymise (not delete) personal data of patients who did not consent to
// storage once data_delete_after has passed. Clinical records are kept,
// still linked to the anonymised patient number (see README policy note).
function runConsentJob(user = null) {
  const db = getDb();
  const now = nowIso();
  const due = db.all('SELECT id, patient_number FROM patients WHERE consent_to_store = 0 AND anonymised_at IS NULL AND data_delete_after IS NOT NULL AND data_delete_after <= ?', now);
  db.tx(() => {
    for (const p of due) {
      db.run(
        `UPDATE patients SET first_name = 'Anonymised', middle_name = NULL, last_name = 'Patient', phone = NULL,
           national_id_number = NULL, birth_certificate_number = NULL, guardian_name = NULL, guardian_phone = NULL,
           next_of_kin_name = NULL, next_of_kin_phone = NULL, identity_notes = NULL, found_location = NULL, brought_by = NULL,
           date_of_birth = CASE WHEN date_of_birth IS NULL THEN NULL ELSE substr(date_of_birth, 1, 4) || '-01-01' END,
           dob_is_estimated = 1, anonymised_at = ? WHERE id = ?`,
        now, p.id
      );
      db.run("UPDATE patient_aliases SET alias_name = '[anonymised]' WHERE patient_id = ?", p.id);
      db.run("UPDATE identity_sources SET value = '[anonymised]', source = '[anonymised]' WHERE patient_id = ?", p.id);
      // Void any live tokens.
      db.run('UPDATE scan_tokens SET voided_at = ?, void_reason = ? WHERE patient_id = ? AND voided_at IS NULL', now, 'consent expiry: anonymised', p.id);
      audit(user || { id: null, username: 'system', station: 'consent-job' }, 'consent_delete', p.id, { patient_number: p.patient_number, method: 'anonymise' });
      require('./services/face').purgePatient(db, p.id, user || { id: null, username: 'system', station: 'consent-job' }, 'consent expiry');
    }
    db.run('INSERT INTO job_runs (job, detail, created_at) VALUES (?,?,?)', 'consent', JSON.stringify({ anonymised: due.length, by: user ? user.username : 'system' }), now);
  });
  return { anonymised: due.length, patient_numbers: due.map((d) => d.patient_number), ran_at: now };
}

function backupNow() {
  const db = getDb();
  fs.mkdirSync(config.backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(config.backupDir, `safescan-${stamp}.db`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  // keep the 14 most recent backups
  const files = fs.readdirSync(config.backupDir).filter((f) => /^safescan-.*\.db$/.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - 14))) fs.rmSync(path.join(config.backupDir, f), { force: true });
  db.run('INSERT INTO job_runs (job, detail, created_at) VALUES (?,?,?)', 'backup', JSON.stringify({ file }), nowIso());
  return { file };
}

function lastRun(job) {
  return getDb().get('SELECT * FROM job_runs WHERE job = ? ORDER BY id DESC LIMIT 1', job);
}

let timers = [];
function startSchedules() {
  if (timers.length || process.env.SAFESCAN_NO_JOBS === '1') return;
  const tick = () => {
    try {
      const c = lastRun('consent');
      if (!c || Date.now() - Date.parse(c.created_at) >= 24 * 3600 * 1000) runConsentJob();
      // Nightly backup: once per calendar day.
      const b = lastRun('backup');
      if (!b || new Date(b.created_at).toDateString() !== new Date().toDateString()) backupNow();
    } catch (e) {
      console.error('Scheduled job failed:', e.message);
    }
  };
  // On start: always run the consent job, then check hourly.
  try {
    runConsentJob();
  } catch (e) {
    console.error('Consent job failed:', e.message);
  }
  tick();
  const t = setInterval(tick, 3600 * 1000);
  t.unref();
  timers.push(t);
}

module.exports = { runConsentJob, backupNow, startSchedules, lastRun };
