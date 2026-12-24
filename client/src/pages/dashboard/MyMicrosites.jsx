import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Empty, LoadError, Modal, PageLoader } from '../../components/ui.jsx';
import { timeAgo, titleCase } from '../../utils/format.js';
import { TEMPLATE_BY_ID } from '../../microsite/property/templates.js';
import { Layers, Eye, Trash, Send, ArrowRight } from '../../components/Icons.jsx';
import FeatureTour, { TourHelp } from '../../components/onboarding/FeatureTour.jsx';
import { useFeatureTour } from '../../components/onboarding/useFeatureTour.js';
import { MICROSITE_STEPS } from '../../components/onboarding/micrositeTour.jsx';

const clientOrigin = window.location.origin;

export default function MyMicrosites() {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const nav = useNavigate();
  // first look at microsites, and nothing built yet: show how it works once (anyone who already has one has seen enough)
  const tour = useFeatureTour('microsite', { auto: rows !== null && rows.length === 0 });

  const load = () => {
    setLoadError('');
    return api.get('/microsites/mine')
      .then((r) => setRows(r.data.data))
      .catch((e) => setLoadError(errMsg(e, 'Could not load your microsites')));
  };

  useEffect(() => { load(); }, []);

  async function remove() {
    setBusy(true);
    try {
      await api.delete(`/microsites/${confirm.id}`);
      toast.success('Microsite deleted');
      setConfirm(null);
      load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function unpublish(row) {
    if (!window.confirm(`Take "${row.propertyTitle}" offline? The draft is kept.`)) return;
    try {
      await api.post(`/microsites/${row.id}/unpublish`);
      toast.success('Microsite taken offline');
      load();
    } catch (e) { toast.error(errMsg(e)); }
  }

  async function copyLink(row) {
    try {
      await navigator.clipboard.writeText(`${clientOrigin}/site/${row.slug}`);
      toast.success('Link copied');
    } catch {
      toast.error('Could not copy the link');
    }
  }

  if (loadError) return <LoadError title="We could not load your microsites" message={loadError} onRetry={load} />;
  if (rows === null) return <PageLoader label="Loading your microsites…" />;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between">
        <div>
          <h2>My microsites</h2>
          <p className="muted small mt-1">{rows.length} microsite{rows.length === 1 ? '' : 's'}</p>
        </div>
        <TourHelp tour={tour} />
      </div>
      <FeatureTour tour={tour} steps={MICROSITE_STEPS} theme="microsite" label="How microsites work"
                   ctaLabel="Start Creating Microsite" onCta={() => nav('/dashboard/properties')} />

      {rows.length === 0 ? (
        <Empty icon={Layers} title="No microsites yet">
          Post a property, then use "Create Microsite" from My Properties to build one.
        </Empty>
      ) : (
        <div className="card table-wrap">
          <table className="tbl">
            <thead>
              <tr><th>Listing</th><th>Template</th><th>Status</th><th>Address</th><th>Last saved</th><th>Published</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td>
                    <div className="tcell">
                      {m.propertyImage && <img src={m.propertyImage} alt="" />}
                      <div style={{ minWidth: 0 }}>
                        <div className="nm clamp-2">{m.propertyTitle || 'Listing removed'}</div>
                        <div className="tiny muted">{titleCase(m.entityType)}</div>
                      </div>
                    </div>
                  </td>
                  <td className="small muted">{TEMPLATE_BY_ID[m.templateId]?.label || titleCase(m.templateId)}</td>
                  <td>
                    <span className={`badge ${m.status === 'published' ? 'badge-green' : 'badge-outline'}`}>
                      {m.status === 'published' ? 'Published' : 'Draft'}
                    </span>
                    {m.hasUnpublishedChanges && <div className="tiny muted mt-1">Changes not published</div>}
                    {m.status === 'published' && m.mapSync?.status === 'failed' && <div className="tiny mt-1" style={{ color: 'var(--red)' }}>Plot map not published</div>}
                  </td>
                  <td className="tiny muted">/site/{m.slug}</td>
                  <td className="muted small nowrap">{timeAgo(m.updatedAt || m.createdAt)}</td>
                  <td className="muted small nowrap">{m.status === 'published' && m.publishedAt ? timeAgo(m.publishedAt) : '—'}</td>
                  <td>
                    <div className="row" style={{ gap: 6 }}>
                      <Link to={`/dashboard/microsites/${m.id}/build`} className="btn btn-xs btn-outline" title="Edit" aria-label="Edit">
                        <ArrowRight />
                      </Link>
                      <a href={`${clientOrigin}/site/${m.slug}?preview=1`} target="_blank" rel="noreferrer" className="btn btn-xs btn-outline">Preview</a>
                      {m.status === 'published' && (
                        <>
                          <button type="button" className="btn btn-xs btn-outline" title="Copy link" onClick={() => copyLink(m)}>
                            <Send />
                          </button>
                          <a href={`${clientOrigin}/site/${m.slug}`} target="_blank" rel="noreferrer" className="btn btn-xs btn-outline" title="View live" aria-label="View live">
                            <Eye />
                          </a>
                          <button type="button" className="btn btn-xs btn-outline" onClick={() => unpublish(m)}>Unpublish</button>
                        </>
                      )}
                      <button type="button" className="btn btn-xs btn-danger" title="Delete" onClick={() => setConfirm(m)}>
                        <Trash />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {confirm && (
        <Modal title="Delete this microsite?" onClose={() => setConfirm(null)}
               footer={
                 <>
                   <button className="btn btn-outline" onClick={() => setConfirm(null)}>Cancel</button>
                   <button className="btn btn-danger" onClick={remove} disabled={busy}>
                     {busy ? <><span className="spinner spinner-dark" /> Deleting…</> : 'Delete permanently'}
                   </button>
                 </>
               }>
          <p>This microsite and its published link will be removed. This cannot be undone.</p>
        </Modal>
      )}
    </div>
  );
}
