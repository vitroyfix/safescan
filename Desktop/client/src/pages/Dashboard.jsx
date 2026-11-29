import React from 'react';
import { ScanLine, UserPlus, Users, CalendarCheck, ShieldCheck, ClipboardList, BedDouble, FlaskConical, TriangleAlert, ChevronRight, CircleAlert, RefreshCw } from 'lucide-react';
import { get } from '../api.js';
import { useLoad, ErrorBox, PageHeader, Loading, EmptyState, fmtDate, cap } from '../components.jsx';
import { ColumnChart, Sparkline, BarList, SplitBar, ChartCard, VIZ, fmtNum } from '../charts.jsx';

const dayLabel = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const dayTitle = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const hourLabel = (h) => `${String(h).padStart(2, '0')}:00`;
// The server and the screens are updated together; an older server sends a different shape.
const isCurrentFormat = (d) => !!(d && d.today && d.yesterday && d.trend && Array.isArray(d.days) && Array.isArray(d.hourly) && d.checks_by_mode && Array.isArray(d.wards) && Array.isArray(d.recent));
const todayText = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function Delta({ now, prev }) {
  if (prev === undefined || prev === null) return null;
  const d = now - prev;
  // Volumes are neither good nor bad, so the change is shown in neutral text, never red/green.
  const text = d === 0 ? 'Same as yesterday' : `${d > 0 ? '+' : '−'}${fmtNum(Math.abs(d))} vs yesterday`;
  return <span className="stat-delta">{text}</span>;
}

function StatTile({ icon: Icon, label, value, prev, trend }) {
  return (
    <div className="stat-tile">
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        <span className="tile-icon" aria-hidden="true">
          <Icon size={18} />
        </span>
      </div>
      <div className="stat-value">{fmtNum(value)}</div>
      <div className="stat-foot">
        <Delta now={value} prev={prev} />
        <Sparkline values={trend} />
      </div>
    </div>
  );
}

export default function Dashboard({ user }) {
  const { data, error, loading, reload } = useLoad(() => get('/dashboard'), []);
  const canRegister = ['reception', 'admin'].includes(user.role);

  const actions = (
    <>
      <button type="button" className="secondary" onClick={reload} disabled={loading} aria-label="Refresh dashboard">
        <RefreshCw size={16} aria-hidden="true" className={loading ? 'spin' : ''} /> Refresh
      </button>
      {canRegister && (
        <a className="btn secondary" href="#/register">
          <UserPlus size={16} aria-hidden="true" /> Register patient
        </a>
      )}
      <a className="btn" href="#/scan">
        <ScanLine size={16} aria-hidden="true" /> Scan / Verify
      </a>
    </>
  );

  return (
    <div className={`dashboard${loading && data ? ' refreshing' : ''}`}>
      <PageHeader
        title="Dashboard"
        description={
          <>
            Welcome, {user.full_name} · {todayText()} · Station <strong>{user.station}</strong>
          </>
        }
        actions={actions}
      />
      <ErrorBox error={error} />
      {!data && !error && <Loading label="Loading dashboard..." />}
      {data && !isCurrentFormat(data) && (
        <div className="alert" role="alert">
          <strong className="tag">The SafeScan server needs a restart.</strong> It is still running an older version and sent dashboard data this screen cannot read. Stop
          the server and start it again, then press Refresh.
        </div>
      )}
      {data && isCurrentFormat(data) && <DashboardBody data={data} />}
    </div>
  );
}

function DashboardBody({ data }) {
  const { today, yesterday, trend, days, hourly, checks_by_mode: modes, wards, labs, recent, inpatients } = data;
  const last = days.length - 1;
  const nowHour = new Date().getHours();
  const totalBeds = wards.reduce((s, w) => s + w.n, 0);

  const visitsData = days.map((d, i) => ({ key: d, label: i === last ? 'Today' : dayLabel(d), title: i === last ? `Today, ${dayTitle(d)}` : dayTitle(d), value: trend.visits[i] }));
  const hourlyData = hourly.map((v, h) => ({ key: h, label: hourLabel(h).slice(0, 2), title: `${hourLabel(h)}–${hourLabel((h + 1) % 24)}`, value: v }));
  const arrivalsToday = hourly.reduce((s, v) => s + v, 0);
  const busiest = hourly.reduce((best, v, h) => (v > hourly[best] ? h : best), 0);

  const modeParts = [
    { label: 'Patient answered', value: modes.patient, color: VIZ.categorical[0] },
    { label: 'Guardian answered', value: modes.guardian, color: VIZ.categorical[1] },
    { label: 'Band only', value: modes.band_only, color: VIZ.categorical[2] },
  ];

  const labParts = labs && [
    { label: 'Ordered', value: labs.ordered, color: VIZ.ordinal[0] },
    { label: 'Sample taken', value: labs.sample_taken, color: VIZ.ordinal[1] },
    { label: 'Processing', value: labs.processing, color: VIZ.ordinal[2] },
    { label: 'Resulted today', value: labs.resulted_today, color: VIZ.ordinal[3] },
  ];

  return (
    <>
      <div className="stat-grid">
        <StatTile icon={Users} label="Patients registered today" value={today.registered} prev={yesterday.registered} trend={trend.registered} />
        <StatTile icon={CalendarCheck} label="Visits today" value={today.visits} prev={yesterday.visits} trend={trend.visits} />
        <StatTile icon={ShieldCheck} label="Identity checks today" value={today.checks} prev={yesterday.checks} trend={trend.checks} />
        <StatTile icon={ClipboardList} label="Records added today" value={today.records} prev={yesterday.records} trend={trend.records} />
      </div>

      {today.overrides > 0 && (
        <div className="status-banner warning" role="status">
          <TriangleAlert size={18} aria-hidden="true" />
          <span>
            <strong>
              {fmtNum(today.overrides)} record{today.overrides === 1 ? ' was' : 's were'} added without a scan today
            </strong>{' '}
            (override with a reason). Check these patients were identified correctly.
          </span>
        </div>
      )}

      <div className="dash-grid">
        <ChartCard
          className="span-2"
          title="Visits per day"
          subtitle={`Last ${days.length} days · ${fmtNum(trend.visits.reduce((s, v) => s + v, 0))} visits in total`}
          table={{ columns: ['Day', 'Visits', 'Registered', 'Identity checks'], rows: days.map((d, i) => [dayTitle(d), fmtNum(trend.visits[i]), fmtNum(trend.registered[i]), fmtNum(trend.checks[i])]).reverse() }}
        >
          <ColumnChart data={visitsData} emphasis={last} labelEvery={2} labelFromEnd unit="visits" ariaLabel="Visits per day over the last 14 days" />
        </ChartCard>

        <ChartCard
          title="How identity was confirmed"
          subtitle={`Today · ${fmtNum(today.checks)} read-back check${today.checks === 1 ? '' : 's'}`}
          table={{ columns: ['Method', 'Checks'], rows: modeParts.map((p) => [p.label, fmtNum(p.value)]) }}
        >
          <SplitBar parts={modeParts} emptyText="No identity checks yet today." />
          <p className="chart-note">Band only is for patients who cannot answer; it always needs a reason.</p>
        </ChartCard>

        <ChartCard
          className="span-2"
          title="Arrivals by hour"
          subtitle={arrivalsToday ? `Today · ${fmtNum(arrivalsToday)} arrivals · busiest ${hourLabel(busiest)}–${hourLabel((busiest + 1) % 24)}` : 'Today · no arrivals yet'}
          table={{ columns: ['Hour', 'Arrivals'], rows: hourly.map((v, h) => [`${hourLabel(h)}–${hourLabel((h + 1) % 24)}`, fmtNum(v)]).filter((r, h) => hourly[h] > 0 || h === nowHour) }}
        >
          <ColumnChart data={hourlyData} emphasis={nowHour} labelEvery={3} height={200} unit="arrivals" ariaLabel="Patient arrivals per hour today" />
        </ChartCard>

        <ChartCard
          title="Inpatients by ward"
          subtitle={`${fmtNum(inpatients)} admitted now`}
          aside={<BedDouble size={18} className="muted" aria-hidden="true" />}
          table={{ columns: ['Ward', 'Occupied beds'], rows: wards.map((w) => [w.ward, fmtNum(w.n)]) }}
        >
          {totalBeds === 0 ? <EmptyState icon={BedDouble} title="No inpatients" boxed={false} /> : <BarList rows={wards.map((w) => ({ label: w.ward, value: w.n }))} unit="patients" />}
        </ChartCard>

        {labs && (
          <ChartCard
            title="Lab pipeline"
            subtitle={`${fmtNum(labs.ordered + labs.sample_taken + labs.processing)} open tests · ${fmtNum(labs.resulted_today)} resulted today`}
            aside={<FlaskConical size={18} className="muted" aria-hidden="true" />}
            table={{ columns: ['Stage', 'Tests'], rows: [...labParts.map((p) => [p.label, fmtNum(p.value)]), ['Stale (over 24 h)', fmtNum(labs.stale)], ['Abnormal results today', fmtNum(labs.abnormal_today)]] }}
          >
            <SplitBar parts={labParts} emptyText="No lab tests in progress." />
            <div className="status-chips">
              {labs.stale > 0 ? (
                <span className="status-chip critical">
                  <CircleAlert size={15} aria-hidden="true" /> {fmtNum(labs.stale)} stale (no update for over 24 h)
                </span>
              ) : (
                <span className="status-chip">No stale tests</span>
              )}
              {labs.abnormal_today > 0 && (
                <span className="status-chip critical">
                  <TriangleAlert size={15} aria-hidden="true" /> {fmtNum(labs.abnormal_today)} abnormal result{labs.abnormal_today === 1 ? '' : 's'} today
                </span>
              )}
            </div>
          </ChartCard>
        )}

        <section className={`card chart-card ${labs ? 'span-2' : 'span-3'}`}>
          <div className="chart-head">
            <div>
              <h2 className="card-title">Recently registered</h2>
              <p className="chart-sub">Newest patients first</p>
            </div>
            <a className="link-btn" href="#/search">
              All patients <ChevronRight size={15} aria-hidden="true" />
            </a>
          </div>
          {recent.length === 0 ? (
            <EmptyState icon={Users} title="No patients yet" boxed={false} />
          ) : (
            <ul className="recent-list">
              {recent.map((p) => (
                <li key={p.id}>
                  <a href={`#/patients/${p.id}`}>
                    <span className="recent-avatar" aria-hidden="true">
                      {p.name
                        .split(' ')
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((w) => w[0])
                        .join('')}
                    </span>
                    <span className="recent-main">
                      <strong>{p.name}</strong>
                      <span className="mono">{p.patient_number}</span>
                    </span>
                    <span className="badge">{cap(p.patient_type)}</span>
                    <span className="recent-when">{fmtDate(p.created_at)}</span>
                    <ChevronRight size={16} className="action-chevron" aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
