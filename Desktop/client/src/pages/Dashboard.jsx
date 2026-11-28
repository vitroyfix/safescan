import React from 'react';
import { UserPlus, UserX, Search, ScanLine, TriangleAlert, Copy, GitMerge, ShieldAlert, Users, CalendarCheck, Activity, BedDouble, ChevronRight, Info } from 'lucide-react';
import { get } from '../api.js';
import { useLoad, ErrorBox, PageHeader } from '../components.jsx';

function Tile({ n, label, href, icon: Icon, alerting }) {
  return (
    <a className={`tile${alerting ? ' alerting' : ''}`} href={href}>
      <div className="tile-top">
        <div className="lbl">{label}</div>
        <span className="tile-icon" aria-hidden="true">
          <Icon size={18} />
        </span>
      </div>
      <div className="num">{n ?? '–'}</div>
    </a>
  );
}

function ActionCard({ href, icon: Icon, title, text }) {
  return (
    <a className="action-card" href={href}>
      <span className="action-icon" aria-hidden="true">
        <Icon size={22} />
      </span>
      <span className="action-body">
        <strong>{title}</strong>
        <span>{text}</span>
      </span>
      <ChevronRight size={18} className="action-chevron" aria-hidden="true" />
    </a>
  );
}

const today = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export default function Dashboard({ user }) {
  const { data, error } = useLoad(() => get('/dashboard'), []);
  const canRegister = ['reception', 'admin'].includes(user.role);
  const canUnidentified = ['reception', 'nurse', 'doctor', 'admin'].includes(user.role);
  const canAlerts = canUnidentified;
  return (
    <div>
      <PageHeader
        title="Dashboard"
        description={
          <>
            Welcome, {user.full_name} · {today()} · Station <strong>{user.station}</strong>
          </>
        }
      />
      <ErrorBox error={error} />

      <h2 className="section-title">Needs attention</h2>
      <div className="tiles">
        {canAlerts && <Tile n={data?.name_alerts_today} label="Name alerts today" href="#/alerts" icon={TriangleAlert} alerting={data?.name_alerts_today > 0} />}
        {canAlerts && <Tile n={data?.possible_duplicates} label="Possible duplicates" href="#/alerts" icon={Copy} alerting={data?.possible_duplicates > 0} />}
        <Tile n={data?.pending_reconciliations} label="Links awaiting a second person" href="#/reconcile" icon={GitMerge} alerting={data?.pending_reconciliations > 0} />
        <Tile n={data?.near_misses_today} label="Near-misses today" href="#/near-misses" icon={ShieldAlert} alerting={data?.near_misses_today > 0} />
      </div>

      <h2 className="section-title">Today</h2>
      <div className="tiles">
        <Tile n={data?.registered_today} label="Registered today" href="#/search" icon={Users} />
        <Tile n={data?.visits_today} label="Visits today" href="#/search" icon={CalendarCheck} />
        <Tile n={data?.scans_today} label="Scans today" href="#/near-misses" icon={Activity} />
        <Tile n={data?.inpatients_admitted} label="Inpatients admitted" href="#/search" icon={BedDouble} />
      </div>

      {data && data.overrides_today > 0 && (
        <div className="notice notice-row">
          <Info size={18} aria-hidden="true" />
          <span>
            {data.overrides_today} record{data.overrides_today === 1 ? ' was' : 's were'} added without a scan today (override used).{' '}
            <a href="#/near-misses">Review near-misses</a>
          </span>
        </div>
      )}

      <h2 className="section-title">Quick actions</h2>
      <div className="actions-grid">
        <ActionCard href="#/scan" icon={ScanLine} title="Scan / Verify" text="Scan a receipt or band and confirm identity" />
        <ActionCard href="#/search" icon={Search} title="Search patients" text="By patient number, phone, ID or name" />
        {canRegister && <ActionCard href="#/register" icon={UserPlus} title="Register patient" text="New patient with match check" />}
        {canUnidentified && <ActionCard href="#/unidentified" icon={UserX} title="Unidentified patient" text="Temporary identity in seconds" />}
      </div>
    </div>
  );
}
