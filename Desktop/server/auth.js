'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const config = require('./config');
const { getDb } = require('./db');
const { audit, nowIso, HttpError, wrap } = require('./util');

const CLINICAL_ROLES = ['nurse', 'doctor', 'lab', 'pharmacist'];

function signToken(user, station, sid) {
  return jwt.sign(
    { sub: user.id, username: user.username, role: user.role, full_name: user.full_name, station, sid },
    config.jwtSecret(),
    { expiresIn: config.jwtExpiry }
  );
}

function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  if (!m) return next(new HttpError(401, 'Not logged in', 'NO_TOKEN'));
  let payload;
  try {
    payload = jwt.verify(m[1], config.jwtSecret());
  } catch (e) {
    return next(new HttpError(401, 'Session expired, please log in again', 'BAD_TOKEN'));
  }
  const user = getDb().get('SELECT id, username, full_name, role, active, must_change_password FROM users WHERE id = ?', payload.sub);
  if (!user || !user.active) return next(new HttpError(401, 'User disabled', 'BAD_TOKEN'));
  req.user = {
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    role: user.role,
    station: payload.station,
    sid: payload.sid,
    must_change_password: !!user.must_change_password && !config.demoMode,
  };
  // Outside demo mode, seeded accounts must change their password first.
  if (req.user.must_change_password && !req.path.startsWith('/auth/') && req.path !== '/me') {
    return next(new HttpError(403, 'You must change your password first', 'MUST_CHANGE_PASSWORD'));
  }
  next();
}

const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return next(new HttpError(403, `This action needs role: ${roles.join(' or ')}`, 'FORBIDDEN'));
  }
  next();
};

const isClinical = (user) => CLINICAL_ROLES.includes(user.role);

function router() {
  const r = express.Router();
  const limiter = rateLimit({
    windowMs: config.loginRateLimit.windowMs,
    limit: config.loginRateLimit.max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many login attempts. Wait 15 minutes and try again.', code: 'RATE_LIMITED' },
  });

  r.post(
    '/auth/login',
    limiter,
    wrap((req, res) => {
      const { username, password, station } = req.body || {};
      if (!username || !password) throw new HttpError(400, 'Username and password are required');
      if (!station || typeof station !== 'string' || !station.trim()) throw new HttpError(400, 'Choose a station');
      const db = getDb();
      const user = db.get('SELECT * FROM users WHERE username = ? AND active = 1', String(username).trim().toLowerCase());
      if (!user || !bcrypt.compareSync(String(password), user.password_hash)) {
        audit(null, 'login', null, { username: String(username).slice(0, 50), success: false, station }, req.ip);
        throw new HttpError(401, 'Wrong username or password', 'BAD_LOGIN');
      }
      const st = station.trim().slice(0, 60);
      const created = nowIso();
      const expires = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
      const sid = db.run(
        'INSERT INTO login_sessions (user_id, station, ip, created_at, expires_at) VALUES (?,?,?,?,?)',
        user.id, st, req.ip, created, expires
      ).lastInsertRowid;
      const token = signToken(user, st, sid);
      audit({ id: user.id, username: user.username, station: st }, 'login', null, { success: true }, req.ip);
      res.json({
        token,
        user: {
          id: user.id,
          username: user.username,
          full_name: user.full_name,
          role: user.role,
          station: st,
          must_change_password: !!user.must_change_password && !config.demoMode,
        },
      });
    })
  );

  r.post(
    '/auth/change-password',
    requireAuth,
    wrap((req, res) => {
      const { current_password, new_password } = req.body || {};
      const db = getDb();
      const user = db.get('SELECT * FROM users WHERE id = ?', req.user.id);
      if (!bcrypt.compareSync(String(current_password || ''), user.password_hash)) throw new HttpError(400, 'Current password is wrong');
      if (!new_password || String(new_password).length < 8) throw new HttpError(400, 'New password must be at least 8 characters');
      if (new_password === current_password) throw new HttpError(400, 'New password must be different');
      db.run('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', bcrypt.hashSync(String(new_password), 10), user.id);
      audit(req.user, 'login', null, { password_changed: true });
      res.json({ ok: true });
    })
  );

  r.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));
  return r;
}

module.exports = { router, requireAuth, requireRole, isClinical, CLINICAL_ROLES, signToken };
