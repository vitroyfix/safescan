// Browser walk-through of the main demo flows (uses the installed Microsoft Edge).
// Usage: start the server (npm run web), then: node scripts/ui-check.mjs
import { chromium } from 'playwright-core';
import fs from 'fs';

const BASE = process.env.BASE || 'http://127.0.0.1:4000';
const OUT = 'data/shots';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
// Expected 4xx responses (e.g. 428 from the scan gate) are not page errors.
page.on('console', (m) => m.type() === 'error' && !/status of 4\d\d/.test(m.text()) && errors.push(m.text()));
let n = 0;
const shot = async (name) => page.screenshot({ path: `${OUT}/${String(++n).padStart(2, '0')}-${name}.png`, fullPage: true });
const step = (s) => console.log('•', s);

async function login(user, station) {
  await page.goto(`${BASE}/#/login`);
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(`${BASE}/#/login`);
  await page.getByLabel('Username').fill(user);
  await page.getByLabel('Password').fill('demo1234');
  await page.locator('select').selectOption(station);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.getByRole('heading', { name: 'Dashboard' }).waitFor();
}

step('reception1 logs in');
await login('reception1', 'Reception');
await shot('dashboard-reception');

step('register Muhammad Aly Hasan -> NAME ALERT for Mohammed Ali Hassan');
await page.goto(`${BASE}/#/register`);
const fill = async (label, v) => page.locator('.field', { hasText: label }).locator('input,select').first().fill(v);
await fill('First name', 'Muhammad');
await fill('Middle name', 'Aly');
await fill('Last name', 'Hasan');
await page.locator('.field', { hasText: 'Sex' }).locator('select').selectOption('male');
await fill('Date of birth', '1999-01-20');
await fill('Phone', '0799111222');
await page.locator('.field', { hasText: 'Allergy status' }).locator('select').selectOption('none_known');
await page.getByRole('button', { name: /Check for matches/ }).click();
await page.getByRole('heading', { name: 'Check before saving' }).waitFor();
const txt = await page.textContent('main');
if (!txt.includes('Mohammed Ali Hassan') || !txt.includes('NAME ALERT')) throw new Error('Name alert for Mohammed Ali Hassan not shown');
await shot('name-alert');
const saveBtn = page.getByRole('button', { name: 'Save as a NEW patient' });
if (!(await saveBtn.isDisabled())) throw new Error('Save should be disabled until a choice is made');
for (const b of await page.getByRole('button', { name: 'Different person' }).all()) await b.click();
await saveBtn.click();
await page.locator('.receipt').waitFor();
await shot('receipt');
const token = (await page.locator('.copybox code').last().textContent()).trim();
const patientUrl = await page.getByRole('link', { name: 'Open patient profile' }).getAttribute('href');
step(`new patient ${patientUrl}, token ${token}`);

step('nurse1: adding vitals without a scan is blocked');
await login('nurse1', 'Triage');
await page.goto(`${BASE}/${patientUrl}`);
await page.getByRole('button', { name: 'Add vitals' }).click();
await page.locator('.modal input').first().fill('37.4');
await page.locator('.modal').getByRole('button', { name: 'Save' }).click();
await page.getByText('Scan required.').waitFor();
await shot('scan-gate-blocked');
await page.locator('.modal').getByRole('button', { name: 'Cancel' }).click();

step('nurse1 scans in the simulator, read-back, confirm');
await page.goto(`${BASE}/#/scan`);
await page.locator('input.mono').fill(token);
await page.getByRole('button', { name: 'Scan', exact: true }).click();
await page.locator('.phone').waitFor();
await shot('scan-result');
const checks = page.locator('.phone input[type=checkbox]');
await checks.nth(0).check();
await checks.nth(1).check();
await page.getByRole('button', { name: 'Confirm' }).click();
await page.getByText('Identity confirmed').first().waitFor();
await shot('scan-confirmed');

step('nurse1 adds vitals after the scan');
await page.goto(`${BASE}/${patientUrl}`);
await page.getByRole('button', { name: 'Add vitals' }).click();
await page.locator('.modal input').first().fill('37.4');
await page.locator('.modal input').nth(1).fill('122');
await page.locator('.modal input').nth(2).fill('78');
await page.locator('.modal').getByRole('button', { name: 'Save' }).click();
await page.getByText('Vitals saved').waitFor();
await shot('vitals-saved');

step('lab1 scans, adds and amends a lab test');
await login('lab1', 'Lab');
await page.goto(`${BASE}/#/scan`);
await page.locator('input.mono').fill(token);
await page.getByRole('button', { name: 'Scan', exact: true }).click();
await page.locator('.phone').waitFor();
const lastSeen1 = await page.locator('.phone').textContent();
if (!lastSeen1.includes('Joyce Wanjala')) throw new Error('last seen by should be nurse1');
await page.locator('.phone input[type=checkbox]').nth(0).check();
await page.locator('.phone input[type=checkbox]').nth(1).check();
await page.getByRole('button', { name: 'Confirm' }).click();
await page.getByText('Identity confirmed').first().waitFor();
await page.goto(`${BASE}/${patientUrl}`);
await page.getByRole('button', { name: 'Add lab test / result' }).click();
await page.locator('.modal input').first().fill('Full blood count');
await page.locator('.modal').getByRole('button', { name: 'Save' }).click();
await page.getByText('lab test saved', { exact: false }).waitFor();
await page.getByRole('button', { name: 'Update' }).first().click();
await page.locator('.modal select').selectOption('processing');
await page.locator('.modal').getByRole('button', { name: 'Save update' }).click();
await page.getByText('Lab test updated').waitFor();
await shot('lab-amended');

step('scan again shows updated last seen by; "Not the right patient" creates a near-miss');
await login('nurse2', 'Waiting Room');
await page.goto(`${BASE}/#/scan`);
await page.locator('input.mono').fill(token);
await page.getByRole('button', { name: 'Scan', exact: true }).click();
await page.locator('.phone').waitFor();
const lastSeen2 = await page.locator('.phone').textContent();
if (!lastSeen2.includes('Brian Odera')) throw new Error('last seen by should now be lab1 (Brian Odera)');
await page.getByRole('button', { name: 'Not the right patient' }).click();
await page.getByText('Near-miss recorded').waitFor();
await page.goto(`${BASE}/#/`);
await page.getByText('Near-misses today').waitFor();
await shot('dashboard-after-near-miss');

step('search with name alert banner');
await page.goto(`${BASE}/#/search?q=mohamed%20hassan`);
await page.getByText('NAME ALERT').first().waitFor();
await shot('search-name-alert');

step('profile of stale lab / inpatient');
await login('doctor1', 'Ward A');
await page.goto(`${BASE}/#/search?q=peter%20ochieng`);
await page.locator('tr.clickable').first().click();
await page.getByRole('heading', { name: 'Journey' }).waitFor();
await shot('profile-inpatient');

if (errors.length) {
  console.log('Browser errors:\n' + errors.join('\n'));
  process.exitCode = 1;
} else console.log('UI check passed. Screenshots in', OUT);
await browser.close();
