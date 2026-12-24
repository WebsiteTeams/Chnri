import { useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Modal, Notice, Stars, Field } from '../ui.jsx';
import { shortDate } from '../../utils/format.js';

/** Reviews on a portfolio: summary, the first page from the profile payload, "show more", and a write-a-review modal. */
export default function ProfessionalReviews({ professional, reviews }) {
  const { user } = useAuth();
  const toast = useToast();
  const [items, setItems] = useState(reviews?.items || []);
  const [summary, setSummary] = useState({ average: reviews?.average || 0, count: reviews?.count || 0 });
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(Math.max(1, Math.ceil((reviews?.count || 0) / Math.max(1, (reviews?.items || []).length || 1))));
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ rating: 5, title: '', comment: '' });
  const [error, setError] = useState('');

  async function more() {
    setBusy(true);
    try {
      const { data } = await api.get('/service-reviews', { params: { professional: professional.slug, page: page + 1 } });
      setItems((cur) => [...cur, ...data.data]);
      setPage(data.page); setPages(data.pages);
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api.post(`/professional-services/${professional.slug}/reviews`, {
        rating: Number(form.rating), title: form.title || undefined, comment: form.comment || undefined,
      });
      toast.success('Thank you. Your review will appear once it is approved.');
      setOpen(false); setForm({ rating: 5, title: '', comment: '' });
    } catch (err) { setError(errMsg(err)); } finally { setBusy(false); }
  }

  const hasMore = items.length < summary.count && page < pages;

  return (
    <>
      <div className="pf-rating">
        {summary.count > 0 ? (
          <>
            <div className="big">{Number(summary.average).toFixed(1)}</div>
            <div><Stars value={summary.average} /><div className="small muted">{summary.count} review{summary.count === 1 ? '' : 's'}</div></div>
          </>
        ) : <div className="muted">No reviews yet. Reviews come from clients who have worked with {professional.display_name}.</div>}
        <div style={{ marginLeft: 'auto' }}>
          {user
            ? <button className="btn btn-outline btn-sm" onClick={() => setOpen(true)}>Write a review</button>
            : <Link className="btn btn-outline btn-sm" to={`/login?next=${encodeURIComponent(`/professionals/${professional.slug}#reviews`)}`}>Sign in to review</Link>}
        </div>
      </div>

      {items.map((r) => (
        <div key={r.id} className="pf-rev">
          <div className="row-between" style={{ gap: 10, flexWrap: 'wrap' }}>
            <div><b>{r.reviewer}</b> <Stars value={r.rating} /></div>
            <span className="small muted">{shortDate(r.created_at)}</span>
          </div>
          {r.title && <div style={{ fontWeight: 600, marginTop: 4 }}>{r.title}</div>}
          {r.comment && <p style={{ margin: '4px 0 0' }}>{r.comment}</p>}
          {r.reply && <div className="reply"><b>Response from {professional.display_name}</b><div>{typeof r.reply === 'string' ? r.reply : r.reply.text}</div></div>}
        </div>
      ))}
      {hasMore && <button className="btn btn-outline btn-sm mt-3" onClick={more} disabled={busy}>{busy ? 'Loading…' : 'Show more reviews'}</button>}

      {open && (
        <Modal title={`Review ${professional.display_name}`} onClose={() => setOpen(false)}
          footer={<><button className="btn btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn btn-primary" form="pro-review" disabled={busy}>{busy ? 'Sending…' : 'Submit review'}</button></>}>
          <form id="pro-review" className="stack" onSubmit={submit}>
            {error && <Notice type="err">{error}</Notice>}
            <Field label="Rating">
              <select className="select" value={form.rating} onChange={(e) => setForm({ ...form, rating: e.target.value })}>
                {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} star{n === 1 ? '' : 's'}</option>)}
              </select>
            </Field>
            <Field label="Headline"><input className="input" maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
            <Field label="Your experience" hint="Only clients with a completed enquiry can review.">
              <textarea className="textarea" rows={4} maxLength={2000} value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} />
            </Field>
          </form>
        </Modal>
      )}
    </>
  );
}
