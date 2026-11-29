import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { get } from '../api.js';
import { useLoad, ErrorBox, fmtDate, cap, PageHeader, Loading, EmptyState } from '../components.jsx';

const KIND_LABEL = {
  wrong_patient: 'Wrong patient caught',
  failed_readback: 'Failed read-back',
  wrong_receipt: 'Old / cancelled code used',
  override_used: 'Override used (no scan)',
  other: 'Other',
};

// Single-series horizontal bars in the accent colour, value labels, table below.
function Bars({ rows, labelOf }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="bars">
      {rows.map((r) => (
        <React.Fragment key={labelOf(r)}>
          <div>{labelOf(r)}</div>
          <div className="bar-track" title={`${labelOf(r)}: ${r.n}`}>
            <div className="bar" style={{ width: `${(r.n / max) * 100}%` }} />
          </div>
          <div style={{ fontWeight: 600 }}>{r.n}</div>
        </React.Fragment>
      ))}
    </div>
  );
}

export default function NearMisses() {
  const [days, setDays] = useState(30);
  const { data, error } = useLoad(() => get(`/near-misses?days=${days}`), [days]);
  const kindCount = (k) => (data ? (data.by_kind.find((x) => x.kind === k) || { n: 0 }).n : '-');

  return (
    <div>
      <PageHeader title="Near-misses" description="Every caught mismatch is a harm prevented. Use these to find stations that need help, not to blame staff." />
      <div className="segmented" role="group" aria-label="Time range">
        {[1, 7, 30, 90].map((d) => (
          <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>
            {d === 1 ? 'Last 24 h' : `Last ${d} days`}
          </button>
        ))}
      </div>
      <ErrorBox error={error} />
      {!data && !error && <Loading />}
      {data && (
        <>
          <div className="tiles">
            <div className="tile">
              <div className="num">{data.today}</div>
              <div className="lbl">Near-misses today</div>
            </div>
            <div className="tile">
              <div className="num">{kindCount('wrong_patient')}</div>
              <div className="lbl">Wrong patient caught</div>
            </div>
            <div className="tile">
              <div className="num">{kindCount('failed_readback')}</div>
              <div className="lbl">Failed read-backs</div>
            </div>
            <div className="tile">
              <div className="num">{kindCount('override_used')}</div>
              <div className="lbl">Overrides used (no scan)</div>
            </div>
            <div className="tile">
              <div className="num">{kindCount('wrong_receipt')}</div>
              <div className="lbl">Old / cancelled codes scanned</div>
            </div>
          </div>
          <div className="pair">
            <div className="card">
              <h3 style={{ marginTop: 0 }}>By kind</h3>
              {data.by_kind.length ? <Bars rows={data.by_kind} labelOf={(r) => KIND_LABEL[r.kind] || r.kind} /> : <p className="muted">None</p>}
            </div>
            <div className="card">
              <h3 style={{ marginTop: 0 }}>By station</h3>
              {data.by_station.length ? <Bars rows={data.by_station} labelOf={(r) => r.station} /> : <p className="muted">None</p>}
            </div>
          </div>
          <h2>Events</h2>
          {data.events.length === 0 ? (
            <EmptyState icon={ShieldCheck} title="No near-misses in this period">
              Caught mismatches and wrong-patient scans will be listed here.
            </EmptyState>
          ) : (
            <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Kind</th>
                  <th>Station</th>
                  <th>Staff</th>
                  <th>Patient</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {data.events.map((e) => (
                  <tr key={e.id}>
                    <td className="nowrap">{fmtDate(e.created_at)}</td>
                    <td>{KIND_LABEL[e.kind] || cap(e.kind)}</td>
                    <td>{e.station || '-'}</td>
                    <td>{e.user_name ? `${e.user_name} (${e.user_role})` : '-'}</td>
                    <td>{e.patient_id ? <a href={`#/patients/${e.patient_id}`}>{e.patient_number}</a> : '-'}</td>
                    <td className="small">{e.detail}</td>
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
