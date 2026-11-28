'use strict';
const crypto = require('crypto');
const { getDb } = require('./db');

const nowIso = () => new Date().toISOString();
const minutesFromNow = (m) => new Date(Date.now() + m * 60000).toISOString();
const minutesAgo = (m) => new Date(Date.now() - m * 60000).toISOString();

// End of the current local day (outpatient tokens expire then).
function endOfToday() {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d.toISOString();
}
function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

// Random URL-safe scan token: 18 bytes -> 24 chars. Carries no patient data.
const newToken = () => crypto.randomBytes(18).toString('base64url');

// Short printed fallback code, e.g. "K7QM-3XHP" (no 0/O/1/I to avoid misreads).
const SHORT_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newShortCode() {
  const bytes = crypto.randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += SHORT_ALPHABET[bytes[i] % SHORT_ALPHABET.length];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}
const normaliseShortCode = (c) => {
  const s = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4)}` : null;
};

function normalisePhone(p) {
  if (!p) return null;
  let s = String(p).replace(/[^\d+]/g, '');
  if (s.startsWith('+254')) s = '0' + s.slice(4);
  else if (s.startsWith('254') && s.length === 12) s = '0' + s.slice(3);
  return s || null;
}

function ageFromDob(dob, at = new Date()) {
  if (!dob) return null;
  const d = new Date(dob);
  if (isNaN(d)) return null;
  let age = at.getFullYear() - d.getFullYear();
  const m = at.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && at.getDate() < d.getDate())) age--;
  return age;
}

function fullName(p) {
  if (!p) return '';
  if (p.is_temporary_identity && !p.first_name && !p.last_name) return p.temporary_label || 'Unknown';
  return [p.first_name, p.middle_name, p.last_name].filter(Boolean).join(' ') || p.temporary_label || 'Unknown';
}

function audit(user, action, patientId = null, detail = null, ip = null) {
  const db = getDb();
  db.run(
    `INSERT INTO audit_log (user_id, user_name, station, action, patient_id, detail, ip, created_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    user ? user.id : null,
    user ? user.username : null,
    user ? user.station : null,
    action,
    patientId,
    detail == null ? null : typeof detail === 'string' ? detail : JSON.stringify(detail),
    ip,
    nowIso()
  );
}

function nearMiss(user, kind, patientId, detail) {
  const db = getDb();
  db.run(
    `INSERT INTO near_misses (user_id, station, patient_id, kind, detail, created_at) VALUES (?,?,?,?,?,?)`,
    user ? user.id : null,
    user ? user.station : null,
    patientId,
    kind,
    detail,
    nowIso()
  );
  audit(user, 'near_miss', patientId, { kind, detail });
}

class HttpError extends Error {
  constructor(status, message, code, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

// Wrap sync/async route handlers so thrown errors reach the error middleware.
const wrap = (fn) => (req, res, next) => {
  try {
    const r = fn(req, res, next);
    if (r && typeof r.catch === 'function') r.catch(next);
  } catch (e) {
    next(e);
  }
};

module.exports = {
  nowIso,
  minutesFromNow,
  minutesAgo,
  endOfToday,
  startOfToday,
  newToken,
  newShortCode,
  normaliseShortCode,
  normalisePhone,
  ageFromDob,
  fullName,
  audit,
  nearMiss,
  HttpError,
  wrap,
};
