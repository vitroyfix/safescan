import React, { useEffect, useState } from 'react';
import { get } from '../api.js';
import { ErrorBox, fmtDate, fmtDob, fmtAge, PersonCard, cap, PageHeader } from '../components.jsx';
import { go } from '../App.jsx';

const MATCH_LABEL = { patient_number: 'Patient number', phone: 'Phone', id_number: 'ID number', receipt_code: 'Receipt code', name: 'Name (fuzzy)', active_today: 'Active today' };

export default function Search({ query }) {
  const [q, setQ] = useState(query.q || '');
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const run = async (text) => {
    setBusy(true);
    setErr(null);
    try {
      setData(await get(`/patients?q=${encodeURIComponent(text)}`));
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    run(query.q || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = (e) => {
    e.preventDefault();
    window.history.replaceState(null, '', `#/search?q=${encodeURIComponent(q)}`);
    run(q);
  };

  const byId = data ? new Map(data.results.map((r) => [r.id, r])) : new Map();

  return (
    <div>
      <PageHeader title="Search patients" description="Find a patient by patient number, phone, national ID, receipt code or name." />
      <form onSubmit={submit} className="btn-row" style={{ alignItems: 'stretch' }}>
        <input style={{ flex: 1, fontSize: '1.1rem' }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Patient number, phone, national ID, receipt code, or part of a name" autoFocus />
        <button type="submit" disabled={busy}>
          Search
        </button>
      </form>
      <ErrorBox error={err} />
      {data && data.name_alert && (
        <div className="alert">
          <strong className="tag">⚠ NAME ALERT:</strong> some of these patients have similar names. Compare patient number, date of birth and phone before opening a record.
          {data.name_alert_pairs.slice(0, 3).map((pr) => (
            <div className="pair" key={`${pr.a}-${pr.b}`} style={{ marginTop: '0.6rem', color: 'var(--text)' }}>
              <PersonCard p={byId.get(pr.a)} />
              <PersonCard p={byId.get(pr.b)} />
            </div>
          ))}
        </div>
      )}
      {data && (
        <>
          <p className="muted">
            {data.q ? `${data.results.length} result(s) for "${data.q}". Exact identifier matches first, then similar names.` : `Patients active today (${data.results.length}).`} Choose a
            patient yourself: nothing is selected automatically.
          </p>
          {data.results.length > 0 && (
            <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Patient no.</th>
                  <th>Name</th>
                  <th>Date of birth</th>
                  <th>Age</th>
                  <th>Sex</th>
                  <th>Phone</th>
                  <th>Type</th>
                  <th>Last visit</th>
                  <th>Matched on</th>
                </tr>
              </thead>
              <tbody>
                {data.results.map((r) => (
                  <tr key={r.id} className="clickable" onClick={() => go(`/patients/${r.id}`)}>
                    <td className="mono nowrap">{r.patient_number}</td>
                    <td style={{ minWidth: 200 }}>
                      <strong>{r.name}</strong>
                      {r.allergy_status === 'known' && <span className="badge red" style={{ marginLeft: 6 }}>allergy</span>}
                      {r.is_temporary_identity && <span className="badge" style={{ marginLeft: 6 }}>temporary</span>}
                    </td>
                    <td className="nowrap">{fmtDob(r)}</td>
                    <td className="nowrap">{fmtAge(r)}</td>
                    <td>{cap(r.sex)}</td>
                    <td className="nowrap">{r.phone_last4 ? `••• ${r.phone_last4}` : '-'}</td>
                    <td>
                      {cap(r.patient_type)}
                      {r.ward ? ` (${r.ward} ${r.bed || ''})` : ''}
                    </td>
                    <td className="nowrap">{r.last_visit ? fmtDate(r.last_visit, false) : '-'}</td>
                    <td className="small nowrap">{MATCH_LABEL[r.match_type] || r.match_type}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
