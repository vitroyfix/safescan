import React, { useState } from 'react';
import { GitMerge } from 'lucide-react';
import { get, post } from '../api.js';
import { useLoad, ErrorBox, PersonCard, fmtDate, cap, ReasonModal, PageHeader, Loading, EmptyState } from '../components.jsx';

export default function Reconcile({ user }) {
  const [status, setStatus] = useState('proposed');
  const { data, error, reload } = useLoad(() => get(`/links?status=${status}`), [status]);
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);
  const [reverse, setReverse] = useState(null);

  const confirm = async (l) => {
    setErr(null);
    try {
      const r = await post('/links/confirm', { link_id: l.id });
      setMsg(`Link confirmed. Nothing was deleted or merged.${r.records_pending_review ? ` ${r.records_pending_review} entr${r.records_pending_review === 1 ? 'y' : 'ies'} made while unidentified now need review on the patient's profile.` : ''}`);
      reload();
    } catch (x) {
      setErr(x);
    }
  };

  return (
    <div>
      <PageHeader
        title="Reconciliation queue"
        description={
          <>
            Proposed links between records (for example an unidentified patient and their real record). A <strong>different</strong> staff member from the proposer must
            confirm. Temporary records are never deleted or overwritten, and every link can be reversed with a reason.
          </>
        }
      />
      <div className="segmented" role="group" aria-label="Link status">
        {['proposed', 'confirmed', 'reversed'].map((s) => (
          <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>
            {cap(s)}
          </button>
        ))}
      </div>
      {msg && <div className="notice">{msg}</div>}
      <ErrorBox error={error || err} />
      {!data && !error && <Loading />}
      {data && data.links.length === 0 && (
        <EmptyState icon={GitMerge} title={`No ${status} links`}>
          {status === 'proposed' ? 'Nothing is waiting for a second person to confirm.' : 'Links will appear here once they are ' + status + '.'}
        </EmptyState>
      )}
      {data &&
        data.links.map((l) => (
          <div className="card review-card" key={l.id}>
            <div className="review-head">
              <span className="badge accent">{cap(l.link_type)}</span>
              <span className="badge">{l.status}</span>
              <span className="small muted">
                Proposed by <strong>{l.proposed_by_name}</strong> {fmtDate(l.created_at)}
                {l.confirmed_by_name ? ` · confirmed by ${l.confirmed_by_name} ${fmtDate(l.confirmed_at)}` : ''}
                {l.reversed_by_name ? ` · reversed by ${l.reversed_by_name}: ${l.reverse_reason}` : ''}
              </span>
            </div>
            <div className="pair">
              <PersonCard p={l.a} title={l.a.is_temporary_identity ? 'Temporary record' : 'Record A'}>
                {l.a.is_temporary_identity && (
                  <div className="small" style={{ marginTop: 6 }}>
                    <div>Found: {l.a.found_location || '-'}</div>
                    <div>Brought by: {l.a.brought_by || '-'}</div>
                    <div>Arrived: {fmtDate(l.a.arrival_time)}</div>
                    <div>Description: {l.a.identity_notes || '-'}</div>
                  </div>
                )}
                <a href={`#/patients/${l.a.id}`}>Open record</a>
              </PersonCard>
              <PersonCard p={l.b} title="Proposed identity">
                <div className="small" style={{ marginTop: 6 }}>
                  Allergies: {l.b.allergy_status === 'known' ? l.b.allergies : cap(l.b.allergy_status)}
                </div>
                <a href={`#/patients/${l.b.id}`}>Open record</a>
              </PersonCard>
            </div>
            <p>
              <strong>Reason:</strong> {l.reason}
            </p>
            {l.sources.filter((s) => s.field === 'proposed_identity').length > 0 && (
              <div className="small">
                <strong>Source of identification:</strong>{' '}
                {l.sources
                  .filter((s) => s.field === 'proposed_identity')
                  .map((s) => `${s.source} (recorded by ${s.recorded_by || '-'}, ${fmtDate(s.created_at)})`)
                  .join('; ')}
              </div>
            )}
            {l.records_pending_review > 0 && <p className="small">{l.records_pending_review} entr{l.records_pending_review === 1 ? 'y' : 'ies'} made while unidentified will need review after confirmation.</p>}
            <div className="btn-row review-actions">
              {l.status === 'proposed' &&
                (l.can_confirm ? (
                  <button onClick={() => confirm(l)}>Confirm link (I am the second person)</button>
                ) : (
                  <span className="plain-box small" style={{ margin: 0 }}>
                    You proposed this ({user.full_name}). A different staff member must confirm it.
                  </span>
                ))}
              {l.status !== 'reversed' && (
                <button className="danger" onClick={() => setReverse(l)}>
                  {l.status === 'proposed' ? 'Reject' : 'Reverse link'}
                </button>
              )}
            </div>
          </div>
        ))}
      {reverse && (
        <ReasonModal
          title={reverse.status === 'proposed' ? 'Reject proposed link' : 'Reverse link'}
          label="Reason (logged)"
          danger
          confirmText={reverse.status === 'proposed' ? 'Reject' : 'Reverse'}
          onClose={() => setReverse(null)}
          onSubmit={async (reason) => {
            await post('/links/reverse', { link_id: reverse.id, reason });
            setReverse(null);
            setMsg('Link reversed. Both records are unchanged.');
            reload();
          }}
        />
      )}
    </div>
  );
}
