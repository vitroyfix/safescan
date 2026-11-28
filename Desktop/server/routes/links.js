'use strict';
// Links between records. FLAG, NEVER MERGE: links are separate rows, need a
// second person to confirm, and are reversible with a logged reason.
const express = require('express');
const { getDb } = require('../db');
const { requireRole } = require('../auth');
const svc = require('../services/patients');
const { computeAlertQueue } = require('../services/alerts');
const { audit, wrap, HttpError, nowIso, fullName } = require('../util');

const r = express.Router();
const LINK_TYPES = ['same_person', 'reconciled_temporary', 'siblings', 'twins', 'shared_guardian'];
const STAFF = ['reception', 'nurse', 'doctor', 'lab', 'admin'];
const str = (v, n = 500) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim().slice(0, n));

function propose(db, user, { a, b, type, reason, source }) {
  if (!LINK_TYPES.includes(type)) throw new HttpError(400, `link_type must be one of ${LINK_TYPES.join(', ')}`);
  let pa = svc.getPatient(db, a);
  let pb = svc.getPatient(db, b);
  if (pa.id === pb.id) throw new HttpError(400, 'Cannot link a record to itself');
  if (type === 'reconciled_temporary') {
    if (!pa.is_temporary_identity && pb.is_temporary_identity) [pa, pb] = [pb, pa];
    if (!pa.is_temporary_identity) throw new HttpError(400, 'Reconciliation needs one temporary (unidentified) record');
    if (pb.is_temporary_identity) throw new HttpError(400, 'Link the temporary record to a real (identified) record');
  }
  if (!reason) throw new HttpError(400, 'Give a reason: who identified the patient and how', 'REASON_REQUIRED');
  const existing = db.get("SELECT * FROM patient_links WHERE ((patient_a = ? AND patient_b = ?) OR (patient_a = ? AND patient_b = ?)) AND status != 'reversed'", pa.id, pb.id, pb.id, pa.id);
  if (existing) throw new HttpError(409, `These records already have a ${existing.status} link`, 'LINK_EXISTS', { link_id: existing.id });
  return db.tx(() => {
    const id = db.run("INSERT INTO patient_links (patient_a, patient_b, link_type, proposed_by, status, reason, created_at) VALUES (?,?,?,?,'proposed',?,?)", pa.id, pb.id, type, user.id, reason, nowIso()).lastInsertRowid;
    if (type === 'reconciled_temporary' || source) {
      db.run(
        "INSERT INTO identity_sources (patient_id, field, value, source, recorded_by, created_at) VALUES (?, 'proposed_identity', ?, ?, ?, ?)",
        pa.id, `${fullName(pb)} (${pb.patient_number})`, source || reason, user.id, nowIso()
      );
    }
    audit(user, 'propose_link', pa.id, { link_id: id, with: pb.id, link_type: type, reason });
    audit(user, 'propose_link', pb.id, { link_id: id, with: pa.id, link_type: type });
    return db.get('SELECT * FROM patient_links WHERE id = ?', id);
  });
}

r.post(
  '/links/propose',
  requireRole(...STAFF),
  wrap((req, res) => {
    const db = getDb();
    const b = req.body || {};
    const link = propose(db, req.user, { a: b.patient_a, b: b.patient_b, type: b.link_type || 'same_person', reason: str(b.reason), source: str(b.source, 300) });
    res.status(201).json({ link, message: 'Proposed. A different staff member must confirm it.' });
  })
);

r.post(
  '/links/confirm',
  requireRole(...STAFF),
  wrap((req, res) => {
    const db = getDb();
    const id = Number((req.body || {}).link_id);
    const link = db.get('SELECT * FROM patient_links WHERE id = ?', id);
    if (!link) throw new HttpError(404, 'Link not found', 'NOT_FOUND');
    if (link.status !== 'proposed') throw new HttpError(409, `Link is already ${link.status}`, 'LINK_NOT_PROPOSED');
    if (link.proposed_by === req.user.id) {
      audit(req.user, 'confirm_link', link.patient_a, { link_id: id, rejected: 'same user as proposer' });
      throw new HttpError(403, 'A different staff member must confirm this link (two-person check).', 'SAME_USER');
    }
    const note = str((req.body || {}).note);
    db.tx(() => {
      db.run("UPDATE patient_links SET status = 'confirmed', confirmed_by = ?, confirmed_at = ? WHERE id = ?", req.user.id, nowIso(), id);
      audit(req.user, 'confirm_link', link.patient_a, { link_id: id, with: link.patient_b, link_type: link.link_type, note });
      audit(req.user, 'confirm_link', link.patient_b, { link_id: id, with: link.patient_a, link_type: link.link_type, note });
    });
    // Nothing is merged, overwritten or deleted. Entries made while unidentified
    // need review before they appear in the real patient's history.
    const pending = link.link_type === 'reconciled_temporary' ? db.get('SELECT COUNT(*) AS n FROM records WHERE patient_id = ? AND review_required = 1', link.patient_a).n : 0;
    res.json({ ok: true, link: db.get('SELECT * FROM patient_links WHERE id = ?', id), records_pending_review: pending });
  })
);

r.post(
  '/links/reverse',
  requireRole(...STAFF),
  wrap((req, res) => {
    const db = getDb();
    const b = req.body || {};
    const link = db.get('SELECT * FROM patient_links WHERE id = ?', Number(b.link_id));
    if (!link) throw new HttpError(404, 'Link not found', 'NOT_FOUND');
    if (link.status === 'reversed') throw new HttpError(409, 'Link is already reversed');
    const reason = str(b.reason);
    if (!reason) throw new HttpError(400, 'Give a reason for reversing the link', 'REASON_REQUIRED');
    db.tx(() => {
      db.run("UPDATE patient_links SET status = 'reversed', reversed_by = ?, reversed_at = ?, reverse_reason = ? WHERE id = ?", req.user.id, nowIso(), reason, link.id);
      audit(req.user, 'reverse_link', link.patient_a, { link_id: link.id, with: link.patient_b, previous_status: link.status, reason });
      audit(req.user, 'reverse_link', link.patient_b, { link_id: link.id, with: link.patient_a, previous_status: link.status, reason });
    });
    res.json({ ok: true });
  })
);

// Reconciliation queue and other link lists.
r.get(
  '/links',
  requireRole(...STAFF),
  wrap((req, res) => {
    const db = getDb();
    const status = ['proposed', 'confirmed', 'reversed'].includes(req.query.status) ? req.query.status : null;
    const rows = db.all(
      `SELECT l.*, pu.full_name AS proposed_by_name, pu.username AS proposed_by_username, cu.full_name AS confirmed_by_name, ru.full_name AS reversed_by_name
       FROM patient_links l JOIN users pu ON pu.id = l.proposed_by
       LEFT JOIN users cu ON cu.id = l.confirmed_by LEFT JOIN users ru ON ru.id = l.reversed_by
       ${status ? 'WHERE l.status = ?' : ''} ORDER BY l.id DESC LIMIT 200`,
      ...(status ? [status] : [])
    );
    const out = rows.map((l) => {
      const a = db.get('SELECT * FROM patients WHERE id = ?', l.patient_a);
      const b = db.get('SELECT * FROM patients WHERE id = ?', l.patient_b);
      return {
        ...l,
        can_confirm: l.status === 'proposed' && l.proposed_by !== req.user.id,
        a: { ...svc.alertSummary(db, a), identity_notes: a.identity_notes, found_location: a.found_location, brought_by: a.brought_by, arrival_time: a.arrival_time, temporary_label: a.temporary_label },
        b: { ...svc.alertSummary(db, b), identity_notes: b.identity_notes, allergies: b.allergies, allergy_status: b.allergy_status },
        sources: db.all('SELECT s.field, s.value, s.source, s.created_at, u.full_name AS recorded_by FROM identity_sources s LEFT JOIN users u ON u.id = s.recorded_by WHERE s.patient_id IN (?, ?) ORDER BY s.id', l.patient_a, l.patient_b),
        records_pending_review: db.get('SELECT COUNT(*) AS n FROM records r WHERE r.patient_id = ? AND r.review_required = 1 AND r.id NOT IN (SELECT record_id FROM record_reviews)', l.patient_a).n,
      };
    });
    res.json({ links: out });
  })
);

// Review an entry made while the patient was unidentified (append-only review row).
r.post(
  '/records/:id/review',
  requireRole('nurse', 'doctor'),
  wrap((req, res) => {
    const db = getDb();
    const rec = db.get('SELECT * FROM records WHERE id = ?', Number(req.params.id));
    if (!rec) throw new HttpError(404, 'Record not found', 'NOT_FOUND');
    if (!rec.review_required) throw new HttpError(400, 'This record does not need review');
    if (db.get('SELECT id FROM record_reviews WHERE record_id = ?', rec.id)) throw new HttpError(409, 'Already reviewed');
    db.run('INSERT INTO record_reviews (record_id, reviewed_by, note, created_at) VALUES (?,?,?,?)', rec.id, req.user.id, str((req.body || {}).note), nowIso());
    audit(req.user, 'review_record', rec.patient_id, { record_id: rec.id });
    res.status(201).json({ ok: true });
  })
);

// ---- Name alerts and possible duplicates queue
r.get(
  '/name-alerts',
  requireRole('reception', 'nurse', 'doctor', 'admin'),
  wrap((req, res) => {
    const db = getDb();
    res.json(computeAlertQueue(db, { onlyOpen: req.query.all !== '1' }));
  })
);

// Same / Different / Not sure. "Same" proposes a same_person link (never a merge).
r.post(
  '/name-alerts/decide',
  requireRole('reception', 'nurse', 'doctor', 'admin'),
  wrap((req, res) => {
    const db = getDb();
    const b = req.body || {};
    const decision = b.decision;
    if (!['same', 'different', 'not_sure'].includes(decision)) throw new HttpError(400, 'decision must be same, different or not_sure');
    const pa = svc.getPatient(db, b.patient_a);
    const pb = svc.getPatient(db, b.patient_b);
    const note = str(b.note);
    let link = null;
    db.tx(() => {
      db.run('INSERT INTO alert_decisions (patient_a, patient_b, alert_type, decision, note, user_id, created_at) VALUES (?,?,?,?,?,?,?)', pa.id, pb.id, str(b.alert_type, 40) || 'name_alert', decision, note, req.user.id, nowIso());
      if (decision === 'same') {
        link = propose(db, req.user, { a: pa.id, b: pb.id, type: pa.is_temporary_identity || pb.is_temporary_identity ? 'reconciled_temporary' : 'same_person', reason: note || 'Marked "Same person" in the alerts queue' });
      }
      audit(req.user, 'alert_decision', pa.id, { with: pb.id, decision, note });
    });
    res.json({ ok: true, link });
  })
);

module.exports = r;
