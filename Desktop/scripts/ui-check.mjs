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

step('nurse1 scans in Scan / Verify, read-back, confirm');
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

step('nurse1 registers an unidentified patient');
await login('nurse1', 'Casualty');
await page.goto(`${BASE}/#/unidentified`);
await page.getByLabel('Male', { exact: true }).check();
await page.getByLabel('Estimated age range *').selectOption('30-40');
await page.getByLabel('Where found').fill('Moi Avenue bus stage');
await page.getByLabel(/Who brought them/).fill('Police officer No. 4411');
await page.getByLabel(/Descriptive notes/).fill('Green shirt, scar above right eye');
await page.getByRole('button', { name: /Register and print/ }).click();
await page.locator('.receipt').waitFor();
const unkName = await page.locator('.receipt .pname').textContent();
if (!/^Unknown Male \d+$/.test(unkName)) throw new Error('temporary label wrong: ' + unkName);
const unkUrl = await page.getByRole('link', { name: 'Open patient profile' }).getAttribute('href');
await shot('unidentified-receipt');

step('nurse1 proposes link to Samuel Kariuki Ndungu');
await page.goto(`${BASE}/${unkUrl}`);
await page.getByRole('button', { name: 'Propose link' }).click();
await page.locator('.modal input').first().fill('Samuel Ndungu');
await page.locator('.modal').getByRole('button', { name: 'Find' }).click();
await page.locator('.modal .plain-box').first().click();
await page.getByLabel(/Reason \(who identified/).fill('Daughter identified him by the scar above right eye');
await page.getByLabel(/Source of the identification/).fill('Daughter, in person at Casualty');
await page.locator('.modal').getByRole('button', { name: 'Propose link' }).click();
await page.getByText('Link proposed').waitFor();
await page.goto(`${BASE}/#/reconcile`);
await page.getByText('A different staff member must confirm it.').first().waitFor();
await shot('reconcile-same-user');

step('doctor1 confirms the reconciliation');
await login('doctor1', 'Casualty');
await page.goto(`${BASE}/#/reconcile`);
const card = page.locator('.card', { hasText: unkName });
await card.getByRole('button', { name: /Confirm link/ }).click();
await page.getByText('Link confirmed').waitFor();
await shot('reconcile-confirmed');

step('reception admits Faith, NFC, transfer; nurse discharges; reissue voids old');
await login('reception1', 'Reception');
await page.goto(`${BASE}/#/search?q=faith%20njeri`);
await page.locator('tr.clickable').first().click();
await page.getByRole('button', { name: 'Admit' }).click();
await page.getByLabel('Bed').fill('Bed 12');
await page.getByLabel('Admitting doctor').fill('Dr. Daniel Kiplagat');
await page.locator('.modal').getByRole('button', { name: /Admit and show NFC/ }).click();
await page.getByText('NFC payload').waitFor();
const firstToken = (await page.locator('.copybox code').first().textContent()).trim();
await page.getByRole('button', { name: 'Mark NFC tag as issued' }).click();
await page.getByText('Tag issued').waitFor();
await shot('inpatient-nfc');
await page.getByRole('button', { name: /Reissue token/ }).click();
await page.locator('.modal textarea').fill('NFC tag damaged');
await page.locator('.modal').getByRole('button', { name: /Void old code/ }).click();
await page.getByText('Old code voided').waitFor();
// The receipt reloads after the reissue; wait for the new token instead of racing it.
await page
  .waitForFunction((old) => (document.querySelector('.copybox code')?.textContent || '').trim() !== old, firstToken, { timeout: 10000 })
  .catch(() => {
    throw new Error('token not reissued');
  });
await page.getByRole('link', { name: 'Open patient profile' }).click();
await page.getByRole('button', { name: 'Transfer' }).click();
await page.getByLabel('New ward').selectOption('Ward B');
await page.getByLabel('New bed').fill('Bed 3');
await page.locator('.modal').getByRole('button', { name: 'Transfer' }).click();
await page.getByText('Transferred to Ward B').waitFor();
await login('nurse1', 'Ward B');
await page.goto(`${BASE}/#/scan`);
await page.locator('input.mono').fill(firstToken);
await page.getByRole('button', { name: 'Scan', exact: true }).click();
await page.getByText('has been cancelled').waitFor();
await shot('voided-token');
await page.goto(`${BASE}/#/search?q=faith%20njeri`);
await page.locator('tr.clickable').first().click();
await page.getByRole('button', { name: 'Discharge' }).click();
await page.locator('.modal textarea').fill('Recovered');
await page.locator('.modal').getByRole('button', { name: /Discharge/ }).click();
await page.getByText('Patient discharged').waitFor();

step('alerts queue, near-miss dashboard, audit log');
await page.goto(`${BASE}/#/alerts`);
await page.getByRole('button', { name: /Name alerts/ }).click();
await page.getByText('Mohammed Ali Hassan').first().waitFor();
await shot('alerts-queue');
await page.goto(`${BASE}/#/near-misses`);
await page.getByText('By station').waitFor();
await shot('near-misses');
await login('admin', 'Admin Office');
await page.goto(`${BASE}/#/audit`);
await page.getByRole('button', { name: /Run consent-deletion/ }).click();
await page.getByText('Consent job ran').waitFor();
await page.getByLabel('Action').selectOption('scan');
await page.getByRole('button', { name: 'Apply filters' }).click();
await page.waitForTimeout(500);
await shot('audit-log');
await page.goto(`${BASE}/#/downtime`);
await shot('downtime');

if (errors.length) {
  console.log('Browser errors:\n' + errors.join('\n'));
  process.exitCode = 1;
} else console.log('UI check passed. Screenshots in', OUT);
await browser.close();
