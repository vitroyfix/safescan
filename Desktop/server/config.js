'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// SAFESCAN_DATA_DIR lets Electron point the data folder at the user profile.
const dataDir = path.resolve(process.env.SAFESCAN_DATA_DIR || path.join(__dirname, '..', 'data'));

const config = {
  dataDir,
  dbFile: process.env.SAFESCAN_DB || path.join(dataDir, 'safescan.db'),
  backupDir: path.join(dataDir, 'backups'),
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || '0.0.0.0',
  // Demo mode: seeded users are NOT forced to change password at first login.
  demoMode: process.env.SAFESCAN_DEMO !== '0',
  jwtExpiry: process.env.SAFESCAN_JWT_EXPIRY || '12h',
  hospitalName: 'Guru Nanak Ramgarhia Sikh Hospital',
  patientNumberPrefix: 'GN',
  scanSessionMinutes: 10,
  sampleTakenScanMinutes: 5,
  staleLabHours: 24,
  consentRetentionDays: 30,
  loginRateLimit: { windowMs: 15 * 60 * 1000, max: Number(process.env.SAFESCAN_LOGIN_MAX || 20) },
  stations: ['Reception', 'Triage', 'Waiting Room', 'Lab', 'Consultation 1', 'Consultation 2', 'Pharmacy', 'Ward A', 'Ward B', 'Maternity', 'Casualty', 'Admin Office'],
  wards: ['Ward A', 'Ward B', 'Maternity', 'Paediatric', 'ICU'],
};

let secret = null;
// Random JWT secret, generated on first run and stored locally.
config.jwtSecret = function jwtSecret() {
  if (secret) return secret;
  if (process.env.SAFESCAN_JWT_SECRET) return (secret = process.env.SAFESCAN_JWT_SECRET);
  const file = path.join(dataDir, 'jwt-secret.txt');
  fs.mkdirSync(dataDir, { recursive: true });
  if (fs.existsSync(file)) {
    secret = fs.readFileSync(file, 'utf8').trim();
  } else {
    secret = crypto.randomBytes(48).toString('base64url');
    fs.writeFileSync(file, secret, { mode: 0o600 });
  }
  return secret;
};

module.exports = config;
