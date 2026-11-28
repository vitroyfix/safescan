'use strict';
const os = require('os');

// Private IPv4 addresses of this PC, best guess first (Wi-Fi/Ethernet, not virtual adapters).
function lanAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces();
  for (const [name, list] of Object.entries(ifaces)) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal) continue;
      // Virtual adapters by name or MAC prefix (VirtualBox, Hyper-V, VMware).
      const virtual =
        /vethernet|virtualbox|vmware|hyper-v|wsl|docker|loopback|tailscale|zerotier/i.test(name) ||
        /^(0a:00:27|08:00:27|00:15:5d|00:50:56|00:0c:29|00:05:69|00:1c:14)/i.test(a.mac || '');
      const priv = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address);
      out.push({ name, address: a.address, score: (priv ? 2 : 0) + (virtual ? -3 : 0) + (/wi-?fi|wlan|ethernet/i.test(name) ? 1 : 0) });
    }
  }
  out.sort((x, y) => y.score - x.score);
  return out.map(({ name, address }) => ({ name, address }));
}

module.exports = { lanAddresses };
