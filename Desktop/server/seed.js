'use strict';
// Synthetic demo data. ALL names, numbers and records are invented.
// `npm run seed` wipes the database and reloads this.
const fs = require('fs');
const bcrypt = require('bcryptjs');
const config = require('./config');
const dbmod = require('./db');
const svc = require('./services/patients');

const hoursAgo = (h) => new Date(Date.now() - h * 3600000).toISOString();
const daysAgo = (d) => hoursAgo(d * 24);

const USERS = [
  ['reception1', 'Mercy Achieng', 'reception'],
  ['nurse1', 'Joyce Wanjala', 'nurse'],
  ['nurse2', 'Hellen Mutiso', 'nurse'],
  ['doctor1', 'Dr. Daniel Kiplagat', 'doctor'],
  ['lab1', 'Brian Odera', 'lab'],
  ['pharmacist1', 'Grace Wairimu', 'pharmacist'],
  ['admin', 'System Administrator', 'admin'],
];

function seed(db) {
  const hash = bcrypt.hashSync('demo1234', 10);
  const users = {};
  db.tx(() => {
    for (const [username, full_name, role] of USERS) {
      const id = db.run('INSERT INTO users (username, password_hash, full_name, role, must_change_password) VALUES (?,?,?,?,1)', username, hash, full_name, role).lastInsertRowid;
      users[username] = { id, username, full_name, role, station: role === 'reception' ? 'Reception' : role === 'lab' ? 'Lab' : role === 'admin' ? 'Admin Office' : role === 'pharmacist' ? 'Pharmacy' : 'Triage' };
    }
  });
  const U = users;

  const P = {}; // key -> patient id
  function add(key, data, opts = {}) {
    const user = opts.by || U.reception1;
    const id = svc.insertPatient(db, user, { allergy_status: 'none_known', consent_to_store: 1, ...data }, { is_synthetic: true, created_at: opts.created_at || daysAgo(opts.registeredDaysAgo || 0), ...(opts.extra || {}) });
    P[key] = id;
    if (opts.visitToday !== false) svc.createVisit(db, user, id);
    if (opts.oldVisitDaysAgo) svc.createVisit(db, user, id, { createdAt: daysAgo(opts.oldVisitDaysAgo), expiresAt: daysAgo(opts.oldVisitDaysAgo - 0.5) });
    return id;
  }

  function admit(key, ward, bed, doctor, meds, hours, by = U.nurse1) {
    const pid = P[key];
    const at = hoursAgo(hours);
    const admId = db.run('INSERT INTO admissions (patient_id, ward, bed, admitting_doctor, admitted_at, current_medication, nfc_issued, created_by) VALUES (?,?,?,?,?,?,1,?)', pid, ward, bed, doctor, at, meds, by.id).lastInsertRowid;
    const t = svc.createToken(db, by, { patientId: pid, admissionId: admId, kind: 'admission', createdAt: at });
    db.run('UPDATE admissions SET scan_token = ? WHERE id = ?', t.token, admId);
    db.run("UPDATE patients SET patient_type = 'inpatient' WHERE id = ?", pid);
    rec(key, 'movement', { action: 'admit', ward, bed, admitting_doctor: doctor }, by, hours);
    return admId;
  }

  function rec(key, type, data, by, hours, extra = {}) {
    return db.run(
      `INSERT INTO records (patient_id, type, data, amends_record_id, recorded_without_scan, override_reason, review_required, created_by, created_by_name, role, station, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      P[key], type, JSON.stringify(data), extra.amends || null, extra.override ? 1 : 0, extra.override || null, extra.review ? 1 : 0,
      by.id, by.full_name, by.role, extra.station || by.station, hoursAgo(hours)
    ).lastInsertRowid;
  }

  function seen(key, by, hours, mode = 'patient', station) {
    const at = hoursAgo(hours);
    db.run(
      `INSERT INTO scan_sessions (user_id, patient_id, station, readback_mode, name_confirmed, dob_confirmed, reason, created_at, expires_at)
       VALUES (?,?,?,?,1,?,?,?,?)`,
      by.id, P[key], station || by.station, mode, mode === 'band_only' ? 0 : 1, mode === 'band_only' ? 'Patient asleep' : null, at, new Date(Date.parse(at) + 10 * 60000).toISOString()
    );
    db.run("INSERT INTO audit_log (user_id, user_name, station, action, patient_id, detail, created_at) VALUES (?,?,?,'scan',?,?,?)", by.id, by.username, station || by.station, P[key], JSON.stringify({ seeded: true, readback: mode }), at);
  }

  db.tx(() => {
    // --- The required confusable pair: different DOBs and phones -> NAME ALERT
    add('mohammed', { first_name: 'Mohammed', middle_name: 'Ali', last_name: 'Hassan', sex: 'male', date_of_birth: '1985-03-14', phone: '0712345601', national_id_number: '23456781', allergy_status: 'known', allergies: 'Penicillin', next_of_kin_name: 'Amina Hassan', next_of_kin_phone: '0712345699' }, { registeredDaysAgo: 400 });
    add('muhammad', { first_name: 'Muhammad', middle_name: 'Aly', last_name: 'Hasan', sex: 'male', date_of_birth: '1992-07-02', phone: '0722345602', national_id_number: '29876543' }, { registeredDaysAgo: 120 });

    // --- Close-but-distinct names: child Wanjiru vs adult Wanjiku
    add('wanjiru', { first_name: 'Wanjiru', last_name: 'Kamau', sex: 'female', date_of_birth: '2019-05-10', guardian_name: 'Grace Nyambura Kamau', guardian_phone: '0733456703', birth_certificate_number: 'BC2019114522' }, { registeredDaysAgo: 30 });
    add('wanjiku', { first_name: 'Wanjiku', last_name: 'Kamau', sex: 'female', date_of_birth: '1990-11-21', phone: '0711223304', national_id_number: '27711223', allergy_status: 'known', allergies: 'Sulfonamides (sulfa drugs)' }, { registeredDaysAgo: 200 });

    // --- Exactly the same name, different DOBs
    add('peter1', { first_name: 'Peter', middle_name: 'Otieno', last_name: 'Ochieng', sex: 'male', date_of_birth: '1978-01-05', phone: '0700111205', national_id_number: '12345605', allergy_status: 'known', allergies: 'Penicillin, latex' }, { registeredDaysAgo: 5, visitToday: false });
    add('peter2', { first_name: 'Peter', middle_name: 'Otieno', last_name: 'Ochieng', sex: 'male', date_of_birth: '1996-09-30', phone: '0700999206', national_id_number: '33345606' }, { registeredDaysAgo: 60 });

    // --- Twins (same DOB, same guardian phone)
    add('baraka', { first_name: 'Baraka', last_name: 'Mwangi', sex: 'male', date_of_birth: '2021-02-14', guardian_name: 'Esther Wangari Mwangi', guardian_phone: '0745678907', birth_certificate_number: 'BC2021300117', allergy_status: 'known', allergies: 'Peanuts' });
    add('neema', { first_name: 'Neema', last_name: 'Mwangi', sex: 'female', date_of_birth: '2021-02-14', guardian_name: 'Esther Wangari Mwangi', guardian_phone: '0745678907', birth_certificate_number: 'BC2021300118' });

    // --- Siblings sharing a guardian phone
    add('amani', { first_name: 'Amani', last_name: 'Njoroge', sex: 'male', date_of_birth: '2016-08-03', guardian_name: 'Joseph Njoroge', guardian_phone: '0756789009', birth_certificate_number: 'BC2016200451' }, { registeredDaysAgo: 700 });
    add('imani', { first_name: 'Imani', last_name: 'Njoroge', sex: 'female', date_of_birth: '2018-12-19', guardian_name: 'Joseph Njoroge', guardian_phone: '0756789009', birth_certificate_number: 'BC2018220993' }, { registeredDaysAgo: 700 });

    // --- Elderly, estimated DOB, allergies NOT recorded
    add('kiprotich', { first_name: 'Kiprotich', last_name: 'Sang', sex: 'male', date_of_birth: '1941-01-01', dob_is_estimated: 1, estimated_age_range: '80-90', phone: '0767000011', next_of_kin_name: 'Daniel Kiprop Sang', next_of_kin_phone: '0767000099', allergy_status: 'not_recorded' }, { registeredDaysAgo: 3, visitToday: false });

    // --- Real record that the unidentified patient may turn out to be
    add('mutua', { first_name: 'James', middle_name: 'Mutua', last_name: 'Kilonzo', sex: 'male', date_of_birth: '1988-04-12', phone: '0778123413', national_id_number: '25500113', allergy_status: 'known', allergies: 'Codeine' }, { registeredDaysAgo: 900, visitToday: false, oldVisitDaysAgo: 400 });

    // --- More synthetic patients
    add('gurpreet', { first_name: 'Gurpreet', last_name: 'Kaur', sex: 'female', date_of_birth: '1975-06-18', phone: '0712000014', allergy_status: 'known', allergies: 'Sulfa drugs' }, { registeredDaysAgo: 2, visitToday: false });
    add('harjeet', { first_name: 'Harjeet', middle_name: 'Singh', last_name: 'Sandhu', sex: 'male', date_of_birth: '1968-10-09', phone: '0712000015', national_id_number: '10203015', allergy_status: 'known', allergies: 'Aspirin' }, { registeredDaysAgo: 50 });
    add('fatuma', { first_name: 'Fatuma', middle_name: 'Abdi', last_name: 'Hussein', sex: 'female', date_of_birth: '2001-04-27', phone: '0712000016', national_id_number: '38811016' }, { registeredDaysAgo: 10 });
    add('mary', { first_name: 'Mary', middle_name: 'Achieng', last_name: 'Otieno', sex: 'female', date_of_birth: '1983-12-01', phone: '0712000017', allergy_status: 'known', allergies: 'Penicillin, peanuts' }, { registeredDaysAgo: 1, visitToday: false });
    add('brian', { first_name: 'Brian', last_name: 'Kipchoge', sex: 'male', date_of_birth: '2014-03-22', guardian_name: 'Ruth Jepkosgei Kipchoge', guardian_phone: '0788000018', birth_certificate_number: 'BC2014104422' }, { registeredDaysAgo: 300 });
    add('zawadi', { first_name: 'Zawadi', last_name: 'Wairimu', sex: 'female', date_of_birth: '2023-09-05', guardian_name: 'Lucy Wairimu Gitau', guardian_phone: '0788000019', birth_certificate_number: 'BC2023500771', allergy_status: 'known', allergies: 'Egg' });
    add('samuel', { first_name: 'Samuel', middle_name: 'Kariuki', last_name: 'Ndungu', sex: 'male', date_of_birth: '1959-07-15', phone: '0712000020', national_id_number: '05512020' }, { registeredDaysAgo: 3, visitToday: false, oldVisitDaysAgo: 3 });
    add('faith', { first_name: 'Faith', middle_name: 'Wambui', last_name: 'Njeri', sex: 'female', date_of_birth: '1999-02-11', phone: '0712000021', national_id_number: '36612021' }, { registeredDaysAgo: 15 });
    add('ahmed', { first_name: 'Ahmed', middle_name: 'Yusuf', last_name: 'Omar', sex: 'male', date_of_birth: '1980-08-08', phone: '0712000022', national_id_number: '22812022', allergy_status: 'known', allergies: 'Ibuprofen (NSAIDs)' }, { registeredDaysAgo: 80 });
    add('lucy', { first_name: 'Lucy', last_name: 'Chebet', sex: 'female', date_of_birth: '1994-05-30', phone: '0712000023', national_id_number: '31512023' }, { registeredDaysAgo: 1, visitToday: false });
    add('abdullahi', { first_name: 'Abdullahi', middle_name: 'Hassan', last_name: 'Ali', sex: 'male', date_of_birth: '1970-01-19', phone: '0712000025', national_id_number: '13312025' }, { registeredDaysAgo: 40 });
    // No consent to store: temporary record, anonymised after 30 days
    add('kevin', { first_name: 'Kevin', last_name: 'Omondi', sex: 'male', date_of_birth: '2004-06-06', phone: '0712000024', consent_to_store: 0 }, { registeredDaysAgo: 0 });
    // No consent, retention already passed: the consent job anonymises this one
    add('dennis', { first_name: 'Dennis', last_name: 'Barasa', sex: 'male', date_of_birth: '1987-03-03', phone: '0712000026', consent_to_store: 0 }, { registeredDaysAgo: 31, visitToday: false, oldVisitDaysAgo: 31, extra: { data_delete_after: daysAgo(1) } });

    // --- Unidentified patient brought in by a passer-by
    const unk = svc.insertPatient(db, U.nurse1, { sex: 'male', estimated_age_range: '30-40', allergy_status: 'not_recorded', identity_notes: 'Scar on left forearm, short beard, blue denim jacket, black jeans, no ID or phone on him.', consent_to_store: 1 }, {
      is_synthetic: true, is_temporary_identity: true, temporary_label: 'Unknown Male 1', found_location: 'Thika Road near Roysambu footbridge', brought_by: 'Passer-by (taxi driver), phone 0700000000', arrival_time: hoursAgo(5), created_at: hoursAgo(5),
      identity_source: 'Observed by triage nurse on arrival',
    });
    P.unknown = unk;
    db.run("INSERT INTO counters (name, value) VALUES ('unknown_male', 1) ON CONFLICT(name) DO UPDATE SET value = 1");
    svc.createVisit(db, U.nurse1, unk, { createdAt: hoursAgo(5) });
  });

  db.tx(() => {
    // Admissions (inpatients, NFC tags already issued)
    admit('peter1', 'Ward A', 'Bed 4', 'Dr. Daniel Kiplagat', 'Ceftriaxone 1 g IV once daily; Paracetamol 1 g 8-hourly', 50);
    admit('kiprotich', 'Ward B', 'Bed 2', 'Dr. Daniel Kiplagat', 'Amlodipine 5 mg once daily', 70);
    admit('gurpreet', 'Ward A', 'Bed 7', 'Dr. Daniel Kiplagat', 'Metformin 500 mg twice daily', 40);
    admit('mary', 'Ward B', 'Bed 5', 'Dr. Daniel Kiplagat', 'Artemether-lumefantrine (AL) as per protocol', 20);
    admit('lucy', 'Maternity', 'Bed 1', 'Dr. Daniel Kiplagat', 'Ferrous sulphate 200 mg daily', 18);

    // Vitals
    rec('peter1', 'vitals', { temperature: 38.4, bp_systolic: 128, bp_diastolic: 82, pulse: 96, weight: 74 }, U.nurse1, 30, { station: 'Ward A' });
    rec('peter1', 'vitals', { temperature: 37.6, bp_systolic: 124, bp_diastolic: 80, pulse: 88, weight: 74 }, U.nurse2, 6, { station: 'Ward A' });
    rec('mohammed', 'vitals', { temperature: 36.8, bp_systolic: 142, bp_diastolic: 91, pulse: 78, weight: 82 }, U.nurse1, 1.5);
    rec('muhammad', 'vitals', { temperature: 37.1, bp_systolic: 118, bp_diastolic: 76, pulse: 72, weight: 70 }, U.nurse1, 1);
    rec('wanjiru', 'vitals', { temperature: 38.9, pulse: 120, weight: 18 }, U.nurse1, 0.8);
    rec('kiprotich', 'vitals', { temperature: 36.5, bp_systolic: 165, bp_diastolic: 95, pulse: 66, weight: 58 }, U.nurse2, 8, { station: 'Ward B' });
    rec('mary', 'vitals', { temperature: 39.2, bp_systolic: 110, bp_diastolic: 70, pulse: 104, weight: 61 }, U.nurse1, 4, { station: 'Ward B' });
    rec('unknown', 'vitals', { temperature: 36.2, bp_systolic: 100, bp_diastolic: 60, pulse: 110 }, U.nurse1, 4.8, { station: 'Casualty', review: true });
    rec('unknown', 'note', { text: 'Responds to voice, confused. Laceration to scalp cleaned and dressed. No ID found.' }, U.doctor1, 4.5, { station: 'Casualty', review: true });

    // Lab tests: STALE one stuck in processing > 24h
    const fbc = rec('peter1', 'lab_test', { test_name: 'Full blood count', status: 'ordered' }, U.doctor1, 40, { station: 'Ward A' });
    rec('peter1', 'lab_test', { test_name: 'Full blood count', status: 'sample_taken' }, U.nurse1, 39, { station: 'Ward A', amends: fbc });
    rec('peter1', 'lab_test', { test_name: 'Full blood count', status: 'processing' }, U.lab1, 36, { station: 'Lab', amends: fbc });
    const mps = rec('mary', 'lab_test', { test_name: 'Malaria parasites (BS for MPs)', status: 'ordered' }, U.doctor1, 5, { station: 'Ward B' });
    rec('mary', 'lab_test', { test_name: 'Malaria parasites (BS for MPs)', status: 'sample_taken' }, U.nurse1, 4.5, { station: 'Ward B', amends: mps });
    rec('mary', 'lab_test', { test_name: 'Malaria parasites (BS for MPs)', status: 'resulted', result: 'P. falciparum seen, 2+', flagged: true }, U.lab1, 3, { station: 'Lab', amends: mps });
    rec('mohammed', 'lab_test', { test_name: 'Random blood sugar', status: 'ordered' }, U.doctor1, 1, { station: 'Consultation 1' });
    const ua = rec('gurpreet', 'lab_test', { test_name: 'HbA1c', status: 'ordered' }, U.doctor1, 30, { station: 'Ward A' });
    rec('gurpreet', 'lab_test', { test_name: 'HbA1c', status: 'resulted', result: '8.1 %', flagged: true }, U.lab1, 20, { station: 'Lab', amends: ua });

    // Notes / medication
    rec('mohammed', 'note', { text: 'Headache for 3 days. BP elevated. Review in consultation.' }, U.nurse1, 1.4);
    rec('peter1', 'medication', { drug: 'Paracetamol', dose: '1 g', route: 'oral', frequency: '8-hourly', action: 'administered', given: true }, U.nurse2, 6, { station: 'Ward A' });
    rec('peter1', 'note', { text: 'Community-acquired pneumonia, right lower lobe.', category: 'diagnosis' }, U.doctor1, 48, { station: 'Ward A' });
    rec('peter1', 'medication', { drug: 'Ceftriaxone', dose: '1 g', route: 'IV', frequency: 'once daily', action: 'prescribed', given: false }, U.doctor1, 48, { station: 'Ward A' });
    rec('peter1', 'medication', { drug: 'Ceftriaxone', dose: '1 g', route: 'IV', frequency: 'once daily', action: 'dispensed', given: false }, U.pharmacist1, 47, { station: 'Pharmacy' });
    rec('peter1', 'medication', { drug: 'Ceftriaxone', dose: '1 g', route: 'IV', frequency: 'once daily', action: 'administered', given: true }, U.nurse1, 30, { station: 'Ward A' });
    // Outpatient journey today: triage -> doctor -> lab ordered (waiting for result)
    rec('mohammed', 'note', { text: 'Suspected hypertension (stage 1). Recheck BP in 2 weeks; random blood sugar ordered.', category: 'diagnosis' }, U.doctor1, 1.1, { station: 'Consultation 1' });
    // Malaria inpatient: diagnosis, prescription, dispensed, given
    rec('mary', 'note', { text: 'Uncomplicated P. falciparum malaria.', category: 'diagnosis' }, U.doctor1, 2.8, { station: 'Ward B' });
    rec('mary', 'medication', { drug: 'Artemether-lumefantrine (AL)', dose: '4 tablets', route: 'oral', frequency: 'twice daily for 3 days', action: 'prescribed', given: false }, U.doctor1, 2.8, { station: 'Ward B' });
    rec('mary', 'medication', { drug: 'Artemether-lumefantrine (AL)', dose: '4 tablets', route: 'oral', frequency: 'twice daily for 3 days', action: 'dispensed', given: false }, U.pharmacist1, 2.5, { station: 'Pharmacy' });
    rec('mary', 'medication', { drug: 'Artemether-lumefantrine (AL)', dose: '4 tablets', route: 'oral', frequency: 'twice daily for 3 days', action: 'administered', given: true }, U.nurse1, 2, { station: 'Ward B' });
    // Outpatient seen by the doctor, prescription waiting at the pharmacy
    rec('muhammad', 'note', { text: 'Acute tonsillitis.', category: 'diagnosis' }, U.doctor1, 0.7, { station: 'Consultation 2' });
    rec('muhammad', 'medication', { drug: 'Amoxicillin', dose: '500 mg', route: 'oral', frequency: '8-hourly for 5 days', action: 'prescribed', given: false }, U.doctor1, 0.7, { station: 'Consultation 2' });
    rec('kiprotich', 'note', { text: 'Patient hard of hearing. Son (next of kin) confirms identity at visiting hours.' }, U.nurse2, 9, { station: 'Ward B' });
    rec('ahmed', 'vitals', { temperature: 36.7, bp_systolic: 130, bp_diastolic: 84, pulse: 70, weight: 88 }, U.nurse1, 2, { override: 'Scanner battery flat; identity confirmed verbally with ID card' });

    // Read-back history ("last seen by")
    seen('mohammed', U.nurse1, 1.5, 'patient', 'Triage');
    seen('muhammad', U.nurse1, 1, 'patient', 'Triage');
    seen('wanjiru', U.nurse1, 0.8, 'guardian', 'Triage');
    seen('peter1', U.nurse2, 6, 'patient', 'Ward A');
    seen('kiprotich', U.nurse2, 8, 'band_only', 'Ward B');
    seen('mary', U.lab1, 4.5, 'patient', 'Ward B');
    seen('unknown', U.nurse1, 4.8, 'band_only', 'Casualty');

    // Pending reconciliation: nurse1 proposes, a DIFFERENT person must confirm
    db.run(
      `INSERT INTO patient_links (patient_a, patient_b, link_type, proposed_by, status, reason, created_at) VALUES (?,?,'reconciled_temporary',?,'proposed',?,?)`,
      P.unknown, P.mutua, U.nurse1.id, 'Wife (Ann Mueni, phone 0778000013) arrived and described the forearm scar and blue jacket; she says he is James Mutua Kilonzo.', hoursAgo(1)
    );
    db.run("INSERT INTO identity_sources (patient_id, field, value, source, recorded_by, created_at) VALUES (?, 'proposed_identity', 'James Mutua Kilonzo', 'Ann Mueni (says she is his wife), in person at Casualty', ?, ?)", P.unknown, U.nurse1.id, hoursAgo(1));
    db.run("INSERT INTO audit_log (user_id, user_name, station, action, patient_id, detail, created_at) VALUES (?,?,?,'propose_link',?,?,?)", U.nurse1.id, 'nurse1', 'Casualty', P.unknown, JSON.stringify({ seeded: true, with: P.mutua }), hoursAgo(1));

    // One alias (married name)
    db.run("INSERT INTO patient_aliases (patient_id, alias_name, reason, created_at) VALUES (?, 'Lucy Chebet Kirui', 'marriage', ?)", P.lucy, daysAgo(1));

    // A historical near-miss so the dashboard is not empty
    db.run("INSERT INTO near_misses (user_id, station, patient_id, kind, detail, created_at) VALUES (?, 'Triage', ?, 'failed_readback', 'Patient gave a different date of birth at read-back (seeded example)', ?)", U.nurse1.id, P.muhammad, daysAgo(2));
  });

  return { users: U, patients: P };
}

// CLI: wipe and reseed.
if (require.main === module) {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(config.dbFile + suffix, { force: true });
    } catch (e) {
      console.error(`Could not delete ${config.dbFile + suffix}. Stop the running SafeScan server first.`);
      process.exit(1);
    }
  }
  const db = dbmod.open();
  dbmod.setDb(db);
  const r = seed(db);
  const n = db.get('SELECT COUNT(*) AS n FROM patients').n;
  console.log(`Seeded ${Object.keys(r.users).length} users and ${n} synthetic patients into ${config.dbFile}`);
  console.log('Logins: reception1, nurse1, nurse2, doctor1, lab1, admin  /  password: demo1234');
  db.close();
}

// Adds any demo login missing from an existing database (never changes existing users).
function ensureDemoUsers(db) {
  const added = [];
  let hash = null;
  for (const [username, full_name, role] of USERS) {
    if (db.get('SELECT id FROM users WHERE username = ?', username)) continue;
    hash = hash || bcrypt.hashSync('demo1234', 10);
    db.run('INSERT INTO users (username, password_hash, full_name, role, must_change_password) VALUES (?,?,?,?,1)', username, hash, full_name, role);
    added.push(username);
  }
  return added;
}

module.exports = { seed, USERS, ensureDemoUsers };
