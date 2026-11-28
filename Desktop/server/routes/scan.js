'use strict';
// KEY MOBILE ENDPOINTS. The QR code / NFC tag carries only a random token.
const express = require('express');
const config = require('../config');
const { getDb } = require('../db');
const profile = require('../services/profile');
const { audit, nearMiss, wrap, HttpError, nowIso, minutesFromNow, normaliseShortCode } = require('../util');

const r = express.Router();

// Resolve a scanned value (raw token or printed fallback code) and check validity.
// Every outcome, including failures, is written to the audit log.
function resolveToken(db, user, raw, { logScan = true } = {}) {
  const value = String(raw || '').trim().slice(0, 100);
  let t = db.get('SELECT * FROM scan_tokens WHERE token = ?', value);
  if (!t) {
    const sc = normaliseShortCode(value);
    if (sc) t = db.get('SELECT * FROM scan_tokens WHERE short_code = ?', sc);
  }
  if (!t) {
    if (logScan) audit(user, 'scan', null, { result: 'unknown_token' });
    throw new HttpError(404, 'Code not recognised. Check you scanned a SafeScan receipt or band.', 'TOKEN_UNKNOWN');
  }
  if (t.voided_at) {
    if (logScan) {
      audit(user, 'scan', t.patient_id, { result: 'voided_token', token_id: t.id });
      nearMiss(user, 'wrong_receipt', t.patient_id, 'Scanned a voided (replaced) code. Old receipt or tag still in use.');
    }
    throw new HttpError(410, 'This code has been cancelled (a new receipt or tag was issued). Do not use it. Ask for the current receipt or band.', 'TOKEN_VOIDED');
  }
  if (t.expires_at && t.expires_at <= nowIso()) {
    if (logScan) audit(user, 'scan', t.patient_id, { result: 'expired_token', token_id: t.id });
    throw new HttpError(410, 'This receipt has expired (outpatient codes last until the end of the day). Send the patient to reception for a new visit.', 'TOKEN_EXPIRED');
  }
  const p = db.get('SELECT * FROM patients WHERE id = ?', t.patient_id);
  if (!p || p.anonymised_at) {
    if (logScan) audit(user, 'scan', t.patient_id, { result: 'anonymised' });
    throw new HttpError(410, 'This record is no longer available.', 'TOKEN_VOIDED');
  }
  return { t, p };
}

r.get(
  '/scan/:token',
  wrap((req, res) => {
    const db = getDb();
    const { t, p } = resolveToken(db, req.user, req.params.token);
    // last_seen_by is computed before this scan is logged.
    const summary = profile.scanSummary(db, req.user, p);
    audit(req.user, 'scan', p.id, { result: 'ok', token_id: t.id, kind: t.kind });
    res.json({
      ok: true,
      token: { kind: t.kind, expires_at: t.expires_at },
      patient: summary,
      readback_required: true,
      scan_session_minutes: config.scanSessionMinutes,
      instructions: summary.is_temporary_identity
        ? 'Unidentified patient: confirm by band only and give a reason.'
        : 'Ask the patient (or guardian) to SAY their full name and date of birth. Do not read them out yourself.',
    });
  })
);

r.post(
  '/scan/:token/confirm',
  wrap((req, res) => {
    const db = getDb();
    const { t, p } = resolveToken(db, req.user, req.params.token, { logScan: false });
    const b = req.body || {};
    const mode = b.mode;
    if (!['patient', 'guardian', 'band_only'].includes(mode)) throw new HttpError(400, 'mode must be patient, guardian or band_only');
    const reason = b.reason ? String(b.reason).trim().slice(0, 500) : null;
    const yes = (v) => v === true || v === 'true' || v === 1;
    let nameOk = yes(b.name_confirmed);
    let dobOk = yes(b.dob_confirmed);
    const dobOptional = !p.date_of_birth || !!p.dob_is_estimated;

    if (mode === 'band_only') {
      if (!reason || reason.length < 3) throw new HttpError(400, 'Band-only confirmation needs a reason (e.g. "unconscious")', 'REASON_REQUIRED');
    } else {
      if (p.is_temporary_identity) throw new HttpError(400, 'This patient is unidentified. Use "band only" with a reason.', 'USE_BAND_ONLY');
      const failed = !nameOk || (!dobOk && !dobOptional);
      if (failed) {
        nearMiss(req.user, 'failed_readback', p.id, `Read-back failed (${mode}): name ${nameOk ? 'ok' : 'NOT confirmed'}, DOB ${dobOk ? 'ok' : 'NOT confirmed'}${reason ? '. ' + reason : ''}`);
        throw new HttpError(422, 'Read-back failed. Do not continue. Check the receipt/band and the patient again, or use "Not the right patient".', 'FAILED_READBACK');
      }
    }
    const now = nowIso();
    const id = db.run(
      `INSERT INTO scan_sessions (user_id, patient_id, token_id, station, readback_mode, name_confirmed, dob_confirmed, reason, created_at, expires_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      req.user.id, p.id, t.id, req.user.station, mode, mode === 'band_only' ? null : nameOk ? 1 : 0, mode === 'band_only' ? null : dobOk ? 1 : 0, reason, now, minutesFromNow(config.scanSessionMinutes)
    ).lastInsertRowid;
    audit(req.user, 'scan', p.id, { result: 'readback_confirmed', mode, name_confirmed: nameOk, dob_confirmed: dobOk, reason, scan_session_id: id });
    const s = db.get('SELECT * FROM scan_sessions WHERE id = ?', id);
    res.status(201).json({ ok: true, scan_session: { id: s.id, patient_id: p.id, readback_mode: mode, created_at: s.created_at, expires_at: s.expires_at, station: s.station }, patient_id: p.id });
  })
);

r.post(
  '/scan/:token/wrong-patient',
  wrap((req, res) => {
    const db = getDb();
    const value = String(req.params.token || '');
    let t = db.get('SELECT * FROM scan_tokens WHERE token = ?', value);
    if (!t && normaliseShortCode(value)) t = db.get('SELECT * FROM scan_tokens WHERE short_code = ?', normaliseShortCode(value));
    const patientId = t ? t.patient_id : null;
    const detail = String((req.body && req.body.detail) || 'Staff pressed "Not the right patient" after scanning').slice(0, 500);
    nearMiss(req.user, 'wrong_patient', patientId, detail);
    let closed = 0;
    if (patientId) closed = db.run('UPDATE scan_sessions SET closed_at = ? WHERE user_id = ? AND patient_id = ? AND closed_at IS NULL', nowIso(), req.user.id, patientId).changes;
    res.json({ ok: true, near_miss_logged: true, sessions_closed: closed });
  })
);

// Generic near-miss report (e.g. mobile app "report a problem").
r.post(
  '/near-misses',
  wrap((req, res) => {
    const b = req.body || {};
    const kind = ['wrong_patient', 'failed_readback', 'wrong_receipt', 'override_used', 'other'].includes(b.kind) ? b.kind : 'other';
    nearMiss(req.user, kind, b.patient_id ? Number(b.patient_id) : null, String(b.detail || '').slice(0, 500) || null);
    res.status(201).json({ ok: true });
  })
);

module.exports = r;
module.exports.resolveToken = resolveToken;
