'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { api, db, seeded, tokenFor, request, app } = require('./helpers');
const ai = require('../server/services/ai');

const P = seeded.patients;
const nurse = { id: seeded.users.nurse1.id, role: 'nurse', username: 'nurse1', full_name: 'Joyce Wanjala', station: 'Triage' };

async function confirm(user, key, station) {
  const r = await api(user, station).post(`/api/scan/${tokenFor(key).token}/confirm`).send({ mode: 'patient', name_confirmed: true, dob_confirmed: true });
  assert.equal(r.status, 201, JSON.stringify(r.body));
}

test('scan response carries a care summary: stage, clinicians seen, medication journey', async () => {
  const res = await api('nurse1', 'Ward B').get(`/api/scan/${tokenFor('mary').token}`);
  assert.equal(res.status, 200);
  const cs = res.body.patient.care_summary;
  assert.equal(cs.stage.key, 'admitted');
  assert.match(cs.stage.label, /Ward B/);
  assert.ok(cs.doctors_seen.includes('Dr. Daniel Kiplagat'));
  assert.ok(cs.clinicians.some((c) => c.role === 'pharmacist' && c.name === 'Grace Wairimu'));
  assert.equal(cs.clinicians[0].role, 'doctor', 'doctors are listed first');
  const steps = cs.medications.filter((m) => /Artemether/.test(m.drug)).map((m) => m.action);
  assert.deepEqual(steps.sort(), ['administered', 'dispensed', 'prescribed']);
  assert.match(cs.diagnoses[0].text, /malaria/i);
  assert.match(cs.summary_text, /ALLERGIC TO Penicillin, peanuts/);
});

test('outpatient stages follow the journey: triage -> doctor -> lab -> pharmacy', async () => {
  const stage = async (key) => (await api('doctor1', 'Consultation 1').get(`/api/patients/${P[key]}/care-summary`)).body.stage.key;
  assert.equal(await stage('faith'), 'triage');
  assert.equal(await stage('wanjiru'), 'doctor');
  assert.equal(await stage('mohammed'), 'lab');
  assert.equal(await stage('muhammad'), 'pharmacy');
});

test('pharmacist dispenses (moves the patient on); cannot prescribe; nurse cannot prescribe', async () => {
  await confirm('pharmacist1', 'muhammad', 'Pharmacy');
  const bad = await api('pharmacist1', 'Pharmacy').post(`/api/patients/${P.muhammad}/records`).send({ type: 'medication', data: { drug: 'Amoxicillin', action: 'prescribed' } });
  assert.equal(bad.status, 403);
  const ok = await api('pharmacist1', 'Pharmacy').post(`/api/patients/${P.muhammad}/records`).send({ type: 'medication', data: { drug: 'Amoxicillin', dose: '500 mg' } });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.record.data.action, 'dispensed', 'pharmacist default step is dispensed');
  const cs = (await api('pharmacist1', 'Pharmacy').get(`/api/patients/${P.muhammad}/care-summary`)).body;
  assert.equal(cs.stage.key, 'done');
  await confirm('nurse1', 'muhammad');
  const nursePrescribe = await api('nurse1').post(`/api/patients/${P.muhammad}/records`).send({ type: 'medication', data: { drug: 'Ibuprofen', action: 'prescribed' } });
  assert.equal(nursePrescribe.status, 403);
  // Older mobile clients send given=true: that is "administered"
  const given = await api('nurse1').post(`/api/patients/${P.muhammad}/records`).send({ type: 'medication', data: { drug: 'Amoxicillin', given: true } });
  assert.equal(given.body.record.data.action, 'administered');
});

test('pharmacist is a clinical role and cannot add vitals or lab tests', async () => {
  const prof = await api('pharmacist1', 'Pharmacy').get(`/api/patients/${P.mary}`);
  assert.equal(prof.body.clinical_visible, true);
  await confirm('pharmacist1', 'mary', 'Pharmacy');
  const v = await api('pharmacist1', 'Pharmacy').post(`/api/patients/${P.mary}/records`).send({ type: 'vitals', data: { pulse: 80 } });
  assert.equal(v.status, 403);
});

test('reception sees the stage and who has seen the patient, but no clinical detail', async () => {
  const res = await api('reception1', 'Reception').get(`/api/scan/${tokenFor('mary').token}`);
  const cs = res.body.patient.care_summary;
  assert.equal(cs.stage.key, 'admitted');
  assert.ok(cs.clinicians.length > 0);
  assert.equal(cs.medications, undefined);
  assert.equal(cs.diagnoses, undefined);
  assert.doesNotMatch(cs.summary_text, /malaria|Artemether/i);
});

test('AI summary falls back to rules when no API key is configured', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  ai._reset();
  const res = await api('nurse1').get(`/api/patients/${P.mohammed}/ai-summary`);
  assert.equal(res.status, 200);
  assert.equal(res.body.source, 'rules');
  assert.match(res.body.text, /ALLERGIC TO Penicillin/);
  assert.match(res.body.notice, /No Anthropic API key/);
  assert.ok(db.get("SELECT * FROM audit_log WHERE action = 'ai_summary' AND patient_id = ?", P.mohammed));
  const h = await request(app).get('/api/health');
  assert.equal(h.body.ai_summary.enabled, false);
});

test('AI summary uses Claude when available, sends only de-identified facts, and caches', async () => {
  ai._reset();
  const calls = [];
  const fake = {
    beta: {
      messages: {
        create: async (params) => {
          calls.push(params);
          return { stop_reason: 'end_turn', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Admitted on Ward B with malaria; AL given.' }] };
        },
      },
    },
  };
  const p = db.get('SELECT * FROM patients WHERE id = ?', P.mary);
  const r1 = await ai.handoverSummary(db, nurse, p, { client: fake });
  assert.equal(r1.source, 'ai');
  assert.equal(r1.text, 'Admitted on Ward B with malaria; AL given.');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, 'claude-opus-5-5');
  assert.deepEqual(calls[0].output_config, { effort: 'low' });
  assert.equal(calls[0].fallbacks, 'default');
  const sent = JSON.stringify(calls[0].messages);
  for (const secret of [p.first_name, p.last_name, p.patient_number, p.phone, p.date_of_birth]) {
    if (secret) assert.ok(!sent.includes(secret), `sent ${secret} to the AI service`);
  }
  assert.ok(sent.includes('Artemether'), 'clinical facts are sent');
  // Same facts -> cached, no second call
  const r2 = await ai.handoverSummary(db, nurse, p, { client: fake });
  assert.equal(r2.cached, true);
  assert.equal(calls.length, 1);
  // refresh forces a new call
  await ai.handoverSummary(db, nurse, p, { client: fake, refresh: true });
  assert.equal(calls.length, 2);
});

test('AI refusal or error falls back to the rule-based summary', async () => {
  ai._reset();
  const p = db.get('SELECT * FROM patients WHERE id = ?', P.peter1);
  const refusing = { beta: { messages: { create: async () => ({ stop_reason: 'refusal', content: [] }) } } };
  const r = await ai.handoverSummary(db, nurse, p, { client: refusing });
  assert.equal(r.source, 'rules');
  assert.match(r.notice, /declined/);
  const failing = { beta: { messages: { create: async () => { throw new Error('boom'); } } } };
  const r2 = await ai.handoverSummary(db, nurse, p, { client: failing, refresh: true });
  assert.equal(r2.source, 'rules');
  assert.match(r2.text, /Admitted/);
});

test('doctors, nurses and pharmacists can update patient details; lab cannot', async () => {
  const n = await api('nurse1').put(`/api/patients/${P.ahmed}`).send({ next_of_kin_name: 'Halima Omar', next_of_kin_phone: '0712999888' });
  assert.equal(n.status, 200, JSON.stringify(n.body));
  assert.equal(n.body.changes.next_of_kin_name.to, 'Halima Omar');
  const ph = await api('pharmacist1', 'Pharmacy').put(`/api/patients/${P.ahmed}`).send({ allergy_status: 'known', allergies: 'Ibuprofen (NSAIDs), sulfa' });
  assert.equal(ph.status, 200);
  const d = await api('doctor1').put(`/api/patients/${P.ahmed}`).send({ phone: '0712000099' });
  assert.equal(d.status, 200);
  const lab = await api('lab1', 'Lab').put(`/api/patients/${P.ahmed}`).send({ phone: '0712000098' });
  assert.equal(lab.status, 403);
  assert.ok(db.get("SELECT * FROM audit_log WHERE action = 'update_patient' AND user_name = 'pharmacist1'"));
});

test('older databases are migrated to allow the pharmacist role, keeping every user', () => {
  const dbmod = require('../server/db');
  const os = require('os');
  const path = require('path');
  const fs = require('fs');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'safescan-mig-')), 'old.db');
  const { DatabaseSync } = require('node:sqlite');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('reception','nurse','doctor','lab','admin')), must_change_password INTEGER NOT NULL DEFAULT 1,
    active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT 'x');
    INSERT INTO users (username, password_hash, full_name, role) VALUES ('nurse9', 'h', 'Old Nurse', 'nurse');`);
  old.close();
  const db2 = dbmod.open(file);
  db2.run("INSERT INTO users (username, password_hash, full_name, role) VALUES ('pharm9', 'h', 'New Pharmacist', 'pharmacist')");
  assert.equal(db2.get('SELECT COUNT(*) AS n FROM users').n, 2);
  assert.equal(db2.get("SELECT full_name FROM users WHERE username = 'nurse9'").full_name, 'Old Nurse');
  db2.close();
});
