# SafeScan Mobile (Android)

"Right patient, right record". Android app for staff at Guru Nanak Ramgarhia Sikh Hospital, Nairobi, built for a hackathon.
Staff scan a patient's receipt QR code (outpatients) or NFC tag (inpatients), see the right patient, do a read-back check, and add records.

> **DEMO - synthetic data only.** The QR code and the NFC tag hold only a random scan token, never patient data. NFC is **read only**: the app never writes tags.

The backend is the desktop app in [`../Desktop`](../Desktop/README.md). This app only calls its API.

---

## 1. Prerequisites (Windows 10/11)

| What | Status on the build PC | Notes |
|---|---|---|
| Android Studio | installed (2026.1) | Not needed to build; its bundled JDK (`jbr`) is a good fallback |
| Android SDK | `%LOCALAPPDATA%\Android\Sdk`, platform **android-36.1**, build-tools 36/37, platform-tools (adb) | `local.properties` points here |
| JDK | JDK 27 on PATH works with Gradle 9.4.1 | If Gradle complains about the Java version, run `$env:JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"` first |
| Android phone | Android 8.0 (API 26) or newer, camera, NFC for tags | |

No emulator system image is installed. The emulator also cannot read NFC, so NFC has to be tested on a real phone. To try the camera and typed-code paths on an emulator, install an image from Android Studio (**Device Manager → Create device → API 36 x86_64**). On the emulator, use `10.0.2.2:4000` as the server address.

## 2. Build and install

```powershell
cd safescan\Mobile
.\gradlew.bat assembleDebug
```

The APK is written to:

```
safescan\Mobile\app\build\outputs\apk\debug\app-debug.apk
```

**Install over USB:**

1. On the phone, open **Settings → About phone** and tap **Build number** 7 times. Then go to **Settings → System → Developer options** and turn on **USB debugging**.
2. Connect the USB cable and accept the "Allow USB debugging?" prompt on the phone.
3. Run:

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb devices                     # the phone should be listed as "device"
& $adb install -r app\build\outputs\apk\debug\app-debug.apk
```

Other useful commands: `.\gradlew.bat testDebugUnitTest` (unit tests), `.\gradlew.bat lintDebug`, and `.\gradlew.bat installDebug` (build and install in one step).

## 3. Connect to the backend

1. On the PC, start the backend: `cd safescan\Desktop`, then `npm run seed` (on demo day; it resets the data), then `npm start`. You can use `npm run server` instead if you only need the API.
2. The desktop footer shows `Mobile app server: http://192.168.x.y:4000`. `http://<pc>:4000/api/health` lists every address.
3. Allow port 4000 through the Windows firewall (section 8 below, and section 5 of the Desktop README).
4. On the phone, the first screen is **Connect to SafeScan**. Type `192.168.x.y:4000` (the `http://` and `:4000` are added if you leave them out), press **Test connection**, then **Save address**.
5. Log in and choose your **station**.

**Why cleartext HTTP is allowed:** the backend is plain HTTP on the local Wi-Fi, and Android blocks plain HTTP by default. `res/xml/network_security_config.xml` allows it. Android's config cannot express IP ranges, so this is a base-config permission. To compensate, the app warns when an `http://` address is **not** a private or local address (10.x, 172.16-31.x, 192.168.x, localhost, *.local). Traffic is **not encrypted**. A real deployment needs HTTPS or an isolated clinical Wi-Fi or VPN (see section 9 of the Desktop README).

## 4. Demo logins

Password for all: **`demo1234`**.

| Username | Role | Can add records? |
|---|---|---|
| `reception1` | reception | No. Sees identity, allergies and ward/bed, not clinical details |
| `nurse1` / `nurse2` | nurse | Vitals, lab test (not "resulted"), note, medication |
| `doctor1` | doctor | Everything, including lab results |
| `lab1` | lab | Lab tests (including results) and notes |
| `admin` | admin | No. Use the desktop audit log |

## 5. Walk-through (definition of done)

1. **nurse1** logs in at station *Triage*. Point the camera at a receipt QR code from the desktop app (**Receipt** page). The patient opens with allergies in red under the name, **Last seen by**, vitals and lab statuses.
2. Scan **Mohammed Ali Hassan**: a red **NAME ALERT** shows *Muhammad Aly Hasan* with date of birth, phone last 4 digits and ward/bed, so the nurse can tell them apart.
3. At the bottom, under **READ-BACK CHECK**, the patient says their name and DOB. Tick both boxes and press **Confirm**. The app shows "Identity confirmed at 14:02 (valid until 14:12)", and the **Add record** buttons appear.
4. Press **Add vitals**, enter values and **Save**. You are taken back to the patient with **Last seen by** showing nurse1.
5. **lab1** (station *Lab*): scan, confirm, **Add lab test**. Then tap the test in the list to **Update** it to *processing*, then *resulted* with a result.
6. Scan again as nurse1: **Last seen by** shows Brian Odera, Lab.
7. **reception1** sees no clinical sections and no Add buttons. The server would refuse with 403 anyway.
8. **Auto logout:** leave the phone untouched for 5 minutes and it returns to Login.
9. **Screenshots:** try a screenshot on the Patient screen. It is blocked, and the recent-apps thumbnail is blank.
10. **Audit:** on the desktop, log in as **admin** and open **Audit log**. Every phone scan (`scan`, result `ok`) and confirmation (`readback_confirmed`) is there with user and station.

Useful seed patients: Kiprotich Sang (inpatient, Ward B, allergies NOT recorded, estimated DOB), Wanjiru/Wanjiku Kamau (a close-but-distinct name pair), and the twins Baraka/Neema Mwangi (family alert). The seed's stale full blood count shows a red **STALE** flag.

## 6. Writing a test NFC tag

Use any blank **NTAG213/215/216** sticker or card and the free app **NFC Tools** (wakdev) on any Android phone or iPhone:

1. On the desktop app, admit the patient (or open an inpatient). The **Receipt** page shows **NFC payload** with a **Copy** button. The payload is the 24-character scan token. For a quick test, the token of any outpatient receipt works too.
2. In NFC Tools, go to **Write → Add a record → Text**, paste the token (no other text), then **OK → Write**, and hold the tag to the phone.
3. In SafeScan, open the Scan screen and hold the back of the phone against the tag. It vibrates and opens the patient.

The app is forgiving. It trims whitespace and removes a leading `safescan:` (or `safescan://`). It also accepts a **URI** record (`http://…/scan/<token>` or `…?token=<token>`) and `text/plain` MIME records. It reads only the first usable record and **never writes**.

## 7. Demo mode (no Wi-Fi, no server)

Go to **Settings → Demo mode**. It is off by default. Turning it on logs you out, and you log in again with any demo user (password `demo1234`). A black **DEMO MODE** banner shows on every screen. Type these codes with **Type code**, or put them in a QR code or NFC tag:

| Code | Patient (all invented) | Shows |
|---|---|---|
| `DEMO-1` | Amina Njeri Otieno | **Allergic to penicillin** |
| `DEMO-2` | Mohamed Ali Hasan | **Name alert** with DEMO-4 |
| `DEMO-3` | Joseph Kariuki Mwangi | **Inpatient** (Ward A, Bed 4), **STALE** full blood count |
| `DEMO-4` | Mohammed Aly Hassan | The other half of the name alert |

Records you add are kept in memory only. They are discarded on logout or when you leave demo mode. The read-back and role rules work as they do on the real server.

## 8. Troubleshooting

**"Cannot reach the server"**

- The phone and the PC must be on the **same Wi-Fi**. Guest networks and "AP/client isolation" block phone-to-PC traffic, so use the staff network.
- Check the address in **Settings** against the desktop footer. The PC's IP can change after a reconnect.
- On the PC, PowerShell **as Administrator**:
  ```powershell
  New-NetFirewallRule -DisplayName "SafeScan API (TCP 4000)" -Direction Inbound -Protocol TCP -LocalPort 4000 -Action Allow -Profile Private
  Get-NetConnectionProfile                                               # Wi-Fi must be "Private"
  Set-NetConnectionProfile -InterfaceAlias "Wi-Fi" -NetworkCategory Private
  ```
- Test from the phone's browser: `http://<pc-ip>:4000/api/health` should show `"service":"safescan"`. If the browser can't load it, the problem is the network or firewall, not the app.
- A VPN on the PC or the phone can hide the LAN. Turn it off.

**Hotspot fallback (no usable hospital Wi-Fi):**

1. On the phone, turn on **Mobile hotspot**.
2. Connect the **laptop** to the phone's hotspot.
3. On the laptop, run `ipconfig` and find the hotspot adapter's **IPv4 Address** (often `192.168.43.x`, `10.x.x.x` or `172.20.10.x`). The desktop footer and `/api/health` show it too.
4. In SafeScan, go to **Settings**, set the server to `<that-ip>:4000`, then **Test connection** and **Save**. The phone reaches the laptop over its own hotspot.
5. Windows usually marks a new hotspot network as **Public**. Set it to Private (command above), or the firewall rule won't apply.

If everything fails, use **Demo mode**.

**Other messages**

| Message | Meaning |
|---|---|
| "This code is not recognised. Ask reception to reprint the receipt." | Unknown token or short code (404 `TOKEN_UNKNOWN`) |
| "This code has been cancelled…" / "This receipt has expired…" | 410 from the server: an old receipt or tag, or yesterday's outpatient code |
| "Your login has expired" | 401: the JWT has expired (12 h) or the server's secret changed. Log in again |
| "Scan the patient's code and confirm the read-back…" | 428: the 10-minute read-back session has expired (5 minutes for *sample taken*). Confirm again |
| "Read-back failed" | 422: a box was not ticked. The server logs a near-miss |

**Camera denied:** the Scan screen explains why the camera is needed and offers **Allow camera** or **Open app settings**. NFC and **Type code** keep working. Use **Torch on** in poor light.

**NFC:** if the phone has no NFC, the Scan screen says so. If NFC is off, it shows **Turn on NFC**. Hold the tag flat against the back of the phone, near the camera on most models, for a second.

## 9. Security and privacy (Kenya Data Protection Act 2019)

- **No patient data on the phone.** Scan results live in memory only while the patient screens are open, and are dropped when you go back to Scan or log out. Nothing about patients is written to disk, and backups are disabled (`allowBackup=false` plus data extraction rules).
- **Encrypted storage** (`EncryptedSharedPreferences`, AES-256, key in the Android Keystore) holds only the server address, the demo toggle, the last station, and the login (JWT plus staff name and role).
- **No logs:** the app has no `Log` calls and no HTTP logging interceptor. Scan tokens and patient data never reach logcat, crash reports or notifications. The app posts no notifications.
- **FLAG_SECURE** on the Patient, Add record, Update lab and History screens blocks screenshots and screen recording, and blanks the recent-apps thumbnail. Setup, Login, Scan and Settings stay capturable for slides.
- **Auto logout** after `AUTO_LOGOUT_MINUTES = 5` (in `ui/AppViewModel.kt`) without a touch. This also applies if the app was killed in between. Logout clears the JWT, the user, all in-memory patient data and the demo data.
- **No biometrics and no photos.** The camera frames are analysed in memory for QR codes and are never saved.

## 10. Tests

`.\gradlew.bat testDebugUnitTest` runs 36 JVM tests:

- **TokenParserTest / NdefTextTest:** plain token, whitespace, control characters and BOM, `safescan:` prefix, URI records, typed short codes, garbage rejected, and NDEF Text decoding (UTF-8, UTF-16 and language codes).
- **VitalsCheckTest:** the warning thresholds (temperature > 38.5 or < 35, BP, pulse), swapped BP, warnings vs blocking range errors, and decimal commas.
- **PatientParsingTest:** a full nurse response, a reception response with the clinical fields missing, null-heavy and minimal responses, unknown extra fields, and the error body.
- **DemoRepoTest:** the demo patients, the read-back gate, last seen by, reception restrictions, lab updates, and reset on logout.
- **ServerAddress / ScanDebouncer / TimeFormat** tests.
- **LiveBackendTest:** the **whole flow against a running backend** using the app's real network code. It covers login, scan by token and by short code, the scan gate (428), failed read-back (422), confirm, vitals, the medication allergy warning, lab1 ordered → processing → resulted, a nurse blocked from results (403), last seen by changing, reception limits, unknown code (404), expired JWT (401), inpatient admitting doctor, and the admin **audit log** containing the phone's scans and confirmations. It is skipped unless enabled:
  ```powershell
  $env:SAFESCAN_IT_URL="http://localhost:4000/"; .\gradlew.bat testDebugUnitTest
  ```
  It writes demo records, so run `npm run seed` afterwards. It also logs one "not the right patient" near-miss per run, because it uses that call to reset any leftover read-back session.

## 11. Where the real backend differs from the brief

| Brief | Real backend (used by the app) |
|---|---|
| `POST /api/auth/login {username, password}` | Also needs **`station`**, which goes into the JWT. **Changing station = logging in again**, so Settings → *Change station* asks for the password again. Records then carry the new station |
| `POST /api/scan/:token/confirm {name_confirmed, dob_confirmed}` | Also needs **`mode`**: `patient`, `guardian` or `band_only` (band-only needs a reason; required for unidentified patients). DOB is optional when the DOB is unknown or estimated |
| `PUT /api/records/:id` | **`POST /api/records/:id/amend`** `{data: {status, result, flagged}}`. Every update is a new row, and a status change is required |
| Scan result includes admitting doctor | It doesn't. The app also calls `GET /api/patients/:id` for inpatients, which is logged as a `view` |
| Medication "time given" | There is no such field, so it is saved in the note: "Given at 14:30" (`drug`, `dose`, `route`, `given`, `note`) |
| — | Records need a **confirmed read-back within 10 min** by the same user (428 `SCAN_REQUIRED`). *Sample taken* needs one within 5 min |
| Reception sees no clinical details | Correct. `latest_vitals`, `lab_tests` and `current_medication` are left out of the reply, and the app hides those sections. **Allergies are shown to every role** |
| — | Short printed fallback codes (e.g. `K7QM-3XHP`) work anywhere a token does, so **Type code** accepts them |

**No backend changes were made.** `Desktop/` is untouched. I ran `npm install` there only to start the server for testing; `node_modules/` and `data/` are git-ignored.

## 12. Assumptions and decisions

1. **Folder:** `safescan/Mobile` (capital M), because the root README reserves that name. Package `ke.safescan.mobile`.
2. **Navigation:** a single Activity with a simple screen stack in one ViewModel (no navigation library), so patient data can be passed in memory and dropped easily.
3. **Re-scan on every encounter.** The app requires a fresh read-back for each scan, even if the server still has a valid 10-minute session. After saving a record, the patient is refreshed through the profile endpoint, so a refresh does not count as a new scan.
4. **"Last seen by"** is whatever the server computes: the latest read-back or record by anyone. A scan alone does not change it; a confirmation does.
5. **Allergy display:** `known` → red "ALLERGIES: …". `not_recorded` → red "ALLERGIES NOT RECORDED - ask…" (the server's safety warning). `none_known` → plain "No known allergies recorded".
6. **Vitals warnings** (warn, never block): temperature > 38.5 or < 35 °C, systolic > 180 or < 90, diastolic > 110 or < 50, pulse > 120 or < 50, and diastolic ≥ systolic. Values outside the server's accepted ranges block saving.
7. **Repeated reads** of the same code are ignored for 3 seconds (the window keeps extending while the code stays in view). Camera and NFC reads are also ignored for 2 seconds after returning from a patient, so Back doesn't immediately reopen them.
8. **"Not the right patient"** is on the Patient screen. It calls the backend's near-miss endpoint, which closes the read-back session.
9. **Portrait only.** Note that Android 16 ignores fixed orientation on large screens (tablets) but still honours it on phones.
10. **Station default** is the last station used on this phone, otherwise *Triage*. The station list comes from `/api/health`.
11. Logout keeps the server address and the demo toggle (they are settings, not personal data) and clears everything else.
12. Library versions match what was already cached on the build PC (AGP 9.2.1, Gradle 9.4.1, Kotlin 2.2.10, Compose BOM 2026.02.01, CameraX 1.4.2, ML Kit barcode 17.3.0 bundled model, Retrofit 2.11, OkHttp 4.12, security-crypto 1.1.0-alpha06). Lint suggests newer versions; none are needed.

## 13. Project structure

```
Mobile/
  app/src/main/java/ke/safescan/mobile/
    MainActivity.kt        single activity: FLAG_SECURE, NFC reader mode, auto-logout touch tracking
    ui/AppViewModel.kt     screen stack, session, scan flow, read-back, records, auto logout
    ui/*Screen*.kt         Setup/Login/Settings, Scan (CameraX + ML Kit), Patient, Add/Update records, History
    ui/Components.kt       frame (DEMO banner, user bar, footer), big buttons, red warning box
    net/                   Retrofit API, JSON models, Repo interface, errors
    data/SecurePrefs.kt    EncryptedSharedPreferences
    data/DemoRepo.kt       demo mode (in memory)
    nfc/NfcTagReader.kt    read-only NDEF reading
    domain/                token parsing, NDEF text, vitals thresholds, roles, server address, debouncer, time
  app/src/main/res/xml/network_security_config.xml   cleartext for the LAN backend
  app/src/test/            unit tests + live backend test
```

## 14. What has not been verified yet

The build, lint, the 36 unit tests and the full API flow (through the app's real network code against the running backend) all pass. **The app has not yet been run on a device or emulator**, because none were available on the build PC. Please check these on the phone: camera QR scanning, the torch, NFC reading, vibration, FLAG_SECURE, and the layout on your screen size.
