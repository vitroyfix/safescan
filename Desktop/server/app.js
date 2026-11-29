'use strict';
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const config = require('./config');
const auth = require('./auth');
const { lanAddresses } = require('./network');

function createApp() {
  const app = express();
  app.set('trust proxy', false);
  app.disable('x-powered-by');
  app.use(cors()); // the mobile app calls from another origin on the LAN
  app.use(express.json({ limit: '200kb' }));

  const api = express.Router();

  api.get('/health', (req, res) => {
    const addrs = lanAddresses();
    res.json({
      ok: true,
      service: 'safescan',
      demo: config.demoMode,
      synthetic_data_only: true,
      hospital: config.hospitalName,
      port: config.port,
      server_url: addrs[0] ? `http://${addrs[0].address}:${config.port}` : `http://localhost:${config.port}`,
      addresses: addrs,
      stations: config.stations,
      wards: config.wards,
      // Whether the AI handover summary is switched on (never reveals the key).
      ai_summary: (({ enabled, model }) => ({ enabled, model }))(require('./services/ai').status()),
      time: new Date().toISOString(),
    });
  });

  api.use(auth.router());
  // Everything below needs a valid JWT.
  api.use(auth.requireAuth);
  api.use(require('./routes/patients'));
  api.use(require('./routes/scan'));
  api.use(require('./routes/face'));
  api.use(require('./routes/records'));
  api.use(require('./routes/inpatients'));
  api.use(require('./routes/admin'));

  app.use('/api', api);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown API endpoint', code: 'NOT_FOUND' }));

  // Serve the built React app (production / Electron).
  const dist = path.join(__dirname, '..', 'client', 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Server error: ' + err.message : err.message, code: err.code, ...(err.extra || {}) });
  });
  return app;
}

module.exports = { createApp };
