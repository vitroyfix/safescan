'use strict';
const express = require('express');
const { getDb } = require('../db');
const { requireRole } = require('../auth');
const jobs = require('../jobs');
const config = require('../config');
const { audit, wrap } = require('../util');

const r = express.Router();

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
