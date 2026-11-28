'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { api, db, seeded, tokenFor } = require('./helpers');

const P = seeded.patients;

test('consent deletion anonymises correctly (and only when due)', async () => {
  const dennisToken = tokenFor('dennis');
  const before = db.get('SELECT * FROM patients WHERE id = ?', P.dennis);
  
  const recordsBefore = db.get('SELECT COUNT(*) AS n FROM records').n;
  assert.equal(before.first_name, 'Dennis');
  // Not admin: forbidden
  assert.equal((await api('nurse1').post('/api/admin/consent-job')).status, 403);
  const res = await api('admin', 'Admin Office').post('/api/admin/consent-job');
  assert.equal(res.status, 200);
  assert.ok(res.body.patient_numbers.includes(before.patient_number));
  const after = db.get('SELECT * FROM patients WHERE id = ?', P.dennis);
  assert.equal(after.first_name, 'Anonymised');
  assert.equal(after.phone, null);
  assert.equal(after.national_id_number, null);
  assert.equal(after.date_of_birth, '1987-01-01', 'year kept, day and month removed');
  assert.ok(after.anonymised_at);
  assert.equal(after.patient_number, before.patient_number, 'row kept (anonymised, not deleted)');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM records').n, recordsBefore, 'clinical records kept');
  assert.equal(db.get("SELECT COUNT(*) AS n FROM identity_sources WHERE patient_id = ? AND value != '[anonymised]'", P.dennis).n, 0);
  // Kevin has no consent but is not due yet
  assert.equal(db.get('SELECT first_name FROM patients WHERE id = ?', P.kevin).first_name, 'Kevin');
  // consent-delete is audited
  assert.ok(db.get("SELECT * FROM audit_log WHERE action = 'consent_delete' AND patient_id = ?", P.dennis));
  // Old tokens no longer work
  if (dennisToken) assert.equal((await api('nurse1').get(`/api/scan/${dennisToken.token}`)).status, 410);
  // Running again does nothing more
  const again = await api('admin', 'Admin Office').post('/api/admin/consent-job');
  assert.equal(again.body.anonymised, 0);
});

test('backup writes a SQLite copy', async () => {
  const res = await api('admin', 'Admin Office').post('/api/admin/backup');
  assert.equal(res.status, 200);
  assert.ok(fs.existsSync(res.body.file));
  assert.ok(fs.statSync(res.body.file).size > 10000);
});

test('name-alert queue: seed pairs appear; Same proposes a link, never merges', async () => {
  const q = await api('reception1', 'Reception').get('/api/name-alerts');
  assert.equal(q.status, 200);
  const has = (list, a, b) => list.some((x) => (x.a.id === P[a] && x.b.id === P[b]) || (x.a.id === P[b] && x.b.id === P[a]));
  assert.ok(has(q.body.name_alerts, 'mohammed', 'muhammad'));
  assert.ok(has(q.body.name_alerts, 'wanjiru', 'wanjiku'));
  assert.ok(has(q.body.name_alerts, 'peter1', 'peter2'));
  assert.ok(has(q.body.family_alerts, 'baraka', 'neema'));
  assert.ok(has(q.body.family_alerts, 'amani', 'imani'));
  assert.ok(!has(q.body.possible_duplicates, 'wanjiru', 'wanjiku'));
  const patientsBefore = db.get('SELECT COUNT(*) AS n FROM patients').n;
  const d = await api('reception1', 'Reception').post('/api/name-alerts/decide').send({ patient_a: P.peter1, patient_b: P.peter2, decision: 'different', note: 'Different DOB and ID' });
  assert.equal(d.status, 200);
  const q2 = await api('reception1', 'Reception').get('/api/name-alerts');
  assert.ok(!has(q2.body.name_alerts, 'peter1', 'peter2'));
  const s = await api('reception1', 'Reception').post('/api/name-alerts/decide').send({ patient_a: P.amani, patient_b: P.imani, decision: 'same', note: 'test' });
  assert.equal(s.status, 200);
  assert.equal(s.body.link.status, 'proposed');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM patients').n, patientsBefore);
});

test('near-miss dashboard counts by kind and station', async () => {
  const r = await api('nurse1').get('/api/near-misses?days=30');
  assert.equal(r.status, 200);
  assert.ok(r.body.by_kind.some((k) => k.kind === 'failed_readback'));
  assert.ok(Array.isArray(r.body.by_station));
});

test('audit log filters by user, patient and action', async () => {
  await api('nurse1', 'Ward B').get(`/api/scan/${tokenFor('kiprotich').token}`);
  const pn = db.get('SELECT patient_number FROM patients WHERE id = ?', P.kiprotich).patient_number;
  const r = await api('admin', 'Admin Office').get(`/api/audit?user=nurse1&action=scan&patient=${pn}`);
  assert.equal(r.status, 200);
  assert.ok(r.body.entries.length >= 1);
  assert.ok(r.body.entries.every((e) => e.user_name === 'nurse1' && e.action === 'scan' && e.patient_id === P.kiprotich));
  assert.equal(r.body.entries[0].station, 'Ward B');
});

test('outside demo mode, seeded users must change password first', async () => {
  const config = require('../server/config');
  config.demoMode = false;
  try {
    const { request, app } = require('./helpers');
    const login = await request(app).post('/api/auth/login').send({ username: 'doctor1', password: 'demo1234', station: 'Consultation 1' });
    assert.equal(login.body.user.must_change_password, true);
    const blocked = await request(app).get('/api/patients').set('Authorization', `Bearer ${login.body.token}`);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, 'MUST_CHANGE_PASSWORD');
    const ch = await request(app).post('/api/auth/change-password').set('Authorization', `Bearer ${login.body.token}`).send({ current_password: 'demo1234', new_password: 'a-new-password-1' });
    assert.equal(ch.status, 200);
    const ok = await request(app).get('/api/patients').set('Authorization', `Bearer ${login.body.token}`);
    assert.equal(ok.status, 200);
  } finally {
    config.demoMode = true;
  }
});
