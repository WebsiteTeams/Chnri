import { useEffect, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { LoadError, PageLoader } from '../../components/ui.jsx';
import FairaForm from '../../components/faira/FairaForm.jsx';
import FairaBadge, { FairaStatusBadge } from '../../components/faira/FairaBadge.jsx';
import { Award, Eye } from '../../components/Icons.jsx';
import { shortDate } from '../../utils/format.js';
import { FILE_LABEL, designationOf, boardOf, placeOf, openPrivateFile } from '../../utils/faira.js';

const BANNER = {
  pending: ['Waiting for the RNI team to verify your membership documents.', 'You can still edit your details; they stay in the queue.'],
  verified: ['Your FAIRA membership is verified.', 'Changing any detail or document will remove the badge until it is verified again.'],
  rejected: ['Your FAIRA membership could not be verified.', 'Correct the details below and submit again.'],
  correction_required: ['The RNI team needs a correction.', 'Update the details below and resubmit.'],
  expired: ['Your FAIRA verification has expired.', 'Submit your current membership details to be verified again.'],
};

export default function FairaMembership() {
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [edit, setEdit] = useState(false);

  const load = () => api.get('/faira/me').then((r) => { setData(r.data.data); setFailed(false); }).catch(() => setFailed(true));
  useEffect(() => { load(); }, []);

  if (failed) return <LoadError message="Could not load your FAIRA membership." onRetry={load} />;
  if (!data) return <PageLoader label="Loading FAIRA membership…" />;

  const status = data.status;
  const member = data.is_member === true && status !== 'not_member';
  const showForm = !member || edit || ['rejected', 'correction_required', 'expired'].includes(status);
  const banner = BANNER[status];

  async function consent(v) {
    try {
      const r = await api.patch('/faira/me/consent', { show_publicly: v });
      setData(r.data.data);
      toast.success(v ? 'Designation and board will show on your public profile' : 'Designation and board are now hidden');
    } catch (e) { toast.error(errMsg(e)); }
  }

  return (
    <div className="stack" style={{ gap: 20, maxWidth: 880 }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 className="row" style={{ gap: 8 }}><Award style={{ width: 24, height: 24, color: 'var(--gold-600)' }} /> FAIRA membership</h2>
          <p className="muted small mt-1">Federation of All India Real Estate Association. Verified manually by the RNI team; separate from your account verification.</p>
        </div>
        {member && <FairaStatusBadge status={status} />}
      </div>

      {banner && (
        <div className={`faira-state ${status}`} role="status">
          <b>{banner[0]}</b>
          <span className="small">{banner[1]}</span>
          {status === 'rejected' && data.rejection_reason && <span className="small"><b>Reason:</b> {data.rejection_reason}</span>}
          {status === 'correction_required' && data.correction_instructions && <span className="small"><b>What to fix:</b> {data.correction_instructions}</span>}
        </div>
      )}

      {status === 'verified' && (
        <div><FairaBadge member={{ verified: true, designation: data.show_publicly ? designationOf(data) : null, board_affiliation: data.show_publicly ? boardOf(data) : null }} /></div>
      )}

      {member && (
        <section className="card card-p">
          <div className="row-between mb-2" style={{ flexWrap: 'wrap', gap: 8 }}>
            <h3>Submitted details</h3>
            {!showForm && <button className="btn btn-outline btn-xs" onClick={() => setEdit(true)}>Update details</button>}
          </div>
          <div className="spec-grid">
            <div className="spec-row"><span>Membership ID</span><b>{data.membership_id}</b></div>
            <div className="spec-row"><span>Designation</span><b>{designationOf(data)}</b></div>
            <div className="spec-row"><span>Board affiliation</span><b>{boardOf(data)}</b></div>
            <div className="spec-row"><span>State / district</span><b>{placeOf(data)}</b></div>
            <div className="spec-row"><span>Submitted</span><b>{data.submitted_at ? shortDate(data.submitted_at) : '—'}</b></div>
            {data.verified_at && <div className="spec-row"><span>Verified</span><b>{shortDate(data.verified_at)}</b></div>}
            {['certificate', 'id_card', 'photo'].map((k) => (
              <div className="spec-row" key={k}>
                <span>{FILE_LABEL[k]}</span>
                <b>
                  {data[k] ? (
                    <button type="button" className="btn btn-outline btn-xs" onClick={() => openPrivateFile(`/faira/me/files/${k}`).catch((e) => toast.error(errMsg(e)))}>
                      <Eye /> View
                    </button>
                  ) : '—'}
                </b>
              </div>
            ))}
          </div>
          <label className="faira-consent mt-2">
            <input type="checkbox" checked={data.show_publicly} onChange={(e) => consent(e.target.checked)} />
            <span>Show my designation and board on my public profile when verified. Documents and your membership ID are always private.</span>
          </label>
        </section>
      )}

      {showForm && (
        <section className="card card-p">
          <h3 className="mb-2">{member ? 'Update your details' : 'Add your FAIRA membership'}</h3>
          <FairaForm data={data} onSaved={(d) => { setData(d); setEdit(false); }} />
          {member && edit && <button className="btn btn-outline btn-xs mt-2" onClick={() => setEdit(false)}>Cancel</button>}
        </section>
      )}
    </div>
  );
}
