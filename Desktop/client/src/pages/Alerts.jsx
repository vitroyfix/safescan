import React, { useState } from 'react';
import { CircleCheck } from 'lucide-react';
import { get, post } from '../api.js';
import { useLoad, ErrorBox, PersonCard, WhyFlagged, alertLabel, Field, PageHeader, Loading, EmptyState } from '../components.jsx';

const TABS = [
  ['possible_duplicates', 'Possible duplicates'],
  ['name_alerts', 'Name alerts'],
  ['family_alerts', 'Twins / siblings / shared guardian'],
];

export default function Alerts() {
  const { data, error, reload } = useLoad(() => get('/name-alerts'), []);
  const [tab, setTab] = useState('possible_duplicates');
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);
  const [notes, setNotes] = useState({});

  const decide = async (item, decision) => {
    setErr(null);
    try {
      const r = await post('/name-alerts/decide', { patient_a: item.a.id, patient_b: item.b.id, decision, alert_type: item.type, note: notes[item.key] || undefined });
      setMsg(
        decision === 'same'
          ? `Link proposed between ${item.a.patient_number} and ${item.b.patient_number}. A different staff member must confirm it in Reconciliation. Nothing was merged.`
          : decision === 'different'
            ? 'Marked as different people. The pair leaves this queue (name alerts still show on scans).'
            : 'Marked "Not sure". The pair stays in the queue.'
      );
      if (r.link) setTab(tab);
      reload();
    } catch (x) {
      setErr(x);
    }
  };

  return (
    <div>
      <PageHeader
        title="Name alerts and possible duplicates"
        description={
          <>
            Pairs are shown side by side. <strong>Same</strong> proposes a link (never a merge), <strong>Different</strong> clears the pair, <strong>Not sure</strong> keeps it
            open. Name alerts only compare patients active today or on a ward, to avoid alert fatigue.
          </>
        }
      />
      {msg && <div className="notice">{msg}</div>}
      <ErrorBox error={error || err} />
      {!data && !error && <Loading />}
      <div className="segmented" role="group" aria-label="Alert type">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>
            {label} ({data ? data[k].length : '-'})
          </button>
        ))}
      </div>
      {data && data[tab].length === 0 && (
        <EmptyState icon={CircleCheck} title="Nothing to review">
          There are no open pairs in this list.
        </EmptyState>
      )}
      {data &&
        data[tab].map((item) => (
          <div key={item.key} className="card review-card">
            <div className="review-head">
              <span className={`badge ${item.type === 'family' ? '' : 'red'}`}>{alertLabel(item.type, item.family_kind)}</span>
              {item.decision && <span className="badge">Previously: not sure ({item.decision.by})</span>}
            </div>
            <div className="pair">
              <PersonCard p={item.a} highlight={[...item.conflicting_identifiers, ...item.matching_identifiers]}>
                <a href={`#/patients/${item.a.id}`}>Open record</a>
              </PersonCard>
              <PersonCard p={item.b} highlight={[...item.conflicting_identifiers, ...item.matching_identifiers]}>
                <a href={`#/patients/${item.b.id}`}>Open record</a>
              </PersonCard>
            </div>
            <WhyFlagged item={item} />
            <Field label="Note (optional)">
              <input value={notes[item.key] || ''} onChange={(e) => setNotes({ ...notes, [item.key]: e.target.value })} placeholder="e.g. Checked ID cards" />
            </Field>
            <div className="btn-row review-actions">
              {item.type === 'family' ? (
                <>
                  <button className="secondary" onClick={() => decide(item, 'different')}>
                    Acknowledged: different people
                  </button>
                </>
              ) : (
                <>
                  <button className="secondary" onClick={() => decide(item, 'same')}>
                    Same person
                  </button>
                  <button className="secondary" onClick={() => decide(item, 'different')}>
                    Different people
                  </button>
                  <button className="secondary" onClick={() => decide(item, 'not_sure')}>
                    Not sure
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
    </div>
  );
}
