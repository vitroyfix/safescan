'use strict';
// Clinical records with the SCAN GATE.
// Adding any record needs a valid scan session for that patient (confirmed
// read-back by this user, within 10 minutes) or an explicit override_reason,
// which is logged, flagged on the record and counted as a near-miss.
const express = require('express');
const config = require('../config');
const { getDb } = require('../db');
const { requireRole } = require('../auth');
const svc = require('../services/patients');
const recs = require('../services/records');
const { audit, nearMiss, wrap, HttpError } = require('../util');

const r = express.Router();

function gate(db, user, patient, { needsRecentScan = false, overrideReason, what }) {
  const override = overrideReason ? String(overrideReason).trim().slice(0, 500) : '';
  const session = recs.validScanSession(db, user, patient.id);
  const recent = recs.validScanSession(db, user, patient.id, config.sampleTakenScanMinutes);
  if (needsRecentScan && recent) return { session: recent, override: null };
  if (!needsRecentScan && session) return { session, override: null };
  if (override.length >= 5) return { session: session || null, override };
  if (override) throw new HttpError(400, 'Override reason is too short. Explain why the patient could not be scanned.', 'OVERRIDE_REASON_TOO_SHORT');
  if (needsRecentScan) {
    throw new HttpError(428, `Marking a sample as taken needs a confirmed scan of the patient within the last ${config.sampleTakenScanMinutes} minutes. Scan the patient's code again and confirm the read-back.`, 'RECENT_SCAN_REQUIRED');
  }
  throw new HttpError(428, `Scan the patient's code and confirm the read-back before adding ${what}, or give an override reason.`, 'SCAN_REQUIRED');
}

function logOverride(user, patient, override, what) {
  audit(user, 'override', patient.id, { what, reason: override });
  nearMiss(user, 'override_used', patient.id, `${what} recorded without a scan. Reason: ${override}`);
}

r.post(
  '/patients/:id/records',
  requireRole('nurse', 'doctor', 'lab', 'pharmacist'),
  wrap((req, res) => {
    const db = getDb();
    const p = svc.getPatient(db, req.params.id);
    if (p.anonymised_at) throw new HttpError(409, 'This record has been anonymised');
    const b = req.body || {};
    const type = b.type;
    if (!recs.RECORD_TYPES.includes(type) || type === 'movement') throw new HttpError(400, 'type must be vitals, lab_test, note or medication');
    if (!recs.ROLE_RECORD_TYPES[req.user.role].includes(type)) throw new HttpError(403, `Role ${req.user.role} cannot add ${type}`, 'FORBIDDEN');
    const data = recs.validateData(type, b.data, { role: req.user.role });
    if (type === 'lab_test' && data.status === 'resulted' && req.user.role !== 'lab' && req.user.role !== 'doctor') throw new HttpError(403, 'Only lab staff or doctors can enter results', 'FORBIDDEN');
    const g = gate(db, req.user, p, { needsRecentScan: type === 'lab_test' && data.status === 'sample_taken', overrideReason: b.override_reason, what: type.replace('_', ' ') });
    const warnings = [];
    if (type === 'medication' && p.allergy_status === 'not_recorded') warnings.push('Allergies are NOT recorded for this patient. Ask and record allergies.');
    if (type === 'medication' && p.allergy_status === 'known') warnings.push(`Patient is allergic to: ${p.allergies}`);
    const rec = db.tx(() => {
      const created = recs.insertRecord(db, req.user, { patientId: p.id, type, data, scanSessionId: g.session ? g.session.id : null, overrideReason: g.override, reviewRequired: !!p.is_temporary_identity });
      if (g.override) logOverride(req.user, p, g.override, type);
      audit(req.user, 'add_record', p.id, { record_id: created.id, type, without_scan: !!g.override });
      return created;
    });
    res.status(201).json({ record: recs.parse(rec), warnings });
  })
);

// Append a correction or a new lab status. Never updates the original row.
r.post(
  '/records/:id/amend',
  requireRole('nurse', 'doctor', 'lab', 'pharmacist'),
  wrap((req, res) => {
    const db = getDb();
    const original = db.get('SELECT * FROM records WHERE id = ?', Number(req.params.id));
    if (!original) throw new HttpError(404, 'Record not found', 'NOT_FOUND');
    const root = recs.rootOf(db, original.id);
    if (root.type === 'movement') throw new HttpError(400, 'Movements are corrected by a new admit/transfer/discharge');
    if (!recs.ROLE_RECORD_TYPES[req.user.role].includes(root.type)) throw new HttpError(403, `Role ${req.user.role} cannot amend ${root.type}`, 'FORBIDDEN');
    const p = svc.getPatient(db, root.patient_id);
    const b = req.body || {};
    // Latest state in the chain, so partial updates (e.g. status only) keep other fields.
    const latest = db.get('SELECT * FROM records WHERE id = ? OR amends_record_id = ? ORDER BY id DESC LIMIT 1', root.id, root.id);
    const prev = JSON.parse(latest.data);
    let merged = { ...(b.data || {}) };
    if (root.type === 'lab_test') {
      merged = { test_name: prev.test_name, ...merged };
      if (merged.status === undefined) merged.status = prev.status;
      if (merged.result === undefined && prev.result && merged.status === 'resulted') merged.result = prev.result;
      if (merged.status === 'resulted' && req.user.role === 'nurse') throw new HttpError(403, 'Only lab staff or doctors can enter results', 'FORBIDDEN');
    }
    // A correction keeps the fields it does not change (e.g. the medication step, the note category).
    if (root.type === 'medication' || root.type === 'note') merged = { ...prev, ...merged };
    delete merged.correction_reason;
    const data = recs.validateData(root.type, merged, { isAmendment: true, role: req.user.role });
    const correction = b.reason ? String(b.reason).trim().slice(0, 500) : null;
    if (correction) data.correction_reason = correction;
    const isStatusChange = root.type === 'lab_test' && data.status !== prev.status;
    if (!isStatusChange && !correction) throw new HttpError(400, 'Give a reason for the correction', 'REASON_REQUIRED');
    const g = gate(db, req.user, p, { needsRecentScan: root.type === 'lab_test' && data.status === 'sample_taken', overrideReason: b.override_reason, what: isStatusChange ? `lab status "${data.status}"` : `a correction to ${root.type.replace('_', ' ')}` });
    const rec = db.tx(() => {
      const created = recs.insertRecord(db, req.user, { patientId: p.id, type: root.type, data, amendsId: root.id, scanSessionId: g.session ? g.session.id : null, overrideReason: g.override, reviewRequired: !!p.is_temporary_identity });
      if (g.override) logOverride(req.user, p, g.override, `amend ${root.type}`);
      audit(req.user, 'amend_record', p.id, { record_id: created.id, amends: root.id, status: data.status || null, reason: correction, without_scan: !!g.override });
      return created;
    });
    res.status(201).json({ record: recs.parse(rec) });
  })
);

module.exports = r;
