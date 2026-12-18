import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { Empty, LoadError, Modal, PageLoader } from '../../components/ui.jsx';
import Timeline from '../../components/property/Timeline.jsx';
import PublishListing from '../../components/property/PublishListing.jsx';
import { AVAILABILITY_LABEL, MICROSITE_LABEL, PUBLISHING_LABEL, VERIFICATION_LABEL, reference } from '../../components/property/lifecycle.js';
import { money, shortDate, shareUrl, PURPOSE_LABEL } from '../../utils/format.js';
import { Home, Plus, Edit, Trash, Eye, Inbox, Send, Layers, Grid, Document, Play } from '../../components/Icons.jsx';

const FILTERS = [
  ['all', 'All', () => true],
  ['verifying', 'Under verification', (p) => p.status === 'pending'],
  ['ready', 'Ready to publish', (p) => p.status === 'approved'],
  ['live', 'Live', (p) => p.status === 'active'],
  ['rejected', 'Rejected', (p) => p.status === 'rejected'],
  ['closed', 'Sold, rented or paused', (p) => ['sold', 'rented', 'inactive'].includes(p.status)],
];

const Badge = ({ set, value }) => { const [label, cls] = set[value] || [value, 'badge-outline']; return <span className={`badge ${cls}`}>{label}</span>; };

export default function MyProperties() {
  const toast = useToast();
  const { user } = useAuth();
  const canImport = ['owner', 'agent', 'builder', 'admin'].includes(user?.role);
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState('all');
  const [confirm, setConfirm] = useState(null);
  const [publishing, setPublishing] = useState(null);
  const [busy, setBusy] = useState('');
  const [loadError, setLoadError] = useState('');

  // A failed request is an error to show — not an empty list of listings.
  const load = () => api.get('/properties/mine/list')
    .then((r) => { setRows(r.data.data); setLoadError(''); })
    .catch((e) => setLoadError(errMsg(e)));
  const retry = () => { setLoadError(''); setRows(null); load(); };
  useEffect(() => { load(); }, []);

  const test = FILTERS.find(([k]) => k === filter)[2];
  const shown = useMemo(() => (rows || []).filter(test), [rows, test]);

  async function act(key, work, done) {
    setBusy(key);
    try { await work(); toast.success(done); await load(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(''); }
  }

  async function remove() {
    await act(confirm.id, () => api.delete(`/properties/${confirm.id}`), 'Listing deleted');
    setConfirm(null);
  }

  async function copyLink(row) {
    try { await navigator.clipboard.writeText(shareUrl(row)); toast.success('Link copied'); } catch { toast.error('Could not copy the link'); }
  }

  if (loadError && rows === null) return <LoadError title="We could not load your properties" message={loadError} onRetry={retry} />;
  if (rows === null) return <PageLoader label="Loading your listings…" />;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between wrap" style={{ gap: 12 }}>
        <div>
          <h2>My properties</h2>
          <p className="muted small mt-1">{rows.length} listing{rows.length === 1 ? '' : 's'}</p>
        </div>
        <div className="row wrap">
          {canImport && <Link to="/dashboard/property/import" className="btn btn-outline"><Document /> Bulk Import Properties</Link>}
          <Link to="/dashboard/property/new" className="btn btn-primary"><Plus /> Post property</Link>
        </div>
      </div>

      {canImport && (
        <p className="tiny muted bi-hint">
          Bulk import adds many properties, or a building with all its flats, from one Excel workbook. Each one is verified before it goes live. <Link className="strong" to="/dashboard/property/imports">Import history</Link>
        </p>
      )}

      {loadError && <LoadError title="We could not refresh your properties" message={loadError} onRetry={retry} />}

      {rows.length === 0 ? (
        <Empty icon={Home} title="You haven't posted a property yet"
               action={<Link to="/dashboard/property/new" className="btn btn-primary"><Plus /> Post your first property</Link>}>
          Listings are free. Each one is verified by our team before it goes live.
        </Empty>
      ) : (
        <>
          <div className="pills">
            {FILTERS.map(([k, label, match]) => (
              <button key={k} className={`pill ${filter === k ? 'on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>
                {label} <span className="tiny muted">({rows.filter(match).length})</span>
              </button>
            ))}
          </div>

          {shown.length === 0 && <p className="card card-p center muted small">No listings here.</p>}

          {shown.map((p) => {
            const approved = p.lifecycle.verification === 'approved';
            const listed = approved && p.lifecycle.publishing === 'published';
            const design = p.microsite ? `/dashboard/microsites/${p.microsite.id}/build` : `/dashboard/microsites/new?propertyId=${p.id}`;
            return (
              <article className="card owner-card" key={p.id}>
                <div className="owner-card-media">
                  {p.cover_image ? <img src={p.cover_image} alt="" loading="lazy" /> : <Home />}
                </div>
                <div className="owner-card-body">
                  <div className="row-between wrap" style={{ gap: 8 }}>
                    <div style={{ minWidth: 0 }}>
                      <h4 className="clamp-1">{p.title}</h4>
                      <div className="tiny muted">{reference(p.id)} · {p.locality}, {p.city} · {PURPOSE_LABEL[p.purpose]} · updated {shortDate(p.updated_at)}</div>
                    </div>
                    <div className="strong nowrap">{money(p.price)}</div>
                  </div>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <Badge set={VERIFICATION_LABEL} value={p.lifecycle.verification} />
                    <Badge set={PUBLISHING_LABEL} value={p.lifecycle.publishing} />
                    <Badge set={AVAILABILITY_LABEL} value={p.lifecycle.availability} />
                    <Badge set={MICROSITE_LABEL} value={p.microsite_state} />
                    <span className="badge badge-outline"><Eye /> {p.views} views</span>
                    <span className="badge badge-outline"><Inbox /> {p.lead_count} enquiries</span>
                  </div>
                  <Timeline verification={p.lifecycle.verification} publishing={p.lifecycle.publishing} microsite={p.microsite_state} />
                  {p.info_request && <p className="tiny err-text">Our team asked: {p.info_request}</p>}
                  {p.status === 'rejected' && <p className="tiny err-text">Not approved: {p.review_note || 'No reason was recorded.'}</p>}
                  {p.missing_documents.length > 0 && p.status !== 'active' && <p className="tiny muted">Missing documents: {p.missing_documents.join(', ')}</p>}
                  {p.status === 'approved' && <p className="tiny strong">Approved. It stays private until you publish it.</p>}
                  <div className="row wrap" style={{ gap: 6 }}>
                    {p.status === 'approved' && <button type="button" className="btn btn-xs btn-primary" disabled={busy === p.id} onClick={() => setPublishing(p)}><Send /> Publish listing</button>}
                    <Link to={`/dashboard/property/${p.id}/status`} className="btn btn-xs btn-dark">{p.status === 'pending' ? 'View verification status' : 'View submission'}</Link>
                    <Link to={`/dashboard/property/${p.id}/edit`} className="btn btn-xs btn-outline"><Edit /> {p.status === 'rejected' ? 'Edit and resubmit' : 'Edit'}</Link>
                    {p.missing_documents.length > 0 && p.status !== 'active' && <Link to={`/dashboard/property/${p.id}/status`} className="btn btn-xs btn-outline"><Document /> Upload missing documents</Link>}
                    <Link to={`/dashboard/video-studio/new?kind=property&id=${p.id}`} className="btn btn-xs btn-outline"><Play /> Create Promotional Video</Link>
                    <Link to={design} className="btn btn-xs btn-outline"><Layers /> {p.microsite ? 'Continue microsite' : 'Design microsite'}</Link>
                    {p.microsite && <a className="btn btn-xs btn-outline" target="_blank" rel="noopener noreferrer" href={`/site/${p.microsite.slug}${p.microsite_state === 'published' ? '' : '?preview=1'}`}><Eye /> {p.microsite_state === 'published' ? 'Open microsite' : 'Preview microsite'}</a>}
                    {listed && p.microsite && p.microsite_state !== 'published' && (
                      <button type="button" className="btn btn-xs btn-primary" disabled={busy === p.id}
                              onClick={() => act(p.id, () => api.post(`/microsites/${p.microsite.id}/publish`, {}), 'Microsite published')}>Publish microsite</button>
                    )}
                    <Link to={`/dashboard/property/${p.id}/mapping`} className="btn btn-xs btn-outline"><Grid /> Map</Link>
                    {p.property_type === 'apartment' && <Link to={`/dashboard/property/${p.id}/units`} className="btn btn-xs btn-outline"><Layers /> Units</Link>}
                    {listed && <button type="button" className="btn btn-xs btn-outline" onClick={() => copyLink(p)}><Send /> Share</button>}
                    {listed && (
                      <select className="select btn-xs" style={{ width: 'auto', height: 32 }} aria-label={`Availability of ${p.title}`} disabled={busy === p.id}
                              value={p.lifecycle.availability}
                              onChange={(e) => act(p.id, () => api.put(`/properties/${p.id}`, { availability: e.target.value }), 'Availability updated')}>
                        {Object.entries(AVAILABILITY_LABEL).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
                      </select>
                    )}
                    <button type="button" className="btn btn-xs btn-danger" aria-label={`Delete ${p.title}`} onClick={() => setConfirm(p)}><Trash /></button>
                  </div>
                </div>
              </article>
            );
          })}
        </>
      )}

      {publishing && (
        <PublishListing property={publishing} onClose={() => setPublishing(null)} onPublished={load} />
      )}

      {confirm && (
        <Modal title="Delete this listing?" onClose={() => setConfirm(null)}
               footer={(
                 <>
                   <button className="btn btn-outline" onClick={() => setConfirm(null)}>Cancel</button>
                   <button className="btn btn-danger" onClick={remove} disabled={busy === confirm.id}>Delete permanently</button>
                 </>
               )}>
          <p><b>{confirm.title}</b> will be removed with its photos and documents. This cannot be undone.</p>
        </Modal>
      )}
    </div>
  );
}
