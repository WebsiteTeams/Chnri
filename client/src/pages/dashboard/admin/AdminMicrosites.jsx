import { useEffect, useState } from 'react';
import { useAuth } from '../../../context/AuthContext.jsx';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, LoadError, Modal, PageLoader } from '../../../components/ui.jsx';
import { timeAgo, titleCase, PORTAL_LABEL } from '../../../utils/format.js';
import { Layers, Eye, Trash, Shield } from '../../../components/Icons.jsx';
import { TEMPLATE_BY_ID } from '../../../microsite/property/templates.js';

const clientOrigin = window.location.origin;

export default function AdminMicrosites() {
  const { isAdmin, managedPortals } = useAuth();
  const toast = useToast();
  const portals = isAdmin ? ['owner', 'agent', 'builder', 'service'] : managedPortals;

  const [portal, setPortal] = useState(portals[0] || '');
  const [rows, setRows] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [filters, setFilters] = useState({ status: '', type: '', q: '' });
  const [search, setSearch] = useState('');
  const [loadError, setLoadError] = useState('');

  const load = () => {
    if (!portal) { setRows([]); return; }
    setLoadError('');
    const params = { portal, limit: 60, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) };
    api.get('/admin/microsites', { params }).then((r) => setRows(r.data.data))
      .catch((e) => setLoadError(errMsg(e, 'Could not load microsites')));
  };
  useEffect(() => { setRows(null); load(); }, [portal, filters]); // eslint-disable-line react-hooks/exhaustive-deps

  async function toggleStatus(row) {
    const next = row.status === 'published' ? 'draft' : 'published';
    const question = next === 'published'
      ? `Publish "${row.propertyTitle}"? The lister's saved draft becomes public.`
      : `Take "${row.propertyTitle}" offline?`;
    if (!window.confirm(question)) return;
    try {
      const { data } = await api.put(`/admin/microsites/${row.id}/status`, { status: next });
      toast.success(data.message);
      if (data.data?.mapSync?.status === 'failed') toast.error(data.data.mapSync.message);
      load();
    } catch (err) { toast.error(errMsg(err)); }
  }

  async function remove() {
    setBusy(true);
    try {
      await api.delete(`/admin/microsites/${confirm.id}`);
      toast.success('Microsite deleted');
      setConfirm(null);
      load();
    } catch (err) {
      toast.error(errMsg(err));
    } finally { setBusy(false); }
  }

  if (!portals.length) {
    return <Empty icon={Shield} title="No portal assigned yet">You're not in charge of any portal.</Empty>;
  }

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div>
        <h2>Manage microsites</h2>
        <p className="muted small mt-1">Every microsite built across listers — publish, unpublish or remove.</p>
      </div>

      {portals.length > 1 && (
        <div className="pills">
          {portals.map((p) => (
            <button key={p} className={`pill ${portal === p ? 'on' : ''}`} onClick={() => setPortal(p)}>
              {PORTAL_LABEL[p]}
            </button>
          ))}
        </div>
      )}

      <form className="row" style={{ gap: 8, flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); setFilters((f) => ({ ...f, q: search.trim() })); }}>
        <select className="select" style={{ width: 160 }} aria-label="Status" value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
          <option value="">Any status</option><option value="published">Published</option><option value="draft">Draft</option>
        </select>
        <select className="select" style={{ width: 240 }} aria-label="Type" value={filters.type} onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value }))}>
          <option value="">Properties and projects</option><option value="property">Properties</option><option value="project">Projects</option>
        </select>
        <input className="input" style={{ width: 240 }} aria-label="Search" placeholder="Search title or address" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className="btn btn-outline btn-sm" type="submit">Search</button>
      </form>

      {loadError ? <LoadError title="We could not load microsites" message={loadError} onRetry={load} />
        : rows === null ? <PageLoader label="Loading microsites…" /> : rows.length === 0 ? (
        <Empty icon={Layers} title="No microsites match" />
      ) : (
        <div className="card table-wrap">
          <table className="tbl">
            <thead>
              <tr><th>Listing</th><th>Created by</th><th>Template</th><th>Status</th><th>Plot map</th><th>Updated</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td>
                    <div className="nm clamp-2">{m.propertyTitle || 'Listing removed'}</div>
                    <div className="tiny muted">{titleCase(m.entityType)} · /site/{m.slug}</div>
                  </td>
                  <td className="small">{m.createdByName}<div className="tiny muted">{titleCase(m.createdByRole || '')}</div></td>
                  <td className="small muted">{TEMPLATE_BY_ID[m.templateId]?.label || titleCase(m.templateId)}</td>
                  <td>
                    <span className={`badge ${m.status === 'published' ? 'badge-green' : 'badge-outline'}`}>
                      {m.status === 'published' ? 'Published' : 'Draft'}
                    </span>
                    {m.hasUnpublishedChanges && <div className="tiny muted mt-1">Changes not published</div>}
                  </td>
                  <td className="tiny muted" title={m.mapSync?.message}>{m.entityType === 'project' || !m.mapSync ? '—' : titleCase(m.mapSync.status.replace(/_/g, ' '))}</td>
                  <td className="muted small nowrap">{timeAgo(m.updatedAt || m.createdAt)}</td>
                  <td>
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      {m.status === 'published' && (
                        <a href={`${clientOrigin}/site/${m.slug}`} target="_blank" rel="noreferrer" className="btn btn-xs btn-outline" title="View live"><Eye /></a>
                      )}
                      <button className="btn btn-xs btn-outline" onClick={() => toggleStatus(m)}>
                        {m.status === 'published' ? 'Unpublish' : 'Publish'}
                      </button>
                      <button className="btn btn-xs btn-danger" title="Delete" onClick={() => setConfirm(m)}><Trash /></button>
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
          <p><b>{confirm.propertyTitle}</b>'s microsite will be removed. This cannot be undone.</p>
        </Modal>
      )}
    </div>
  );
}
