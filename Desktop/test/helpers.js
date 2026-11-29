'use strict';
// Each test file gets its own fresh temporary database with seed data.
const os = require('os');
const path = require('path');
const fs = require('fs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'safescan-test-'));
process.env.SAFESCAN_DATA_DIR = dir;
process.env.SAFESCAN_NO_JOBS = '1';
process.env.SAFESCAN_LOGIN_MAX = '1000';

const request = require('supertest');
const dbmod = require('../server/db');
const { seed } = require('../server/seed');
const { createApp } = require('../server/app');

const db = dbmod.getDb();
const seeded = seed(db);
const app = createApp();

const tokens = {};
async function login(username, station = 'Triage') {
  const k = `${username}@${station}`;
  if (tokens[k]) return tokens[k];
  const res = await request(app).post('/api/auth/login').send({ username, password: 'demo1234', station });
  if (res.status !== 200) throw new Error(`login failed for ${username}: ${res.status} ${JSON.stringify(res.body)}`);
  tokens[k] = res.body.token;
  return res.body.token;
}

// Authenticated request helper: api('nurse1').get('/api/...')
function api(username, station) {
  const wrapM = (method) => (url) => {
    const req = request(app)[method](url);
    const origThen = req.then.bind(req);
    req.then = (res, rej) =>
      login(username, station).then((t) => {
        req.set('Authorization', `Bearer ${t}`);
        return origThen(res, rej);
      }, rej);
    return req;
  };
  return { get: wrapM('get'), post: wrapM('post'), put: wrapM('put'), delete: wrapM('delete') };
}

function tokenFor(patientKey) {
  const id = seeded.patients[patientKey];
  return db.get("SELECT * FROM scan_tokens WHERE patient_id = ? AND voided_at IS NULL ORDER BY CASE kind WHEN 'admission' THEN 0 ELSE 1 END, id DESC LIMIT 1", id);
}

module.exports = { app, db, seeded, login, api, request, tokenFor, dir };
