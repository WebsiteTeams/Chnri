import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Empty, LoadError, Modal, PageLoader, Pagination, Stars } from '../../components/ui.jsx';
import FlowRunner, { clock } from '../../components/bots/FlowRunner.jsx';
import { titleCase } from '../../utils/format.js';
import { Calendar, Phone, Whatsapp, Check, X, Star } from '../../components/Icons.jsx';

const STATUS_CLS = {
  requested: 'badge-amber', confirmed: 'badge-blue', completed: 'badge-green',
  cancelled: 'badge-outline', 'no-show': 'badge-red',
};
const SLOT_LABEL = { morning: 'Morning 9–12', afternoon: 'Afternoon 12–4', evening: 'Evening 4–7' };
const PAGE_SIZE = 8;
const CLOSED = ['cancelled', 'completed', 'no-show'];
const dayPart = (date, options) => new Date(date).toLocaleDateString('en-IN', { ...options, timeZone: 'UTC' });
/** Today where the user is, in the same YYYY-MM-DD form as `visit_on`. */
const localToday = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

/**
 * Site-visit calendar. Hosts confirm/complete visits; visitors see their own
 * bookings and leave feedback once a visit is marked completed.
 */
export default function Visits() {
  const { user } = useAuth();
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState('upcoming');
  const [feedbackFor, setFeedbackFor] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [page, setPage] = useState(1);

  // a failed request is shown as a failure, never as "no visits"
  const load = () => {
    setLoadError('');
    return api.get('/bots/visits')
      .then((r) => setRows(r.data.data))
      .catch((e) => setLoadError(errMsg(e, 'Could not load your site visits')));
  };
  useEffect(() => { load(); }, []);

  const today = localToday();

  const counts = useMemo(() => {
    const list = rows || [];
    return {
      upcoming: list.filter((v) => v.visit_on >= today && !CLOSED.includes(v.status)).length,
      requested: list.filter((v) => v.status === 'requested').length,
      confirmed: list.filter((v) => v.status === 'confirmed').length,
      completed: list.filter((v) => v.status === 'completed').length,
      cancelled: list.filter((v) => ['cancelled', 'no-show'].includes(v.status)).length,
      all: list.length,
    };
  }, [rows, today]);

  const shown = (rows || []).filter((v) => {
    if (filter === 'all') return true;
    if (filter === 'upcoming') return v.visit_on >= today && !CLOSED.includes(v.status);
    if (filter === 'cancelled') return ['cancelled', 'no-show'].includes(v.status);
    return v.status === filter;
  });

  useEffect(() => { setPage(1); }, [filter]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const pageRows = shown.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  async function setStatus(visit, status) {
    setBusyId(visit.id);
    try {
      await api.patch(`/bots/visits/${visit.id}`, { status });
      toast.success(`Visit ${status}`);
    } catch (e) { toast.error(errMsg(e)); }
    await load();
    setBusyId(null);
  }

  if (loadError) return <LoadError title="We could not load your site visits" message={loadError} onRetry={load} />;
  if (rows === null) return <PageLoader label="Loading visits…" />;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div>
        <h2>Site visits</h2>
        <p className="muted small mt-1">
          {counts.requested} awaiting your confirmation · {counts.upcoming} upcoming
        </p>
      </div>

      {rows.length === 0 ? (
        <Empty icon={Calendar} title="No site visits yet">
          When someone books a visit through the assistant on a property page, it appears here.
        </Empty>
      ) : (
        <>
          <div className="pills">
            {[['upcoming', 'Upcoming'], ['requested', 'Awaiting confirmation'], ['confirmed', 'Confirmed'],
              ['completed', 'Completed'], ['cancelled', 'Cancelled / missed'], ['all', 'All']].map(([k, label]) => (
              <button key={k} className={`pill ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>
                {label} <span className="tiny muted">({counts[k]})</span>
              </button>
            ))}
          </div>

          <div className="stack" style={{ gap: 12 }}>
            {pageRows.map((v) => {
              const isHost = v.host_id === user.id;
              const busy = busyId === v.id;
              return (
                <article key={v.id} className="card visit">
                  <div className="visit-date">
                    <b>{dayPart(v.visit_on, { day: '2-digit' })}</b>
                    <span>{dayPart(v.visit_on, { month: 'short' })}</span>
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row" style={{ gap: 7, flexWrap: 'wrap' }}>
                      <span className={`badge ${STATUS_CLS[v.status]}`}>{titleCase(v.status)}</span>
                      <span className="tiny muted">{v.visit_time ? clock(v.visit_time) : SLOT_LABEL[v.slot]}</span>
                      {v.rating && (
                        <span className="row" style={{ gap: 4 }}>
                          <Stars value={v.rating} />
                          <span className="tiny muted">{titleCase(v.interested)}</span>
                        </span>
                      )}
                    </div>
                    {v.property_available ? (
                      <Link to={`/property/${v.property_slug || v.property_id}`} className="visit-title">
                        {v.property_title}
                      </Link>
                    ) : <span className="visit-title muted">{v.property_title}</span>}
                    <p className="tiny muted">
                      {dayPart(v.visit_on, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                      {v.property_locality ? ` · ${v.property_locality}, ${v.property_city}` : ''}
                    </p>
                    <p className="tiny muted">
                      {isHost ? [v.name, v.phone, v.email].filter(Boolean).join(' · ') : 'Your booking'}
                      {v.notes ? ` — “${v.notes}”` : ''}
                    </p>
                    {v.feedback && (v.feedback.liked || v.feedback.concerns) && (
                      <p className="tiny">
                        {v.feedback.liked ? `Liked: ${v.feedback.liked}. ` : ''}
                        {v.feedback.concerns ? `Concerns: ${v.feedback.concerns}` : ''}
                      </p>
                    )}
                  </div>

                  <div className="visit-actions">
                    {isHost && v.status === 'requested' && (
                      <>
                        <button className="btn btn-xs btn-primary" disabled={busy} onClick={() => setStatus(v, 'confirmed')}>
                          <Check /> Confirm
                        </button>
                        <button className="btn btn-xs btn-ghost" disabled={busy} onClick={() => setStatus(v, 'cancelled')}>
                          <X /> Decline
                        </button>
                      </>
                    )}
                    {isHost && v.status === 'confirmed' && (
                      <>
                        <button className="btn btn-xs btn-outline" disabled={busy} onClick={() => setStatus(v, 'completed')}>
                          Mark done
                        </button>
                        <button className="btn btn-xs btn-ghost" disabled={busy} onClick={() => setStatus(v, 'no-show')}>
                          No show
                        </button>
                      </>
                    )}
                    {isHost && (
                      <>
                        <a className="btn btn-xs btn-outline" href={`tel:${v.phone}`}><Phone /></a>
                        <a className="btn btn-xs btn-outline" target="_blank" rel="noopener noreferrer"
                           href={`https://wa.me/91${v.phone}?text=${encodeURIComponent(`Hi ${v.name}, about your site visit for "${v.property_title}" on ${v.visit_on}${v.visit_time ? ` at ${clock(v.visit_time)}` : ''}.`)}`}>
                          <Whatsapp />
                        </a>
                      </>
                    )}
                    {v.can_feedback && (
                      <button className="btn btn-xs btn-primary" onClick={() => setFeedbackFor(v)}>
                        <Star /> Leave feedback
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
            {shown.length === 0 && <p className="small muted center">No visits in this view.</p>}
            <Pagination page={current} pages={pages} onChange={(n) => { setPage(n); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
          </div>
        </>
      )}

      {feedbackFor && (
        <Modal title="How was the visit?" onClose={() => setFeedbackFor(null)}>
          <FlowRunner
            flow="feedback"
            onSubmit={async (payload) =>
              (await api.post(`/bots/visits/${feedbackFor.id}/feedback`, payload)).data.data}
            onDone={() => { load(); setTimeout(() => setFeedbackFor(null), 1800); }}
          />
        </Modal>
      )}
    </div>
  );
}
