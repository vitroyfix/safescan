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

test('dashboard: today numbers, 14-day trends, wards; lab pipeline only for clinical roles', async () => {
  const nurse = await api('nurse1').get('/api/dashboard');
  assert.equal(nurse.status, 200);
  const d = nurse.body;
  assert.equal(d.days.length, 14);
  for (const k of ['registered', 'visits', 'checks', 'records']) {
    assert.equal(d.trend[k].length, 14, k);
    assert.equal(d.trend[k][13], d.today[k], `today.${k} matches the last trend point`);
  }
  assert.equal(d.hourly.length, 24);
  assert.equal(d.hourly.reduce((s, v) => s + v, 0), d.today.visits, 'arrivals by hour add up to visits today');
  assert.deepEqual(Object.keys(d.checks_by_mode).sort(), ['band_only', 'guardian', 'patient']);
  assert.equal(d.wards.reduce((s, w) => s + w.n, 0), d.inpatients, 'ward counts add up to inpatients');
  assert.ok(d.labs && typeof d.labs.stale === 'number');
  assert.ok(d.recent.length > 0 && d.recent[0].patient_number);
  // Reception and admin are not clinical: no lab data.
  assert.equal((await api('reception1', 'Reception').get('/api/dashboard')).body.labs, null);
  assert.equal((await api('admin', 'Admin Office').get('/api/dashboard')).body.labs, null);
});
