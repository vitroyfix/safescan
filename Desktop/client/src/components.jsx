import React, { useEffect, useState, useCallback, useId } from 'react';
import { X, Inbox } from 'lucide-react';

export function fmtDate(iso, withTime = true) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  const date = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  if (!withTime) return date;
  return `${date} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}
export function fmtDob(p) {
  if (!p.date_of_birth) return p.estimated_age_range ? `Unknown (est. ${p.estimated_age_range})` : 'Unknown';
  return `${fmtDate(p.date_of_birth, false)}${p.dob_is_estimated ? ' (estimated)' : ''}`;
}
export function fmtAge(p) {
  if (p.age === null || p.age === undefined) return p.estimated_age_range ? `~${p.estimated_age_range}` : '-';
  return `${p.age} y${p.dob_is_estimated ? ' (est.)' : ''}`;
}
export function ago(iso) {
  if (!iso) return '';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
export const cap = (s) => (s ? String(s).charAt(0).toUpperCase() + String(s).slice(1).replace(/_/g, ' ') : '');

export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true }));
    return fn()
      .then((data) => setState({ loading: false, data, error: null }))
      .catch((error) => setState({ loading: false, data: null, error }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    reload();
  }, [reload]);
  return { ...state, reload };
}

// Standard page title block: title, optional description, optional actions on the right.
export function PageHeader({ title, description, actions, children }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {description && <p className="page-desc">{description}</p>}
        {children}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function Loading({ label = 'Loading...' }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      {label}
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, children, action, boxed = true }) {
  return (
    <div className={`empty-state${boxed ? ' boxed' : ''}`}>
      <span className="empty-icon" aria-hidden="true">
        <Icon size={24} />
      </span>
      {title && <h2>{title}</h2>}
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function ErrorBox({ error }) {
  if (!error) return null;
  return (
    <div className="alert" role="alert">
      <strong className="tag">Problem: </strong>
      {error.message || String(error)}
    </div>
  );
}

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          {onClose && (
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={20} aria-hidden="true" />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, error, hint, children, htmlFor }) {
  const autoId = useId();
  // Associate the label with a single input child (accessibility). Wrapped inputs pass htmlFor.
  const single = React.isValidElement(children) && ['input', 'select', 'textarea'].includes(children.type);
  const id = single ? children.props.id || autoId : htmlFor;
  return (
    <div className={`field${error ? ' has-err' : ''}`}>
      {label && <label htmlFor={id}>{label}</label>}
      {single ? React.cloneElement(children, { id, 'aria-invalid': error ? true : undefined }) : children}
      {hint && <div className="hint">{hint}</div>}
      {error && <div className="err">{error}</div>}
    </div>
  );
}

// Allergies: always shown, prominent. Red when known or NOT recorded.
export function AllergyBanner({ p, compact }) {
  if (!p) return null;
  if (p.allergy_status === 'known') {
    return (
      <div className="alert allergy" role="alert">
        <strong className="tag">⚠ ALLERGIES:</strong> {p.allergies}
      </div>
    );
  }
  if (p.allergy_status === 'not_recorded') {
    return (
      <div className="alert allergy" role="alert">
        <strong className="tag">⚠ ALLERGIES NOT RECORDED.</strong>
        {!compact && <span style={{ fontWeight: 400 }}> Ask the patient or guardian before giving any medication, then record the answer.</span>}
      </div>
    );
  }
  return (
    <div className="plain-box allergy">
      Allergies: <span>none known</span>
    </div>
  );
}

// Side-by-side identifying summary used by alert screens.
export function PersonCard({ p, title, children, highlight = [] }) {
  if (!p) return null;
  const hl = (k) => (highlight.includes(k) ? { background: '#fff3c4' } : undefined);
  return (
    <div className="card">
      {title && <div className="muted small">{title}</div>}
      <div style={{ fontSize: '1.15rem', fontWeight: 700 }}>
        {p.name} {p.is_temporary_identity && <span className="badge">temporary identity</span>}
      </div>
      <dl className="kv" style={{ marginTop: '0.4rem' }}>
        <dt>Patient no.</dt>
        <dd className="mono">{p.patient_number}</dd>
        <dt>Date of birth</dt>
        <dd style={hl('dob')}>{fmtDob(p)}</dd>
        <dt>Age</dt>
        <dd>{fmtAge(p)}</dd>
        <dt>Sex</dt>
        <dd>{cap(p.sex)}</dd>
        <dt>Phone</dt>
        <dd style={hl('phone')}>{p.phone_last4 ? `••• ${p.phone_last4}` : '-'}</dd>
        {p.national_id_last4 && (
          <>
            <dt>National ID</dt>
            <dd style={hl('national_id')}>••• {p.national_id_last4}</dd>
          </>
        )}
        {p.guardian_name && (
          <>
            <dt>Guardian</dt>
            <dd>{p.guardian_name}</dd>
          </>
        )}
        <dt>Last visit</dt>
        <dd>{p.last_visit ? fmtDate(p.last_visit) : '-'}</dd>
        {p.ward && (
          <>
            <dt>Ward / bed</dt>
            <dd>
              {p.ward} {p.bed}
            </dd>
          </>
        )}
      </dl>
      {children}
    </div>
  );
}

export function WhyFlagged({ item }) {
  return (
    <div className="small" style={{ marginTop: '0.5rem' }}>
      <div>
        <strong>Why flagged:</strong> {item.why_flagged}
      </div>
      <div>
        <strong>What would settle it:</strong> {item.what_would_settle_it}
      </div>
    </div>
  );
}

export function alertLabel(type, familyKind) {
  if (type === 'possible_duplicate') return 'POSSIBLE DUPLICATE';
  if (type === 'name_alert') return 'NAME ALERT';
  return familyKind === 'twins' ? 'TWINS' : familyKind === 'siblings' ? 'SIBLINGS' : 'SHARED GUARDIAN';
}

export function CopyButton({ text, label = 'Copy' }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  };
  return (
    <button type="button" className="secondary" onClick={copy}>
      {done ? 'Copied' : label}
    </button>
  );
}

// Ask for a reason in a modal; resolves with text.
export function ReasonModal({ title, label, placeholder, confirmText = 'Confirm', danger, onSubmit, onClose }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await onSubmit(text.trim());
    } catch (x) {
      setErr(x);
      setBusy(false);
    }
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit}>
        <Field label={label}>
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} autoFocus />
        </Field>
        <ErrorBox error={err} />
        <div className="btn-row">
          <button type="submit" className={danger ? 'danger solid' : ''} disabled={busy || text.trim().length < 3}>
            {confirmText}
          </button>
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
