'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { api, db, seeded, tokenFor } = require('./helpers');

const P = seeded.patients;

async function scanConfirm(user, key, station) {
  const t = tokenFor(key);
  const r = await api(user, station).post(`/api/scan/${t.token}/confirm`).send({ mode: 'patient', name_confirmed: true, dob_confirmed: true });
  assert.equal(r.status, 201, JSON.stringify(r.body));
}

test('records are append-only: an amendment never changes the original row', async () => {
  await scanConfirm('lab1', 'abdullahi', 'Lab');
  const add = await api('lab1', 'Lab').post(`/api/patients/${P.abdullahi}/records`).send({ type: 'lab_test', data: { test_name: 'Urinalysis', status: 'ordered' } });
  assert.equal(add.status, 201);
  const id = add.body.record.id;
  const before = db.get('SELECT * FROM records WHERE id = ?', id);
  const a1 = await api('lab1', 'Lab').post(`/api/records/${id}/amend`).send({ data: { status: 'processing' } });
  assert.equal(a1.status, 201, JSON.stringify(a1.body));
  const a2 = await api('lab1', 'Lab').post(`/api/records/${a1.body.record.id}/amend`).send({ data: { status: 'resulted', result: 'Normal', flagged: false } });
  assert.equal(a2.status, 201, JSON.stringify(a2.body));
  assert.equal(a2.body.record.amends_record_id, id, 'amendments point at the original');
  const after = db.get('SELECT * FROM records WHERE id = ?', id);
  assert.deepEqual(after, before);
  // The database itself refuses UPDATE and DELETE.
  assert.throws(() => db.run('UPDATE records SET data = ? WHERE id = ?', '{}', id), /append-only/);
  assert.throws(() => db.run('DELETE FROM records WHERE id = ?', id), /append-only/);
  // Current state = latest amendment
  const prof = await api('lab1', 'Lab').get(`/api/patients/${P.abdullahi}`);
  const lab = prof.body.lab_tests.find((l) => l.id === id);
  assert.equal(lab.status, 'resulted');
  assert.equal(lab.result, 'Normal');
  assert.equal(lab.history.length, 3);
  const corr = prof.body.timeline.filter((x) => x.amends_record_id === id);
  assert.equal(corr.length, 2);
  assert.ok(corr.every((c) => c.is_correction));
});

test('a correction needs a reason', async () => {
  await scanConfirm('nurse1', 'abdullahi');
  const add = await api('nurse1').post(`/api/patients/${P.abdullahi}/records`).send({ type: 'vitals', data: { temperature: 39.9 } });
  const bad = await api('nurse1').post(`/api/records/${add.body.record.id}/amend`).send({ data: { temperature: 36.9 } });
  assert.equal(bad.status, 400);
  const ok = await api('nurse1').post(`/api/records/${add.body.record.id}/amend`).send({ data: { temperature: 36.9 }, reason: 'Typo: entered 39.9 instead of 36.9' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.record.data.correction_reason, 'Typo: entered 39.9 instead of 36.9');
});

test('STALE flag on lab test processing for more than 24h', async () => {
  const prof = await api('doctor1', 'Ward A').get(`/api/patients/${P.peter1}`);
  const fbc = prof.body.lab_tests.find((l) => l.test_name === 'Full blood count');
  assert.equal(fbc.status, 'processing');
  assert.equal(fbc.stale, true);
});

test('admit, issue NFC, transfer, discharge; reissue voids the old token', async () => {
  const id = P.faith;
  const adm = await api('nurse1', 'Ward A').post(`/api/patients/${id}/admit`).send({ ward: 'Ward A', bed: 'Bed 9', admitting_doctor: 'Dr. Daniel Kiplagat', current_medication: 'IV fluids' });
  assert.equal(adm.status, 201, JSON.stringify(adm.body));
  assert.equal(adm.body.kind, 'admission');
  assert.equal(adm.body.nfc.payload, adm.body.token);
  const occupied = await api('nurse1', 'Ward A').post(`/api/patients/${P.ahmed}/admit`).send({ ward: 'Ward A', bed: 'Bed 9' });
  assert.equal(occupied.status, 409);
  const nfc = await api('nurse1', 'Ward A').post(`/api/patients/${id}/issue-nfc`).send({});
  assert.equal(nfc.status, 200);
  assert.equal(nfc.body.nfc.payload, adm.body.token);
  const scan = await api('nurse1', 'Ward A').get(`/api/scan/${adm.body.token}`);
  assert.equal(scan.body.patient.ward, 'Ward A');
  assert.equal(scan.body.patient.bed, 'Bed 9');
  assert.equal(scan.body.patient.current_medication, 'IV fluids');
  const tr = await api('nurse1', 'Ward A').post(`/api/patients/${id}/transfer`).send({ ward: 'Ward B', bed: 'Bed 1', reason: 'Needs isolation' });
  assert.equal(tr.status, 200);
  const re = await api('nurse1', 'Ward B').post(`/api/patients/${id}/reissue-token`).send({ reason: 'NFC tag damaged' });
  assert.equal(re.status, 201);
  assert.notEqual(re.body.token, adm.body.token);
  assert.equal((await api('nurse1').get(`/api/scan/${adm.body.token}`)).status, 410);
  assert.equal((await api('nurse1').get(`/api/scan/${re.body.token}`)).body.patient.ward, 'Ward B');
  const dis = await api('doctor1', 'Ward B').post(`/api/patients/${id}/discharge`).send({ notes: 'Well' });
  assert.equal(dis.status, 200);
  assert.equal((await api('nurse1').get(`/api/scan/${re.body.token}`)).status, 410, 'token dies with the admission');
  const prof = await api('nurse1').get(`/api/patients/${id}`);
  const moves = prof.body.timeline.filter((t) => t.type === 'movement').map((t) => t.data.action);
  assert.deepEqual(moves, ['admit', 'transfer', 'discharge']);
  for (const a of ['admit', 'issue_nfc', 'transfer', 'reissue_token', 'discharge']) assert.ok(db.get('SELECT id FROM audit_log WHERE action = ? AND patient_id = ?', a, id), a);
});

test('role permissions: reception cannot see clinical data or add records; every role sees allergies', async () => {
  for (const u of ['reception1', 'nurse1', 'doctor1', 'lab1', 'admin']) {
    const prof = await api(u).get(`/api/patients/${P.mohammed}`);
    assert.equal(prof.status, 200, u);
    assert.equal(prof.body.patient.allergy_status, 'known', u);
    assert.match(prof.body.patient.allergies, /Penicillin/, u);
    const scan = await api(u).get(`/api/scan/${tokenFor('mohammed').token}`);
    assert.match(scan.body.patient.allergies, /Penicillin/, u);
  }
  const rec = await api('reception1', 'Reception').get(`/api/patients/${P.mohammed}`);
  assert.equal(rec.body.clinical_visible, false);
  assert.equal(rec.body.lab_tests.length, 0);
  assert.ok(rec.body.timeline.every((t) => t.type === 'movement'));
  assert.equal(rec.body.latest_vitals, null);
  const scanRec = await api('reception1', 'Reception').get(`/api/scan/${tokenFor('mohammed').token}`);
  assert.equal(scanRec.body.patient.lab_tests, undefined);
  const nurse = await api('nurse1').get(`/api/patients/${P.mohammed}`);
  assert.ok(nurse.body.lab_tests.length > 0);
  assert.ok(nurse.body.timeline.some((t) => t.type === 'note'));
  const add = await api('reception1', 'Reception').post(`/api/patients/${P.mohammed}/records`).send({ type: 'note', data: { text: 'x' }, override_reason: 'testing role check' });
  assert.equal(add.status, 403);
  const labVitals = await api('lab1', 'Lab').post(`/api/patients/${P.mohammed}/records`).send({ type: 'vitals', data: { pulse: 70 }, override_reason: 'testing role check' });
  assert.equal(labVitals.status, 403);
  const reg = await api('nurse1').post('/api/patients').send({});
  assert.equal(reg.status, 403);
  for (const u of ['reception1', 'nurse1', 'doctor1', 'lab1']) assert.equal((await api(u).get('/api/audit')).status, 403, u);
  assert.equal((await api('admin', 'Admin Office').get('/api/audit')).status, 200);
});

test('every endpoint except login and health needs a JWT', async () => {
  const { request, app } = require('./helpers');
  assert.equal((await request(app).get('/api/health')).status, 200);
  for (const url of ['/api/me', '/api/patients', '/api/scan/abc', '/api/audit', '/api/dashboard']) {
    assert.equal((await request(app).get(url)).status, 401, url);
  }
  assert.equal((await request(app).get('/api/me').set('Authorization', 'Bearer not.a.jwt')).status, 401);
});
