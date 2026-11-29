# SafeScan: right patient, right record

Desktop app and backend API built for a hackathon for Guru Nanak Ramgarhia Sikh Hospital, Nairobi.

> **DEMO - synthetic data only.** Every name, phone number, ID and clinical entry in the seed data is invented.

Every patient gets a code: a QR receipt for outpatients, or an NFC tag for inpatients. Staff scan it, see the right patient, and then do a read-back check. SafeScan makes a wrong-patient mistake hard to commit:

- **A name is a label, not an identity.** Everything is keyed on a system-issued patient number (e.g. `GN-2026-000123`) and a random scan token.
- **Flag, never merge.** The matcher only raises alerts. Links between records are separate rows, need a second person to confirm, and can be reversed.
- **No single proof is required.** Read-back can be answered by the patient or a guardian, or done by band only with a reason. Existing temporary-identity records (e.g. the seeded *Unknown Male 1*) can only be confirmed by band.
- **Treatment is never blocked.** Every hard stop has an override that needs a reason and is logged.
- **No biometrics and no photos.** The QR code and NFC tag hold only a random token. (An optional, off-by-default camera check exists: 1:1, advisory, consent-based, templates only; see [docs/CAMERA.md](../docs/CAMERA.md).)

The mobile app (scanning QR and NFC) is a separate project. This repository is the **desktop app plus the backend API** that the mobile app calls.

---

## 1. Install and run (Windows 10/11)

You need Node.js **22.13 or newer** (tested with Node 24) and Git.

```powershell
cd "safescan\Desktop"
npm install
npm run seed      # load the synthetic demo data (wipes the database)
npm start         # build the UI and open the SafeScan desktop window
```

`npm start` opens the Electron window. It also starts the backend on `0.0.0.0:4000`, so the mobile app can connect from the same Wi-Fi.

If the database is empty on first start, the demo data is loaded automatically.

**Other ways to run**

| Command | What it does |
|---|---|
| `npm run server` | Backend API only on port 4000 (serves the built UI too, if `npm run build` has been run) |
| `npm run web` | Build the UI, then run the server. Open http://localhost:4000 in a normal browser |
| `npm run dev` | Development: API on :4000 plus Vite hot-reload UI on http://localhost:5173 |
| `npm test` | Automated tests (50 tests, each file on its own temporary database) |
| `node scripts/ui-check.mjs` | Browser walk-through of the whole demo (needs `npm run web` running; uses Microsoft Edge). Screenshots go to `data/shots/` |
| `npm run dist` | Build a Windows installer (`release/SafeScan Setup x.y.z.exe`) |

**If Electron says "Electron failed to install correctly":** newer npm versions can block package install scripts. Run `node node_modules/electron/install.js` once, or `npm approve-scripts electron` followed by `npm rebuild electron`.

**No native modules.** The database uses Node's built-in `node:sqlite`, and passwords use `bcryptjs` (pure-JS bcrypt). Nothing has to be compiled or rebuilt for Electron, so there is no `@electron/rebuild` step.

## 2. Demo logins

These accounts are created by `npm run seed`. They are listed **only here**: the login screen does not show them.

Password for all: **`demo1234`**. Choose the station at login: it is per session or device, not fixed per user.

| Username | Role | Name (synthetic) |
|---|---|---|
| `reception1` | reception | Mercy Achieng |
| `nurse1` | nurse | Joyce Wanjala |
| `nurse2` | nurse | Hellen Mutiso (a second nurse, for two-person checks) |
| `doctor1` | doctor | Dr. Daniel Kiplagat |
| `lab1` | lab | Brian Odera |
| `pharmacist1` | pharmacist | Grace Wairimu |
| `admin` | admin | System Administrator |

On an existing demo database, missing demo logins (such as `pharmacist1`) are added automatically at start-up; existing users are never changed.

Demo mode is on by default, so seeded users are not forced to change their password. Set `SAFESCAN_DEMO=0` to require a password change at first login. In that mode, every API call except the change-password call is refused until the password is changed.

**Running in production:** set `SAFESCAN_DEMO=0` before starting the app (for example `$env:SAFESCAN_DEMO="0"; npm start` in PowerShell). Every seeded account then has to choose a new password at first login, so `demo1234` stops working after that first login. Do not load the synthetic seed data on a machine that will hold real patient data.

## 3. Demo walk-through (definition of done)

1. Log in as **reception1** (station Reception). Click **Register patient** and enter *Muhammad Aly Hasan*, male, DOB 1999-01-20, phone 0799111222. Press **Register patient**: the patient is saved straight away. The desktop app does not flag similar names; the mobile app still warns about them when a receipt is scanned.
2. Print the receipt. It shows the QR code (which contains **only** the token), the short fallback code, and "Scan this code at each station / Keep this receipt safe". Use your normal printer or "Microsoft Print to PDF".
3. Log in as **nurse1**. Open the patient and press **Add vitals**. The save is **blocked** ("Scan required"), with the option of an override reason that is logged.
4. Open **Verify** (a PC has no camera, so you type or paste instead of scanning): type the short code printed on the receipt (e.g. `K7QM-3XHP`) or paste the token, and press **Verify**. A USB barcode reader also works, because it types into the box. You see the patient details, the **stage of care** and the **handover summary**, then the read-back. Tick name and DOB and press **Confirm**. Now adding vitals works (for 10 minutes, for this user and this patient).
5. Log in as **lab1**. Verify and confirm, add a lab test, then use **Update** to move it to *processing* or *resulted*. Every update is a new row; the original is never changed.
5a. **Care summary and pharmacy.** As **doctor1**, verify a patient and add a medication (step *Prescribed*) and a note of type *Diagnosis*. The profile's **Care summary** now shows "Waiting at the pharmacy". Log in as **pharmacist1** (station Pharmacy), verify the same patient and add the medication: it is recorded as *Dispensed* and the stage moves to "Seen: care for this visit complete". Scan the same receipt on the phone: the phone shows the same stage, who has seen the patient, the medication journey and the handover summary. Press **Refresh** on the phone after any desktop change.
6. Scan again as another user. **Last seen by** has changed. Open the **Dashboard**: today's visits, identity checks, records, arrivals by hour, inpatients by ward and (for clinical roles) the lab pipeline.
7. **Admit** a patient. The receipt page shows the NFC payload with a Copy button. Then mark the tag as issued, **Transfer**, **Reissue token** (the old code returns "cancelled") and **Discharge** (the admission code stops working).
8. Log in as **admin** and open the **Audit log**: every login, search, view, scan, change and override is there, with user and station. The **Run consent-deletion job now** button is here too.

The seed data also includes: Wanjiru Kamau (child) and Wanjiku Kamau (adult), which are close-but-distinct names and give a name alert; two Peter Otieno Ochieng records (same name, different DOBs); twins Baraka and Neema Mwangi; siblings Amani and Imani Njoroge, who share a guardian phone; Kiprotich Sang (elderly, estimated DOB, allergies not recorded, Ward B); a STALE full blood count stuck in *processing* for 36 h; Unknown Male 1 with a pending reconciliation; a no-consent patient whose retention has expired (anonymised on first start); and an override example.

> Name alerts on mobile scans compare against patients **active today** (visit today, currently admitted, or scanned today). Seed visits are created on the day you run `npm run seed`, so **re-run `npm run seed` on demo day**.

## 4. How the mobile app connects

1. The phone and the PC must be on the **same Wi-Fi**. The server prints the address when it starts (e.g. `Mobile app server: http://192.168.1.20:4000`), and `GET /api/health` lists every address.
2. Open Windows Firewall for port 4000 (section 5).
3. Flow for the mobile app:

| Step | Call |
|---|---|
| Log in | `POST /api/auth/login` `{ "username", "password", "station" }` → `{ token, user }`. Send `Authorization: Bearer <token>` on every other call. Tokens expire after 12 h. |
| Scan QR or NFC | `GET /api/scan/<value>`. `<value>` is the raw string read from the QR code or the NFC NDEF Text record, or the printed fallback code (e.g. `K7QM-3XHP`; case and dash do not matter). |
| Read-back | `POST /api/scan/<value>/confirm` `{ "mode": "patient" \| "guardian" \| "band_only", "name_confirmed": true, "dob_confirmed": true, "reason": "..." }`. `band_only` needs a reason. If name or DOB is not confirmed, the server returns **422 FAILED_READBACK** and logs a near-miss. Success creates a scan session (10 min, this user + this patient). |
| Not the right patient | `POST /api/scan/<value>/wrong-patient` `{ "detail": "..." }`: logs a near-miss and closes the session. |
| Chart | `POST /api/patients/<patient_id>/records` `{ "type": "vitals", "data": { "temperature": 37.2, "bp_systolic": 120, "bp_diastolic": 80, "pulse": 72, "weight": 70 } }`. Without a valid scan session this returns **428 SCAN_REQUIRED** unless `override_reason` is given. |
| Lab status | `POST /api/records/<id>/amend` `{ "data": { "status": "sample_taken" } }`. *sample_taken* needs a confirmed scan **within the last 5 minutes** (**428 RECENT_SCAN_REQUIRED**). |

Error responses are always `{ "error": "<plain message>", "code": "<CODE>" }`. Codes the mobile app should handle: `TOKEN_UNKNOWN` (404), `TOKEN_EXPIRED` (410), `TOKEN_VOIDED` (410: a replaced receipt or tag, which is also logged as a near-miss), `FAILED_READBACK` (422), `SCAN_REQUIRED` / `RECENT_SCAN_REQUIRED` (428), `REASON_REQUIRED` (400), `FORBIDDEN` (403), `BAD_TOKEN` / `NO_TOKEN` (401: log in again).

**Token format:** 24 characters, URL-safe base64 (`A-Z a-z 0-9 - _`), 144 random bits, with no patient data. **NFC:** write the token as a single NDEF Text record (language "en"). The desktop app shows it as "NFC payload" with a Copy button.

`GET /api/scan/<value>` returns (allergies are present for **every** role; clinical fields only for nurse, doctor and lab):

```json
{ "ok": true, "token": { "kind": "visit", "expires_at": "..." }, "readback_required": true, "scan_session_minutes": 10,
  "patient": { "patient_id": 1, "patient_number": "GN-2026-000001", "name": "Mohammed Ali Hassan", "age": 41, "sex": "male",
    "date_of_birth": "1985-03-14", "dob_is_estimated": false, "allergy_status": "known", "allergies": "Penicillin",
    "warning": "ALLERGIC TO: Penicillin", "patient_type": "outpatient", "ward": null, "bed": null, "current_medication": null,
    "last_seen_by": { "name": "Joyce Wanjala", "role": "nurse", "station": "Triage", "at": "...", "action": "read-back (patient)" },
    "latest_vitals": { "temperature": 36.8, "bp_systolic": 142, "...": "..." }, "lab_tests": [ { "test_name": "Random blood sugar", "status": "ordered", "stale": false } ],
    "name_alert": true, "name_alerts": [ { "type": "name_alert", "why_flagged": "...", "what_would_settle_it": "...", "other": { "name": "Muhammad Aly Hasan", "...": "..." } } ],
    "family_alerts": [], "is_minor": false, "is_temporary_identity": false, "reconciled_to": null } }
```

**curl test from another device on the Wi-Fi** (replace the IP and token):

```bash
curl -s -X POST http://192.168.1.20:4000/api/auth/login -H "Content-Type: application/json" \
     -d '{"username":"nurse1","password":"demo1234","station":"Triage"}'
curl -s http://192.168.1.20:4000/api/scan/<TOKEN> -H "Authorization: Bearer <JWT>"
```

In Windows PowerShell, put the JSON body in a file and use `--data-binary "@login.json"` (PowerShell mangles the quotes in `-d`), or use `Invoke-RestMethod`.

## 5. Windows firewall (allow the mobile app in)

Run **PowerShell as Administrator** on the SafeScan PC:

```powershell
# Allow inbound TCP 4000 on the Private network profile only
New-NetFirewallRule -DisplayName "SafeScan API (TCP 4000)" -Direction Inbound -Protocol TCP -LocalPort 4000 -Action Allow -Profile Private

# Make sure the Wi-Fi network is set to Private (not Public)
Get-NetConnectionProfile
Set-NetConnectionProfile -InterfaceAlias "Wi-Fi" -NetworkCategory Private

# To remove the rule later
Remove-NetFirewallRule -DisplayName "SafeScan API (TCP 4000)"
```

The first time Electron or Node listens on the port, Windows may also show an "Allow access" pop-up. Tick **Private networks** only.

## 6. API list

All JSON. Every endpoint except `POST /api/auth/login` and `GET /api/health` needs `Authorization: Bearer <jwt>`.

| Method and path | Who | Purpose |
|---|---|---|
| `POST /api/auth/login` | all | `{username, password, station}`; rate-limited (20 per 15 min per IP) |
| `POST /api/auth/change-password` | all | `{current_password, new_password}` |
| `GET /api/me` | all | Current user and station |
| `GET /api/health` | public | Status, LAN addresses, stations, wards, `ai_summary: {enabled, model}` (never the key) |
| `GET /api/dashboard` | all | Today's counts with yesterday and 14-day trends, arrivals by hour, identity checks by read-back method, inpatients by ward, recent registrations; `labs` (pipeline, stale, abnormal) for nurse, doctor and lab only, otherwise `null` |
| `POST /api/patients` | reception, admin | Register a patient. Saves immediately and returns `{patient_id, patient_number, visit}`. |
| `GET /api/patients?q=` | all | Search: exact patient number, phone, ID or receipt code first, then fuzzy name. `name_alert` banner flag. Never auto-selects |
| `GET /api/patients/:id` | all | Profile, timeline, labs, last seen by, links, alerts, `care_summary` (role-filtered) |
| `GET /api/patients/:id/care-summary` | all | Stage of care, clinicians seen, visits; for clinical roles also the medication journey, diagnoses, labs and vitals. `summary_text` is the automatic summary |
| `GET /api/patients/:id/ai-summary?refresh=1` | all | Handover summary: written by Claude when an API key is configured (clinical roles only), otherwise by rules. `{text, source: ai\|rules, model, cached, notice}`. Audited as `ai_summary` |
| `PUT /api/patients/:id` | reception, admin, doctor, nurse, pharmacist (not lab) | Update details. Old values go into the audit log. Clinical staff are only validated on the fields they change |
| `POST /api/patients/:id/aliases` | reception, admin | Married name or spelling alias |
| `POST /api/patients/:id/visits` | reception, nurse, doctor, admin | New visit with a new day token |
| `GET /api/patients/:id/receipt` | all | Receipt data including the QR PNG data URL and, for inpatients, the NFC payload |
| `POST /api/patients/:id/receipt/printed` | all | Logs `print_receipt` |
| `GET /api/scan/:token` | all | **Key mobile endpoint** (see above) |
| `POST /api/scan/:token/confirm` | all | Read-back, creates the scan session |
| `POST /api/scan/:token/wrong-patient` | all | Near-miss, closes the session |
| `POST /api/patients/:id/records` | nurse, doctor, lab, pharmacist | Add vitals, lab_test, note (`category`: general, diagnosis, plan, referral) or medication (`action`: prescribed, dispensed, administered). Scan gate applies |
| `POST /api/records/:id/amend` | nurse, doctor, lab, pharmacist | Append a correction (`reason`) or a new lab status (never an in-place update) |
| `POST /api/patients/:id/admit` / `transfer` / `discharge` / `issue-nfc` / `reissue-token` | see role notes | Inpatient flow. Reissue needs `reason` and voids the old token |
| `PUT /api/patients/:id/medication` | nurse, doctor, pharmacist | Current medication for the admission |
| `GET /api/audit?user=&patient=&action=` | **admin** | Audit log |
| `POST /api/admin/consent-job`, `POST /api/admin/backup`, `GET /api/admin/jobs` | admin | Run the consent anonymisation now, back up now, job status |

**Role rules.** Reception and admin see registration details, movements, visits and identity checks, but **not** clinical notes, vitals or lab results. Nurses, doctors, lab and pharmacists see clinical data. Only admin sees the audit log. **Allergies are returned to every role.** Lab may add lab tests and notes. Only lab and doctors can enter a *resulted* lab result. **Medication journey:** only doctors record *prescribed*; pharmacists (and doctors) record *dispensed*; nurses (and doctors) record *administered* (given). Pharmacists may add medication and notes, and update patient details and allergies.

## 7. Project structure

```
Desktop/
  server/           Express API (CommonJS)
    index.js        entry point (npm run server), auto-seeds an empty DB, starts jobs
    app.js          routes and error handling; serves client/dist
    db.js           node:sqlite wrapper, schema, append-only triggers
    matcher.js      two-tier matcher (no dependencies)
    seed.js         synthetic data (npm run seed)
    jobs.js         consent anonymisation and nightly backup
    services/       patients, records, profile, alerts
    routes/         patients, scan, records, inpatients, links, admin
  client/           React + Vite UI (hash routing, no UI framework)
  electron/main.js  desktop shell (starts the server in-process)
  test/             node:test + supertest
  scripts/          ui-check.mjs (browser walk-through)
  data/             created at runtime: safescan.db, jwt-secret.txt, backups/ (git-ignored)
```

When installed with the `.exe`, data lives in `%APPDATA%\SafeScan\data`. Electron's **Help → Data folder** opens it.

## 8. The matcher

- **Normalise:** lowercase, strip accents and punctuation (`Ng'ang'a` = `Nganga`), and compare name parts **in any order**. Aliases (married name, alternative spelling) are compared too.
- **Variant table first:** Mohammed/Muhammad/Mohamed/Mohamud/Mohammad, Ali/Aly, Hassan/Hasan, Kamau/Kamao, Njeri, Singh/Sing, Kaur/Kour, Gurpreet/Gurprit and more. **Close-but-distinct pairs** such as Wanjiru/Wanjiku and Harpreet/Harjeet are never treated as the same name.
- **Then phonetics:** Soundex, plus a phonetic key tuned for East African, Arabic and Punjabi spellings, plus Jaro-Winkler.
- **Hard identifiers outrank names:** a different national ID or birth certificate number means different people. A different DOB means different people unless one DOB is estimated, in which case DOB is weak evidence only.
- **POSSIBLE DUPLICATE:** similar name **and** a matching strong identifier (ID, DOB or phone). **NAME ALERT:** similar name with identifiers that differ, or none to compare. **Family alert:** twins, siblings or a shared guardian phone.
- Name alerts only consider patients active today or on the same ward. Possible duplicates check everyone. Comparison is all-pairs, which is fine for a demo; a real deployment would first group patients by phonetic key.

## 9. Privacy, safety and security

- **Kenya Data Protection Act 2019:** health data is sensitive personal data. The forms collect only what identification needs. Consent is asked in plain language at registration.
- **No consent → temporary record:** `data_delete_after` is set to 30 days. The consent job runs on start, every 24 h, and from the admin button. It **anonymises** rather than deletes: names, phones, IDs, guardian and next-of-kin details and descriptions are removed, the DOB is reduced to the year, aliases and identity sources are blanked, and live tokens are voided. The patient number, sex and clinical records are kept.
- **Records are append-only** (enforced by database triggers). The audit log is append-only too. Every login, search, view, scan (including failed and expired ones), change (with old values), override, near-miss, link and print is audited with user and station.
- **Auth:** bcrypt hashes, a JWT with 12 h expiry, and a random JWT secret generated on first run and stored in `data/jwt-secret.txt`. Login is rate-limited.
- **Backups:** a nightly `VACUUM INTO` copy goes to `data/backups/`, keeping the last 14, plus the admin "Back up now" button. Backups are **not encrypted** and stay on the same PC. See the open decisions below.
- **Network: plain HTTP.** Traffic between the phone and the PC on the local Wi-Fi is **not encrypted**, so anyone on the same network could read it. A real deployment needs one of:
  - **HTTPS** with a certificate the phones trust. Use a hospital internal CA, or a reverse proxy such as Caddy or nginx in front of port 4000 with a certificate for the PC's DNS name. Then close port 4000 to the network and open 443 only.
  - A **VPN or isolated clinical Wi-Fi** (WPA2/3-Enterprise, client isolation off only for this server, no guest access), ideally combined with HTTPS.
  - Device management for the phones (screen lock, remote wipe) and shorter JWT expiry on shared devices.

## 9a. Care summary and AI handover summary

When a receipt or band is scanned (phone) or verified (desktop), staff see a quick summary built from the record:

- **Stage of care.** Outpatients go Registered → Triage → Doctor → Lab → Pharmacy → Done; inpatients show Admitted (ward, bed) → Discharged. The stage is worked out from the record (vitals taken, doctor seen, lab tests still pending, prescriptions not yet dispensed), so the phone and the desktop always agree.
- **Who has seen the patient** (doctors first), **diagnoses** (notes of type *Diagnosis*), and the **medication journey** (prescribed → dispensed → given, with who and when). Clinical parts are shown only to nurses, doctors, lab and pharmacists.
- **Handover summary**: 3 to 5 plain sentences. An **automatic summary** written by rules is always available, with no internet and no setup.

**Turning on the AI summary (optional).** If the server has an Anthropic API key, the handover summary is written by Claude (model `claude-opus-5-5`, low effort for speed), for clinical roles only. To switch it on, either:

```powershell
$env:ANTHROPIC_API_KEY = "sk-ant-..."   # then start SafeScan from the same window
npm start
```

or put the key in a file named `anthropic-api-key.txt` in the data folder (`Desktop\data\`, or `%APPDATA%\SafeScan\data\` for the installed app). `SAFESCAN_AI=0` turns AI off even when a key exists. `GET /api/health` shows whether it is on (never the key). If the key is missing or rejected, the internet is down, the request times out (20 s) or the model declines, SafeScan quietly shows the automatic summary instead. Summaries are cached until the record changes; **Regenerate** forces a new one.

**What is sent to the AI service.** Only de-identified clinical facts: age, sex, stage of care, diagnoses, medication events, lab results, vitals, recent clinical notes, and the names and roles of staff who saw the patient. **Never** the patient's name, patient number, phone, national ID or birth certificate number, date of birth, guardian or next of kin. Free-text clinical notes are sent as written, so staff should not type patient names into notes. Each request is recorded in the audit log (`ai_summary`).

> **Policy decision for the hospital (Data Protection Officer):** sending even de-identified health data to an external AI service is processing of sensitive data under the Kenya Data Protection Act 2019 and may be a cross-border transfer. Before using the AI summary with real patients, the hospital needs a data processing agreement with the provider, a data protection impact assessment and a decision on where the data may be processed. With synthetic demo data this does not apply. Without a key, no data leaves the hospital network.

## 10. Assumptions (decisions made while building)

1. **Location:** the project lives in this repository's `Desktop/` folder (the `Mobile/` folder is reserved for the mobile app), rather than `~/Desktop/safescan`.
2. **SQLite driver:** built-in `node:sqlite` instead of better-sqlite3. It runs the same in Node and in Electron 45 (Node 24) with no native build. WAL mode and foreign keys are on. `bcryptjs` replaces native bcrypt and produces standard bcrypt hashes.
3. **Plain JavaScript** throughout (CommonJS server, ESM React).
4. **One live code per patient.** Admission voids the outpatient receipt code and issues an admission token. A new visit replaces any earlier live visit code. Discharge voids the admission token.
5. **Printed fallback code** (8 characters, no 0/O/1/I) is accepted anywhere a token is. It is random, not derived from the token.
6. **"Active today"** for name alerts means: visit created today, currently admitted, or a confirmed scan today. Wards are covered because all admitted patients are included.
7. **Scan sessions** are per user and patient. A user may hold sessions for several patients at once. "Not the right patient" closes that user's sessions for that patient.
8. **sample_taken** without a recent scan can still be forced with an `override_reason` (principle 4: treatment is never blocked). It is flagged, audited and counted as a near-miss like any other override.
9. **Read-back:** name confirmation is always required. DOB confirmation is required unless the DOB is missing or estimated. Unidentified patients can only be confirmed by band only, with a reason.
10. **Corrections need a reason;** lab status changes do not. All are appended rows pointing at the original record. Movements (admit/transfer/discharge) are administrative and are not scan-gated.
11. **Admin is not a clinical role.** Admin sees the registration view of patients plus the audit log and jobs.
12. **Removed from the desktop app:** the name-alert queue, reconciliation and the near-miss dashboard. Near-misses are still recorded by the scan API (failed read-backs, voided codes, "Not the right patient" on the mobile app) and appear in the audit log.
13. **Nurses and doctors may record allergies** (a safety item). Other demographic edits are reception or admin only. Every edit records its source.
14. Patient numbers are `GN-<year>-<6 digits>` from a per-year counter, allocated atomically inside the registration transaction.
15. Outpatient tokens expire at 23:59:59 **local time of the server PC** (set Windows to East Africa Time).
16. **Kiswahili labels were not built** (cut, as the brief allowed). The installer (M8) was attempted last; see the build notes below.

## 11. Open policy decisions for the hospital

- **Data retention and anonymisation (for the Data Protection Officer).** Clinical records may have legal retention requirements (Health Act and records management rules) that conflict with deleting data when consent is refused. SafeScan anonymises identity but keeps clinical entries. The DPO should confirm the 30-day period, what to keep, and whether consent can legally be optional for record-keeping at all.
- **Overrides:** who may use them, whether some (e.g. sample_taken) should need a second person, and how override counts are reviewed.
- **Session and token lifetimes:** 10-minute scan session, 5-minute sample window, end-of-day outpatient tokens, 12 h login.
- **Backups:** encryption, off-site copy and restore testing.
- **Transport security:** HTTPS/VPN design (section 9) before any real patient data.
- **Password policy and account management** (there is no user admin screen yet; users are seeded), plus audit log retention.
- **Guardian verification:** what counts as proof that someone is the guardian.

## 12. Tests

`npm test` runs 44 tests:

- **Matcher:** Mohammed/Muhammad/Mohamed are the same name; clearly different names are not; Wanjiru/Wanjiku are close-but-distinct; a differing ID overrides a perfect name match; an estimated DOB is not a mismatch; twins and siblings; aliases.
- **Registration:** saves straight away even when a similar name exists; the old duplicate-check endpoint is gone.
- **Tokens:** they contain no patient data; unknown, expired and voided tokens are rejected and logged.
- **Scan:** a scan writes to `audit_log` with user and station.
- **Scan gate:** blocked without a session; allowed with an override and flagged; sessions are per user and patient; "sample_taken" needs a scan within 5 minutes.
- **Records:** append-only (an amendment never changes the original; the DB rejects UPDATE and DELETE); STALE lab flag.
- **Concurrency:** 40 concurrent registrations give unique patient numbers.
- **Inpatients:** admit, NFC, transfer, reissue, discharge.
- **Roles:** reception sees no clinical data, and every role sees allergies; only admin sees the audit log; JWT required.
- **Dashboard:** today matches the trends, arrivals add up to visits, wards add up to inpatients; lab data only for clinical roles.
- **Jobs:** consent anonymisation; backup; audit filters; forced password change outside demo mode.
