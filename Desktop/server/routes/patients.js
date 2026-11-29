'use strict';
const express = require('express');
const QRCode = require('qrcode');
const config = require('../config');
const { getDb } = require('../db');
const { requireRole } = require('../auth');
const svc = require('../services/patients');
const profile = require('../services/profile');
const matcher = require('../matcher');
const recs = require('../services/records');
const ai = require('../services/ai');
const { audit, wrap, HttpError, nowIso, startOfToday, normalisePhone, normaliseShortCode, fullName, ageFromDob } = require('../util');

const r = express.Router();
const ALL = ['reception', 'nurse', 'doctor', 'lab', 'pharmacist', 'admin'];

// ---- registration
r.post(
  '/patients',
  requireRole('reception', 'admin'),
  wrap((req, res) => {
    const db = getDb();
    const body = req.body || {};
    const input = svc.normaliseInput(body);
    if (body.consent_to_store === undefined) input.consent_to_store = undefined;
    const errors = svc.validateRegistration(input);
    if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields', 'VALIDATION', { fields: errors });

    const created = db.tx(() => {
      const id = svc.insertPatient(db, req.user, input, { identity_source: body.identity_source });
      const visit = svc.createVisit(db, req.user, id);
      audit(req.user, 'create_patient', id, { consent_to_store: !!input.consent_to_store });
      return { id, visit };
    });
    const p = svc.getPatient(db, created.id);
    res.status(201).json({ patient_id: p.id, patient_number: p.patient_number, temporary_record: !p.consent_to_store, data_delete_after: p.data_delete_after, visit: created.visit });
  })
);

// ---- search: exact identifiers first, then fuzzy names. Never auto-selects.
r.get(
  '/patients',
  requireRole(...ALL),
  wrap((req, res) => {
    const db = getDb();
    const q = String(req.query.q || '').trim().slice(0, 100);
    const summarise = (p, match_type, score) => ({
      ...svc.alertSummary(db, p),
      match_type,
      score,
      patient_type: p.patient_type,
      status: p.status,
      allergy_status: p.allergy_status,
      allergies: p.allergies,
    });
    if (!q) {
      const ids = [...svc.activeTodayIds(db)];
      const rows = ids.length ? db.all(`SELECT * FROM patients WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY id DESC`, ...ids) : [];
      return res.json({ q, results: rows.map((p) => summarise(p, 'active_today', 1)) });
    }
    audit(req.user, 'search', null, { q });
    const exactRows = [];
    const seen = new Set();
    const pushExact = (rows, how) => {
      for (const p of rows) if (!seen.has(p.id)) {
        seen.add(p.id);
        exactRows.push(summarise(p, how, 1));
      }
    };
    const up = q.toUpperCase().replace(/\s/g, '');
    pushExact(db.all('SELECT * FROM patients WHERE upper(patient_number) = ? OR upper(patient_number) LIKE ?', up, `%-${up.replace(/^0+/, '').padStart(6, '0')}`), 'patient_number');
    const phone = normalisePhone(q);
    if (phone && phone.replace(/\D/g, '').length >= 9) pushExact(db.all('SELECT * FROM patients WHERE phone = ? OR guardian_phone = ? OR next_of_kin_phone = ?', phone, phone, phone), 'phone');
    pushExact(db.all('SELECT * FROM patients WHERE upper(national_id_number) = ? OR upper(birth_certificate_number) = ?', up, up), 'id_number');
    const sc = normaliseShortCode(q);
    if (sc) pushExact(db.all('SELECT p.* FROM scan_tokens t JOIN patients p ON p.id = t.patient_id WHERE t.short_code = ?', sc), 'receipt_code');

    const fuzzy = [];
    if (/[a-z]/i.test(q)) {
      for (const p of svc.loadMatchablePatients(db)) {
        if (seen.has(p.id)) continue;
        const label = p.is_temporary_identity ? `${p.temporary_label || ''}` : '';
        let s = matcher.searchScore(q, p);
        if (!s && label && matcher.normaliseText(label).includes(matcher.normaliseText(q))) s = 0.9;
        if (s >= 0.8) fuzzy.push({ p, s });
      }
      fuzzy.sort((a, b) => b.s - a.s);
    }
    const results = [...exactRows, ...fuzzy.slice(0, 30).map(({ p, s }) => summarise(p, 'name', Math.round(s * 100) / 100))];
    res.json({ q, results });
  })
);

// ---- dashboard: today's numbers, 14-day trends, wards, lab pipeline (clinical roles only)
const DASH_DAYS = 14;
const { CLINICAL_ROLES } = require('../auth');

function dayStarts(n) {
  // Local-midnight boundaries for the last n days, oldest first.
  const out = [];
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d);
    x.setDate(d.getDate() - i);
    out.push(x);
  }
  return out;
}
function bucketByDay(rows, starts) {
  const counts = starts.map(() => 0);
  for (const { created_at } of rows) {
    const t = Date.parse(created_at);
    for (let i = starts.length - 1; i >= 0; i--) {
      if (t >= starts[i].getTime()) {
        counts[i]++;
        break;
      }
    }
  }
  return counts;
}

r.get(
  '/dashboard',
  requireRole(...ALL),
  wrap((req, res) => {
    const db = getDb();
    const starts = dayStarts(DASH_DAYS);
    const since14 = starts[0].toISOString();
    const today = startOfToday();
    const series = (table) => bucketByDay(db.all(`SELECT created_at FROM ${table} WHERE created_at >= ?`, since14), starts);

    const registered = series('patients');
    const visits = series('visits');
    const checks = series('scan_sessions');
    const records = bucketByDay(db.all("SELECT created_at FROM records WHERE created_at >= ? AND type != 'movement'", since14), starts);

    // Arrivals (new visits) per hour today.
    const hourly = Array.from({ length: 24 }, () => 0);
    for (const { created_at } of db.all('SELECT created_at FROM visits WHERE created_at >= ?', today)) hourly[new Date(created_at).getHours()]++;

    // Identity checks today by how the patient was confirmed.
    const modes = { patient: 0, guardian: 0, band_only: 0 };
    for (const r2 of db.all('SELECT readback_mode, COUNT(*) AS n FROM scan_sessions WHERE created_at >= ? GROUP BY readback_mode', today)) modes[r2.readback_mode] = r2.n;

    // Occupied beds per ward (every configured ward, even when empty).
    const occ = new Map(db.all('SELECT ward, COUNT(*) AS n FROM admissions WHERE discharged_at IS NULL GROUP BY ward').map((w) => [w.ward, w.n]));
    const wards = [...new Set([...config.wards, ...occ.keys()])].map((ward) => ({ ward, n: occ.get(ward) || 0 })).sort((x, y) => y.n - x.n || x.ward.localeCompare(y.ward));

    // Lab pipeline: open tests by stage, resulted today, stale (clinical data: clinical roles only).
    let labs = null;
    if (CLINICAL_ROLES.includes(req.user.role)) {
      const tests = recs.labTests(db.all("SELECT * FROM records WHERE type = 'lab_test'").map(recs.parse));
      labs = { ordered: 0, sample_taken: 0, processing: 0, resulted_today: 0, stale: 0, abnormal_today: 0 };
      for (const t of tests) {
        if (t.status === 'resulted') {
          if (t.status_since >= today) {
            labs.resulted_today++;
            if (t.flagged) labs.abnormal_today++;
          }
        } else if (labs[t.status] !== undefined) labs[t.status]++;
        if (t.stale) labs.stale++;
      }
    }

    const recent = db
      .all('SELECT * FROM patients WHERE is_temporary_identity = 0 ORDER BY created_at DESC, id DESC LIMIT 6')
      .map((p) => ({ id: p.id, name: fullName(p), patient_number: p.patient_number, patient_type: p.patient_type, created_at: p.created_at }));

    const last = DASH_DAYS - 1;
    res.json({
      // Flat counts read by the mobile app's Home tab.
      scans_today: db.get("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'scan' AND created_at >= ?", today).n,
      visits_today: visits[last],
      registered_today: registered[last],
      inpatients_admitted: db.get('SELECT COUNT(*) AS n FROM admissions WHERE discharged_at IS NULL').n,
      checks_today: checks[last],
      records_today: records[last],
      days: starts.map((d) => d.toISOString()),
      today: {
        registered: registered[last],
        visits: visits[last],
        checks: checks[last],
        records: records[last],
        overrides: db.get('SELECT COUNT(*) AS n FROM records WHERE recorded_without_scan = 1 AND created_at >= ?', today).n,
      },
      yesterday: { registered: registered[last - 1], visits: visits[last - 1], checks: checks[last - 1], records: records[last - 1] },
      trend: { registered, visits, checks, records },
      hourly,
      checks_by_mode: modes,
      inpatients: db.get('SELECT COUNT(*) AS n FROM admissions WHERE discharged_at IS NULL').n,
      wards,
      labs,
      recent,
    });
  })
);

// ---- profile
r.get(
  '/patients/:id',
  requireRole(...ALL),
  wrap((req, res) => {
    const db = getDb();
    const data = profile.buildProfile(db, req.user, req.params.id);
    audit(req.user, 'view', data.patient.id, null);
    res.json(data);
  })
);

// ---- care summary: stage of care, clinicians seen, medication journey (role-filtered)
r.get(
  '/patients/:id/care-summary',
  requireRole(...ALL),
  wrap((req, res) => {
    const db = getDb();
    const p = svc.getPatient(db, req.params.id);
    res.json(profile.careSummaryWithText(db, req.user, p));
  })
);

// ---- handover summary written by AI when configured, otherwise by rules
r.get(
  '/patients/:id/ai-summary',
  requireRole(...ALL),
  wrap(async (req, res) => {
    const db = getDb();
    const p = svc.getPatient(db, req.params.id);
    if (p.anonymised_at) throw new HttpError(409, 'This record has been anonymised');
    const result = await ai.handoverSummary(db, req.user, p, { refresh: req.query.refresh === '1' });
    audit(req.user, 'ai_summary', p.id, { source: result.source, cached: !!result.cached, model: result.model });
    res.json(result);
  })
);

// ---- update details. Old values are logged.
// Reception, admin, doctors, nurses and pharmacists may edit; lab staff may not.
r.put(
  '/patients/:id',
  requireRole(...ALL),
  wrap((req, res) => {
    const db = getDb();
    const p = svc.getPatient(db, req.params.id);
    if (p.anonymised_at) throw new HttpError(409, 'This record has been anonymised and cannot be edited');
    const body = req.body || {};
    const input = svc.normaliseInput(body);
    const allowed = ['reception', 'admin', 'nurse', 'doctor', 'pharmacist'].includes(req.user.role) ? svc.PATIENT_FIELDS : [];
    if (!allowed.length) throw new HttpError(403, 'Your role cannot edit patient details', 'FORBIDDEN');
    const changes = {};
    for (const f of Object.keys(input)) {
      if (!allowed.includes(f)) continue;
      const from = p[f] === undefined ? null : p[f];
      if (String(from ?? '') !== String(input[f] ?? '')) changes[f] = { from, to: input[f] };
    }
    if (!Object.keys(changes).length) return res.json({ ok: true, changes: {} });
    const merged = { ...p, ...Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.to])) };
    if (!p.is_temporary_identity) {
      let errors = svc.validateRegistration(merged);
      // Clinical staff are only held to the fields they changed, so a gap elsewhere in an old
      // record never blocks an urgent fix such as recording allergies.
      if (!['reception', 'admin'].includes(req.user.role)) errors = Object.fromEntries(Object.entries(errors).filter(([k]) => k in changes));
      if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields', 'VALIDATION', { fields: errors });
    }
    if (merged.allergy_status === 'known' && !merged.allergies) throw new HttpError(400, 'List the allergies', 'VALIDATION', { fields: { allergies: 'List the allergies' } });
    db.tx(() => {
      for (const [f, { to }] of Object.entries(changes)) {
        db.run(`UPDATE patients SET ${f} = ? WHERE id = ?`, to, p.id);
        if (['first_name', 'middle_name', 'last_name', 'date_of_birth', 'national_id_number', 'birth_certificate_number', 'phone', 'guardian_name'].includes(f)) {
          db.run('INSERT INTO identity_sources (patient_id, field, value, source, recorded_by, created_at) VALUES (?,?,?,?,?,?)', p.id, f, to, svc.cleanStr(body.source, 200) || `Updated by ${req.user.full_name}`, req.user.id, nowIso());
        }
      }
      if (changes.consent_to_store) {
        const del = changes.consent_to_store.to ? null : new Date(Date.now() + config.consentRetentionDays * 86400000).toISOString();
        db.run('UPDATE patients SET data_delete_after = ? WHERE id = ?', del, p.id);
      }
      audit(req.user, 'update_patient', p.id, { changes, source: body.source || null });
    });
    res.json({ ok: true, changes });
  })
);

// ---- aliases (marriage, spelling)
r.post(
  '/patients/:id/aliases',
  requireRole('reception', 'admin'),
  wrap((req, res) => {
    const db = getDb();
    const p = svc.getPatient(db, req.params.id);
    const name = svc.cleanStr(req.body && req.body.alias_name, 150);
    const reason = ['marriage', 'spelling', 'other'].includes(req.body && req.body.reason) ? req.body.reason : 'other';
    if (!name) throw new HttpError(400, 'Alias name is required');
    const id = db.run('INSERT INTO patient_aliases (patient_id, alias_name, reason, created_at) VALUES (?,?,?,?)', p.id, name, reason, nowIso()).lastInsertRowid;
    audit(req.user, 'update_patient', p.id, { alias_added: name, reason });
    res.status(201).json({ id });
  })
);

// ---- new visit for an existing patient (returning patient / "same person")
r.post(
  '/patients/:id/visits',
  requireRole('reception', 'nurse', 'doctor', 'admin'),
  wrap((req, res) => {
    const db = getDb();
    const p = svc.getPatient(db, req.params.id);
    if (p.anonymised_at) throw new HttpError(409, 'This record has been anonymised');
    const v = db.tx(() => {
      // createVisit voids any earlier live visit token (one live code per patient)
      const visit = svc.createVisit(db, req.user, p.id);
      audit(req.user, 'create_visit', p.id, { visit_id: visit.visit_id });
      return visit;
    });
    res.status(201).json(v);
  })
);

// ---- receipt data (QR encodes ONLY the token)
r.get(
  '/patients/:id/receipt',
  requireRole(...ALL),
  wrap(async (req, res) => {
    const db = getDb();
    const p = svc.getPatient(db, req.params.id);
    const t = svc.currentToken(db, p.id);
    const adm = svc.activeAdmission(db, p.id);
    if (!t) return res.json({ needs_new_visit: true, hospital: config.hospitalName, patient_number: p.patient_number, name: fullName(p) });
    const qr = await QRCode.toDataURL(t.token, { errorCorrectionLevel: 'M', margin: 1, scale: 8 });
    res.json({
      hospital: config.hospitalName,
      name: fullName(p),
      patient_number: p.patient_number,
      sex: p.sex,
      age: ageFromDob(p.date_of_birth),
      patient_type: p.patient_type,
      printed_at: nowIso(),
      token: t.token,
      short_code: t.short_code,
      token_kind: t.kind,
      token_issued_at: t.created_at,
      expires_at: t.expires_at,
      qr_data_url: qr,
      temporary_record: !p.consent_to_store,
      is_temporary_identity: !!p.is_temporary_identity,
      allergy_status: p.allergy_status,
      allergies: p.allergies,
      admission: adm ? { ward: adm.ward, bed: adm.bed, nfc_issued: !!adm.nfc_issued } : null,
      nfc: adm ? { token: t.token, payload: t.token, record_type: 'NDEF Text record (language "en")', instructions: 'Write the payload as a single NDEF Text record. Do not add any other data to the tag.' } : null,
      lines: ['Scan this code at each station', 'Keep this receipt safe'],
    });
  })
);

r.post(
  '/patients/:id/receipt/printed',
  requireRole(...ALL),
  wrap((req, res) => {
    const db = getDb();
    const p = svc.getPatient(db, req.params.id);
    const t = svc.currentToken(db, p.id);
    audit(req.user, 'print_receipt', p.id, { token_id: t ? t.id : null, reprint: !!(req.body && req.body.reprint) });
    res.json({ ok: true });
  })
);

module.exports = r;
