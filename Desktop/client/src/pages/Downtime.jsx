import React from 'react';

// Printable paper fallback for when the PC or network is down.
export default function Downtime() {
  return (
    <div className="downtime">
      <div className="no-print">
        <h1>Downtime sheet</h1>
        <p>
          Print this page in advance and keep copies at reception, triage and each ward. When SafeScan is down, use paper wristbands and the quick registration form, then
          enter the details into SafeScan when it is back (registration first, then records marked with the paper time).
        </p>
        <div className="btn-row">
          <button className="big" onClick={() => window.print()}>
            Print downtime sheet
          </button>
        </div>
      </div>

      <h2 style={{ marginTop: 0 }}>Guru Nanak Ramgarhia Sikh Hospital - SafeScan downtime pack</h2>
      <p className="small">
        While the system is down: identify every patient by <strong>full name + date of birth said by the patient</strong> (or guardian), checked against the paper band. Never
        by name alone. Write the paper number on everything.
      </p>

      <h3>Paper wristbands (cut along the lines)</h3>
      {[1, 2, 3, 4].map((i) => (
        <div className="band" key={i}>
          <div>Full name:</div>
          <div>Date of birth:</div>
          <div>Paper no.: D-____</div>
          <div>Allergies:</div>
          <div>Sex: M / F / ?</div>
          <div>Date/time:</div>
        </div>
      ))}

      <h3>Quick registration form</h3>
      {['Paper number (D-____)', 'First name', 'Middle name', 'Last name', 'Date of birth (or estimated age)', 'Sex', 'Phone', 'National ID / Birth certificate no.', 'Guardian name and phone (under 18)', 'Allergies (or "none known" / "not asked")', 'Unidentified? Where found / who brought them / description', 'Registered by (name, station), date and time', 'Entered into SafeScan by / on (when system is back)'].map((l) => (
        <div className="line" key={l}>
          {l}:
        </div>
      ))}
      <p className="small">DEMO - synthetic data only. Do not write real patient data on demo copies.</p>
    </div>
  );
}
