import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Empty, LoadError, Modal, Notice, SkeletonGrid } from '../../components/ui.jsx';
import { rupees, shortDate } from '../../utils/format.js';
import { safeUrl } from '../../utils/safeUrl.js';
import { OFFERING_STATUS } from '../../utils/serviceProvider.js';
import { Wrench, Plus, Edit, Trash, Eye, Inbox, Send } from '../../components/Icons.jsx';

export default function MyServices() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState('');
  const [confirm, setConfirm] = useState(null); // { kind: 'delete' | 'status', service }
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setFailed('');
    return Promise.all([
      api.get('/services/mine/list').then((r) => r.data.data),
      api.get('/services/mine/options').then((r) => r.data.data),
    ]).then(([rows, options]) => setData({ rows, options }))
      .catch((e) => setFailed(errMsg(e, 'Your services could not be loaded')));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function run() {
    const { kind, service } = confirm;
    setBusy(true);
    try {
      if (kind === 'delete') await api.delete(`/services/${service.id}`);
      else await api.put(`/services/${service.id}`, { status: service.status === 'active' ? 'inactive' : 'active' });
      toast.success(kind === 'delete' ? 'Service removed' : service.status === 'active' ? 'Service deactivated' : 'Service published');
      setConfirm(null);
      await load();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  async function share(s) {
    const link = new URL(`${String(api.defaults.baseURL).replace(/\/$/, '')}/services/share/${s.slug}`, window.location.origin).href;
    try { await navigator.clipboard.writeText(link); toast.success('Share link copied'); } catch { window.prompt('Copy this link', link); }
  }

  if (failed) return <LoadError message={failed} onRetry={load} />;
  if (!data) return <SkeletonGrid count={4} cols="g-2" />;
  const { rows, options } = data;

  const question = confirm && (confirm.kind === 'delete'
    ? { title: 'Delete this service?', text: 'Its page is removed for good. Enquiries already received stay in your leads.', action: 'Delete' }
    : confirm.service.status === 'active'
      ? { title: 'Deactivate this service?', text: 'Its page goes offline and stops taking enquiries until you activate it again.', action: 'Deactivate' }
      : { title: 'Publish this service?', text: 'Anyone will be able to see its page and send enquiries.', action: 'Publish' });

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2>My services</h2>
          <p className="muted small mt-1">{rows.length} service{rows.length === 1 ? '' : 's'}</p>
        </div>
        {options.can_publish && <Link to="/dashboard/service/new" className="btn btn-primary"><Plus /> Add service</Link>}
      </div>

      {!options.can_publish && <Notice type="info">{options.reason} Your listings are hidden from the public until then. <Link to="/dashboard/service/verification" className="strong">Check verification</Link></Notice>}

      {rows.length === 0 ? (
        <Empty icon={Wrench} title="No services yet" action={options.can_publish ? <Link to="/dashboard/service/new" className="btn btn-primary"><Plus /> Add your first service</Link> : null}>
          Each service gets its own page that you can share and receive enquiries on.
        </Empty>
      ) : (
        <div className="svc-list">
          {rows.map((s) => {
            const hidden = s.status === 'active' && !options.can_publish;
            const [label, cls] = hidden ? ['Hidden', 'badge-amber'] : OFFERING_STATUS[s.status] || OFFERING_STATUS.inactive;
            return (
              <article key={s.id} className="card svc-item">
                <div className="svc-cover">
                  {safeUrl(s.cover_image) ? <img src={safeUrl(s.cover_image)} alt="" loading="lazy" /> : <span className="scard-blank"><Wrench /></span>}
                </div>
                <div className="svc-body">
                  <div className="row-between" style={{ gap: 10, alignItems: 'flex-start' }}>
                    <h3 className="clamp-2">{s.title}</h3>
                    <span className={`badge ${cls}`}>{label}</span>
                  </div>
                  <p className="tiny muted">{s.category}{s.city ? ` · ${s.city}` : ''}</p>
                  <p className="strong">{s.price_from > 0 ? `From ${rupees(s.price_from)}` : 'Price on request'}</p>
                  <p className="tiny muted">Created {shortDate(s.created_at)} · Updated {shortDate(s.updated_at)}</p>
                  <Link to="/dashboard/leads" className="tiny strong row" style={{ gap: 5 }}><Inbox style={{ width: 13, height: 13 }} /> {s.lead_count} enquir{s.lead_count === 1 ? 'y' : 'ies'}</Link>
                  <div className="row svc-actions">
                    <Link to={`/service/${s.slug}${s.status === 'active' && !hidden ? '' : '?preview=true'}`} className="btn btn-xs btn-dark"><Eye /> View microsite</Link>
                    <Link to={`/dashboard/service/${s.id}/edit`} className="btn btn-xs btn-outline"><Edit /> Edit</Link>
                    <button type="button" className="btn btn-xs btn-outline" disabled={s.status !== 'active' && !options.can_publish} onClick={() => setConfirm({ kind: 'status', service: s })}>
                      {s.status === 'active' ? 'Deactivate' : 'Activate'}
                    </button>
                    {s.status === 'active' && !hidden && <button type="button" className="btn btn-xs btn-outline" onClick={() => share(s)}><Send /> Share</button>}
                    <button type="button" className="btn btn-xs btn-danger" onClick={() => setConfirm({ kind: 'delete', service: s })}><Trash /> Delete</button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {confirm && (
        <Modal title={question.title} onClose={() => setConfirm(null)}
               footer={(
                 <>
                   <button type="button" className="btn btn-outline" onClick={() => setConfirm(null)}>Cancel</button>
                   <button type="button" className={`btn ${confirm.kind === 'delete' ? 'btn-danger' : 'btn-dark'}`} onClick={run} disabled={busy}>{busy ? <span className="spinner" /> : question.action}</button>
                 </>
               )}>
          <p><b>{confirm.service.title}</b></p>
          <p className="small muted mt-1">{question.text}</p>
        </Modal>
      )}
    </div>
  );
}
