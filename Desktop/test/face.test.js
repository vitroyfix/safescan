'use strict';
// Optional camera verification: tested with a fake local sidecar (no Python, no camera).
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');

const keyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safescan-keys-'));
process.env.SAFESCAN_KEY_DIR = keyDir;
process.env.FACE_SIDECAR_SECRET = 'test-secret';

// Fake sidecar: "who is in front of the camera" is a person name; embeddings are one-hot vectors.
const PEOPLE = { alice: 0, bob: 1 };
let inView = 'alice';
let nextCapture = null; // override: { status, body }
const vec = (name) => Array.from({ length: 8 }, (_, i) => (i === PEOPLE[name] ? 1 : 0.0));
const fake = http.createServer((req, res) => {
  let data = '';
  req.on('data', (c) => (data += c));
  req.on('end', () => {
    const send = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.headers['x-safescan-secret'] !== 'test-secret') return send(401, { error: 'unauthorised' });
    if (req.url === '/status') return send(200, { provider: 'replay', device: 'fake', depth_available: false, model_loaded: true, model_version: 'test_v1' });
    if (req.url === '/capture-embedding') {
      if (nextCapture) { const n = nextCapture; nextCapture = null; return send(n.status, n.body); }
      return send(200, { embedding: vec(inView), liveness: 'not_available', model_version: 'test_v1', provider: 'replay' });
    }
    if (req.url === '/compare') {
      const { template, embedding } = JSON.parse(data);
      const score = template.reduce((s, v, i) => s + v * embedding[i], 0);
      return send(200, { score, result: score >= 0.5 ? 'match' : score < 0.3 ? 'no_match' : 'unsure' });
    }
    send(404, {});
  });
});

const { api, db, seeded, tokenFor } = require('./helpers');
const P = seeded.patients;

test.before(async () => {
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  process.env.FACE_SIDECAR_URL = `http://127.0.0.1:${fake.address().port}`;
});
test.after(() => fake.close());

const on = () => (process.env.FACE_ENABLED = 'true');
const off = () => delete process.env.FACE_ENABLED;
const confirm = (user, key) => api(user).post(`/api/scan/${tokenFor(key).token}/confirm`).send({ mode: 'patient', name_confirmed: true, dob_confirmed: true });

test('with FACE_ENABLED off every face endpoint reports disabled and scans say disabled', async () => {
  off();
  const s = await api('nurse1').get('/api/face/status');
  assert.equal(s.body.enabled, false);
  for (const [m, url] of [['post', `/api/patients/${P.mohammed}/face/enrol`], ['post', `/api/patients/${P.mohammed}/face/verify`]]) {
    const r = await api('nurse1')[m](url).send({});
    assert.equal(r.status, 404);
    assert.equal(r.body.code, 'FACE_DISABLED');
  }
  const scan = await api('nurse1').get(`/api/scan/${tokenFor('mohammed').token}`);
  assert.equal(scan.body.face_status, 'disabled');
});

test('enrolment is rejected without consent, without a scan session, under the minimum age, on bad quality', async () => {
  on();
  const url = `/api/patients/${P.mohammed}/face/enrol`;
  assert.equal((await api('nurse1').post(url).send({ consent_given_by: 'patient' })).body.code, 'CONSENT_REQUIRED');
  assert.equal((await api('nurse1').post(url).send({ consent: true, consent_given_by: 'patient' })).body.code, 'SCAN_REQUIRED');
  // toddler
  db.run("UPDATE patients SET date_of_birth = '2024-06-01' WHERE id = ?", P.wanjiru);
  await confirm('nurse1', 'wanjiru');
  assert.equal((await api('nurse1').post(`/api/patients/${P.wanjiru}/face/enrol`).send({ consent: true, consent_given_by: 'guardian' })).body.code, 'TOO_YOUNG');
  db.run("UPDATE patients SET date_of_birth = '2015-06-01' WHERE id = ?", P.wanjiru);
  assert.equal((await api('nurse1').post(`/api/patients/${P.wanjiru}/face/enrol`).send({ consent: true, consent_given_by: 'patient' })).body.code, 'GUARDIAN_CONSENT_REQUIRED');
  await confirm('nurse1', 'mohammed');
  nextCapture = { status: 422, body: { error: 'quality_rejected', message: 'Move closer to the camera.' } };
  const q = await api('nurse1').post(url).send({ consent: true, consent_given_by: 'patient' });
  assert.equal(q.status, 422);
  assert.equal(q.body.code, 'QUALITY_REJECTED');
  assert.equal((await api('lab1').post(url).send({ consent: true, consent_given_by: 'patient' })).status, 403);
});

test('enrol stores an encrypted template only; verify is 1:1, advisory, and NO_MATCH logs a near-miss without blocking', async () => {
  on();
  inView = 'alice';
  await confirm('nurse1', 'mohammed');
  const e = await api('nurse1').post(`/api/patients/${P.mohammed}/face/enrol`).send({ consent: true, consent_given_by: 'patient' });
  assert.equal(e.status, 201, JSON.stringify(e.body));
  const row = db.get('SELECT * FROM face_enrolments WHERE patient_id = ? AND withdrawn_at IS NULL', P.mohammed);
  const blob = Buffer.from(row.template_encrypted);
  assert.ok(!blob.toString('latin1').includes('[1,0'), 'template must not be stored in plaintext');
  assert.ok(!JSON.stringify(e.body).includes('embedding'));

  const token = tokenFor('mohammed').token;
  const m = await api('nurse2').post(`/api/patients/${P.mohammed}/face/verify`).send({ token });
  assert.equal(m.body.result, 'match');
  assert.equal(m.body.readback_still_required, true);
  // MATCH does not bypass the read-back: nurse2 has no session, so records are still refused.
  const rec = await api('nurse2').post(`/api/patients/${P.mohammed}/records`).send({ type: 'note', data: { text: 'x' } });
  assert.equal(rec.status, 428); // scan + read-back still required

  // Another person in view -> NO_MATCH: near-miss, but the session and records still work.
  inView = 'bob';
  const before = db.get("SELECT COUNT(*) AS n FROM near_misses WHERE detail = 'face verification did not match'").n;
  const n = await api('nurse1').post(`/api/patients/${P.mohammed}/face/verify`).send({ token });
  assert.equal(n.body.result, 'no_match');
  assert.equal(db.get("SELECT COUNT(*) AS n FROM near_misses WHERE detail = 'face verification did not match'").n, before + 1);
  const ok = await api('nurse1').post(`/api/patients/${P.mohammed}/records`).send({ type: 'note', data: { text: 'checked again after camera warning' } });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));

  // 1:1 only: a token for another patient cannot be used to verify this one.
  const mm = await api('nurse1').post(`/api/patients/${P.mohammed}/face/verify`).send({ token: tokenFor('muhammad').token });
  assert.equal(mm.body.code, 'TOKEN_MISMATCH');

  const scan = await api('nurse1').get(`/api/scan/${token}`);
  assert.equal(scan.body.face_status, 'enrolled');
  assert.ok(!JSON.stringify(scan.body).includes('template'));
});

test('no face data in audit_log, verification rows or files on disk', () => {
  const audit = db.all("SELECT detail FROM audit_log WHERE action LIKE 'face_%'").map((r) => r.detail || '').join(' ');
  assert.ok(!/embedding|template_encrypted|\[1,0/.test(audit));
  const cols = db.all('PRAGMA table_info(face_verifications)').map((c) => c.name);
  for (const bad of ['embedding', 'image', 'template']) assert.ok(!cols.some((c) => c.includes(bad)));
  const files = fs.readdirSync(keyDir);
  assert.deepEqual(files.sort(), ['face-template.key']); // key only (secret came from env)
});

test('withdrawal deletes the template and is audited; the consent job purges templates too', async () => {
  on();
  const w = await api('reception1').delete(`/api/patients/${P.mohammed}/face`);
  assert.equal(w.status, 200, JSON.stringify(w.body));
  const row = db.get('SELECT * FROM face_enrolments WHERE patient_id = ? ORDER BY id DESC LIMIT 1', P.mohammed);
  assert.equal(row.template_encrypted, null);
  assert.ok(row.withdrawn_at);
  for (const a of ['face_withdraw', 'face_template_deleted']) assert.ok(db.get('SELECT id FROM audit_log WHERE action = ? AND patient_id = ?', a, P.mohammed));

  // enrol wanjiku, then make her consent expire and run the job
  inView = 'alice';
  await confirm('nurse1', 'wanjiku');
  assert.equal((await api('nurse1').post(`/api/patients/${P.wanjiku}/face/enrol`).send({ consent: true, consent_given_by: 'patient' })).status, 201);
  db.run("UPDATE patients SET consent_to_store = 0, data_delete_after = '2000-01-01T00:00:00.000Z' WHERE id = ?", P.wanjiku);
  require('../server/jobs').runConsentJob();
  assert.equal(db.get('SELECT template_encrypted FROM face_enrolments WHERE patient_id = ?', P.wanjiku).template_encrypted, null);
});
