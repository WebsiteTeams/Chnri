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

const VIEWS = [['list', 'List'], ['grid', 'Grid'], ['table', 'Table']];
const VIEW_KEY = 'rni_my_properties_view';
const savedView = () => {
  try { const v = localStorage.getItem(VIEW_KEY); return VIEWS.some(([k]) => k === v) ? v : 'list'; } catch { return 'list'; }
};

const Badge = ({ set, value }) => { const [label, cls] = set[value] || [value, 'badge-outline']; return <span className={`badge ${cls}`}>{label}</span>; };

export default function MyProperties() {
  const toast = useToast();
  const { user } = useAuth();
  const canImport = ['owner', 'agent', 'builder', 'admin'].includes(user?.role);
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState('all');
  const [view, setView] = useState(savedView);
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

  function choose(next) {
    setView(next);
    try { localStorage.setItem(VIEW_KEY, next); } catch { /* private mode: the choice lasts for this visit */ }
  }

  if (loadError && rows === null) return <LoadError title="We could not load your properties" message={loadError} onRetry={retry} />;
  if (rows === null) return <PageLoader label="Loading your listings…" />;

  const cover = (p) => (p.cover_image ? <img src={p.cover_image} alt="" loading="lazy" /> : <Home />);
  const about = (p) => `${reference(p.id)} · ${p.locality}, ${p.city} · ${PURPOSE_LABEL[p.purpose]} · updated ${shortDate(p.updated_at)}`;
  const badges = (p) => (
    <>
      <Badge set={VERIFICATION_LABEL} value={p.lifecycle.verification} />
      <Badge set={PUBLISHING_LABEL} value={p.lifecycle.publishing} />
      <Badge set={AVAILABILITY_LABEL} value={p.lifecycle.availability} />
      <Badge set={MICROSITE_LABEL} value={p.microsite_state} />
    </>
  );
  const notes = (p) => (
    <>
      {p.info_request && <p className="tiny err-text">Our team asked: {p.info_request}</p>}
      {p.status === 'rejected' && <p className="tiny err-text">Not approved: {p.review_note || 'No reason was recorded.'}</p>}
      {p.missing_documents.length > 0 && p.status !== 'active' && <p className="tiny muted">Missing documents: {p.missing_documents.join(', ')}</p>}
      {p.status === 'approved' && <p className="tiny strong">Approved. It stays private until you publish it.</p>}
    </>
  );

  /** Everything that can be done with one listing. `compact` shows icons only,
   *  with the same words as a tooltip and accessible name. */
  function actions(p, compact = false) {
    const listed = p.lifecycle.verification === 'approved' && p.lifecycle.publishing === 'published';
    const design = p.microsite ? `/dashboard/microsites/${p.microsite.id}/build` : `/dashboard/microsites/new?propertyId=${p.id}`;
    const status = `/dashboard/property/${p.id}/status`;
    const look = (label, tone = 'btn-outline') => ({ className: `btn btn-xs ${tone}${compact ? ' myp-icon' : ''}`, ...(compact ? { title: label, 'aria-label': label } : {}) });
    const body = (icon, label) => <>{icon}{compact ? null : <> {label}</>}</>;
    const submission = p.status === 'pending' ? 'View verification status' : 'View submission';
    const edit = p.status === 'rejected' ? 'Edit and resubmit' : 'Edit';
    const microsite = p.microsite ? 'Continue microsite' : 'Design microsite';
    const open = p.microsite_state === 'published' ? 'Open microsite' : 'Preview microsite';
    return (
      <>
        {p.status === 'approved' && <button type="button" {...look('Publish listing', 'btn-primary')} disabled={busy === p.id} onClick={() => setPublishing(p)}>{body(<Send />, 'Publish listing')}</button>}
        <Link to={status} {...look(submission, 'btn-dark')}>{compact ? <Document /> : submission}</Link>
        <Link to={`/dashboard/property/${p.id}/edit`} {...look(edit)}>{body(<Edit />, edit)}</Link>
        {p.missing_documents.length > 0 && p.status !== 'active' && <Link to={status} {...look('Upload missing documents')}>{body(<Plus />, 'Upload missing documents')}</Link>}
        <Link to={`/dashboard/video-studio/new?kind=property&id=${p.id}`} {...look('Create Promotional Video')}>{body(<Play />, 'Create Promotional Video')}</Link>
        <Link to={design} {...look(microsite)}>{body(<Layers />, microsite)}</Link>
        {p.microsite && <a {...look(open)} target="_blank" rel="noopener noreferrer" href={`/site/${p.microsite.slug}${p.microsite_state === 'published' ? '' : '?preview=1'}`}>{body(<Eye />, open)}</a>}
        {listed && p.microsite && p.microsite_state !== 'published' && (
          <button type="button" {...look('Publish microsite', 'btn-primary')} disabled={busy === p.id}
                  onClick={() => act(p.id, () => api.post(`/microsites/${p.microsite.id}/publish`, {}), 'Microsite published')}>{body(<Send />, 'Publish microsite')}</button>
        )}
        <Link to={`/dashboard/property/${p.id}/mapping`} {...look('Map')}>{body(<Grid />, 'Map')}</Link>
        {p.property_type === 'apartment' && <Link to={`/dashboard/property/${p.id}/units`} {...look('Units')}>{body(<Home />, 'Units')}</Link>}
        {listed && <button type="button" {...look('Share')} onClick={() => copyLink(p)}>{body(<Send />, 'Share')}</button>}
        {listed && (
          <select className="select btn-xs" style={{ width: 'auto', height: 32 }} aria-label={`Availability of ${p.title}`} disabled={busy === p.id}
                  value={p.lifecycle.availability}
                  onChange={(e) => act(p.id, () => api.put(`/properties/${p.id}`, { availability: e.target.value }), 'Availability updated')}>
            {Object.entries(AVAILABILITY_LABEL).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
          </select>
        )}
        <button type="button" className={`btn btn-xs btn-danger${compact ? ' myp-icon' : ''}`} aria-label={`Delete ${p.title}`} title="Delete" onClick={() => setConfirm(p)}><Trash /></button>
      </>
    );
  }

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="myp-head">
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

        {rows.length > 0 && (
          <div className="row-between wrap" style={{ gap: 10 }}>
            <div className="pills">
              {FILTERS.map(([k, label, match]) => (
                <button key={k} type="button" className={`pill ${filter === k ? 'on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>
                  {label} <span className="tiny muted">({rows.filter(match).length})</span>
                </button>
              ))}
            </div>
            <div className="myp-views" role="group" aria-label="Layout">
              {VIEWS.map(([k, label]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => choose(k)}>{label}</button>)}
            </div>
          </div>
        )}
      </div>

      {loadError && <LoadError title="We could not refresh your properties" message={loadError} onRetry={retry} />}

      {rows.length === 0 ? (
        <Empty icon={Home} title="You haven't posted a property yet"
               action={<Link to="/dashboard/property/new" className="btn btn-primary"><Plus /> Post your first property</Link>}>
          Listings are free. Each one is verified by our team before it goes live.
        </Empty>
      ) : (
        <>
          {shown.length === 0 && <p className="card card-p center muted small">No listings here.</p>}

          {view === 'table' ? shown.length > 0 && (
            <section className="card myp-table">
              <table className="tbl">
                <thead>
                  <tr><th>Property</th><th>Price</th><th>Status</th><th>Views</th><th>Enquiries</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {shown.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <div className="myp-cell">
                          <div className="myp-thumb">{cover(p)}</div>
                          <div style={{ minWidth: 0 }}>
                            <b className="clamp-2">{p.title}</b>
                            <div className="tiny muted">{about(p)}</div>
                            {notes(p)}
                          </div>
                        </div>
                      </td>
                      <td className="strong nowrap">{money(p.price)}</td>
                      <td><div className="myp-badges">{badges(p)}</div></td>
                      <td>{p.views}</td>
                      <td>{p.lead_count}</td>
                      <td><div className="myp-actions">{actions(p, true)}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : (
            <div className={view === 'grid' ? 'myp-grid' : 'stack'} style={view === 'grid' ? undefined : { gap: 20 }}>
              {shown.map((p) => (
                <article className={`card ${view === 'grid' ? 'myp-card' : 'owner-card'}`} key={p.id}>
                  <div className={view === 'grid' ? 'myp-cover' : 'owner-card-media'}>{cover(p)}</div>
                  <div className="owner-card-body">
                    <div className="row-between wrap" style={{ gap: 8 }}>
                      <div style={{ minWidth: 0 }}>
                        <h4 className={view === 'grid' ? 'clamp-2' : 'clamp-1'}>{p.title}</h4>
                        <div className="tiny muted">{about(p)}</div>
                      </div>
                      <div className="strong nowrap">{money(p.price)}</div>
                    </div>
                    <div className="row wrap" style={{ gap: 6 }}>
                      {badges(p)}
                      <span className="badge badge-outline"><Eye /> {p.views} views</span>
                      <span className="badge badge-outline"><Inbox /> {p.lead_count} enquiries</span>
                    </div>
                    <Timeline verification={p.lifecycle.verification} publishing={p.lifecycle.publishing} microsite={p.microsite_state} />
                    {notes(p)}
                    <div className="row wrap myp-foot" style={{ gap: 6 }}>{actions(p)}</div>
                  </div>
                </article>
              ))}
            </div>
          )}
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
