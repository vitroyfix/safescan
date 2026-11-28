import React from 'react';
import { get } from '../api.js';
import { useLoad, ErrorBox, PageHeader } from '../components.jsx';

function Tile({ n, label, href, alerting }) {
  return (
    <a className={`tile${alerting ? ' alerting' : ''}`} href={href}>
      <div className="num">{n ?? '-'}</div>
      <div className="lbl">{label}</div>
    </a>
  );
}

export default function Dashboard({ user }) {
  const { data, error } = useLoad(() => get('/dashboard'), []);
  const canRegister = ['reception', 'admin'].includes(user.role);
  const canUnidentified = ['reception', 'nurse', 'doctor', 'admin'].includes(user.role);
  return (
    <div>
      <PageHeader
        title="Dashboard"
        description={
          <>
            Good to see you, {user.full_name}. Station: <strong>{user.station}</strong>
          </>
        }
      />
      <ErrorBox error={error} />
      <div className="tiles">
        <Tile n={data?.registered_today} label="Registered today" href="#/search" />
        <Tile n={data?.inpatients_admitted} label="Inpatients admitted" href="#/search" />
        <Tile n={data?.name_alerts_today} label="Name alerts today" href="#/alerts" alerting={data?.name_alerts_today > 0} />
        <Tile n={data?.near_misses_today} label="Near-misses today" href="#/near-misses" alerting={data?.near_misses_today > 0} />
      </div>
      <div className="tiles">
        <Tile n={data?.visits_today} label="Visits today" href="#/search" />
        <Tile n={data?.scans_today} label="Scans today" href="#/near-misses" />
        <Tile n={data?.possible_duplicates} label="Possible duplicates to review" href="#/alerts" alerting={data?.possible_duplicates > 0} />
        <Tile n={data?.pending_reconciliations} label="Links awaiting a second person" href="#/reconcile" alerting={data?.pending_reconciliations > 0} />
      </div>

      <div className="quick">
        {canRegister && (
          <a className="btn big" href="#/register">
            Register patient
          </a>
        )}
        {canUnidentified && (
          <a className="btn big" href="#/unidentified">
            Quick unidentified registration
          </a>
        )}
        <a className="btn big" href="#/search">
          Search
        </a>
        <a className="btn big" href="#/scan">
          Scan / Verify
        </a>
      </div>
      {data && data.overrides_today > 0 && (
        <p className="small muted">{data.overrides_today} record(s) were added without a scan today (override used). See the near-miss dashboard.</p>
      )}
    </div>
  );
}
