'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('../server/matcher');

test('Mohammed / Muhammad / Mohamed match as the same name', () => {
  for (const [a, b] of [['Mohammed', 'Muhammad'], ['Mohammed', 'Mohamed'], ['Muhammad', 'Mohamed'], ['Mohamud', 'Mohammad']]) {
    assert.equal(m.nameSimilarity(a, b).level, 'same', `${a} vs ${b}`);
  }
  assert.equal(m.nameSimilarity('Mohammed Ali Hassan', 'Muhammad Aly Hasan').level, 'same');
});

test('name parts are compared regardless of order', () => {
  assert.equal(m.nameSimilarity('Hassan Mohammed Ali', 'Muhammad Aly Hasan').level, 'same');
  assert.equal(m.nameSimilarity('Kamau Wanjiku', 'Wanjiku Kamau').level, 'same');
});

test('accents and punctuation are ignored', () => {
  assert.equal(m.nameSimilarity("Ng'ang'a", 'Nganga').level, 'same');
  assert.equal(m.nameSimilarity('José', 'Jose').level, 'same');
});

test('clearly different names do not match', () => {
  assert.equal(m.nameSimilarity('John Kamau', 'Peter Otieno').level, 'different');
  assert.equal(m.nameSimilarity('Mohammed Ali Hassan', 'Abdullahi Hassan Ali').level, 'different');
  assert.equal(m.nameSimilarity('John Kamau', 'Peter Kamau').level, 'different');
  assert.equal(m.nameSimilarity('Faith Njeri', 'Grace Wanjiku').level, 'different');
});

test('Wanjiru / Wanjiku are close but distinct', () => {
  const r = m.nameSimilarity('Wanjiru', 'Wanjiku');
  assert.equal(r.level, 'close');
  assert.equal(m.compareTokens('Wanjiru', 'Wanjiku').kind, 'close');
  assert.equal(m.nameSimilarity('Wanjiru Kamau', 'Wanjiku Kamau').level, 'close');
});

test('variant table and phonetics: Kamau/Kamao, Singh/Sing, Gurpreet/Gurprit', () => {
  assert.equal(m.nameSimilarity('Kamau', 'Kamao').level, 'same');
  assert.equal(m.nameSimilarity('Gurpreet Kaur', 'Gurprit Kour').level, 'same');
  assert.equal(m.nameSimilarity('Harjeet Singh', 'Harjeet Sing').level, 'same');
});

test('a differing national ID overrides a perfect name match', () => {
  const a = { id: 1, first_name: 'Peter', last_name: 'Ochieng', date_of_birth: '1980-01-01', national_id_number: '11111111' };
  const b = { id: 2, first_name: 'Peter', last_name: 'Ochieng', date_of_birth: '1980-01-01', national_id_number: '22222222' };
  const r = m.classify(a, b);
  assert.equal(r.type, 'name_alert');
  assert.ok(r.identifiers.conflicts.includes('national_id'));
  assert.match(r.why_flagged, /national ID/);
});

test('a differing birth certificate number means different people', () => {
  const a = { id: 1, first_name: 'Baraka', last_name: 'Otieno', date_of_birth: '2020-01-01', birth_certificate_number: 'BC1' };
  const b = { id: 2, first_name: 'Baraka', last_name: 'Otieno', date_of_birth: '2020-01-01', birth_certificate_number: 'BC2' };
  assert.equal(m.classify(a, b).type, 'name_alert');
});

test('an estimated DOB is not treated as a mismatch', () => {
  const a = { id: 1, first_name: 'Kiprotich', last_name: 'Sang', date_of_birth: '1941-01-01', dob_is_estimated: 1, phone: '0767000011' };
  const b = { id: 2, first_name: 'Kiprotich', last_name: 'Sang', date_of_birth: '1945-06-15', dob_is_estimated: 0, phone: '0767000011' };
  const r = m.classify(a, b);
  assert.ok(!r.identifiers.conflicts.includes('dob'));
  assert.equal(r.type, 'possible_duplicate'); // phone matches, DOB is weak evidence only
  // Without the estimate flag the DOB difference means different people.
  const r2 = m.classify({ ...a, dob_is_estimated: 0 }, b);
  assert.equal(r2.type, 'name_alert');
});

test('same name + same ID = POSSIBLE DUPLICATE with explanation and hint', () => {
  const a = { id: 1, first_name: 'Faith', middle_name: 'Wambui', last_name: 'Njeri', national_id_number: '36612021', date_of_birth: '1999-02-11' };
  const b = { id: 2, first_name: 'Faith', last_name: 'Njeri', national_id_number: '36612021' };
  const r = m.classify(a, b);
  assert.equal(r.type, 'possible_duplicate');
  assert.ok(r.why_flagged.length > 10);
  assert.ok(r.what_would_settle_it.length > 10);
});

test('Wanjiru/Wanjiku Kamau is a name alert, never a duplicate, even with same phone', () => {
  const a = { id: 1, first_name: 'Wanjiru', last_name: 'Kamau', phone: '0711000000' };
  const b = { id: 2, first_name: 'Wanjiku', last_name: 'Kamau', phone: '0711000000' };
  assert.equal(m.classify(a, b).type, 'name_alert');
});

test('twins and siblings sharing a guardian phone are a family alert', () => {
  const t1 = { id: 1, first_name: 'Baraka', last_name: 'Mwangi', date_of_birth: '2021-02-14', guardian_phone: '0745678907' };
  const t2 = { id: 2, first_name: 'Neema', last_name: 'Mwangi', date_of_birth: '2021-02-14', guardian_phone: '0745678907' };
  const r = m.classify(t1, t2);
  assert.equal(r.type, 'family');
  assert.equal(r.family_kind, 'twins');
  const s1 = { id: 3, first_name: 'Amani', last_name: 'Njoroge', date_of_birth: '2016-08-03', guardian_phone: '0756789009' };
  const s2 = { id: 4, first_name: 'Imani', last_name: 'Njoroge', date_of_birth: '2018-12-19', guardian_phone: '0756789009' };
  assert.equal(m.classify(s1, s2).family_kind, 'siblings');
});

test('aliases are matched too (married name)', () => {
  const a = { id: 1, first_name: 'Lucy', last_name: 'Chebet', aliases: ['Lucy Chebet Kirui'] };
  const b = { id: 2, first_name: 'Lucy', last_name: 'Kirui', date_of_birth: '1994-05-30' };
  assert.notEqual(m.classify(a, b), null);
});

test('search score: partial names, variants and prefixes', () => {
  const p = { first_name: 'Mohammed', middle_name: 'Ali', last_name: 'Hassan' };
  assert.ok(m.searchScore('muhammad', p) >= 0.9);
  assert.ok(m.searchScore('hass', p) >= 0.9);
  assert.equal(m.searchScore('wanjiru', p), 0);
});
