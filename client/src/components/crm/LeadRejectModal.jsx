import { useState } from 'react';
import { Modal, Field } from '../ui.jsx';

// the codes are checked by the server (services/telecalling/intake.js)
const REASONS = {
  'not-serviceable': 'I cannot serve this requirement',
  'outside-area': 'Outside my area',
  unreachable: 'Could not reach the customer',
  'budget-mismatch': 'Budget does not match',
  'not-genuine': 'Does not look like a genuine enquiry',
  other: 'Other',
};

export default function LeadRejectModal({ lead, onClose, onSubmit }) {
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await onSubmit({ reason_code: code, note: note.trim() || undefined });
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not reject this lead');
      setBusy(false);
    }
  }

  return (
    <Modal title={`Reject lead: ${lead.name}`} onClose={onClose}
           footer={
             <>
               <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
               <button className="btn btn-primary" form="reject-form" disabled={busy || !code}>
                 {busy ? <span className="spinner" /> : 'Reject lead'}
               </button>
             </>
           }>
      <form id="reject-form" className="stack" style={{ gap: 12 }} onSubmit={submit}>
        {error && <p className="err">{error}</p>}
        <p className="small muted">The lead leaves your list and RNI follows it up with the customer.</p>
        <Field label="Reason" required>
          <select className="input" value={code} onChange={(e) => setCode(e.target.value)} required>
            <option value="">Choose…</option>
            {Object.entries(REASONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </Field>
        <Field label="Details" required={code === 'other'}>
          <textarea className="textarea" rows={3} maxLength={500} value={note} required={code === 'other'}
                    onChange={(e) => setNote(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}
