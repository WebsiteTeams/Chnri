import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, LoadError, PageLoader, Stars } from '../../../components/ui.jsx';
import { shortDate } from '../../../utils/format.js';

/** Reviews on the provider's own pages, with a reply box under each. */
export default function ProviderReviews() {
  const toast = useToast();
  const [targets, setTargets] = useState(null); // [{ label, param, slug }]
  const [tab, setTab] = useState(0);
  const [res, setRes] = useState(null);
  const [failed, setFailed] = useState('');
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState('');

  useEffect(() => {
    api.get('/service-providers/me').then(({ data }) => {
      const t = [];
      if (data.data.professional?.slug && data.data.professional.portfolio_status === 'published') t.push({ label: 'Portfolio', param: 'professional', slug: data.data.professional.slug });
      if (data.data.home?.slug && data.data.home.business_status === 'published') t.push({ label: 'Home services', param: 'business', slug: data.data.home.slug });
      setTargets(t);
    }).catch((e) => setFailed(errMsg(e)));
  }, []);

  const load = useCallback(() => {
    if (!targets?.length) return Promise.resolve();
    const t = targets[tab];
    setRes(null);
    return api.get('/service-reviews', { params: { [t.param]: t.slug } }).then((r) => setRes(r.data)).catch((e) => setFailed(errMsg(e)));
  }, [targets, tab]);
  useEffect(() => { load(); }, [load]);

  async function reply(r) {
    setBusy(r.id);
    try { await api.post(`/service-reviews/${r.id}/reply`, { text: drafts[r.id] }); toast.success('Reply posted'); setDrafts((d) => ({ ...d, [r.id]: '' })); await load(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(''); }
  }

  if (failed) return <LoadError message={failed} onRetry={() => window.location.reload()} />;
  if (!targets) return <PageLoader />;
  if (!targets.length) return <Empty title="No reviews yet">Reviews appear once your portfolio or business is live and customers have worked with you.</Empty>;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <h2>Reviews</h2>
      {targets.length > 1 && <div className="pills">{targets.map((t, i) => <button key={t.param} className={`pill ${tab === i ? 'on' : ''}`} onClick={() => setTab(i)}>{t.label}</button>)}</div>}
      {!res ? <PageLoader /> : res.data.length === 0 ? <Empty title="No reviews yet">Customers can review after a completed job or enquiry.</Empty> : (
        <div className="stack" style={{ gap: 12 }}>
          <p className="muted small">{res.summary.count} review{res.summary.count === 1 ? '' : 's'}{res.summary.average ? ` · average ${Number(res.summary.average).toFixed(1)}` : ''}</p>
          {res.data.map((r) => (
            <div key={r.id} className="card card-p">
              <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}><div><b>{r.reviewer}</b> <Stars value={r.rating} /></div><span className="small muted">{shortDate(r.created_at)}</span></div>
              {r.title && <div style={{ fontWeight: 600, marginTop: 4 }}>{r.title}</div>}
              {r.comment && <p style={{ margin: '4px 0 0' }}>{r.comment}</p>}
              {r.reply && <div className="pf-rev"><div className="reply"><b>Your reply</b><div>{typeof r.reply === 'string' ? r.reply : r.reply.text}</div></div></div>}
              <div className="row mt-2" style={{ gap: 8 }}>
                <input className="input" placeholder={r.reply ? 'Edit your reply' : 'Write a reply'} maxLength={1000} value={drafts[r.id] || ''} onChange={(e) => setDrafts((d) => ({ ...d, [r.id]: e.target.value }))} />
                <button className="btn btn-outline btn-sm" disabled={busy === r.id || (drafts[r.id] || '').trim().length < 2} onClick={() => reply(r)}>{busy === r.id ? <span className="spinner" /> : 'Reply'}</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
