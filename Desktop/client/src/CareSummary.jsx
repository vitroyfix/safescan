import React, { useEffect, useState, useCallback } from 'react';
import { Sparkles, RefreshCw, Stethoscope, Pill, Check, Circle, Minus } from 'lucide-react';
import { get } from './api.js';
import { ago, fmtDate, cap } from './components.jsx';

const ACTION_LABEL = { prescribed: 'Prescribed', dispensed: 'Dispensed', administered: 'Given' };

// Where the patient is in their care today: Registered -> Triage -> Doctor -> Lab -> Pharmacy -> Done.
export function StageStepper({ stage }) {
  if (!stage) return null;
  return (
    <div className="stage">
      <ol className="stage-steps" aria-label="Stage of care">
        {stage.steps.map((s) => (
          <li key={s.key} className={`stage-step ${s.state}`} aria-current={s.state === 'current' ? 'step' : undefined}>
            <span className="stage-dot" aria-hidden="true">
              {s.state === 'done' ? <Check size={14} /> : s.state === 'skipped' ? <Minus size={14} /> : <Circle size={10} />}
            </span>
            <span className="stage-label">
              {s.label}
              {s.state === 'skipped' && <span className="sr-only"> (not needed)</span>}
              {s.state === 'current' && <span className="sr-only"> (current)</span>}
            </span>
          </li>
        ))}
      </ol>
      <div className="stage-now">
        <strong>{stage.label}</strong>
        {stage.detail && <span className="muted"> · {stage.detail}</span>}
      </div>
    </div>
  );
}

// Handover summary: written by AI when the server has an API key, otherwise by rules.
export function HandoverSummary({ patientId, fallbackText, refreshKey }) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const load = useCallback(
    (refresh = false) => {
      setState((s) => ({ ...s, loading: true }));
      get(`/patients/${patientId}/ai-summary${refresh ? '?refresh=1' : ''}`)
        .then((data) => setState({ loading: false, data, error: null }))
        .catch((error) => setState({ loading: false, data: null, error }));
    },
    [patientId]
  );
  useEffect(() => {
    load(false);
  }, [load, refreshKey]);

  const d = state.data;
  const text = d ? d.text : fallbackText;
  return (
    <div className="handover" aria-live="polite">
      <div className="handover-head">
        <span className="handover-title">
          <Sparkles size={16} aria-hidden="true" /> {d && d.source === 'ai' ? 'AI handover summary' : 'Handover summary'}
        </span>
        <button type="button" className="link small" onClick={() => load(true)} disabled={state.loading} aria-label="Regenerate summary">
          <RefreshCw size={14} aria-hidden="true" className={state.loading ? 'spin' : ''} /> {state.loading ? 'Updating…' : 'Regenerate'}
        </button>
      </div>
      <p className="handover-text">{text || (state.loading ? 'Preparing summary…' : '–')}</p>
      <p className="handover-foot small muted">
        {d && d.source === 'ai' ? `Written by AI (${d.model}) from the record${d.cached ? ', cached' : ''}. ` : 'Automatic summary from the record. '}
        Check the full record before acting.
        {d && d.notice ? <span className="handover-notice"> {d.notice}</span> : null}
        {state.error ? <span className="handover-notice"> Could not refresh: {state.error.message}</span> : null}
      </p>
    </div>
  );
}

export default function CareSummary({ cs, patientId, refreshKey }) {
  if (!cs) return null;
  const meds = cs.medications || [];
  return (
    <section className="card care-summary" aria-labelledby="care-summary-title">
      <div className="card-head">
        <h2 className="card-title" id="care-summary-title">
          Care summary
        </h2>
        <span className="muted small">
          {cs.admission
            ? `Inpatient since ${fmtDate(cs.admission.admitted_at)}`
            : `${cs.visits_count} visit${cs.visits_count === 1 ? '' : 's'}${cs.first_visit ? ` since ${fmtDate(cs.first_visit, false)}` : ''}`}
        </span>
      </div>
      <StageStepper stage={cs.stage} />
      <HandoverSummary patientId={patientId} fallbackText={cs.summary_text} refreshKey={refreshKey} />

      <div className="care-grid">
        <div>
          <h3 className="care-sub">
            <Stethoscope size={16} aria-hidden="true" /> Seen by
          </h3>
          {cs.clinicians.length === 0 ? (
            <p className="muted small">Nobody yet.</p>
          ) : (
            <ul className="seen-list">
              {cs.clinicians.slice(0, 8).map((c) => (
                <li key={`${c.name}-${c.role}`}>
                  <span className={`badge role-${c.role}`}>{c.role_label}</span> <strong>{c.name}</strong>
                  <div className="small muted">
                    {c.stations.join(', ')} · last {ago(c.last_at)}
                    {c.last_action ? ` (${c.last_action})` : ''}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        {cs.clinical_visible && (
          <div>
            <h3 className="care-sub">
              <Pill size={16} aria-hidden="true" /> Diagnosis
            </h3>
            {cs.diagnoses && cs.diagnoses.length ? (
              <ul className="seen-list">
                {cs.diagnoses.slice(0, 3).map((d, i) => (
                  <li key={i}>
                    {d.text}
                    <div className="small muted">
                      {d.by}, {ago(d.at)}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">No diagnosis recorded yet.</p>
            )}
            {cs.current_medication && (
              <p className="small">
                <strong>Current medication (ward):</strong> {cs.current_medication}
              </p>
            )}
          </div>
        )}
      </div>

      {cs.clinical_visible && (
        <>
          <h3 className="care-sub">Medication received</h3>
          {meds.length === 0 ? (
            <p className="muted small">No medication recorded.</p>
          ) : (
            <table className="compact">
              <thead>
                <tr>
                  <th>Drug</th>
                  <th>Dose</th>
                  <th>Step</th>
                  <th>By</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {meds.slice(0, 12).map((m) => (
                  <tr key={m.id}>
                    <td>
                      <strong>{m.drug}</strong>
                    </td>
                    <td>{[m.dose, m.route, m.frequency].filter(Boolean).join(' · ') || '–'}</td>
                    <td>
                      <span className={`badge med-${m.action}`}>{ACTION_LABEL[m.action] || cap(m.action)}</span>
                    </td>
                    <td>
                      {m.by} <span className="muted small">({m.role})</span>
                    </td>
                    <td className="nowrap">{ago(m.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}
