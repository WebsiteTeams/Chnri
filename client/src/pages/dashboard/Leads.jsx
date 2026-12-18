import { useEffect, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Empty, LoadError, PageLoader } from '../../components/ui.jsx';
import { Inbox } from '../../components/Icons.jsx';
import LeadBoard from '../../components/crm/LeadBoard.jsx';
import LeadFollowupModal from '../../components/crm/LeadFollowupModal.jsx';
import LeadBookModal from '../../components/crm/LeadBookModal.jsx';
import LeadDetailDrawer from '../../components/crm/LeadDetailDrawer.jsx';
import LeadRejectModal from '../../components/crm/LeadRejectModal.jsx';
import { useAuth } from '../../context/AuthContext.jsx';

function toBoardRow(l) {
  return {
    id: l.id,
    name: l.name,
    phone: l.phone,
    email: l.email,
    message: l.message,
    temperature: l.temperature,
    status: l.status,
    about: l.property_title || l.project_name || l.service_title || null,
    lastNote: l.notes?.[0]?.text || null,
    notes: l.notes || [],
    bookingAmount: l.booking_amount,
    bookingUnit: l.booking_unit,
    bookingDate: l.booking_date,
    createdAt: l.created_at,
  };
}

export default function Leads() {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [followupFor, setFollowupFor] = useState(null);
  const [bookFor, setBookFor] = useState(null);
  const [detailFor, setDetailFor] = useState(null);
  const [rejectFor, setRejectFor] = useState(null);
  const { user } = useAuth();
  const canReject = ['agent', 'owner', 'builder', 'service'].includes(user.role);

  const [loadError, setLoadError] = useState('');

  // A failed request is an error to show — not "No leads yet".
  const load = () => {
    api.get('/leads/mine')
      .then((r) => { setRows(r.data.data.map(toBoardRow)); setLoadError(''); })
      .catch((e) => setLoadError(errMsg(e)));
  };
  const retry = () => { setLoadError(''); setRows(null); load(); };

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function logFollowup(lead, payload) {
    await api.post(`/leads/${lead.id}/notes`, payload);
    toast.success('Follow-up logged');
    load();
  }

  async function moveStage(lead, status) {
    try {
      await api.patch(`/leads/${lead.id}/stage`, { status });
      toast.success('Lead moved');
      load();
    } catch (e) { toast.error(errMsg(e)); }
  }

  async function book(lead, payload) {
    await api.post(`/leads/${lead.id}/book`, payload);
    toast.success('Marked as booked');
    load();
  }

  async function reject(lead, payload) {
    const { data } = await api.post(`/leads/${lead.id}/reject`, payload);
    toast.success(data.message);
    setRejectFor(null);
    load();
  }

  if (loadError && rows === null) return <LoadError title="We could not load your leads" message={loadError} onRetry={retry} />;
  if (rows === null) return <PageLoader label="Loading leads…" />;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div>
        <h2>Leads</h2>
        <p className="muted small mt-1">Enquiries on your listings — log follow-ups, track temperature, and move them through to booking.</p>
      </div>

      {loadError && <LoadError title="We could not refresh your leads" message={loadError} onRetry={retry} />}

      {rows.length === 0 ? (
        <Empty icon={Inbox} title="No leads yet">Enquiries on your listings will appear here.</Empty>
      ) : (
        <LeadBoard
          rows={rows}
          onLogFollowup={setFollowupFor}
          onMoveStage={moveStage}
          onBook={setBookFor}
          onOpenDetail={setDetailFor}
          onReject={canReject ? setRejectFor : undefined}
        />
      )}

      {followupFor && (
        <LeadFollowupModal lead={followupFor} onClose={() => setFollowupFor(null)}
                            onSubmit={(payload) => logFollowup(followupFor, payload)} />
      )}
      {bookFor && (
        <LeadBookModal lead={bookFor} onClose={() => setBookFor(null)}
                        onSubmit={(payload) => book(bookFor, payload)} />
      )}
      {rejectFor && <LeadRejectModal lead={rejectFor} onClose={() => setRejectFor(null)} onSubmit={(payload) => reject(rejectFor, payload)} />}
      {detailFor && <LeadDetailDrawer lead={detailFor} onClose={() => setDetailFor(null)} />}
    </div>
  );
}
