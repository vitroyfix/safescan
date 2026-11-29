'use strict';
// Builds patient views with role-based filtering.
// Allergies are ALWAYS included, for every role (safety item).
const { isClinical } = require('../auth');
const { ageFromDob, fullName, nowIso } = require('../util');
const svc = require('./patients');
const recs = require('./records');
const matcher = require('../matcher');
const { buildCareSummary, ruleSummary } = require('./summary');

function lastSeenBy(db, patientId) {
  const r = db.get(
    `SELECT * FROM (
       SELECT u.full_name AS name, u.role AS role, s.station AS station, s.created_at AS at, 'read-back (' || s.readback_mode || ')' AS action
         FROM scan_sessions s JOIN users u ON u.id = s.user_id WHERE s.patient_id = ?
       UNION ALL
       SELECT created_by_name, role, station, created_at, 'added ' || type FROM records WHERE patient_id = ? AND type != 'movement'
     ) ORDER BY at DESC LIMIT 1`,
    patientId, patientId
  );
  return r || null;
}

function allergyBlock(p) {
  return {
    allergy_status: p.allergy_status,
    allergies: p.allergies,
    warning:
      p.allergy_status === 'not_recorded'
        ? 'ALLERGIES NOT RECORDED - ask the patient or guardian before giving any medication'
        : p.allergy_status === 'known'
          ? `ALLERGIC TO: ${p.allergies}`
          : null,
  };
}

function patientDetails(p, user) {
  const base = {
    id: p.id,
    patient_number: p.patient_number,
    name: fullName(p),
    first_name: p.first_name,
    middle_name: p.middle_name,
    last_name: p.last_name,
    sex: p.sex,
    date_of_birth: p.date_of_birth,
    dob_is_estimated: !!p.dob_is_estimated,
    estimated_age_range: p.estimated_age_range,
    age: ageFromDob(p.date_of_birth),
    phone: p.phone,
    national_id_number: p.national_id_number,
    birth_certificate_number: p.birth_certificate_number,
    guardian_name: p.guardian_name,
    guardian_phone: p.guardian_phone,
    next_of_kin_name: p.next_of_kin_name,
    next_of_kin_phone: p.next_of_kin_phone,
    patient_type: p.patient_type,
    status: p.status,
    is_temporary_identity: !!p.is_temporary_identity,
    temporary_label: p.temporary_label,
    found_location: p.found_location,
    brought_by: p.brought_by,
    arrival_time: p.arrival_time,
    identity_notes: p.identity_notes,
    consent_to_store: !!p.consent_to_store,
    data_delete_after: p.data_delete_after,
    anonymised_at: p.anonymised_at,
    is_synthetic: !!p.is_synthetic,
    created_at: p.created_at,
    ...allergyBlock(p),
  };
  return base;
}

// Name alerts relevant to one patient (active today / same ward) for scan + profile.
function alertsFor(db, p) {
  const all = svc.loadMatchablePatients(db);
  const self = all.find((x) => x.id === p.id) || { ...p, aliases: [] };
  const scope = svc.activeTodayIds(db);
  const adm = svc.activeAdmission(db, p.id);
  if (adm) {
    for (const a of db.all('SELECT patient_id FROM admissions WHERE ward = ? AND discharged_at IS NULL', adm.ward)) scope.add(a.patient_id);
  }
  const m = matcher.findMatches(self, all, { nameAlertScope: scope });
  const fmt = (x) => ({ type: x.type, family_kind: x.family_kind, why_flagged: x.why_flagged, what_would_settle_it: x.what_would_settle_it, other: svc.alertSummary(db, x.patient) });
  return {
    name_alerts: m.name_alerts.map(fmt),
    possible_duplicates: m.possible_duplicates.map(fmt),
    family_alerts: m.family_alerts.map(fmt),
  };
}

function linksFor(db, patientId) {
  return db
    .all(
      `SELECT l.*, pu.full_name AS proposed_by_name, cu.full_name AS confirmed_by_name, ru.full_name AS reversed_by_name
       FROM patient_links l
       JOIN users pu ON pu.id = l.proposed_by
       LEFT JOIN users cu ON cu.id = l.confirmed_by
       LEFT JOIN users ru ON ru.id = l.reversed_by
       WHERE l.patient_a = ? OR l.patient_b = ? ORDER BY l.id DESC`,
      patientId, patientId
    )
    .map((l) => {
      const otherId = l.patient_a === patientId ? l.patient_b : l.patient_a;
      const other = db.get('SELECT * FROM patients WHERE id = ?', otherId);
      return { ...l, other: other ? svc.alertSummary(db, other) : null };
    });
}

function currentTokenInfo(db, patientId) {
  const t = svc.currentToken(db, patientId);
  if (!t) return null;
  return { id: t.id, token: t.token, short_code: t.short_code, kind: t.kind, expires_at: t.expires_at, created_at: t.created_at };
}

function buildProfile(db, user, id) {
  const p = svc.getPatient(db, id);
  const clinical = isClinical(user);
  const adm = svc.activeAdmission(db, p.id);
  const admissions = db.all('SELECT id, ward, bed, admitting_doctor, admitted_at, discharged_at, nfc_issued, current_medication FROM admissions WHERE patient_id = ? ORDER BY id DESC', p.id);
  const visits = db.all('SELECT id, created_at, expires_at, voided_at, station FROM visits WHERE patient_id = ? ORDER BY id DESC LIMIT 50', p.id);
  const links = linksFor(db, p.id);

  let records = db.all('SELECT * FROM records WHERE patient_id = ? ORDER BY created_at, id', p.id).map(recs.parse);
  const reviews = new Set(db.all('SELECT record_id FROM record_reviews').map((r) => r.record_id));

  // Records from a reconciled temporary identity: shown only after review.
  const pendingReview = [];
  for (const l of links.filter((x) => x.status === 'confirmed' && x.link_type === 'reconciled_temporary')) {
    const tempId = l.patient_a === p.id ? l.patient_b : l.patient_a;
    const temp = db.get('SELECT * FROM patients WHERE id = ?', tempId);
    if (!temp || !temp.is_temporary_identity || tempId === p.id) continue;
    for (const r of db.all('SELECT * FROM records WHERE patient_id = ? ORDER BY created_at, id', tempId).map(recs.parse)) {
      const tagged = { ...r, from_temporary: temp.temporary_label, from_patient_id: tempId };
      if (!r.review_required || reviews.has(r.id)) records.push({ ...tagged, reviewed: reviews.has(r.id) });
      else pendingReview.push(tagged);
    }
  }
  if (p.is_temporary_identity) {
    records = records.map((r) => ({ ...r, reviewed: reviews.has(r.id) }));
  }
  records.sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id - b.id));

  const byId = new Map(records.map((r) => [r.id, r]));
  const timeline = records.map((r) => ({
    ...r,
    is_correction: !!r.amends_record_id,
    corrects: r.amends_record_id ? { id: r.amends_record_id, type: byId.get(r.amends_record_id)?.type, created_at: byId.get(r.amends_record_id)?.created_at } : null,
  }));
  // Visits, admissions and the scans themselves belong in the journey too.
  const events = [
    ...visits.map((v) => ({ kind: 'visit', at: v.created_at, text: `Visit started${v.station ? ' at ' + v.station : ''}` })),
    ...db
      .all('SELECT s.created_at AS at, s.station, s.readback_mode, u.full_name, u.role FROM scan_sessions s JOIN users u ON u.id = s.user_id WHERE s.patient_id = ?', p.id)
      .map((s) => ({ kind: 'readback', at: s.at, text: `Identity confirmed (${s.readback_mode.replace('_', ' ')})`, by: s.full_name, role: s.role, station: s.station })),
  ];

  const visibleTimeline = clinical ? timeline : timeline.filter((r) => r.type === 'movement');
  const labs = recs.labTests(records);
  const latestVitals = [...records].reverse().find((r) => r.type === 'vitals' && !r.from_temporary) || null;

  const session = recs.validScanSession(db, user, p.id);
  return {
    patient: patientDetails(p, user),
    clinical_visible: clinical,
    aliases: db.all('SELECT * FROM patient_aliases WHERE patient_id = ? ORDER BY id', p.id),
    identity_sources: db.all('SELECT s.*, u.full_name AS recorded_by_name FROM identity_sources s LEFT JOIN users u ON u.id = s.recorded_by WHERE s.patient_id = ? ORDER BY s.id', p.id),
    admission: adm ? { id: adm.id, ward: adm.ward, bed: adm.bed, admitting_doctor: adm.admitting_doctor, admitted_at: adm.admitted_at, nfc_issued: !!adm.nfc_issued, current_medication: clinical ? adm.current_medication : undefined } : null,
    admissions: admissions.map((a) => ({ ...a, nfc_issued: !!a.nfc_issued, current_medication: clinical ? a.current_medication : undefined })),
    visits,
    current_token: currentTokenInfo(db, p.id),
    last_seen_by: lastSeenBy(db, p.id),
    timeline: visibleTimeline,
    events,
    lab_tests: clinical ? labs : [],
    latest_vitals: clinical && latestVitals ? { ...latestVitals.data, at: latestVitals.created_at, by: latestVitals.created_by_name } : null,
    links,
    pending_review: clinical ? pendingReview : pendingReview.map((r) => ({ id: r.id, type: r.type, created_at: r.created_at, from_temporary: r.from_temporary })),
    alerts: alertsFor(db, p),
    care_summary: careSummaryWithText(db, user, p),
    my_scan_session: session ? { id: session.id, expires_at: session.expires_at, created_at: session.created_at, readback_mode: session.readback_mode } : null,
    generated_at: nowIso(),
  };
}

// Care summary plus the rule-based text (the AI text is fetched separately, it can be slow).
function careSummaryWithText(db, user, p) {
  const cs = buildCareSummary(db, user, p);
  return { ...cs, summary_text: ruleSummary(cs, p) };
}

// What the mobile app sees after a scan.
function scanSummary(db, user, p) {
  const clinical = isClinical(user);
  const adm = svc.activeAdmission(db, p.id);
  const records = db.all('SELECT * FROM records WHERE patient_id = ? ORDER BY created_at, id', p.id).map(recs.parse);
  const vit = [...records].reverse().find((r) => r.type === 'vitals');
  const alerts = alertsFor(db, p);
  let reconciled = null;
  if (p.is_temporary_identity) {
    const l = db.get("SELECT * FROM patient_links WHERE patient_a = ? AND link_type = 'reconciled_temporary' AND status = 'confirmed' ORDER BY id DESC LIMIT 1", p.id);
    const real = l ? db.get('SELECT * FROM patients WHERE id = ?', l.patient_b) : null;
    if (real) reconciled = { patient_id: real.id, patient_number: real.patient_number, name: fullName(real), ...allergyBlock(real) };
  }
  return {
    reconciled_to: reconciled,
    patient_id: p.id,
    patient_number: p.patient_number,
    name: fullName(p),
    first_name: p.first_name,
    last_name: p.last_name,
    age: ageFromDob(p.date_of_birth),
    date_of_birth: p.date_of_birth,
    dob_is_estimated: !!p.dob_is_estimated,
    estimated_age_range: p.estimated_age_range,
    sex: p.sex,
    is_temporary_identity: !!p.is_temporary_identity,
    temporary_label: p.temporary_label,
    identity_notes: p.is_temporary_identity ? p.identity_notes : undefined,
    guardian_name: p.guardian_name,
    is_minor: matcher.isMinor(p),
    ...allergyBlock(p),
    patient_type: p.patient_type,
    ward: adm ? adm.ward : null,
    bed: adm ? adm.bed : null,
    current_medication: clinical && adm ? adm.current_medication : clinical ? null : undefined,
    last_seen_by: lastSeenBy(db, p.id),
    latest_vitals: clinical && vit ? { ...vit.data, at: vit.created_at, by: vit.created_by_name } : clinical ? null : undefined,
    lab_tests: clinical ? recs.labTests(records).map((l) => ({ id: l.id, test_name: l.test_name, status: l.status, stale: l.stale, flagged: l.flagged, result: l.result, status_since: l.status_since })) : undefined,
    clinical_visible: clinical,
    care_summary: careSummaryWithText(db, user, p),
    name_alert: alerts.name_alerts.length + alerts.possible_duplicates.length > 0,
    name_alerts: [...alerts.possible_duplicates, ...alerts.name_alerts],
    family_alerts: alerts.family_alerts,
    readback_modes: [
      { mode: 'patient', label: 'Patient answered', needs: ['name_confirmed', 'dob_confirmed'] },
      { mode: 'guardian', label: 'Guardian answered', needs: ['name_confirmed', 'dob_confirmed'] },
      { mode: 'band_only', label: 'Band only (unconscious / cannot answer)', needs: ['reason'] },
    ],
  };
}

module.exports = { careSummaryWithText, buildProfile, scanSummary, lastSeenBy, alertsFor, allergyBlock, currentTokenInfo };
