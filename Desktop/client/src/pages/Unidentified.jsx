import React, { useState } from 'react';
import { post } from '../api.js';
import { Field, ErrorBox, PageHeader } from '../components.jsx';
import { go } from '../App.jsx';

const AGE_RANGES = ['0-1', '1-5', '5-12', '12-18', '18-30', '30-40', '40-50', '50-65', '65-80', '80+'];

function localNow() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export default function Unidentified() {
  const [f, setF] = useState({ sex: 'unknown', estimated_age_range: '', found_location: '', brought_by: '', arrival_time: localNow(), descriptive_notes: '', identity_source: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await post('/patients/unidentified', { ...f, arrival_time: f.arrival_time ? new Date(f.arrival_time).toISOString() : null });
      go(`/patients/${res.patient_id}/receipt?new=1`);
    } catch (x) {
      setErr(x);
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Quick unidentified registration"
        description="For injured, unconscious or confused patients with no ID. Treatment comes first: this takes seconds and gives a temporary identity and a code immediately."
      />
      <form onSubmit={submit}>
        <fieldset>
          <legend>Patient</legend>
          <div className="grid2">
            <Field label="Sex">
              <div className="radio-pills" role="radiogroup" aria-label="Sex">
                {['male', 'female', 'unknown'].map((v) => (
                  <label key={v} className={`radio-pill${f.sex === v ? ' selected' : ''}`}>
                    <input type="radio" name="sex" value={v} checked={f.sex === v} onChange={set('sex')} /> {v === 'unknown' ? 'Unknown' : v[0].toUpperCase() + v.slice(1)}
                  </label>
                ))}
              </div>
            </Field>
            <Field label="Estimated age range *">
              <select value={f.estimated_age_range} onChange={set('estimated_age_range')}>
                <option value="">Choose...</option>
                {AGE_RANGES.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </Field>
          </div>
        </fieldset>
        <fieldset>
          <legend>How they arrived</legend>
          <div className="grid2">
            <Field label="Where found">
              <input value={f.found_location} onChange={set('found_location')} placeholder="e.g. Thika Road near Roysambu" />
            </Field>
            <Field label="Who brought them (name, phone, role)">
              <input value={f.brought_by} onChange={set('brought_by')} placeholder="e.g. Police officer No. 1234 / passer-by" />
            </Field>
            <Field label="Arrival time">
              <input type="datetime-local" value={f.arrival_time} onChange={set('arrival_time')} />
            </Field>
            <Field label="Source of these details" hint="Who told you, or 'observed by me'.">
              <input value={f.identity_source} onChange={set('identity_source')} placeholder="e.g. Observed by triage nurse; told by ambulance crew" />
            </Field>
          </div>
        </fieldset>
        <fieldset>
          <legend>Description</legend>
          <Field label="Descriptive notes (scars, tattoos, clothing, belongings)" hint='No photos or fingerprints are taken. A temporary name such as "Unknown Male 3" is assigned automatically.'>
            <textarea rows={4} value={f.descriptive_notes} onChange={set('descriptive_notes')} />
          </Field>
        </fieldset>
        <ErrorBox error={err} />
        <div className="form-actions">
          <button className="big" type="submit" disabled={busy || !f.estimated_age_range}>
            {busy ? 'Saving...' : 'Register and print band/receipt'}
          </button>
          {!f.estimated_age_range && <span className="muted small">Choose an estimated age range to continue.</span>}
        </div>
      </form>
    </div>
  );
}
