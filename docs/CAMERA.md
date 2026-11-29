# Camera verification module (optional, DEMO)

An **optional** extra check for SafeScan. After staff scan a patient's QR code or NFC band, a camera can give a second, **advisory** hint: *this face matches / does not match / is unsure* for the patient that token belongs to.

It is **off by default**. With it off, SafeScan behaves exactly as before.

> **DEMO build.** Use synthetic faces or teammates who have explicitly consented. Never enrol real patients without the hospital Data Protection Officer's approval (see [Privacy](#privacy-kenya-data-protection-act-2019)).

## What it is and what it is not

| It is | It is not |
|---|---|
| **1:1 verification.** The token picks the patient, and the camera checks only that one patient's template. | Face search. There is no "who is this?" and no code path that compares a face across patients. |
| **Advisory.** MATCH / UNSURE / NO MATCH is only a hint. | Proof of identity. The read-back is always still required, and nothing is ever blocked. |
| **Opt-in per patient**, with recorded consent from the patient or guardian. | Required. Toddlers, elderly, injured or unconscious patients keep the normal paths (guardian read-back, band only, temporary identity). |
| **Templates only.** A numeric template, encrypted. | Photos or video. Frames are processed in memory and dropped. No images, depth frames or embeddings are saved, logged or returned by the API. |

A **NO MATCH** shows a red warning and logs a near-miss (`wrong_patient`, "face verification did not match"). It does **not** close the scan session or block records: staff repeat the read-back and decide. A **MATCH** changes nothing about the read-back requirement.

## How it works

```
Desktop / mobile ──> SafeScan backend (Node, :4000) ──> camera sidecar (Python, 127.0.0.1:4100)
                         │  enrol / verify / withdraw        │  RealSense / webcam / replay
                         │  encrypted templates (SQLite)     │  YuNet detect → quality → SFace embed
                         │  audit log, near-misses           │  depth liveness, 1:1 compare
```

- The **sidecar** (`Desktop/camera/`) listens on **127.0.0.1 only** and needs a shared-secret header (`X-SafeScan-Secret`), so only the local backend can call it. Its endpoints are `GET /status`, `POST /capture-embedding` (a short burst of frames gives an embedding, a liveness result and quality messages, never images) and `POST /compare`.
- The **backend** starts the sidecar when `FACE_ENABLED=true`. This works for `npm run server`, `npm start` and inside Electron. The secret is generated on first run and passed to the sidecar.
- **Camera providers:**
  - `realsense`: Intel RealSense via `pyrealsense2`, colour plus aligned depth. Any device with a colour stream works (D435, D455, …). If it has no depth stream, liveness is "not available".
  - `webcam`: plain OpenCV webcam, colour only, liveness "not available".
  - `replay`: synthetic fictional faces, a folder of images, or a librealsense `.bag` recording. Needs **no camera**.

  Choose with `CAMERA_PROVIDER`. If that one is missing, the sidecar falls back realsense → webcam → replay and reports which one is active, and why, in `/status` and the desktop footer.
- **Quality checks** run before an embedding is accepted: exactly one face, large enough, not too dark, not blurry, roughly frontal. Rejections come with a plain reason ("Move closer to the camera", "Too dark…", "More than one face…", "Face the camera directly").
- **Three outcomes**, never a single yes/no. The thresholds are in `Desktop/camera/safescan_camera/config.py`:

| Model | MATCH if score ≥ | NO MATCH if score < | Otherwise |
|---|---|---|---|
| SFace (real cameras) | 0.50 | 0.30 | UNSURE |
| synthetic demo embedder (replay only) | 0.85 | 0.60 | UNSURE |

  OpenCV's reference same-person threshold for SFace is 0.363. Ours are stricter on both sides.
- **Liveness (basic and honest).** When depth is available, the central part of the face box must show real 3-D relief: the depth residual from a best-fit plane is at least 3 mm (standard deviation) and at least 10 mm (p90 minus p10). A printed photo or phone screen is close to flat and fails. **This is a simple anti-spoof heuristic, not certified presentation-attack detection.** Without depth, liveness is reported as `not_available` and is never claimed to have passed.

## Models and licences

Downloaded **at install time** by `download_models.py`, never at runtime, and checked against SHA-256 hashes. Everything runs offline on the CPU through OpenCV's DNN module.

| Model | Purpose | Licence | Source |
|---|---|---|---|
| YuNet `face_detection_yunet_2023mar.onnx` | Face detection and 5 landmarks | MIT | [opencv/opencv_zoo](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) |
| SFace `face_recognition_sface_2021dec.onnx` | 128-d face embedding | Apache-2.0 | [opencv/opencv_zoo](https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface) |
| librealsense / `pyrealsense2` | RealSense camera access | Apache-2.0 | [realsenseai/librealsense](https://github.com/realsenseai/librealsense) |

**Synthetic demo embedder.** SFace was trained on real faces and cannot tell the drawn synthetic faces apart: they all look like "the same cartoon" to it. For the no-camera demo with synthetic people only, the sidecar compares aligned, standardised face crops instead (an eigenface-style measure). It is used **only** when the replay provider is playing synthetic faces, never with a real camera, and templates record which model made them. A model change since enrolment gives UNSURE plus "re-enrol".

## Install and run

### 1. Python sidecar (Windows 10/11, also Linux/macOS)

```powershell
cd safescan\Desktop\camera
py -3.12 -m venv .venv            # Python 3.10 - 3.14
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python download_models.py
.venv\Scripts\python -m unittest discover -s tests     # 21 tests, no camera needed
```

`pip install pyrealsense2` ships prebuilt wheels for Windows (Python 3.10–3.14), so **you do not need to build librealsense from source**. Build from source only if `pip` cannot find a wheel for your Python version, following the librealsense `wrappers/python/readme.md`.

### 2. Start SafeScan with the module on

```powershell
cd safescan\Desktop
$env:FACE_ENABLED="true"; $env:CAMERA_PROVIDER="replay"   # or realsense / webcam
npm start                                                 # or: npm run server
```

| Variable | Default | Meaning |
|---|---|---|
| `FACE_ENABLED` | off | `true` turns the module on |
| `CAMERA_PROVIDER` | `realsense` | preferred provider (`realsense`, `webcam`, `replay`); falls back automatically |
| `REPLAY_SOURCE` | synthetic | folder with one sub-folder of images per person, or a `.bag` file |
| `REPLAY_SYNTHETIC_DEPTH` | off | `1` adds synthetic 3-D depth to synthetic faces (to demo liveness) |
| `WEBCAM_INDEX` | `0` | which webcam |
| `FACE_AUTOSTART` | on | `0` if you start the sidecar yourself (`python -m safescan_camera` with `FACE_SIDECAR_SECRET` set) |
| `SAFESCAN_KEY_DIR` | `~/.safescan` | where the template key and sidecar secret live |

### 3. RealSense camera on Windows

1. Install the **Intel RealSense SDK 2.0** from the librealsense GitHub releases page. It includes `realsense-viewer` and the drivers.
2. Use a **USB 3** port and cable. On USB 2 the camera falls back to low modes or loses depth, and `/status` warns "Camera is on USB 2".
3. Open **realsense-viewer** and check that the colour and depth streams both show. Close it afterwards, because only one app can use the camera at a time.
4. Start SafeScan with `CAMERA_PROVIDER=realsense`. The footer should read `Camera: realsense · Intel RealSense D455 (…) · depth`.

**Common failures:** "no RealSense camera connected" (cable, port, driver), "could not start (busy in another app…)" (close realsense-viewer, Zoom, Teams…), and missing drivers (reinstall the SDK). In every case SafeScan falls back to webcam or replay and says so.

## Demo walk-through (no camera)

1. Start with `FACE_ENABLED=true CAMERA_PROVIDER=replay`. The footer shows `Camera: replay · synthetic faces (DEMO)`.
2. Log in as **nurse1**, then **Scan / Verify** a patient's token and do the read-back.
3. Open the patient. In **Camera verification**, set *person in view* = `demo-person-1`, tick consent, and press **Enrol (with consent)**.
4. Back on **Scan / Verify**, scan the same token and press **Verify with camera**: **MATCH**.
5. Change *person in view* to `demo-person-3` and verify again: **NO MATCH** in red, a near-miss is logged, and the read-back is still required.
6. On the profile, press **Withdraw consent and delete**. The template is deleted and the action is audited.

## Data model

- `face_enrolments`: `patient_id` (unique while active), `template_encrypted` (AES-256-GCM: 12-byte IV, 16-byte tag, ciphertext), `model_version`, `consent_recorded_by`, `consent_given_by` (patient | guardian), `consent_given_at`, `withdrawn_at`, `created_at`.
- `face_verifications`: `patient_id`, `scan_session_id`, `user_id`, `station`, `result` (match | no_match | unsure | liveness_failed | quality_rejected | camera_unavailable), `score`, `liveness`, `provider`, `created_at`. It never holds images or embeddings.
- `audit_log` actions: `face_enrol`, `face_verify`, `face_withdraw`, `face_template_deleted`, with user, station and patient.
- API: `GET /api/face/status`, `GET /api/patients/:id/face` (flags only), `POST /api/patients/:id/face/enrol`, `POST /api/patients/:id/face/verify` (body `{token}`, which must belong to that patient), `DELETE /api/patients/:id/face`. All need login and role checks, and all answer `FACE_DISABLED` when the module is off. `GET /api/scan/:token` adds `face_status` (`enrolled` / `not_enrolled` / `disabled`), a flag only.

## Privacy (Kenya Data Protection Act, 2019)

The Act treats biometric data as **sensitive personal data**.

- **What is stored:** one encrypted numeric template per consenting patient, plus who recorded the consent, who gave it, and when. No photos, video, depth frames or raw embeddings, anywhere.
- **Why:** an extra, optional hint against wrong-patient errors.
- **Consent wording (shown before enrolment):** "With consent, the camera stores a numeric template of this patient's face, not a photo. Later scans can then get an extra hint that the face matches the patient the code belongs to. It is optional, it never replaces the read-back, and the patient or guardian can withdraw at any time, which deletes the template."
- **Who:** reception or nurses enrol. Reception, nurses, doctors or admins can withdraw. Every staff role can run a verify, and every use is audited.
- **Age:** no enrolment under **5** (`MIN_ENROL_AGE`, unreliable). Under **18**, the guardian must give consent.
- **Retention and withdrawal:** until consent is withdrawn or the patient is anonymised. Withdrawal and the consent-deletion job **overwrite and then remove** the template bytes.
- **Network:** nothing leaves the machine. The backend talks only to the local sidecar, and there are no cloud calls at runtime.
- **Before any real use:** the hospital's Data Protection Officer must approve a **Data Protection Impact Assessment** covering purpose, necessity, consent, error rates, security, retention and staff training. **This build uses synthetic or consenting-teammate data only.**

### Testing with real faces (teammates only)

Do not photograph patients for testing. For real-face accuracy checks, put a few photos of **consenting teammates** in `Desktop/camera/volunteers/<name>/` (git-ignored, local only) and play them with `REPLAY_SOURCE=Desktop/camera/volunteers`. Delete the folder when you are done. *(A capture and evaluation tool for this was planned and cut for time.)*

## Known limitations

- Face matching has error rates in **both directions** (false match and false non-match). They vary with skin tone, age, injuries, bandages, glasses, masks and lighting. The thresholds have **not** been calibrated on a real, representative population.
- Infants and toddlers are excluded by default.
- The depth liveness check is basic. A curved mask or a 3-D model can pass it.
- The template key is a local file (mode 600) next to the database machine. Templates are only as safe as that machine and its backups: the nightly SQLite backups contain encrypted templates, and the key is not in the backups. A real deployment would keep the key in the OS credential store (Windows DPAPI / Credential Manager) or an HSM.
- The synthetic demo embedder proves only the plumbing, not recognition accuracy.
- Cut for time: admin result counts, a settings screen toggle (use `FACE_ENABLED`), a mobile "Verify with camera" button, and the volunteer capture and evaluation tool.

## Disable and purge

- **Disable:** remove `FACE_ENABLED` (or set it to anything other than `true`) and restart. Every face endpoint then answers "disabled" and the UI hides itself.
- **Purge all templates:**
  ```sql
  UPDATE face_enrolments SET template_encrypted = randomblob(length(template_encrypted)) WHERE template_encrypted IS NOT NULL;
  UPDATE face_enrolments SET template_encrypted = NULL, withdrawn_at = COALESCE(withdrawn_at, datetime('now'));
  ```
  Then delete `~/.safescan/face-template.key`. Without the key, any copy (including old backups) cannot be decrypted.
- **Remove the module entirely:** delete `Desktop/camera/`, `server/routes/face.js`, `server/services/face.js` and `client/src/Camera.jsx`, then remove their few `require` / import lines. Drop the two `face_*` tables if you want.
