import React, { useMemo, useState } from 'react';
import { post } from '../api.js';
import { Field, ErrorBox, PersonCard, WhyFlagged, alertLabel, fmtDate, PageHeader } from '../components.jsx';
import { go } from '../App.jsx';

const EMPTY = {
  first_name: '', middle_name: '', last_name: '', sex: '', date_of_birth: '', dob_is_estimated: false, phone: '',
  national_id_number: '', birth_certificate_number: '', guardian_name: '', guardian_phone: '', next_of_kin_name: '', next_of_kin_phone: '',
  allergy_status: 'not_recorded', allergies: '', consent_to_store: true,
};

function ageOf(dob) {
  if (!dob) return null;
  const d = new Date(dob);
  if (isNaN(d)) return null;
  const n = new Date();
  let a = n.getFullYear() - d.getFullYear();
  if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) a--;
  return a;
}

export default function Register() {
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [matches, setMatches] = useState(null);
  const [choices, setChoices] = useState({});
  const [reason, setReason] = useState('');
  const [estAge, setEstAge] = useState('');

  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const age = ageOf(f.date_of_birth);
  const minor = age !== null && age < 18;

  const flagged = useMemo(() => (matches ? [...matches.possible_duplicates, ...matches.name_alerts] : []), [matches]);
  const allDecided = flagged.every((m) => choices[m.patient.id] === 'different');
  const needReason = matches && matches.possible_duplicates.length > 0;

  const applyEstAge = (v) => {
    setEstAge(v);
    const n = parseInt(v, 10);
    if (n >= 0 && n < 130) setF((x) => ({ ...x, date_of_birth: `${new Date().getFullYear() - n}-01-01`, dob_is_estimated: true }));
  };

  // Step 1: check for duplicates / name alerts before saving.
  const check = async (e) => {
    e.preventDefault();
    setErr(null);
    setErrors({});
    setBusy(true);
    try {
      const m = await post('/patients/check-duplicates', f);
      if (m.possible_duplicates.length || m.name_alerts.length || m.family_alerts.length) {
        setMatches(m);
        setChoices({});
        window.scrollTo(0, 0);
      } else await save(null);
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  };

  const save = async (decision) => {
    setBusy(true);
    setErr(null);
    try {
      const res = await post('/patients', { ...f, match_decision: decision });
      go(`/patients/${res.patient_id}/receipt?new=1`);
    } catch (x) {
      if (x.body && x.body.fields) {
        setErrors(x.body.fields);
        setMatches(null);
      }
      if (x.code === 'MATCH_DECISION_REQUIRED') setMatches(x.body);
      setErr(x);
    } finally {
      setBusy(false);
    }
  };

  const samePerson = (id) => save({ choice: 'same_person', existing_patient_id: id });
  const saveNew = () => save({ choice: 'new_patient', reviewed_patient_ids: flagged.map((m) => m.patient.id), reason: reason || undefined });

  const newSummary = {
    name: [f.first_name, f.middle_name, f.last_name].filter(Boolean).join(' '),
    patient_number: '(new - not saved)',
    date_of_birth: f.date_of_birth,
    dob_is_estimated: f.dob_is_estimated,
    age,
    sex: f.sex,
    phone_last4: f.phone ? f.phone.slice(-4) : null,
    national_id_last4: f.national_id_number ? f.national_id_number.slice(-4) : null,
    guardian_name: f.guardian_name,
  };

  if (matches) {
    return (
      <div>
        <PageHeader title="Check before saving" description="Compare each record carefully before creating a new patient." />
        <div className="alert">
          <strong className="tag">Possible matches found.</strong> A name is a label, not an identity. For each record below choose <strong>Same person</strong> or{' '}
          <strong>Different person</strong>. Records are never merged.
        </div>
        <ErrorBox error={err && err.code !== 'MATCH_DECISION_REQUIRED' ? err : null} />
        {flagged.map((m) => (
          <div key={m.patient.id} className="card soft">
            <div>
              <span className="badge red">{alertLabel(m.type)}</span>
            </div>
            <div className="pair" style={{ marginTop: '0.5rem' }}>
              <PersonCard p={newSummary} title="Being registered now" highlight={m.conflicting_identifiers.concat(m.matching_identifiers)} />
              <PersonCard p={m.patient} title="Existing record" highlight={m.conflicting_identifiers.concat(m.matching_identifiers)} />
            </div>
            <WhyFlagged item={m} />
            <div className="btn-row">
              <button className={choices[m.patient.id] === 'same' ? '' : 'secondary'} onClick={() => samePerson(m.patient.id)} disabled={busy}>
                Same person - open existing record and start a visit
              </button>
              <button className={choices[m.patient.id] === 'different' ? '' : 'secondary'} onClick={() => setChoices({ ...choices, [m.patient.id]: 'different' })}>
                {choices[m.patient.id] === 'different' ? '✓ Different person' : 'Different person'}
              </button>
            </div>
          </div>
        ))}
        {matches.family_alerts.length > 0 && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Family members (for your information)</h3>
            {matches.family_alerts.map((m) => (
              <div key={m.patient.id} className="small" style={{ marginBottom: '0.5rem' }}>
                <span className="badge">{alertLabel(m.type, m.family_kind)}</span> <strong>{m.patient.name}</strong> ({m.patient.patient_number}, DOB {fmtDate(m.patient.date_of_birth, false)}). {m.why_flagged}
              </div>
            ))}
          </div>
        )}
        {needReason && (
          <Field label="Reason this is a different person (required for a possible duplicate)">
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder='e.g. "Checked national ID card: different number"' />
          </Field>
        )}
        <div className="form-actions">
          <button className="big" disabled={busy || !allDecided || (needReason && reason.trim().length < 3)} onClick={saveNew}>
            Save as a NEW patient
          </button>
          <button className="secondary big" onClick={() => setMatches(null)}>
            Back to the form
          </button>
          {!allDecided && <span className="muted small">Choose an answer for every record above first.</span>}
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Register patient" description="Fields marked * are required. Possible matches are checked before saving; records are never merged." />
      <form onSubmit={check} noValidate>
        <fieldset>
          <legend>Name</legend>
          <div className="grid3">
            <Field label="First name *" error={errors.first_name}>
              <input value={f.first_name} onChange={set('first_name')} autoFocus />
            </Field>
            <Field label="Middle name">
              <input value={f.middle_name} onChange={set('middle_name')} />
            </Field>
            <Field label="Last name *" error={errors.last_name}>
              <input value={f.last_name} onChange={set('last_name')} />
            </Field>
          </div>
        </fieldset>
        <fieldset>
          <legend>Birth and sex</legend>
          <div className="grid3">
            <Field label="Sex *" error={errors.sex}>
              <select value={f.sex} onChange={set('sex')}>
                <option value="">Choose...</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="unknown">Unknown / not stated</option>
              </select>
            </Field>
            <Field label="Date of birth *" error={errors.date_of_birth} hint={age !== null ? `Age: ${age}${minor ? ' (under 18)' : ''}` : null}>
              <input type="date" value={f.date_of_birth} onChange={set('date_of_birth')} max={new Date().toISOString().slice(0, 10)} />
            </Field>
            <div>
              <label className="check" style={{ marginTop: '1.8rem' }}>
                <input type="checkbox" checked={f.dob_is_estimated} onChange={set('dob_is_estimated')} /> Date of birth is estimated
              </label>
              {f.dob_is_estimated && (
                <Field label="Approximate age (sets 1 Jan of that year)">
                  <input type="number" min="0" max="120" value={estAge} onChange={(e) => applyEstAge(e.target.value)} />
                </Field>
              )}
            </div>
          </div>
        </fieldset>
        <fieldset>
          <legend>Contact and identifiers</legend>
          <div className="grid3">
            <Field label={`Phone${minor ? '' : ' *'}`} error={errors.phone}>
              <input value={f.phone} onChange={set('phone')} inputMode="tel" placeholder="07..." />
            </Field>
            <Field label="National ID number" error={errors.national_id_number}>
              <input value={f.national_id_number} onChange={set('national_id_number')} />
            </Field>
            <Field label={`Birth certificate number${minor ? ' *' : ''}`} error={errors.birth_certificate_number}>
              <input value={f.birth_certificate_number} onChange={set('birth_certificate_number')} />
            </Field>
          </div>
        </fieldset>
        {(minor || f.guardian_name) && (
          <fieldset>
            <legend>Guardian (required for under 18)</legend>
            <div className="grid2">
              <Field label="Guardian name *" error={errors.guardian_name}>
                <input value={f.guardian_name} onChange={set('guardian_name')} />
              </Field>
              <Field label="Guardian phone *" error={errors.guardian_phone}>
                <input value={f.guardian_phone} onChange={set('guardian_phone')} inputMode="tel" />
              </Field>
            </div>
          </fieldset>
        )}
        <fieldset>
          <legend>Next of kin</legend>
          <div className="grid2">
            <Field label="Next of kin name">
              <input value={f.next_of_kin_name} onChange={set('next_of_kin_name')} />
            </Field>
            <Field label="Next of kin phone" error={errors.next_of_kin_phone}>
              <input value={f.next_of_kin_phone} onChange={set('next_of_kin_phone')} inputMode="tel" />
            </Field>
          </div>
        </fieldset>
        <fieldset>
          <legend>Allergies (safety)</legend>
          <div className="grid2">
            <Field label="Allergy status" error={errors.allergy_status}>
              <select value={f.allergy_status} onChange={set('allergy_status')}>
                <option value="not_recorded">Not asked / not recorded</option>
                <option value="none_known">No known allergies</option>
                <option value="known">Has allergies</option>
              </select>
            </Field>
            {f.allergy_status === 'known' && (
              <Field label="Allergies *" error={errors.allergies}>
                <input value={f.allergies} onChange={set('allergies')} placeholder="e.g. Penicillin" />
              </Field>
            )}
          </div>
        </fieldset>
        <fieldset>
          <legend>Consent</legend>
          <label className="check">
            <input type="checkbox" checked={f.consent_to_store} onChange={set('consent_to_store')} />
            <span>
              <strong>The patient (or guardian) agrees that the hospital may keep these details</strong> to identify them on future visits. We only use them for care at
              this hospital and never share them for other purposes. They can withdraw this at any time.
            </span>
          </label>
          {!f.consent_to_store && (
            <div className="notice">
              <strong>Temporary record.</strong> Without consent, the personal details will be anonymised automatically after 30 days. The patient will still be treated.
            </div>
          )}
        </fieldset>
        <ErrorBox error={err} />
        <div className="form-actions">
          <button type="submit" className="big" disabled={busy}>
            {busy ? 'Checking...' : 'Check for matches and save'}
          </button>
          <span className="muted small">Possible matches are shown before anything is saved.</span>
        </div>
      </form>
    </div>
  );
}
