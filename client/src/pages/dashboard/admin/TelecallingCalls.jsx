// What the phone system knows, for the admin: the calls of a lead, calls that
// match no lead, and events that could not be processed.
import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Modal } from '../../../components/ui.jsx';
import { dateTime, callOutcome } from '../telecalling/common.jsx';

/** Fetches a short-lived link only when asked; each request is audited. */
function Recording({ callId }) {
  const toast = useToast();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);

  async function get() {
    setBusy(true);
    try {
      const { data } = await api.post(`/telecalling/calls/${callId}/recording`);
      setUrl(data.data.url);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  return url
    ? <audio controls controlsList="nodownload" src={url} style={{ width: '100%' }} />
    : <button type="button" className="btn btn-xs btn-outline" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={get}>Play recording</button>;
}

export function CallList({ calls, empty }) {
  if (!calls.length && empty) return <p className="small muted">{empty}</p>;
  return (
    <ul className="stack" style={{ gap: 10 }}>
      {calls.map((c) => (
        <li key={c.id} className="stack" style={{ gap: 4 }}>
          <div className="small">{callOutcome(c)}{c.note ? ` · ${c.note}` : ''}</div>
          <div className="tiny muted">
            {[c.direction === 'inbound' ? 'Incoming' : c.direction === 'outbound' ? 'Outgoing' : null, !c.lead && c.customer_phone,
              c.telecaller, dateTime(c.called_at)].filter(Boolean).join(' · ')}
          </div>
          {c.has_recording && <Recording callId={c.id} />}
        </li>
      ))}
    </ul>
  );
}

/** Calls with no lead, and events that were given up on. */
export function PhoneSystemModal({ onClose }) {
  const toast = useToast();
  const [data, setData] = useState(null); // { calls, total, failed }

  const load = useCallback(() => Promise.all([api.get('/telecalling/calls/unmatched'), api.get('/telecalling/call-events', { params: { state: 'dead' } })])
    .then(([calls, failed]) => setData({ calls: calls.data.data, total: calls.data.meta.total, failed: failed.data.data }))
    .catch((e) => toast.error(errMsg(e))), [toast]);
  useEffect(() => { load(); }, [load]);

  const retry = async (id) => {
    try {
      const { data: r } = await api.post(`/telecalling/call-events/${id}/retry`);
      if (r.data.state === 'processed') toast.success('Processed');
      else toast.error('It failed again');
      await load();
    } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <Modal title="Phone calls with no lead" onClose={onClose}>
      {!data ? <p className="muted">Loading…</p> : (
        <div className="stack" style={{ gap: 14 }}>
          {data.calls.length === 0
            ? <p className="muted small">Every call Superfone has reported belongs to a lead.</p>
            : (
              <>
                <p className="muted small">{data.total} call(s). To follow one up, add the caller as a lead.</p>
                <CallList calls={data.calls} />
              </>
            )}
          {data.failed.length > 0 && (
            <div className="stack" style={{ gap: 8 }}>
              <h4>Events that could not be processed</h4>
              {data.failed.map((e) => (
                <div key={e.id} className="row-between" style={{ gap: 8 }}>
                  <span className="small">{e.event} · {dateTime(e.received_at)} · {e.error}</span>
                  <button type="button" className="btn btn-xs btn-outline" onClick={() => retry(e.id)}>Try again</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
