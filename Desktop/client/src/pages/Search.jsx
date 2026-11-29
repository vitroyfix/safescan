import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Search as SearchIcon } from 'lucide-react';
import { get } from '../api.js';
import { ErrorBox, fmtDate, fmtDob, fmtAge, PersonCard, cap, PageHeader, Loading, EmptyState } from '../components.jsx';
import { go } from '../App.jsx';

const MATCH_LABEL = { patient_number: 'Patient number', phone: 'Phone', id_number: 'ID number', receipt_code: 'Receipt code', name: 'Name (fuzzy)', active_today: 'Active today' };

// Live search: results update shortly after the user stops typing.
const DEBOUNCE_MS = 350;
const MIN_CHARS = 2; // one letter would fuzzy-match almost everyone

export default function Search({ query, user }) {
  const [q, setQ] = useState(query.q || '');
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0); // id of the newest request; older responses are ignored
  const timer = useRef(null);
  const firstRun = useRef(true);

  const term = q.trim();
  const tooShort = term.length > 0 && term.length < MIN_CHARS;

  const run = useCallback(async (text) => {
    const id = ++latest.current;
    // Keep the address in sync so Back / reload return to the same search (does not trigger navigation).
    window.history.replaceState(null, '', text ? `#/search?q=${encodeURIComponent(text)}` : '#/search');
    setBusy(true);
    setErr(null);
    try {
      const res = await get(`/patients?q=${encodeURIComponent(text)}`);
      if (id === latest.current) setData(res);
    } catch (x) {
      if (id === latest.current) setErr(x);
    } finally {
      if (id === latest.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    clearTimeout(timer.current);
    if (tooShort) return undefined;
    const delay = firstRun.current ? 0 : DEBOUNCE_MS;
    firstRun.current = false;
    timer.current = setTimeout(() => run(term), delay);
    return () => clearTimeout(timer.current);
  }, [term, tooShort, run]);

  // Enter searches immediately instead of waiting for the debounce.
  const submit = (e) => {
    e.preventDefault();
    if (tooShort) return;
    clearTimeout(timer.current);
    run(term);
  };

  const byId = data ? new Map(data.results.map((r) => [r.id, r])) : new Map();

  const open = (r) => go(`/patients/${r.id}`);
  const canRegister = user && ['reception', 'admin'].includes(user.role);

  return (
    <div>
      <PageHeader title="Search patients" description="Results update as you type. Search by patient number, phone, national ID, receipt code or name; nothing is selected automatically." />
      <form onSubmit={submit} className="search-bar" role="search">
        <div className="search-field">
          <SearchIcon size={20} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search patients"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Start typing a patient number, phone, national ID, receipt code or name"
            autoFocus
          />
          {busy && data && <span className="spinner search-spinner" role="status" aria-label="Searching" />}
        </div>
      </form>
      {tooShort && <p className="hint search-hint">Keep typing: at least {MIN_CHARS} characters.</p>}
      <ErrorBox error={err} />
      {!data && !err && <Loading />}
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
          <div className="results-meta">
            {data.q ? (
              <>
                <strong>{data.results.length}</strong> result{data.results.length === 1 ? '' : 's'} for “{data.q}” · exact identifier matches first, then similar names
              </>
            ) : (
              <>
                <strong>{data.results.length}</strong> patient{data.results.length === 1 ? '' : 's'} active today
              </>
            )}
          </div>
          {data.results.length === 0 ? (
            <EmptyState
              icon={SearchIcon}
              title="No patients found"
              action={
                canRegister && (
                  <a className="btn secondary" href="#/register">
                    Register a new patient
                  </a>
                )
              }
            >
              Check the spelling, or search by patient number, phone or receipt code instead.
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Patient</th>
                    <th>Date of birth</th>
                    <th>Sex</th>
                    <th>Phone</th>
                    <th>Type</th>
                    <th>Last visit</th>
                    <th>Matched on</th>
                  </tr>
                </thead>
                <tbody>
                  {data.results.map((r) => (
                    <tr
                      key={r.id}
                      className="clickable"
                      tabIndex={0}
                      aria-label={`Open ${r.name}, ${r.patient_number}`}
                      onClick={() => open(r)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          open(r);
                        }
                      }}
                    >
                      <td>
                        <div className="cell-title">
                          {r.name}
                          {r.allergy_status === 'known' && <span className="badge red">allergy</span>}
                          {r.is_temporary_identity && <span className="badge">temporary</span>}
                        </div>
                        <div className="cell-sub mono">{r.patient_number}</div>
                      </td>
                      <td className="nowrap">
                        <div>{fmtDob(r)}</div>
                        <div className="cell-sub">{fmtAge(r)}</div>
                      </td>
                      <td>{cap(r.sex)}</td>
                      <td className="nowrap">{r.phone_last4 ? `••• ${r.phone_last4}` : '–'}</td>
                      <td>
                        <div>{cap(r.patient_type)}</div>
                        {r.ward && <div className="cell-sub">{`${r.ward} ${r.bed || ''}`.trim()}</div>}
                      </td>
                      <td className="nowrap">{r.last_visit ? fmtDate(r.last_visit, false) : '–'}</td>
                      <td>
                        <span className="badge">{MATCH_LABEL[r.match_type] || r.match_type}</span>
                      </td>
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
