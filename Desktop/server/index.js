'use strict';
// Entry point: `npm run server` (also required by Electron).
const config = require('./config');
const { getDb } = require('./db');
const { createApp } = require('./app');
const { lanAddresses } = require('./network');

function start({ port = config.port, host = config.host, quiet = false } = {}) {
  const db = getDb();
  const users = db.get('SELECT COUNT(*) AS n FROM users').n;
  if (users === 0) {
    if (!quiet) console.log('Empty database: loading synthetic demo data (npm run seed to reset).');
    require('./seed').seed(db);
  } else if (config.demoMode) {
    // Demo logins added in newer versions (e.g. pharmacist1) appear without a reseed.
    const added = require('./seed').ensureDemoUsers(db);
    if (added.length && !quiet) console.log(`Added demo login(s): ${added.join(', ')} (password demo1234)`);
  }
  const jobs = require('./jobs');
  jobs.startSchedules();
  require('./services/face').startSidecar(); // only when FACE_ENABLED=true

  const app = createApp();
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => {
      if (!quiet) {
        console.log(`SafeScan API listening on http://${host}:${port}`);
        for (const a of lanAddresses()) console.log(`  Mobile app server: http://${a.address}:${port}   (${a.name})`);
        console.log('  DEMO - synthetic data only');
      }
      resolve(server);
    });
    server.on('error', reject);
  });
}

if (require.main === module) {
  start().catch((e) => {
    if (e.code === 'EADDRINUSE') console.error(`Port ${config.port} is already in use. Is SafeScan already running?`);
    else console.error(e);
    process.exit(1);
  });
}

module.exports = { start };
