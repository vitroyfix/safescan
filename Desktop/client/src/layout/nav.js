import { LayoutDashboard, Search, UserPlus, UserX, ScanLine, TriangleAlert, GitMerge, ShieldAlert, ScrollText } from 'lucide-react';

const CLINICAL = ['reception', 'nurse', 'doctor', 'admin'];

// Sidebar navigation. `roles: null` = everyone. `badge` picks a count from GET /api/dashboard.
export const NAV_GROUPS = [
  {
    label: null,
    items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard, roles: null }],
  },
  {
    label: 'Patients',
    items: [
      { to: '/search', label: 'Search', icon: Search, roles: null },
      { to: '/register', label: 'Register patient', icon: UserPlus, roles: ['reception', 'admin'] },
      { to: '/unidentified', label: 'Unidentified', icon: UserX, roles: CLINICAL },
    ],
  },
  {
    label: 'Scanning',
    items: [{ to: '/scan', label: 'Scan / Verify', icon: ScanLine, roles: null }],
  },
  {
    label: 'Safety',
    items: [
      { to: '/alerts', label: 'Name alerts', icon: TriangleAlert, roles: CLINICAL, badge: (c) => (c.name_alerts_today || 0) + (c.possible_duplicates || 0) },
      { to: '/reconcile', label: 'Reconciliation', icon: GitMerge, roles: null, badge: (c) => c.pending_reconciliations || 0 },
      { to: '/near-misses', label: 'Near-misses', icon: ShieldAlert, roles: null },
    ],
  },
  {
    label: 'Administration',
    items: [{ to: '/audit', label: 'Audit log', icon: ScrollText, roles: ['admin'] }],
  },
];

export function navForRole(role) {
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => !i.roles || i.roles.includes(role)) })).filter((g) => g.items.length);
}

export function isActive(to, path) {
  if (to === '/') return path === '/';
  if (to === '/search' && path.startsWith('/patients/')) return true; // patient pages live under Search
  return path === to || path.startsWith(`${to}/`);
}

// Breadcrumb for the top bar: [group, page].
export function crumbsFor(path) {
  if (path.match(/^\/patients\/\d+\/receipt$/)) return ['Patients', 'Receipt'];
  if (path.startsWith('/patients/')) return ['Patients', 'Patient profile'];
  if (path === '/downtime') return ['Support', 'Downtime sheet'];
  for (const g of NAV_GROUPS) {
    const item = g.items.find((i) => (i.to === '/' ? path === '/' : path === i.to));
    if (item) return g.label ? [g.label, item.label] : [item.label];
  }
  return ['Not found'];
}
