'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { api, db, seeded, tokenFor } = require('./helpers');

const P = seeded.patients;

test('the QR/NFC token carries no patient data', () => {
  const rows = db.all('SELECT t.token, t.short_code, p.* FROM scan_tokens t JOIN patients p ON p.id = t.patient_id');
  for (const r of rows) {
    assert.ok(r.token.length >= 16);
    assert.match(r.token, /^[A-Za-z0-9_-]+$/);
    const lower = r.token.toLowerCase();
    for (const v of [r.first_name, r.last_name, r.patient_number, r.phone, r.national_id_number, r.date_of_birth]) {
      if (v && String(v).length >= 4) assert.ok(!lower.includes(String(v).toLowerCase()), `token contains ${v}`);
    }
  }
});

test('GET /api/scan/:token returns the summary and writes to audit_log with user and station', async () => {
  const t = tokenFor('mohammed');
  const res = await api('nurse1', 'Waiting Room').get(`/api/scan/${t.token}`);
  assert.equal(res.status, 200);
  const p = res.body.patient;
  assert.equal(p.name, 'Mohammed Ali Hassan');
  assert.equal(p.allergy_status, 'known');
  assert.match(p.allergies, /Penicillin/);
  assert.ok(p.last_seen_by && p.last_seen_by.name);
  assert.ok(Array.isArray(p.lab_tests));
  assert.equal(p.name_alert, true, 'Muhammad Aly Hasan is active today, so a name alert is shown on scan');
  const a = db.get("SELECT * FROM audit_log WHERE action = 'scan' ORDER BY id DESC LIMIT 1");
  assert.equal(a.user_name, 'nurse1');
  assert.equal(a.station, 'Waiting Room');
  assert.equal(a.patient_id, P.mohammed);
});

test('printed fallback code works like the token', async () => {
  const t = tokenFor('faith');
  const res = await api('nurse1').get(`/api/scan/${t.short_code.toLowerCase().replace('-', '')}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.patient.patient_id, P.faith);
});

test('unknown, expired and voided tokens are rejected and logged', async () => {
  const unk = await api('nurse1').get('/api/scan/thisIsNotARealToken123');
  assert.equal(unk.status, 404);
  assert.equal(unk.body.code, 'TOKEN_UNKNOWN');
  // expired: Samuel's visit was 3 days ago
  const exp = db.get("SELECT * FROM scan_tokens WHERE patient_id = ? AND expires_at < datetime('now')", P.samuel);
  const r1 = await api('nurse1').get(`/api/scan/${exp.token}`);
  assert.equal(r1.status, 410);
  assert.equal(r1.body.code, 'TOKEN_EXPIRED');
  assert.equal(r1.body.patient, undefined);
  assert.ok(db.get("SELECT * FROM audit_log WHERE action = 'scan' AND detail LIKE '%expired_token%'"));
  // voided by reissue
  const old = tokenFor('brian');
  const re = await api('reception1', 'Reception').post(`/api/patients/${P.brian}/reissue-token`).send({ reason: 'Receipt lost' });
  assert.equal(re.status, 201, JSON.stringify(re.body));
  const r2 = await api('nurse1').get(`/api/scan/${old.token}`);
  assert.equal(r2.status, 410);
  assert.equal(r2.body.code, 'TOKEN_VOIDED');
  const nm = db.get("SELECT * FROM near_misses WHERE kind = 'wrong_receipt' ORDER BY id DESC LIMIT 1");
  assert.equal(nm.patient_id, P.brian);
  const r3 = await api('nurse1').get(`/api/scan/${re.body.token}`);
  assert.equal(r3.status, 200);
});

test('scan gate: adding a record without a scan session or override is rejected', async () => {
  const res = await api('nurse1').post(`/api/patients/${P.fatuma}/records`).send({ type: 'vitals', data: { temperature: 37.2, pulse: 80 } });
  assert.equal(res.status, 428);
  assert.equal(res.body.code, 'SCAN_REQUIRED');
});

test('scan gate: with an override it succeeds, is flagged and counted', async () => {
  const before = db.get("SELECT COUNT(*) AS n FROM near_misses WHERE kind = 'override_used'").n;
  const res = await api('nurse1').post(`/api/patients/${P.fatuma}/records`).send({ type: 'vitals', data: { temperature: 37.2 }, override_reason: 'Printer down, no receipt; ID card checked' });
  assert.equal(res.status, 201);
  assert.equal(res.body.record.recorded_without_scan, true);
  assert.match(res.body.record.override_reason, /Printer down/);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM near_misses WHERE kind = 'override_used'").n, before + 1);
  assert.ok(db.get("SELECT * FROM audit_log WHERE action = 'override' AND patient_id = ?", P.fatuma));
});

test('read-back: failed read-back logs a near-miss and creates no session', async () => {
  const t = tokenFor('faith');
  const res = await api('nurse1').post(`/api/scan/${t.token}/confirm`).send({ mode: 'patient', name_confirmed: true, dob_confirmed: false });
  assert.equal(res.status, 422);
  assert.equal(res.body.code, 'FAILED_READBACK');
  assert.ok(db.get("SELECT * FROM near_misses WHERE kind = 'failed_readback' AND patient_id = ?", P.faith));
  assert.equal(db.get('SELECT COUNT(*) AS n FROM scan_sessions WHERE patient_id = ?', P.faith).n, 0);
});

test('band-only needs a reason', async () => {
  const t = tokenFor('kiprotich');
  const res = await api('nurse1', 'Ward B').post(`/api/scan/${t.token}/confirm`).send({ mode: 'band_only' });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 'REASON_REQUIRED');
  const ok = await api('nurse1', 'Ward B').post(`/api/scan/${t.token}/confirm`).send({ mode: 'band_only', reason: 'Asleep, did not wake' });
  assert.equal(ok.status, 201);
});

test('after a confirmed read-back, records can be added (session is per user and patient)', async () => {
  const t = tokenFor('faith');
  const c = await api('nurse1').post(`/api/scan/${t.token}/confirm`).send({ mode: 'patient', name_confirmed: true, dob_confirmed: true });
  assert.equal(c.status, 201);
  const exp = Date.parse(c.body.scan_session.expires_at) - Date.now();
  assert.ok(exp > 9 * 60000 && exp <= 10 * 60000 + 1000);
  const res = await api('nurse1').post(`/api/patients/${P.faith}/records`).send({ type: 'vitals', data: { temperature: 36.9, bp_systolic: 120, bp_diastolic: 80 } });
  assert.equal(res.status, 201);
  assert.equal(res.body.record.recorded_without_scan, false);
  assert.equal(res.body.record.station, 'Triage');
  // nurse2 has not scanned: blocked
  const other = await api('nurse2').post(`/api/patients/${P.faith}/records`).send({ type: 'note', data: { text: 'hello' } });
  assert.equal(other.status, 428);
  // nurse1 session does not cover a different patient
  const wrong = await api('nurse1').post(`/api/patients/${P.ahmed}/records`).send({ type: 'note', data: { text: 'hello' } });
  assert.equal(wrong.status, 428);
});

test('scanning again shows the updated last seen by', async () => {
  const t = tokenFor('faith');
  const res = await api('lab1', 'Lab').get(`/api/scan/${t.token}`);
  assert.equal(res.body.patient.last_seen_by.name, 'Joyce Wanjala');
});

test('"Not the right patient" records a near-miss and closes the session', async () => {
  const t = tokenFor('fatuma');
  await api('nurse2').post(`/api/scan/${t.token}/confirm`).send({ mode: 'patient', name_confirmed: true, dob_confirmed: true });
  const res = await api('nurse2').post(`/api/scan/${t.token}/wrong-patient`).send({ detail: 'Patient said a different name' });
  assert.equal(res.status, 200);
  assert.equal(res.body.sessions_closed, 1);
  const nm = db.get("SELECT * FROM near_misses WHERE kind = 'wrong_patient' ORDER BY id DESC LIMIT 1");
  assert.equal(nm.patient_id, P.fatuma);
  const blocked = await api('nurse2').post(`/api/patients/${P.fatuma}/records`).send({ type: 'note', data: { text: 'x' } });
  assert.equal(blocked.status, 428);
});

test('"sample_taken" needs a confirmed scan within the last 5 minutes', async () => {
  // order a test (nurse with a session)
  const t = tokenFor('harjeet');
  await api('nurse1').post(`/api/scan/${t.token}/confirm`).send({ mode: 'patient', name_confirmed: true, dob_confirmed: true });
  const order = await api('nurse1').post(`/api/patients/${P.harjeet}/records`).send({ type: 'lab_test', data: { test_name: 'Lipid profile' } });
  assert.equal(order.status, 201);
  // age the session to 7 minutes old: still valid (10 min), but not "recent"
  db.run("UPDATE scan_sessions SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-7 minutes') WHERE user_id = (SELECT id FROM users WHERE username = 'nurse1') AND patient_id = ?", P.harjeet);
  const late = await api('nurse1').post(`/api/records/${order.body.record.id}/amend`).send({ data: { status: 'sample_taken' } });
  assert.equal(late.status, 428);
  assert.equal(late.body.code, 'RECENT_SCAN_REQUIRED');
  // a note is still allowed with the 7-minute-old session
  const note = await api('nurse1').post(`/api/patients/${P.harjeet}/records`).send({ type: 'note', data: { text: 'Fasting since midnight' } });
  assert.equal(note.status, 201);
  // fresh scan -> allowed
  await api('nurse1').post(`/api/scan/${t.token}/confirm`).send({ mode: 'patient', name_confirmed: true, dob_confirmed: true });
  const ok = await api('nurse1').post(`/api/records/${order.body.record.id}/amend`).send({ data: { status: 'sample_taken' } });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.record.amends_record_id, order.body.record.id);
});
