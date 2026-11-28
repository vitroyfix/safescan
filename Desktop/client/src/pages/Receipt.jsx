import React, { useState } from 'react';
import { get, post } from '../api.js';
import { useLoad, ErrorBox, fmtDate, CopyButton, ReasonModal } from '../components.jsx';

export default function Receipt({ id, query }) {
  const { data: r, error, reload } = useLoad(() => get(`/patients/${id}/receipt`), [id]);
  const [reissue, setReissue] = useState(false);
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);

  const print = async () => {
    try {
      await post(`/patients/${id}/receipt/printed`, { reprint: !query.new });
    } catch {
      /* printing must still work */
    }
    window.print();
  };
  const newVisit = async () => {
    setErr(null);
    try {
      await post(`/patients/${id}/visits`);
      reload();
    } catch (x) {
      setErr(x);
    }
  };
  const issueNfc = async () => {
    setErr(null);
    try {
      await post(`/patients/${id}/issue-nfc`);
      setMsg('NFC tag marked as issued. Write the payload below to the tag with the mobile app.');
      reload();
    } catch (x) {
      setErr(x);
    }
  };

  if (error) return <ErrorBox error={error} />;
  if (!r) return <p>Loading...</p>;

  return (
    <div>
      <div className="no-print">
        <h1>{query.new ? 'Saved. Print the receipt' : 'Receipt'}</h1>
        {msg && <div className="notice">{msg}</div>}
        <ErrorBox error={err} />
        {r.temporary_record && (
          <div className="notice">
            <strong>Temporary record:</strong> no consent to store. Personal details will be anonymised after 30 days.
          </div>
        )}
      </div>

      {r.needs_new_visit ? (
        <div className="card">
          <p>
            <strong>{r.name}</strong> ({r.patient_number}) has no live code. Outpatient codes expire at the end of each day.
          </p>
          <button className="big" onClick={newVisit}>
            Start a new visit (new code)
          </button>
        </div>
      ) : (
        <>
          <div className="receipt print-area">
            <h2>{r.hospital}</h2>
            <div className="pname">{r.name}</div>
            <div className="pnum">{r.patient_number}</div>
            <div>{fmtDate(r.printed_at)}</div>
            {r.admission && (
              <div>
                {r.admission.ward} {r.admission.bed}
              </div>
            )}
            <img className="qr" src={r.qr_data_url} alt="QR code containing only the scan token" />
            <div>If the code will not scan, type:</div>
            <div className="code">{r.short_code}</div>
            <div className="lines">
              {r.lines.map((l) => (
                <div key={l}>{l}</div>
              ))}
            </div>
            <div className="small">{r.token_kind === 'visit' ? `Valid until ${fmtDate(r.expires_at)}` : 'Valid for this admission'}</div>
            <div className="demo">DEMO - synthetic data only</div>
          </div>

          <div className="btn-row no-print" style={{ justifyContent: 'center' }}>
            <button className="big" onClick={print}>
              Print receipt
            </button>
            <button className="secondary big" onClick={() => setReissue(true)}>
              Reissue token (lost receipt/tag)
            </button>
            <a className="btn secondary big" href={`#/patients/${id}`}>
              Open patient profile
            </a>
          </div>
          <p className="small muted no-print" style={{ textAlign: 'center' }}>
            Use your normal printer, or choose "Save as PDF" / "Microsoft Print to PDF" in the print dialog.
          </p>

          {r.nfc && (
            <div className="card no-print">
              <h2 style={{ marginTop: 0 }}>NFC tag (inpatient)</h2>
              <p>
                Status: <strong>{r.admission && r.admission.nfc_issued ? 'Tag issued' : 'Not yet issued'}</strong>. The tag holds only this random token, never names or
                medical data.
              </p>
              <label>NFC payload ({r.nfc.record_type})</label>
              <div className="copybox">
                <code>{r.nfc.payload}</code>
                <CopyButton text={r.nfc.payload} label="Copy payload" />
              </div>
              <p className="small muted">{r.nfc.instructions}</p>
              {!(r.admission && r.admission.nfc_issued) && <button onClick={issueNfc}>Mark NFC tag as issued</button>}
            </div>
          )}

          <div className="card no-print soft">
            <label>Scan token (for the scan simulator)</label>
            <div className="copybox">
              <code>{r.token}</code>
              <CopyButton text={r.token} label="Copy token" />
            </div>
          </div>
        </>
      )}

      {reissue && (
        <ReasonModal
          title="Reissue token"
          label="Why? (the old code stops working immediately)"
          placeholder='e.g. "Receipt lost", "NFC tag damaged"'
          confirmText="Void old code and issue new"
          onClose={() => setReissue(false)}
          onSubmit={async (reason) => {
            await post(`/patients/${id}/reissue-token`, { reason });
            setReissue(false);
            setMsg('Old code voided. A new code has been issued. Print the new receipt (and rewrite the NFC tag for inpatients).');
            reload();
          }}
        />
      )}
    </div>
  );
}
