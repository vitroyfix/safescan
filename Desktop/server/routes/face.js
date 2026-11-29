'use strict';
// Optional camera verification endpoints (DEMO). See docs/CAMERA.md.
const express = require('express');
const { getDb } = require('../db');
const { requireRole } = require('../auth');
const face = require('../services/face');
const { resolveToken } = require('./scan');
const { audit, nearMiss, wrap, HttpError, nowIso, ageFromDob } = require('../util');

const r = express.Router();
const ALL = ['reception', 'nurse', 'doctor', 'lab', 'admin'];

const requireEnabled = (req, res, next) => {
  if (!face.enabled()) return res.status(404).json({ error: 'Camera verification (face module) is disabled.', code: 'FACE_DISABLED', enabled: false });
  next();
};

const openSession = (db, user, patientId) =>
  db.get('SELECT * FROM scan_sessions WHERE user_id = ? AND patient_id = ? AND closed_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1', user.id, patientId, nowIso());

const patientOr404 = (db, id) => {
  const p = db.get('SELECT * FROM patients WHERE id = ? AND anonymised_at IS NULL', Number(id));
  if (!p) throw new HttpError(404, 'Patient not found');
  return p;
};

// Plain-language messages for staff. Never mention scores as proof of identity.
const MESSAGES = {
  match: 'Camera says the face matches this patient. This is only a hint: still do the read-back.',
  no_match: 'WARNING: the camera says the face does NOT match this patient. Stop and check: repeat the read-back and check the band or receipt. A near-miss has been logged.',
  unsure: 'The camera is not sure. Use the normal read-back check.',
  liveness_failed: 'The camera could not confirm a real, 3-D face (a photo or screen?). Use the normal read-back check.',
};

r.get(
  '/face/status',
  requireRole(...ALL),
  wrap(async (req, res) => {
    if (!face.enabled()) return res.json({ enabled: false, provider: 'off' });
    const s = await face.sidecar('/status');
    if (s.status !== 200) return res.json({ enabled: true, provider: 'unavailable', model_loaded: false, message: 'The camera service is not running.' });
    const b = s.body;
    res.json({
      enabled: true, provider: b.provider, device: b.device, depth_available: b.depth_available, model_loaded: b.model_loaded,
      model_version: b.model_version, fallback_notes: b.fallback_notes || [], warnings: b.warnings || [],
      replay_people: b.replay_people, replay_person: b.replay_person, min_enrol_age: face.MIN_ENROL_AGE,
    });
  })
);

// Replay provider only: pick which fictional person stands "in front of the camera" (demo).
r.post(
  '/face/replay-person',
  requireEnabled,
  requireRole(...ALL),
  wrap(async (req, res) => {
    const s = await face.sidecar('/replay/select', { person: String((req.body && req.body.person) || '') });
    res.status(s.status === 200 ? 200 : 400).json(s.body);
  })
);

// Enrolment status for the profile panel: flags and dates only, never face data.
r.get(
  '/patients/:id/face',
  requireEnabled,
  requireRole(...ALL),
  wrap((req, res) => {
    const db = getDb();
    const p = patientOr404(db, req.params.id);
    const e = face.activeEnrolment(db, p.id);
    res.json({ face_status: e ? 'enrolled' : 'not_enrolled', enrolled_at: e ? e.created_at : null, consent_given_by: e ? e.consent_given_by : null, min_enrol_age: face.MIN_ENROL_AGE });
  })
);

r.post(
  '/patients/:id/face/enrol',
  requireEnabled,
  requireRole('reception', 'nurse'),
  wrap(async (req, res) => {
    const db = getDb();
    const p = patientOr404(db, req.params.id);
    const b = req.body || {};
    if (b.consent !== true) throw new HttpError(400, 'Recorded consent is required before enrolment.', 'CONSENT_REQUIRED');
    if (!['patient', 'guardian'].includes(b.consent_given_by)) throw new HttpError(400, 'consent_given_by must be patient or guardian');
    const age = p.date_of_birth ? ageFromDob(p.date_of_birth) : null;
    if (age == null) throw new HttpError(400, 'Enrolment needs a known date of birth.', 'AGE_UNKNOWN');
    if (age < face.MIN_ENROL_AGE) throw new HttpError(400, `Patients under ${face.MIN_ENROL_AGE} are not enrolled (face matching is unreliable).`, 'TOO_YOUNG');
    if (age < face.GUARDIAN_UNDER_AGE && b.consent_given_by !== 'guardian') throw new HttpError(400, 'Under 18: consent must be given by a guardian.', 'GUARDIAN_CONSENT_REQUIRED');
    if (!openSession(db, req.user, p.id)) throw new HttpError(403, 'Scan the patient and complete the read-back first.', 'SCAN_REQUIRED');
    if (face.activeEnrolment(db, p.id)) throw new HttpError(409, 'Already enrolled. Withdraw first to re-enrol.', 'ALREADY_ENROLLED');

    const cap = await face.sidecar('/capture-embedding', {});
    if (cap.status === 422) throw new HttpError(422, cap.body.message || 'Picture not good enough.', 'QUALITY_REJECTED');
    if (cap.status !== 200) throw new HttpError(503, cap.body.message || 'Camera not available.', 'CAMERA_UNAVAILABLE');
    if (cap.body.liveness === 'failed') throw new HttpError(422, MESSAGES.liveness_failed, 'LIVENESS_FAILED');

    const now = nowIso();
    db.run(
      `INSERT INTO face_enrolments (patient_id, template_encrypted, model_version, consent_recorded_by, consent_given_by, consent_given_at, created_at)
       VALUES (?,?,?,?,?,?,?)`,
      p.id, face.encrypt({ e: cap.body.embedding }), cap.body.model_version, req.user.id, b.consent_given_by, now, now
    );
    audit(req.user, 'face_enrol', p.id, { consent_given_by: b.consent_given_by, provider: cap.body.provider, liveness: cap.body.liveness, model_version: cap.body.model_version });
    res.status(201).json({ ok: true, face_status: 'enrolled', liveness: cap.body.liveness, provider: cap.body.provider });
  })
);

r.post(
  '/patients/:id/face/verify',
  requireEnabled,
  requireRole(...ALL),
  wrap(async (req, res) => {
    const db = getDb();
    const p = patientOr404(db, req.params.id);
    // 1:1 anchor: the scanned token must belong to THIS patient.
    const { t } = resolveToken(db, req.user, (req.body || {}).token, { logScan: false });
    if (t.patient_id !== p.id) throw new HttpError(400, 'The scanned code belongs to a different patient.', 'TOKEN_MISMATCH');
    const enr = face.activeEnrolment(db, p.id);
    if (!enr) return res.json({ result: 'not_enrolled', message: 'This patient is not enrolled for camera verification. Use the normal read-back.' });
    const session = openSession(db, req.user, p.id);

    const record = (result, score, liveness, provider) => {
      db.run(
        `INSERT INTO face_verifications (patient_id, scan_session_id, user_id, station, result, score, liveness, provider, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        p.id, session ? session.id : null, req.user.id, req.user.station, result, score, liveness, provider, nowIso()
      );
      audit(req.user, 'face_verify', p.id, { result, score, liveness, provider });
    };

    const cap = await face.sidecar('/capture-embedding', {});
    if (cap.status === 422) {
      record('quality_rejected', null, 'not_available', null);
      return res.json({ result: 'quality_rejected', message: `${cap.body.message} Or use the normal read-back.` });
    }
    if (cap.status !== 200) {
      record('camera_unavailable', null, 'not_available', null);
      return res.json({ result: 'camera_unavailable', message: 'Camera not available. Use the normal read-back.' });
    }
    const { liveness, provider, model_version } = cap.body;
    if (liveness === 'failed') {
      record('liveness_failed', null, liveness, provider);
      return res.json({ result: 'liveness_failed', liveness, provider, message: MESSAGES.liveness_failed });
    }
    if (model_version !== enr.model_version) {
      record('unsure', null, liveness, provider);
      return res.json({ result: 'unsure', liveness, provider, message: 'The camera model changed since enrolment. Re-enrol the patient. Use the normal read-back.' });
    }
    const cmp = await face.sidecar('/compare', { template: face.decrypt(enr.template_encrypted).e, embedding: cap.body.embedding, model_version });
    if (cmp.status !== 200) {
      record('camera_unavailable', null, liveness, provider);
      return res.json({ result: 'camera_unavailable', message: 'Camera not available. Use the normal read-back.' });
    }
    const { result, score } = cmp.body;
    record(result, score, liveness, provider);
    if (result === 'no_match') nearMiss(req.user, 'wrong_patient', p.id, 'face verification did not match');
    res.json({ result, score, liveness, provider, message: MESSAGES[result], readback_still_required: true });
  })
);

r.delete(
  '/patients/:id/face',
  requireEnabled,
  requireRole('reception', 'nurse', 'doctor', 'admin'),
  wrap((req, res) => {
    const db = getDb();
    const p = patientOr404(db, req.params.id);
    if (!face.activeEnrolment(db, p.id)) throw new HttpError(404, 'Not enrolled.', 'NOT_ENROLLED');
    audit(req.user, 'face_withdraw', p.id, null);
    const n = face.purgePatient(db, p.id, req.user, 'consent withdrawn');
    res.json({ ok: true, face_status: 'not_enrolled', templates_deleted: n });
  })
);

module.exports = r;
