'use strict';
const express = require('express');
const QRCode = require('qrcode');
const config = require('../config');
const { getDb } = require('../db');
const { requireRole } = require('../auth');
const svc = require('../services/patients');
const profile = require('../services/profile');
const matcher = require('../matcher');
const { audit, wrap, HttpError, nowIso, startOfToday, normalisePhone, normaliseShortCode, fullName, ageFromDob } = require('../util');

const r = express.Router();
const ALL = ['reception', 'nurse', 'doctor', 'lab', 'admin'];

function formatMatches(db, m) {
  const fmt = (x) => ({
    type: x.type,
    family_kind: x.family_kind,
    name_level: x.name_level,
    score: x.score,
    why_flagged: x.why_flagged,
    what_would_settle_it: x.what_would_settle_it,
    matching_identifiers: x.identifiers.strong,
    conflicting_identifiers: x.identifiers.conflicts,
    patient: svc.alertSummary(db, x.patient),
  });
  return { possible_duplicates: m.possible_duplicates.map(fmt), name_alerts: m.name_alerts.map(fmt), family_alerts: m.family_alerts.map(fmt) };
}

function runCheck(db, input, excludeId = null) {
  const all = svc.loadMatchablePatients(db).filter((p) => p.id !== excludeId);
  const candidate = { id: -1, ...input, aliases: input.aliases || [] };
  return formatMatches(db, matcher.findMatches(candidate, all, { nameAlertScope: svc.activeTodayIds(db) }));
}

// ---- two-tier duplicate / name-alert check
r.post(
  '/patients/check-duplicates',
  requireRole('reception', 'nurse', 'doctor', 'admin'),
  wrap((req, res) => {
    const db = getDb();
    const input = svc.normaliseInput(req.body || {});
    res.json(runCheck(db, input, req.body && req.body.exclude_patient_id ? Number(req.body.exclude_patient_id) : null));
  })
);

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

    const matches = runCheck(db, input);
    const flagged = [...matches.possible_duplicates, ...matches.name_alerts];
    const decision = body.match_decision || null;

    // Force a choice when anything was flagged.
    if (flagged.length && !decision) {
      return res.status(409).json({ error: 'Possible matches found. Choose "Same person" or "Different person" for each before saving.', code: 'MATCH_DECISION_REQUIRED', ...matches });
    }
    if (decision && decision.choice === 'same_person') {
      // Never create a second record: open the existing one and start a new visit.
      const existing = svc.getPatient(db, decision.existing_patient_id);
      const visit = db.tx(() => {
        const v = svc.createVisit(db, req.user, existing.id);
        audit(req.user, 'create_visit', existing.id, { reason: 'Registration matched existing record (same person chosen)', visit_id: v.visit_id });
        return v;
      });
      return res.json({ existing: true, patient_id: existing.id, patient_number: existing.patient_number, visit });
    }
    if (flagged.length) {
      const reviewed = new Set((decision.reviewed_patient_ids || []).map(Number));
      const missing = flagged.filter((f) => !reviewed.has(f.patient.id));
      if (decision.choice !== 'new_patient' || missing.length) {
        return res.status(409).json({ error: 'Every flagged record must be reviewed before creating a new patient.', code: 'MATCH_DECISION_REQUIRED', ...matches });
      }
      if (matches.possible_duplicates.length && !(decision.reason && String(decision.reason).trim())) {
        throw new HttpError(400, 'A possible duplicate was found. Give a reason why this is a different person (e.g. "different national ID checked").', 'REASON_REQUIRED');
      }
    }

    const created = db.tx(() => {
      const id = svc.insertPatient(db, req.user, input, { identity_source: body.identity_source });
      const visit = svc.createVisit(db, req.user, id);
      for (const f of flagged) {
        db.run('INSERT INTO alert_decisions (patient_a, patient_b, alert_type, decision, note, user_id, created_at) VALUES (?,?,?,?,?,?,?)', id, f.patient.id, f.type, 'different', decision && decision.reason ? String(decision.reason).slice(0, 500) : 'Reviewed at registration', req.user.id, nowIso());
      }
      audit(req.user, 'create_patient', id, {
        flagged: flagged.map((f) => ({ type: f.type, patient_id: f.patient.id })),
        decision: decision ? decision.choice : null,
        consent_to_store: !!input.consent_to_store,
      });
      return { id, visit };
    });
    const p = svc.getPatient(db, created.id);
    res.status(201).json({ existing: false, patient_id: p.id, patient_number: p.patient_number, temporary_record: !p.consent_to_store, data_delete_after: p.data_delete_after, visit: created.visit });
  })
);

// ---- quick unidentified registration (workflow E)
r.post(
  '/patients/unidentified',
  requireRole('reception', 'nurse', 'doctor', 'admin'),
  wrap((req, res) => {
    const db = getDb();
    const b = req.body || {};
    const sex = ['male', 'female', 'unknown'].includes(b.sex) ? b.sex : 'unknown';
    if (!b.estimated_age_range) throw new HttpError(400, 'Estimated age range is required', 'VALIDATION', { fields: { estimated_age_range: 'Required' } });
    const label = { male: 'Male', female: 'Female', unknown: 'Person' }[sex];
    const result = db.tx(() => {
      const n = db.get(`INSERT INTO counters (name, value) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET value = value + 1 RETURNING value`, `unknown_${sex}`).value;
      const tempLabel = `Unknown ${label} ${n}`;
      const id = svc.insertPatient(
        db,
        req.user,
        { sex, estimated_age_range: svc.cleanStr(b.estimated_age_range, 30), allergy_status: 'not_recorded', identity_notes: svc.cleanStr(b.descriptive_notes || b.identity_notes, 1000), consent_to_store: 1 },
        {
          is_temporary_identity: true,
          temporary_label: tempLabel,
          found_location: svc.cleanStr(b.found_location, 200),
          brought_by: svc.cleanStr(b.brought_by, 200),
          arrival_time: svc.cleanStr(b.arrival_time, 30) || nowIso(),
          identity_source: b.identity_source || `Observed by ${req.user.full_name} on arrival`,
        }
      );
      for (const [field, value] of [['found_location', b.found_location], ['brought_by', b.brought_by], ['descriptive_notes', b.descriptive_notes || b.identity_notes]]) {
        if (value) db.run('INSERT INTO identity_sources (patient_id, field, value, source, recorded_by, created_at) VALUES (?,?,?,?,?,?)', id, field, String(value).slice(0, 1000), b.identity_source || `Recorded by ${req.user.full_name} on arrival`, req.user.id, nowIso());
      }
      const visit = svc.createVisit(db, req.user, id);
      audit(req.user, 'create_patient', id, { unidentified: true, label: tempLabel });
      return { id, visit, tempLabel };
    });
    const p = svc.getPatient(db, result.id);
    res.status(201).json({ patient_id: p.id, patient_number: p.patient_number, temporary_label: result.tempLabel, visit: result.visit });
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
      return res.json({ q, results: rows.map((p) => summarise(p, 'active_today', 1)), name_alert: false, name_alert_pairs: [] });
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

    // NAME ALERT banner: two or more results whose names could be confused.
    const pairs = [];
    const full = new Map(svc.loadMatchablePatients(db).map((p) => [p.id, p]));
    for (let i = 0; i < results.length; i++) {
      for (let j = i + 1; j < results.length; j++) {
        const a = full.get(results[i].id);
        const b = full.get(results[j].id);
        if (!a || !b) continue;
        const c = matcher.compareNames(a, b);
        if (c.level !== 'different') pairs.push({ a: results[i].id, b: results[j].id, level: c.level });
      }
    }
    res.json({ q, results, name_alert: pairs.length > 0, name_alert_pairs: pairs });
  })
);

// ---- dashboard counts
r.get(
  '/dashboard',
  requireRole(...ALL),
  wrap((req, res) => {
    const db = getDb();
    const since = startOfToday();
    const alerts = require('../services/alerts').computeAlertQueue(db, { onlyOpen: true });
    res.json({
      registered_today: db.get('SELECT COUNT(*) AS n FROM patients WHERE created_at >= ?', since).n,
      visits_today: db.get('SELECT COUNT(*) AS n FROM visits WHERE created_at >= ?', since).n,
      inpatients_admitted: db.get('SELECT COUNT(*) AS n FROM admissions WHERE discharged_at IS NULL').n,
      name_alerts_today: alerts.name_alerts.length,
      possible_duplicates: alerts.possible_duplicates.length,
      near_misses_today: db.get('SELECT COUNT(*) AS n FROM near_misses WHERE created_at >= ?', since).n,
      scans_today: db.get("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'scan' AND created_at >= ?", since).n,
      overrides_today: db.get('SELECT COUNT(*) AS n FROM records WHERE recorded_without_scan = 1 AND created_at >= ?', since).n,
      pending_reconciliations: db.get("SELECT COUNT(*) AS n FROM patient_links WHERE status = 'proposed'").n,
      unidentified_active: db.get("SELECT COUNT(*) AS n FROM patients WHERE is_temporary_identity = 1 AND status = 'active' AND id NOT IN (SELECT patient_a FROM patient_links WHERE status = 'confirmed' AND link_type = 'reconciled_temporary')").n,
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

// ---- update details. Old values are logged. Clinical staff may update allergies only.
r.put(
  '/patients/:id',
  requireRole(...ALL),
  wrap((req, res) => {
    const db = getDb();
    const p = svc.getPatient(db, req.params.id);
    if (p.anonymised_at) throw new HttpError(409, 'This record has been anonymised and cannot be edited');
    const body = req.body || {};
    const input = svc.normaliseInput(body);
    const allowed = ['reception', 'admin'].includes(req.user.role) ? svc.PATIENT_FIELDS : ['nurse', 'doctor'].includes(req.user.role) ? ['allergy_status', 'allergies'] : [];
    if (!allowed.length) throw new HttpError(403, 'Your role cannot edit patient details', 'FORBIDDEN');
    const changes = {};
    for (const f of Object.keys(input)) {
      if (!allowed.includes(f)) continue;
      const from = p[f] === undefined ? null : p[f];
      if (String(from ?? '') !== String(input[f] ?? '')) changes[f] = { from, to: input[f] };
    }
    if (!Object.keys(changes).length) return res.json({ ok: true, changes: {} });
    const merged = { ...p, ...Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.to])) };
    if (!p.is_temporary_identity && ['reception', 'admin'].includes(req.user.role)) {
      const errors = svc.validateRegistration(merged);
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
      // only one live visit token at a time: void any previous live visit token
      const now = nowIso();
      db.run("UPDATE scan_tokens SET voided_at = ?, void_reason = 'superseded by new visit' WHERE patient_id = ? AND kind = 'visit' AND voided_at IS NULL AND expires_at > ?", now, p.id, now);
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
