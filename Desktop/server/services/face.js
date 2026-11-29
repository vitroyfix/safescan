'use strict';
// OPTIONAL camera verification (DEMO). OFF unless FACE_ENABLED=true.
// 1:1 and advisory only: the token picks the patient, the camera checks that one
// patient's template, and the result never confirms identity or blocks anything.
// Templates are AES-256-GCM encrypted; no images, frames or embeddings are logged.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { nowIso, audit } = require('../util');

const MIN_ENROL_AGE = 5;      // under 5: face matching is unreliable, do not enrol
const GUARDIAN_UNDER_AGE = 18; // under 18: consent must be given by a guardian

const enabled = () => process.env.FACE_ENABLED === 'true';
const keyDir = () => process.env.SAFESCAN_KEY_DIR || path.join(os.homedir(), '.safescan');
const sidecarUrl = () => process.env.FACE_SIDECAR_URL || `http://127.0.0.1:${process.env.FACE_SIDECAR_PORT || 4100}`;

// Local secret files (outside the repo, mode 600). A real deployment would use the OS
// credential store or an HSM instead; see docs/CAMERA.md.
function secretFile(name, bytes) {
  const dir = keyDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, name);
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(bytes).toString('base64'), { mode: 0o600 });
  return Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64');
}
const templateKey = () => secretFile('face-template.key', 32);
const sidecarSecret = () => process.env.FACE_SIDECAR_SECRET || secretFile('face-sidecar.secret', 24).toString('base64url');

function encrypt(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', templateKey(), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}

function decrypt(buf) {
  const b = Buffer.from(buf);
  const d = crypto.createDecipheriv('aes-256-gcm', templateKey(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
}

// Call the local sidecar. Returns { status, body }; status 0 means it is not running.
async function sidecar(pathname, body) {
  try {
    const res = await fetch(sidecarUrl() + pathname, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SafeScan-Secret': sidecarSecret() },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  } catch {
    return { status: 0, body: { error: 'camera_unavailable', message: 'The camera service is not running.' } };
  }
}

const activeEnrolment = (db, patientId) =>
  db.get('SELECT * FROM face_enrolments WHERE patient_id = ? AND withdrawn_at IS NULL', patientId);

function faceStatus(db, patientId) {
  if (!enabled()) return 'disabled';
  return activeEnrolment(db, patientId) ? 'enrolled' : 'not_enrolled';
}

// Overwrite the template bytes, then remove them. The row keeps only who/when for the audit trail.
function purgePatient(db, patientId, user, reason) {
  const rows = db.all('SELECT id, template_encrypted FROM face_enrolments WHERE patient_id = ? AND template_encrypted IS NOT NULL', patientId);
  for (const r of rows) {
    db.run('UPDATE face_enrolments SET template_encrypted = ? WHERE id = ?', crypto.randomBytes(Buffer.from(r.template_encrypted).length), r.id);
    db.run('UPDATE face_enrolments SET template_encrypted = NULL, withdrawn_at = COALESCE(withdrawn_at, ?) WHERE id = ?', nowIso(), r.id);
    audit(user, 'face_template_deleted', patientId, { enrolment_id: r.id, reason });
  }
  return rows.length;
}

// Start the local Python sidecar (Desktop/camera) when the module is enabled.
// Used by `npm run server`, `npm start` and Electron. FACE_AUTOSTART=0 to start it yourself.
let child = null;
function startSidecar() {
  if (!enabled() || child || process.env.FACE_AUTOSTART === '0') return null;
  const dir = path.join(__dirname, '..', '..', 'camera');
  const py = process.env.FACE_PYTHON || path.join(dir, '.venv', process.platform === 'win32' ? 'Scripts\\python.exe' : 'bin/python');
  if (!fs.existsSync(py)) {
    console.warn(`Camera module: Python not found at ${py}. See docs/CAMERA.md (install step).`);
    return null;
  }
  const { spawn } = require('child_process');
  child = spawn(py, ['-m', 'safescan_camera'], { cwd: dir, env: { ...process.env, FACE_SIDECAR_SECRET: sidecarSecret() }, stdio: ['ignore', 'inherit', 'inherit'] });
  child.on('exit', (code) => { console.warn(`Camera sidecar stopped (code ${code}).`); child = null; });
  process.on('exit', () => child && child.kill());
  return child;
}

module.exports = { startSidecar, MIN_ENROL_AGE, GUARDIAN_UNDER_AGE, enabled, encrypt, decrypt, sidecar, activeEnrolment, faceStatus, purgePatient };
