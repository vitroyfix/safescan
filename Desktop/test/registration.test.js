'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { api, db } = require('./helpers');

const muhammadForm = {
  first_name: 'Muhammad', middle_name: 'Aly', last_name: 'Hasan', sex: 'male', date_of_birth: '1999-01-20',
  phone: '0799111222', allergy_status: 'none_known', consent_to_store: true,
};

test('the Mohammed/Muhammad seed pair produces a NAME ALERT at registration', async () => {
  const res = await api('reception1', 'Reception').post('/api/patients/check-duplicates').send(muhammadForm);
  assert.equal(res.status, 200);
  const names = res.body.name_alerts.map((a) => a.patient.name);
  assert.ok(names.includes('Mohammed Ali Hassan'), JSON.stringify(names));
  const alert = res.body.name_alerts.find((a) => a.patient.name === 'Mohammed Ali Hassan');
  assert.ok(alert.why_flagged);
  assert.ok(alert.what_would_settle_it);
  assert.ok(alert.patient.phone_last4 && alert.patient.phone_last4.length === 4);
  assert.equal(res.body.possible_duplicates.length, 0);
});

test('Wanjiku Kamau registration gives a NAME ALERT for child Wanjiru, not a duplicate', async () => {
  const res = await api('reception1', 'Reception').post('/api/patients/check-duplicates').send({ first_name: 'Wanjiru', last_name: 'Kamau', date_of_birth: '1990-11-21', phone: '0711223304' });
  // same DOB and phone as adult Wanjiku, but Wanjiru != Wanjiku
  assert.ok(res.body.name_alerts.some((a) => a.patient.name === 'Wanjiku Kamau'));
  assert.ok(!res.body.possible_duplicates.some((a) => a.patient.name === 'Wanjiku Kamau'));
});

test('same name plus same ID produces a POSSIBLE DUPLICATE', async () => {
  const res = await api('reception1', 'Reception').post('/api/patients/check-duplicates').send({ first_name: 'Muhammad', middle_name: 'Ali', last_name: 'Hasan', national_id_number: '23456781' });
  assert.ok(res.body.possible_duplicates.some((a) => a.patient.name === 'Mohammed Ali Hassan'));
});

test('registration forces a choice when matches are flagged', async () => {
  const r1 = await api('reception1', 'Reception').post('/api/patients').send(muhammadForm);
  assert.equal(r1.status, 409);
  assert.equal(r1.body.code, 'MATCH_DECISION_REQUIRED');
  const flagged = [...r1.body.possible_duplicates, ...r1.body.name_alerts].map((f) => f.patient.id);
  // Reviewing only some is not enough
  const r2 = await api('reception1', 'Reception').post('/api/patients').send({ ...muhammadForm, match_decision: { choice: 'new_patient', reviewed_patient_ids: flagged.slice(0, 1) } });
  if (flagged.length > 1) assert.equal(r2.status, 409);
  const r3 = await api('reception1', 'Reception').post('/api/patients').send({ ...muhammadForm, match_decision: { choice: 'new_patient', reviewed_patient_ids: flagged } });
  assert.equal(r3.status, 201, JSON.stringify(r3.body));
  assert.match(r3.body.patient_number, /^GN-\d{4}-\d{6}$/);
  assert.ok(r3.body.visit.token.length >= 16);
});

test('"same person" opens the existing record and creates a new visit, not a new patient', async () => {
  const before = db.get('SELECT COUNT(*) AS n FROM patients').n;
  const existing = db.get("SELECT id FROM patients WHERE first_name = 'Mohammed'");
  const oldToken = db.get("SELECT * FROM scan_tokens WHERE patient_id = ? AND kind = 'visit' AND voided_at IS NULL ORDER BY id DESC LIMIT 1", existing.id);
  const res = await api('reception1', 'Reception').post('/api/patients').send({ ...muhammadForm, match_decision: { choice: 'same_person', existing_patient_id: existing.id } });
  assert.equal(res.status, 200);
  assert.equal(res.body.existing, true);
  assert.equal(res.body.patient_id, existing.id);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM patients').n, before);
  // the earlier receipt from today stops working: one live code per patient
  assert.ok(db.get('SELECT voided_at FROM scan_tokens WHERE id = ?', oldToken.id).voided_at);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM scan_tokens WHERE patient_id = ? AND kind = 'visit' AND voided_at IS NULL AND expires_at > ?", existing.id, new Date().toISOString()).n, 1);
});

test('validation: under-18 needs guardian and birth certificate; adult needs phone', async () => {
  const child = await api('reception1', 'Reception').post('/api/patients').send({ first_name: 'Test', last_name: 'Child', sex: 'female', date_of_birth: '2020-01-01', consent_to_store: true });
  assert.equal(child.status, 400);
  assert.ok(child.body.fields.guardian_name && child.body.fields.guardian_phone && child.body.fields.birth_certificate_number);
  const adult = await api('reception1', 'Reception').post('/api/patients').send({ first_name: 'Test', last_name: 'Adult', sex: 'male', date_of_birth: '1980-01-01', consent_to_store: true });
  assert.equal(adult.status, 400);
  assert.ok(adult.body.fields.phone);
});

test('no consent sets data_delete_after to 30 days (temporary record)', async () => {
  const res = await api('reception1', 'Reception').post('/api/patients').send({ first_name: 'Zebedee', last_name: 'Quorn', sex: 'male', date_of_birth: '1970-05-05', phone: '0700123987', consent_to_store: false });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.temporary_record, true);
  const days = (Date.parse(res.body.data_delete_after) - Date.now()) / 86400000;
  assert.ok(days > 29 && days <= 30.01);
});

test('patient numbers stay unique under concurrent creation', async () => {
  const N = 40;
  const reqs = [];
  // Random, mutually dissimilar names so the matcher does not flag them.
  const rnd = () => Array.from(require('crypto').randomBytes(9), (b) => 'bcdfghjklmnpqrstvwxz'[b % 20] + 'aeiou'[b % 5]).join('');
  for (let i = 0; i < N; i++) {
    reqs.push(
      api('reception1', 'Reception').post('/api/patients').send({
        first_name: rnd(), last_name: rnd(), sex: 'female', date_of_birth: `19${50 + i}-01-01`, phone: `07${String(10000000 + i)}`, consent_to_store: true,
        match_decision: { choice: 'new_patient', reviewed_patient_ids: [] },
      })
    );
  }
  const results = await Promise.all(reqs);
  for (const r of results) assert.equal(r.status, 201, JSON.stringify(r.body));
  const nums = results.map((r) => r.body.patient_number);
  assert.equal(new Set(nums).size, N);
  const dupes = db.get('SELECT COUNT(*) AS n FROM (SELECT patient_number FROM patients GROUP BY patient_number HAVING COUNT(*) > 1)').n;
  assert.equal(dupes, 0);
});

test('receipt contains QR of the token only, fallback code and required lines', async () => {
  const p = db.get("SELECT id FROM patients WHERE first_name = 'Faith'");
  const res = await api('reception1', 'Reception').get(`/api/patients/${p.id}/receipt`);
  assert.equal(res.status, 200);
  assert.match(res.body.qr_data_url, /^data:image\/png;base64,/);
  assert.match(res.body.short_code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.ok(res.body.lines.includes('Scan this code at each station'));
  assert.ok(res.body.lines.includes('Keep this receipt safe'));
  assert.ok(res.body.hospital.includes('Guru Nanak'));
});

test('search: exact patient number first, fuzzy names with NAME ALERT banner', async () => {
  const p = db.get("SELECT patient_number FROM patients WHERE first_name = 'Faith'");
  const r1 = await api('reception1', 'Reception').get(`/api/patients?q=${encodeURIComponent(p.patient_number)}`);
  assert.equal(r1.body.results[0].patient_number, p.patient_number);
  assert.equal(r1.body.results[0].match_type, 'patient_number');
  const r2 = await api('reception1', 'Reception').get('/api/patients?q=mohamed%20hassan');
  const names = r2.body.results.map((x) => x.name);
  assert.ok(names.includes('Mohammed Ali Hassan') && names.includes('Muhammad Aly Hasan'), JSON.stringify(names));
  assert.equal(r2.body.name_alert, true);
  const audit = db.get("SELECT * FROM audit_log WHERE action = 'search' ORDER BY id DESC LIMIT 1");
  assert.ok(audit.detail.includes('mohamed hassan'));
});
