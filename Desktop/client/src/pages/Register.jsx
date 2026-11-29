import React, { useState } from 'react';
import { post } from '../api.js';
import { Field, ErrorBox, PageHeader } from '../components.jsx';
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
  const [estAge, setEstAge] = useState('');

  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const age = ageOf(f.date_of_birth);
  const minor = age !== null && age < 18;

  const applyEstAge = (v) => {
    setEstAge(v);
    const n = parseInt(v, 10);
    if (n >= 0 && n < 130) setF((x) => ({ ...x, date_of_birth: `${new Date().getFullYear() - n}-01-01`, dob_is_estimated: true }));
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setErrors({});
    try {
      const res = await post('/patients', f);
      go(`/patients/${res.patient_id}/receipt?new=1`);
    } catch (x) {
      if (x.body && x.body.fields) setErrors(x.body.fields);
      setErr(x);
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="Register patient" description="Fields marked * are required." />
      <form onSubmit={submit} noValidate>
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
            {busy ? 'Saving...' : 'Register patient'}
          </button>
        </div>
      </form>
    </div>
  );
}
