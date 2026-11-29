'use strict';
// Inpatients: admit, transfer, discharge, NFC tag issue, token reissue.
const express = require('express');
const { getDb } = require('../db');
const { requireRole } = require('../auth');
const svc = require('../services/patients');
const recs = require('../services/records');
const { audit, wrap, HttpError, nowIso } = require('../util');

const r = express.Router();
const str = (v, n = 100) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim().slice(0, n));

function movement(db, user, patientId, data) {
  return recs.insertRecord(db, user, { patientId, type: 'movement', data });
}

function nfcInfo(token) {
  return {
    token,
    payload: token,
    record_type: 'NDEF Text record (language "en")',
    instructions: 'Write the payload as a single NDEF Text record. The tag must contain only this random token, never names or medical data.',
  };
}

r.post(
  '/patients/:id/admit',
  requireRole('reception', 'nurse', 'doctor', 'admin'),
  wrap((req, res) => {
    const db = getDb();
    const p = svc.getPatient(db, req.params.id);
    if (p.anonymised_at) throw new HttpError(409, 'This record has been anonymised');
    if (svc.activeAdmission(db, p.id)) throw new HttpError(409, 'Patient is already admitted. Use Transfer to change ward or bed.', 'ALREADY_ADMITTED');
    const b = req.body || {};
    const ward = str(b.ward, 60);
    if (!ward) throw new HttpError(400, 'Ward is required', 'VALIDATION', { fields: { ward: 'Required' } });
    const bed = str(b.bed, 30);
    if (bed) {
      const taken = db.get('SELECT a.id, p.patient_number FROM admissions a JOIN patients p ON p.id = a.patient_id WHERE a.ward = ? AND a.bed = ? AND a.discharged_at IS NULL', ward, bed);
      if (taken) throw new HttpError(409, `${ward} ${bed} is already occupied by ${taken.patient_number}`, 'BED_OCCUPIED');
    }
    const out = db.tx(() => {
      const now = nowIso();
      const admId = db.run(
        'INSERT INTO admissions (patient_id, ward, bed, admitting_doctor, admitted_at, current_medication, created_by) VALUES (?,?,?,?,?,?,?)',
        p.id, ward, bed, str(b.admitting_doctor, 100), now, str(b.current_medication, 1000), req.user.id
      ).lastInsertRowid;
      // One live code per patient: the outpatient receipt is replaced by the admission token.
      db.run("UPDATE scan_tokens SET voided_at = ?, void_reason = 'superseded by admission' WHERE patient_id = ? AND voided_at IS NULL", now, p.id);
      const t = svc.createToken(db, req.user, { patientId: p.id, admissionId: admId, kind: 'admission' });
      db.run('UPDATE admissions SET scan_token = ? WHERE id = ?', t.token, admId);
      db.run("UPDATE patients SET patient_type = 'inpatient', status = 'active' WHERE id = ?", p.id);
      movement(db, req.user, p.id, { action: 'admit', ward, bed, admitting_doctor: str(b.admitting_doctor, 100) });
      audit(req.user, 'admit', p.id, { admission_id: admId, ward, bed });
      return { admission_id: admId, ...t };
    });
    res.status(201).json({ ...out, nfc: nfcInfo(out.token) });
  })
);

r.post(
  '/patients/:id/transfer',
  requireRole('reception', 'nurse', 'doctor', 'admin'),
  wrap((req, res) => {
    const db = getDb();
    const p = svc.getPatient(db, req.params.id);
    const adm = svc.activeAdmission(db, p.id);
    if (!adm) throw new HttpError(409, 'Patient is not admitted', 'NOT_ADMITTED');
    const b = req.body || {};
    const ward = str(b.ward, 60) || adm.ward;
    const bed = str(b.bed, 30);
    if (ward === adm.ward && bed === adm.bed) throw new HttpError(400, 'Choose a different ward or bed');
    if (bed) {
      const taken = db.get('SELECT p.patient_number FROM admissions a JOIN patients p ON p.id = a.patient_id WHERE a.ward = ? AND a.bed = ? AND a.discharged_at IS NULL AND a.id != ?', ward, bed, adm.id);
      if (taken) throw new HttpError(409, `${ward} ${bed} is already occupied by ${taken.patient_number}`, 'BED_OCCUPIED');
    }
    db.tx(() => {
      db.run('UPDATE admissions SET ward = ?, bed = ? WHERE id = ?', ward, bed, adm.id);
      movement(db, req.user, p.id, { action: 'transfer', from_ward: adm.ward, from_bed: adm.bed, ward, bed, reason: str(b.reason, 300) });
      audit(req.user, 'transfer', p.id, { from: `${adm.ward} ${adm.bed || ''}`.trim(), to: `${ward} ${bed || ''}`.trim(), reason: str(b.reason, 300) });
    });
    res.json({ ok: true, ward, bed });
  })
);

r.post(
  '/patients/:id/discharge',
  requireRole('nurse', 'doctor', 'admin'),
  wrap((req, res) => {
    const db = getDb();
    const p = svc.getPatient(db, req.params.id);
    const adm = svc.activeAdmission(db, p.id);
    if (!adm) throw new HttpError(409, 'Patient is not admitted', 'NOT_ADMITTED');
    const b = req.body || {};
    db.tx(() => {
      const now = nowIso();
      db.run('UPDATE admissions SET discharged_at = ? WHERE id = ?', now, adm.id);
      // The NFC tag token dies with the admission.
      db.run("UPDATE scan_tokens SET voided_at = ?, void_reason = 'discharged' WHERE admission_id = ? AND voided_at IS NULL", now, adm.id);
      db.run("UPDATE patients SET patient_type = 'outpatient', status = 'discharged' WHERE id = ?", p.id);
      movement(db, req.user, p.id, { action: 'discharge', ward: adm.ward, bed: adm.bed, notes: str(b.notes, 1000) });
      audit(req.user, 'discharge', p.id, { admission_id: adm.id, ward: adm.ward, bed: adm.bed });
    });
    res.json({ ok: true });
  })
);

r.post(
  '/patients/:id/issue-nfc',
  requireRole('reception', 'nurse', 'doctor', 'admin'),
  wrap((req, res) => {
    const db = getDb();
    const p = svc.getPatient(db, req.params.id);
    const adm = svc.activeAdmission(db, p.id);
    if (!adm) throw new HttpError(409, 'NFC tags are for admitted patients. Admit the patient first.', 'NOT_ADMITTED');
    const t = svc.currentToken(db, p.id);
    if (!t || t.kind !== 'admission') throw new HttpError(409, 'No live admission token. Use Reissue token.', 'NO_TOKEN');
    db.run('UPDATE admissions SET nfc_issued = 1 WHERE id = ?', adm.id);
    audit(req.user, 'issue_nfc', p.id, { admission_id: adm.id, token_id: t.id });
    res.json({ ok: true, ward: adm.ward, bed: adm.bed, short_code: t.short_code, nfc: nfcInfo(t.token) });
  })
);

r.post(
  '/patients/:id/reissue-token',
  requireRole('reception', 'nurse', 'doctor', 'admin'),
  wrap((req, res) => {
    const db = getDb();
    const p = svc.getPatient(db, req.params.id);
    if (p.anonymised_at) throw new HttpError(409, 'This record has been anonymised');
    const reason = str(req.body && req.body.reason, 300);
    if (!reason) throw new HttpError(400, 'Give a reason (e.g. "receipt lost", "NFC tag damaged")', 'REASON_REQUIRED');
    const t = svc.reissueToken(db, req.user, p.id, reason);
    res.status(201).json({ ...t, nfc: t.kind === 'admission' ? nfcInfo(t.token) : null });
  })
);

r.put(
  '/patients/:id/medication',
  requireRole('nurse', 'doctor', 'pharmacist'),
  wrap((req, res) => {
    const db = getDb();
    const p = svc.getPatient(db, req.params.id);
    const adm = svc.activeAdmission(db, p.id);
    if (!adm) throw new HttpError(409, 'Patient is not admitted', 'NOT_ADMITTED');
    const meds = str(req.body && req.body.current_medication, 1000);
    db.run('UPDATE admissions SET current_medication = ? WHERE id = ?', meds, adm.id);
    audit(req.user, 'update_patient', p.id, { current_medication: { from: adm.current_medication, to: meds } });
    res.json({ ok: true });
  })
);

module.exports = r;
