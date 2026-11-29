<p align="center">
  <img src="docs/assets/logo.svg" alt="SafeScan logo: navy cross with a red heartbeat orbit" width="140">
</p>

<h1 align="center">SafeScan</h1>

<p align="center"><strong>Right patient, right record.</strong><br>
Patient identification for Guru Nanak Ramgarhia Sikh Hospital, Nairobi. Built at a hackathon.</p>

<p align="center"><em>DEMO: every name, phone number, ID and clinical entry is synthetic.</em></p>

---

## The problem

Wrong-patient errors happen when two people share a similar name, when a receipt is mixed up, or when a busy nurse writes vitals into the wrong record. SafeScan makes that mistake hard to commit, without slowing down care.

## How it works

1. **Every patient gets a code.** Outpatients get a QR receipt and inpatients get an NFC wristband. The code holds only a random token, never patient data.
2. **Staff scan it** with the desktop app or the Android app and see the right patient, with allergies, name alerts and "last seen by".
3. **Read-back check.** The patient (or guardian) *says* their name and date of birth. Staff tick what they heard, and only then can records be added.
4. **Everything is audited.** Every login, scan, record, override and near-miss is logged with user and station.

### Design principles

- **A name is a label, not an identity.** Records are keyed on a system patient number and a random scan token.
- **Flag, never merge.** Similar names raise alerts. Nothing is merged automatically.
- **Treatment is never blocked.** Every hard stop has an override that needs a reason and is logged.
- **No single proof is required.** Patient, guardian or band only (with a reason), plus temporary identities for unidentified patients.

## What's in this repository

| Folder | What it is |
|---|---|
| [`Desktop/`](Desktop/README.md) | Electron + React desktop app **and** the Node.js backend API (SQLite via `node:sqlite`) that the mobile app calls. **Start here.** |
| [`Mobile/`](Mobile/README.md) | Android app (Kotlin, Jetpack Compose) for staff: QR and NFC scanning, read-back, vitals, labs, notes, medication. |
| [`Desktop/camera/`](docs/CAMERA.md) | **Optional** camera verification sidecar (Python, OpenCV, Intel RealSense). Off by default. |
| [`docs/`](docs/CAMERA.md) | Module documentation and the logo. |

## Quick start

You need **Node.js 22.13+** and Git. For the mobile app you also need the Android SDK and JDK 17+. For the optional camera module you need Python 3.10–3.14.

```bash
# Desktop app + backend
cd Desktop
npm install
npm run seed     # synthetic demo data (wipes the database)
npm start        # builds the UI, opens the desktop window, API on :4000
```

```bash
# Android app (phone on the same Wi-Fi as the PC)
cd Mobile
./gradlew installDebug        # Windows: .\gradlew.bat installDebug
```

The mobile app finds the SafeScan server on the hospital Wi-Fi by itself. Log in with any demo user below.

| Username | Role | Password |
|---|---|---|
| `reception1` | Reception | `demo1234` |
| `nurse1`, `nurse2` | Nurse | `demo1234` |
| `doctor1` | Doctor | `demo1234` |
| `lab1` | Lab | `demo1234` |
| `admin` | Admin | `demo1234` |

Tests: `cd Desktop && npm test` runs the backend suite. `cd Desktop/camera && .venv/bin/python -m unittest discover -s tests` runs the camera sidecar suite; no camera is needed.

## Mobile app

A modern Android app built so that staff with no technical background can use it:

- Opens like any app: splash, then log in, then **Home / Scan / Me** tabs.
- **Home** shows a live "Today at the hospital" dashboard, round quick actions, safety tips and a patient-code search.
- **Scan** reads a QR code with the camera, an NFC wristband, or a typed code.
- No server settings to fiddle with. The app finds the hospital server automatically and shows a simple "No connection" screen if the phone is off the hospital Wi-Fi.
- Patient screens block screenshots, patient data is never stored on the phone, and the app logs out after 5 minutes of no use.

## Optional: camera verification

After a scan, a camera (Intel RealSense, webcam or a no-camera **replay** mode) can give a second, **advisory** hint: *the face matches / does not match / is unsure* for the patient that token belongs to.

- **1:1 only.** The token picks the patient. There is never a face search.
- **Advisory only.** It never replaces the read-back and never blocks anything. A NO MATCH shows a red warning and logs a near-miss.
- **Opt-in with recorded consent**, withdrawable at any time, and not used under 5. Under 18 needs guardian consent.
- **Templates only, AES-256-GCM encrypted.** No photos or video are ever stored. Everything runs offline.

Turn it on with `FACE_ENABLED=true` (and for example `CAMERA_PROVIDER=replay`). Install steps, Windows RealSense setup, models and licences, privacy notes (Kenya Data Protection Act 2019) and known limitations are in **[docs/CAMERA.md](docs/CAMERA.md)**.

## Privacy and safety

- QR codes and NFC tags carry only a random token.
- Patients who do not consent to storage are anonymised after the retention period by a scheduled job (which also deletes any camera template).
- The audit log is append-only.
- This is a demo. Real deployment needs HTTPS or an isolated clinical network, proper key storage, and a data protection impact assessment approved by the hospital's Data Protection Officer.

## Tech stack

**Backend:** Node.js, Express, `node:sqlite`, JWT, bcryptjs · **Desktop:** Electron, React, Vite · **Mobile:** Kotlin, Jetpack Compose, CameraX, ML Kit, Retrofit · **Camera module:** Python, OpenCV (YuNet, SFace), pyrealsense2

## Contributors

| | |
|---|---|
| **vitroyfix** | Mobile app redesign, camera verification module, project lead |
| **Rez-create** | Desktop app redesign and dashboard |
| **Amon** | Core desktop app and backend |
| **Lampard** | Mobile app |

---

<p align="center"><sub>SafeScan · Hackathon demo · Synthetic data only</sub></p>
