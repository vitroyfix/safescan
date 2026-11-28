'use strict';
// Pairwise alert queue across the patient list.
// Possible duplicates: checked across ALL patients.
// Name alerts: only where at least one patient is active today / admitted (avoids alert fatigue).
// O(n^2) is fine for a demo; a real deployment would block on phonetic keys first.
const svc = require('./patients');
const matcher = require('../matcher');

const key = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

function computeAlertQueue(db, { onlyOpen = true } = {}) {
  const all = svc.loadMatchablePatients(db);
  const active = svc.activeTodayIds(db);
  const decisions = new Map();
  for (const d of db.all('SELECT d.*, u.full_name AS user_name FROM alert_decisions d JOIN users u ON u.id = d.user_id ORDER BY d.id')) decisions.set(key(d.patient_a, d.patient_b), d);
  const links = new Map();
  for (const l of db.all("SELECT * FROM patient_links WHERE status != 'reversed'")) links.set(key(l.patient_a, l.patient_b), l);

  const out = { possible_duplicates: [], name_alerts: [], family_alerts: [] };
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      const res = matcher.classify(a, b);
      if (!res) continue;
      if (res.type === 'name_alert' && !active.has(a.id) && !active.has(b.id)) continue;
      const k = key(a.id, b.id);
      const decision = decisions.get(k) || null;
      const link = links.get(k) || null;
      const open = !link && (!decision || decision.decision === 'not_sure');
      if (onlyOpen && !open) continue;
      const item = {
        key: k,
        type: res.type,
        family_kind: res.family_kind,
        why_flagged: res.why_flagged,
        what_would_settle_it: res.what_would_settle_it,
        matching_identifiers: res.identifiers.strong,
        conflicting_identifiers: res.identifiers.conflicts,
        a: svc.alertSummary(db, a),
        b: svc.alertSummary(db, b),
        decision: decision ? { decision: decision.decision, by: decision.user_name, at: decision.created_at, note: decision.note } : null,
        link: link ? { id: link.id, status: link.status, link_type: link.link_type } : null,
      };
      if (res.type === 'possible_duplicate') out.possible_duplicates.push(item);
      else if (res.type === 'name_alert') out.name_alerts.push(item);
      else out.family_alerts.push(item);
    }
  }
  return out;
}

module.exports = { computeAlertQueue, pairKey: key };
