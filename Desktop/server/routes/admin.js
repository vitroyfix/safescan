'use strict';
const express = require('express');
const { getDb } = require('../db');
const { requireRole } = require('../auth');
const jobs = require('../jobs');
const config = require('../config');
const { audit, wrap, startOfToday } = require('../util');

const r = express.Router();

// Near-miss dashboard: counts by kind and station plus the latest events.
r.get(
  '/near-misses',
  requireRole('reception', 'nurse', 'doctor', 'lab', 'admin'),
  wrap((req, res) => {
    const db = getDb();
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
    const since = req.query.today === '1' ? startOfToday() : new Date(Date.now() - days * 86400000).toISOString();
    const byKind = db.all('SELECT kind, COUNT(*) AS n FROM near_misses WHERE created_at >= ? GROUP BY kind ORDER BY n DESC', since);
    const byStation = db.all("SELECT COALESCE(station, '-') AS station, COUNT(*) AS n FROM near_misses WHERE created_at >= ? GROUP BY station ORDER BY n DESC", since);
    const byStationKind = db.all("SELECT COALESCE(station, '-') AS station, kind, COUNT(*) AS n FROM near_misses WHERE created_at >= ? GROUP BY station, kind", since);
    const events = db.all(
      `SELECT n.*, u.full_name AS user_name, u.role AS user_role, p.patient_number,
         CASE WHEN p.is_temporary_identity = 1 AND p.first_name IS NULL THEN p.temporary_label ELSE trim(COALESCE(p.first_name,'') || ' ' || COALESCE(p.last_name,'')) END AS patient_name
       FROM near_misses n LEFT JOIN users u ON u.id = n.user_id LEFT JOIN patients p ON p.id = n.patient_id
       WHERE n.created_at >= ? ORDER BY n.id DESC LIMIT 200`,
      since
    );
    res.json({
      since,
      total: events.length,
      today: db.get('SELECT COUNT(*) AS n FROM near_misses WHERE created_at >= ?', startOfToday()).n,
      by_kind: byKind,
      by_station: byStation,
      by_station_kind: byStationKind,
      overrides_used: db.get('SELECT COUNT(*) AS n FROM records WHERE recorded_without_scan = 1 AND created_at >= ?', since).n,
      events,
    });
  })
);

// Audit log: admin only.
r.get(
  '/audit',
  requireRole('admin'),
  wrap((req, res) => {
    const db = getDb();
    const where = [];
    const params = [];
    if (req.query.user) {
      where.push('(a.user_name = ? OR a.user_id = ?)');
      params.push(String(req.query.user), Number(req.query.user) || -1);
    }
    if (req.query.patient) {
      const q = String(req.query.patient);
      where.push('(a.patient_id = ? OR p.patient_number = ?)');
      params.push(Number(q) || -1, q.toUpperCase());
    }
    if (req.query.action) {
      where.push('a.action = ?');
      params.push(String(req.query.action));
    }
    if (req.query.station) {
      where.push('a.station = ?');
      params.push(String(req.query.station));
    }
    if (req.query.from) {
      where.push('a.created_at >= ?');
      params.push(String(req.query.from));
    }
    if (req.query.to) {
      where.push('a.created_at <= ?');
      params.push(String(req.query.to));
    }
    const limit = Math.min(Number(req.query.limit) || 300, 2000);
    const rows = db.all(
      `SELECT a.*, p.patient_number FROM audit_log a LEFT JOIN patients p ON p.id = a.patient_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC LIMIT ${limit}`,
      ...params
    );
    res.json({
      entries: rows,
      actions: db.all('SELECT DISTINCT action FROM audit_log ORDER BY action').map((x) => x.action),
      users: db.all('SELECT username, full_name, role FROM users ORDER BY username'),
    });
  })
);

r.post(
  '/admin/consent-job',
  requireRole('admin'),
  wrap((req, res) => {
    const result = jobs.runConsentJob(req.user);
    res.json(result);
  })
);

r.post(
  '/admin/backup',
  requireRole('admin'),
  wrap((req, res) => {
    const result = jobs.backupNow();
    audit(req.user, 'backup', null, result);
    res.json(result);
  })
);

r.get(
  '/admin/jobs',
  requireRole('admin'),
  wrap((req, res) => {
    const db = getDb();
    res.json({
      consent: jobs.lastRun('consent'),
      backup: jobs.lastRun('backup'),
      backup_dir: config.backupDir,
      pending_consent_deletions: db.get('SELECT COUNT(*) AS n FROM patients WHERE consent_to_store = 0 AND anonymised_at IS NULL').n,
      due_now: db.get('SELECT COUNT(*) AS n FROM patients WHERE consent_to_store = 0 AND anonymised_at IS NULL AND data_delete_after <= ?', new Date().toISOString()).n,
    });
  })
);

module.exports = r;
