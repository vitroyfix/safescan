'use strict';
// Patient name matcher. No dependencies.
//
// Principle: a name is a label, not an identity. The matcher only FLAGS.
// It never merges, overwrites or deletes anything.
//
// Two outputs:
//   possible_duplicate : similar name AND a matching strong identifier (ID, DOB or phone)
//   name_alert         : similar name but identifiers differ (different people who could be confused)
// plus family alerts  : twins / siblings / shared guardian phone

// ---------------------------------------------------------------- normalise
function normaliseText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // strip accents
    .toLowerCase()
    .replace(/['’`]/g, '') // Ng'ang'a -> nganga
    .replace(/[^a-z\s]/g, ' ') // punctuation, hyphens, digits -> space
    .replace(/\s+/g, ' ')
    .trim();
}
const tokenise = (s) => normaliseText(s).split(' ').filter((t) => t.length > 0);

// ------------------------------------------------------------ variant table
// Each group = spellings of the SAME name.
const VARIANT_GROUPS = [
  ['mohammed', 'muhammad', 'mohamed', 'mohamud', 'mohammad', 'muhammed', 'mohamad', 'muhamad', 'muhamed', 'mohammud', 'mohd'],
  ['ali', 'aly', 'alli'],
  ['hassan', 'hasan', 'hasaan', 'hassane'],
  ['hussein', 'husein', 'hussain', 'husain', 'hussien'],
  ['abdullahi', 'abdulahi', 'abdullah', 'abdallah', 'abdalla'],
  ['ahmed', 'ahmad', 'ahmet', 'ahamed'],
  ['omar', 'omer', 'umar'],
  ['ibrahim', 'ebrahim', 'ibrahimu'],
  ['yusuf', 'yussuf', 'yusuph', 'youssef', 'yousuf', 'yousef'],
  ['fatuma', 'fatma', 'fatima', 'fatimah'],
  ['khadija', 'khadijah', 'hadija', 'kadija'],
  ['abdi', 'abdy'],
  ['kamau', 'kamao'],
  ['njeri', 'njery', 'njerii'],
  ['wambui', 'wambuy'],
  ['wanjiru', 'wanjirũ'],
  ['wanjiku', 'wanjikũ'],
  ['otieno', 'otiyeno'],
  ['ochieng', 'ochieing', 'ochien'],
  ['onyango', 'onyang'],
  ['mwangi', 'mwangy'],
  ['nganga', 'ngangah'],
  ['singh', 'sing', 'singhh'],
  ['kaur', 'kour', 'kaurr'],
  ['gurpreet', 'gurprit', 'gurpreeth', 'gurpret'],
  ['harpreet', 'harprit', 'harpret'],
  ['jaspreet', 'jasprit', 'jaspret'],
  ['manpreet', 'manprit'],
  ['kuldeep', 'kuldip'],
  ['sandeep', 'sandip'],
  ['amandeep', 'amandip'],
  ['catherine', 'katherine', 'catharine', 'kathryn', 'katharine'],
  ['stephen', 'steven', 'stefan'],
  ['geoffrey', 'jeffrey', 'jeffery', 'geofrey'],
  ['john', 'jon'],
  ['philip', 'phillip', 'filip'],
  ['elizabeth', 'elisabeth'],
  ['faith', 'faithe'],
];
// Pairs that look alike but are DIFFERENT names. Never treated as the same.
const CLOSE_DISTINCT = [
  ['wanjiru', 'wanjiku'],
  ['wanjiru', 'wangui'],
  ['wanjiku', 'wangui'],
  ['njeri', 'njoki'],
  ['wambui', 'wambura'],
  ['achieng', 'atieno'],
  ['akinyi', 'akeyo'],
  ['harpreet', 'harjeet'],
  ['gurpreet', 'gurjeet'],
  ['jaspreet', 'jasjeet'],
  ['hassan', 'hussein'],
  ['ali', 'alia'],
];

const variantOf = new Map();
VARIANT_GROUPS.forEach((group, i) => group.forEach((n) => variantOf.set(normaliseText(n), i)));
const closeDistinct = new Set();
for (const [a, b] of CLOSE_DISTINCT) {
  closeDistinct.add(`${a}|${b}`);
  closeDistinct.add(`${b}|${a}`);
}

// ---------------------------------------------------------------- phonetics
function soundex(s) {
  const t = normaliseText(s).replace(/\s/g, '');
  if (!t) return '';
  const codes = { b: 1, f: 1, p: 1, v: 1, c: 2, g: 2, j: 2, k: 2, q: 2, s: 2, x: 2, z: 2, d: 3, t: 3, l: 4, m: 5, n: 5, r: 6 };
  let out = t[0].toUpperCase();
  let prev = codes[t[0]] || 0;
  for (let i = 1; i < t.length && out.length < 4; i++) {
    const ch = t[i];
    const c = codes[ch] || 0;
    if (c && c !== prev) out += c;
    if (ch !== 'h' && ch !== 'w') prev = c;
  }
  return (out + '000').slice(0, 4);
}

// A simple phonetic key tuned for East African, Arabic and Punjabi spellings.
function phoneticKey(s) {
  let t = normaliseText(s).replace(/\s/g, '');
  if (!t) return '';
  t = t
    .replace(/ph/g, 'f')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/sh/g, 's')
    .replace(/ck/g, 'k')
    .replace(/q/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/z/g, 's')
    .replace(/y/g, 'i')
    .replace(/w(?=[aeiou])/g, 'w')
    .replace(/ee|ea|ie/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/h$/g, '')
    .replace(/(.)\1+/g, '$1'); // collapse doubled letters
  // keep first letter, drop later vowels (except final) so vowel spellings collapse
  return t[0] + t.slice(1).replace(/[aeiou]/g, '');
}

// ------------------------------------------------------------- jaro-winkler
function jaroWinkler(a, b) {
  if (a === b) return 1;
  const la = a.length;
  const lb = b.length;
  if (!la || !lb) return 0;
  const range = Math.max(0, Math.floor(Math.max(la, lb) / 2) - 1);
  const am = new Array(la).fill(false);
  const bm = new Array(lb).fill(false);
  let matches = 0;
  for (let i = 0; i < la; i++) {
    const lo = Math.max(0, i - range);
    const hi = Math.min(i + range + 1, lb);
    for (let j = lo; j < hi; j++) {
      if (bm[j] || a[i] !== b[j]) continue;
      am[i] = bm[j] = true;
      matches++;
      break;
    }
  }
  if (!matches) return 0;
  let k = 0;
  let trans = 0;
  for (let i = 0; i < la; i++) {
    if (!am[i]) continue;
    while (!bm[k]) k++;
    if (a[i] !== b[k]) trans++;
    k++;
  }
  const jaro = (matches / la + matches / lb + (matches - trans / 2) / matches) / 3;
  let prefix = 0;
  while (prefix < 4 && prefix < la && prefix < lb && a[prefix] === b[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

// ------------------------------------------------------- token comparison
// Returns { score 0..1, kind } for two single name parts.
function compareTokens(a, b) {
  const x = normaliseText(a);
  const y = normaliseText(b);
  if (!x || !y) return { score: 0, kind: 'none' };
  if (x === y) return { score: 1, kind: 'exact' };
  if (closeDistinct.has(`${x}|${y}`)) return { score: 0.85, kind: 'close' };
  const vx = variantOf.get(x);
  const vy = variantOf.get(y);
  if (vx !== undefined && vx === vy) return { score: 0.97, kind: 'variant' };
  // Different known names (each in its own group) are not the same name,
  // even if they look alike, unless they are flagged close above.
  const jw = jaroWinkler(x, y);
  if (vx !== undefined && vy !== undefined && vx !== vy) {
    return jw >= 0.9 ? { score: 0.82, kind: 'close' } : { score: 0, kind: 'different' };
  }
  if (x.length >= 3 && phoneticKey(x) === phoneticKey(y)) return { score: 0.93, kind: 'phonetic' };
  if (jw >= 0.92 && soundex(x) === soundex(y)) return { score: 0.9, kind: 'phonetic' };
  if (jw >= 0.9) return { score: 0.84, kind: 'close' };
  return { score: 0, kind: 'different' };
}

// --------------------------------------------------------- name comparison
// Compares full names regardless of the order of the parts.
// level: 'same' (same name, spelling variants allowed), 'close' (similar but
// not identical names, e.g. Wanjiru/Wanjiku), or 'different'.
function compareTokenSets(A, B) {
  if (!A.length || !B.length) return { level: 'different', score: 0, pairs: [] };
  const cells = [];
  A.forEach((a, i) => B.forEach((b, j) => cells.push({ i, j, a, b, ...compareTokens(a, b) })));
  cells.sort((p, q) => q.score - p.score);
  const usedA = new Set();
  const usedB = new Set();
  const pairs = [];
  for (const c of cells) {
    if (usedA.has(c.i) || usedB.has(c.j)) continue;
    usedA.add(c.i);
    usedB.add(c.j);
    pairs.push(c);
  }
  const k = Math.min(A.length, B.length);
  const top = pairs.slice(0, k);
  const score = top.reduce((s, p) => s + p.score, 0) / k;
  let level = 'different';
  if (top.every((p) => p.score >= 0.9)) level = 'same';
  else if (top.every((p) => p.score >= 0.8)) level = 'close';
  // A single shared part (e.g. surname only) is not a similar name when both
  // people have two or more name parts.
  if (k === 1 && Math.max(A.length, B.length) > 1 && A.length > 1 && B.length > 1) level = 'different';
  return { level, score: Math.round(score * 100) / 100, pairs: top.map(({ a, b, score: s, kind }) => ({ a, b, score: s, kind })) };
}

const KIND_LABEL = { exact: 'identical', variant: 'spelling variant', phonetic: 'sounds the same', close: 'close but a different name' };

function describePairs(pairs) {
  return pairs
    .filter((p) => p.kind !== 'exact')
    .map((p) => `${cap(p.a)} ≈ ${cap(p.b)} (${KIND_LABEL[p.kind] || p.kind})`)
    .join(', ');
}
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

function nameVariantsOf(p) {
  const main = [p.first_name, p.middle_name, p.last_name].filter(Boolean).join(' ');
  const out = [];
  if (main) out.push(tokenise(main));
  for (const al of p.aliases || []) {
    const t = tokenise(al.alias_name || al);
    if (t.length) out.push(t);
  }
  return out;
}

// Compare two people's names, including any aliases. Best match wins.
function compareNames(p, q) {
  const A = nameVariantsOf(p);
  const B = nameVariantsOf(q);
  let best = { level: 'different', score: 0, pairs: [] };
  const rank = { different: 0, close: 1, same: 2 };
  for (const a of A) {
    for (const b of B) {
      const r = compareTokenSets(a, b);
      if (rank[r.level] > rank[best.level] || (rank[r.level] === rank[best.level] && r.score > best.score)) best = r;
    }
  }
  return best;
}

// Convenience: compare two name strings.
function nameSimilarity(a, b) {
  return compareTokenSets(tokenise(a), tokenise(b));
}

// ---------------------------------------------------- identifier comparison
const digits = (s) => {
  if (!s) return null;
  let t = String(s).replace(/[^\d]/g, '');
  if (t.startsWith('254') && t.length === 12) t = '0' + t.slice(3);
  return t || null;
};
const idNorm = (s) => (s ? String(s).toUpperCase().replace(/[^A-Z0-9]/g, '') || null : null);
const dateOnly = (s) => (s ? String(s).slice(0, 10) : null);

function compareIdentifiers(p, q) {
  const strong = []; // matching strong identifiers
  const conflicts = []; // hard evidence of different people
  const weak = []; // notes that carry little weight
  const nidP = idNorm(p.national_id_number);
  const nidQ = idNorm(q.national_id_number);
  if (nidP && nidQ) (nidP === nidQ ? strong : conflicts).push('national_id');
  const bcP = idNorm(p.birth_certificate_number);
  const bcQ = idNorm(q.birth_certificate_number);
  if (bcP && bcQ) (bcP === bcQ ? strong : conflicts).push('birth_certificate');
  const dP = dateOnly(p.date_of_birth);
  const dQ = dateOnly(q.date_of_birth);
  if (dP && dQ) {
    const estimated = !!p.dob_is_estimated || !!q.dob_is_estimated;
    if (dP === dQ) (estimated ? weak : strong).push('dob');
    else if (estimated) weak.push('dob_estimated_differs');
    else conflicts.push('dob');
  }
  const phP = digits(p.phone);
  const phQ = digits(q.phone);
  if (phP && phQ && phP === phQ) strong.push('phone');
  else if (phP && phQ) weak.push('phone_differs');
  const gP = digits(p.guardian_phone);
  const gQ = digits(q.guardian_phone);
  if (gP && gQ && gP === gQ) weak.push('guardian_phone');
  return { strong, conflicts, weak };
}

const ID_LABEL = { national_id: 'national ID', birth_certificate: 'birth certificate number', dob: 'date of birth', phone: 'phone' };
const listLabels = (arr) => arr.map((x) => ID_LABEL[x] || x).join(', ');

function isMinor(p) {
  if (!p.date_of_birth) return /^(0|1[0-7]|[1-9])\b|child|infant|baby/i.test(p.estimated_age_range || '');
  const d = new Date(p.date_of_birth);
  const now = new Date();
  return now.getFullYear() - d.getFullYear() - (now < new Date(now.getFullYear(), d.getMonth(), d.getDate()) ? 1 : 0) < 18;
}

function settleHint(p, q, ids, type) {
  const hints = [];
  const hasNid = p.national_id_number && q.national_id_number;
  if (type === 'possible_duplicate') {
    if (ids.strong.length === 1 && ids.strong[0] === 'phone') hints.push('Phones are often shared in families: confirm date of birth or ID before treating as the same person');
    if (!hasNid && !isMinor(p) && !isMinor(q)) hints.push('Check national ID against the existing record');
    if (isMinor(p) || isMinor(q)) hints.push("Ask for the guardian's name and the birth certificate number");
    hints.push('If it is the same person, open the existing record and start a new visit');
  } else {
    if (ids.conflicts.includes('dob')) hints.push('Dates of birth differ: always confirm date of birth at read-back');
    if (!hasNid && !isMinor(p) && !isMinor(q)) hints.push('Check national ID');
    if (isMinor(p) || isMinor(q)) hints.push("Ask for the guardian's name");
    hints.push('Identify by patient number and scan, never by name alone');
  }
  return hints.join('. ') + '.';
}

// ------------------------------------------------------- classify two people
// Returns null if there is nothing to flag, else an alert object.
function classify(p, q) {
  if (!p || !q || p.id === q.id) return null;
  const name = compareNames(p, q);
  const ids = compareIdentifiers(p, q);

  if (name.level !== 'different') {
    const nameWhy = name.level === 'same' ? 'Same or near-identical name' : 'Similar but different names';
    const detail = describePairs(name.pairs);
    const nameText = detail ? `${nameWhy}: ${detail}` : `${nameWhy}`;
    let type;
    let why;
    if (ids.conflicts.length) {
      type = 'name_alert';
      why = `${nameText}; but ${listLabels(ids.conflicts)} differ${ids.conflicts.length === 1 ? 's' : ''}, so these are probably different people who could be confused.`;
    } else if (ids.strong.length && (name.level === 'same' || ids.strong.includes('national_id') || ids.strong.includes('birth_certificate'))) {
      type = 'possible_duplicate';
      why = `${nameText}; and ${listLabels(ids.strong)} match${ids.strong.length === 1 ? 'es' : ''}.`;
    } else {
      type = 'name_alert';
      why = `${nameText}; no identifier proves they are the same person.`;
      if (ids.weak.includes('dob_estimated_differs')) why += ' (Date of birth is estimated, so it is weak evidence only.)';
    }
    return { type, name_level: name.level, score: name.score, pairs: name.pairs, identifiers: ids, why_flagged: why, what_would_settle_it: settleHint(p, q, ids, type) };
  }

  // Family alert: same surname, different first name, shared guardian/phone or twins.
  const sameSurname = p.last_name && q.last_name && compareTokens(p.last_name, q.last_name).score >= 0.9;
  if (sameSurname) {
    const sharedGuardianPhone = ids.weak.includes('guardian_phone') || (ids.strong.includes('phone') && (isMinor(p) || isMinor(q)));
    const sameDob = dateOnly(p.date_of_birth) && dateOnly(p.date_of_birth) === dateOnly(q.date_of_birth);
    if (sharedGuardianPhone || (sameDob && ids.strong.includes('phone'))) {
      const sub = sameDob ? 'twins' : isMinor(p) && isMinor(q) ? 'siblings' : 'shared_guardian';
      const label = { twins: 'Possible twins', siblings: 'Possible siblings', shared_guardian: 'Shared guardian/phone' }[sub];
      return {
        type: 'family',
        family_kind: sub,
        name_level: 'different',
        score: name.score,
        pairs: name.pairs,
        identifiers: ids,
        why_flagged: `${label}: same surname${sameDob ? ', same date of birth' : ''} and the same ${ids.weak.includes('guardian_phone') ? 'guardian phone' : 'phone'}. Easy to pick the wrong child.`,
        what_would_settle_it: 'Confirm first name and date of birth at every read-back; check the receipt or band, not the guardian.',
      };
    }
  }
  return null;
}

// Compare a candidate (e.g. registration form) against a list of patients.
// `nameAlertScope` is a Set of patient ids eligible for NAME ALERTS
// (active today / same ward); duplicates and family alerts check everyone.
function findMatches(candidate, patients, { nameAlertScope = null } = {}) {
  const possible_duplicates = [];
  const name_alerts = [];
  const family_alerts = [];
  for (const p of patients) {
    const r = classify(candidate, p);
    if (!r) continue;
    const item = { patient: p, ...r };
    if (r.type === 'possible_duplicate') possible_duplicates.push(item);
    else if (r.type === 'name_alert') {
      if (!nameAlertScope || nameAlertScope.has(p.id)) name_alerts.push(item);
    } else if (r.type === 'family') family_alerts.push(item);
  }
  const byScore = (a, b) => b.score - a.score;
  return { possible_duplicates: possible_duplicates.sort(byScore), name_alerts: name_alerts.sort(byScore), family_alerts };
}

// Fuzzy search helper: does a free-text query match this patient?
// Every query word must match some name part (prefix, variant, or phonetic).
function searchScore(query, p) {
  const q = tokenise(query);
  if (!q.length) return 0;
  let best = 0;
  for (const tokens of nameVariantsOf(p)) {
    let total = 0;
    let ok = true;
    for (const qt of q) {
      let m = 0;
      for (const t of tokens) {
        if (t === qt) m = Math.max(m, 1);
        else if (qt.length >= 2 && t.startsWith(qt)) m = Math.max(m, 0.95);
        else {
          const c = compareTokens(qt, t);
          if (c.kind !== 'close' || qt.length >= 4) m = Math.max(m, c.score);
        }
      }
      if (m < 0.8) {
        ok = false;
        break;
      }
      total += m;
    }
    if (ok) best = Math.max(best, total / q.length);
  }
  return best;
}

module.exports = {
  normaliseText,
  tokenise,
  soundex,
  phoneticKey,
  jaroWinkler,
  compareTokens,
  compareNames,
  nameSimilarity,
  compareIdentifiers,
  classify,
  findMatches,
  searchScore,
  isMinor,
  VARIANT_GROUPS,
  CLOSE_DISTINCT,
};
