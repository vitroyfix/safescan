'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { api, db } = require('./helpers');

const muhammadForm = {
  first_name: 'Muhammad', middle_name: 'Aly', last_name: 'Hasan', sex: 'male', date_of_birth: '1999-01-20',
  phone: '0799111222', allergy_status: 'none_known', consent_to_store: true,
};

test('registration saves straight away, even when a similar name exists', async () => {
  const before = db.get('SELECT COUNT(*) AS n FROM patients').n;
  const res = await api('reception1', 'Reception').post('/api/patients').send(muhammadForm);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.match(res.body.patient_number, /^GN-\d{4}-\d{6}$/);
  assert.ok(res.body.visit.token.length >= 16);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM patients').n, before + 1);
});

test('the duplicate-check endpoint no longer exists', async () => {
  const res = await api('reception1', 'Reception').post('/api/patients/check-duplicates').send(muhammadForm);
  assert.equal(res.status, 404);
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
  const rnd = () => Array.from(require('crypto').randomBytes(9), (b) => 'bcdfghjklmnpqrstvwxz'[b % 20] + 'aeiou'[b % 5]).join('');
  for (let i = 0; i < N; i++) {
    reqs.push(
      api('reception1', 'Reception').post('/api/patients').send({
        first_name: rnd(), last_name: rnd(), sex: 'female', date_of_birth: `19${50 + i}-01-01`, phone: `07${String(10000000 + i)}`, consent_to_store: true,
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
