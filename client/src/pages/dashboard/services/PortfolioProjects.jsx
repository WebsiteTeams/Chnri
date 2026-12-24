import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, Field, LoadError, Modal, Notice, SkeletonGrid } from '../../../components/ui.jsx';
import ImagePicker from '../../../components/ImagePicker.jsx';
import { Edit, Layers, Plus, Trash } from '../../../components/Icons.jsx';

const BLANK = { title: '', description: '', location: '', year: '', images: [], status: 'published' };

/** The portfolio's projects: add, edit, hide, remove. */
export default function PortfolioProjects() {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState('');
  const [edit, setEdit] = useState(null); // project or BLANK
  const [del, setDel] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { setFailed(''); return api.get('/professional-services/me/projects').then((r) => setRows(r.data.data)).catch((e) => setFailed(errMsg(e))); }, []);
  useEffect(() => { load(); }, [load]);

  async function save(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    const body = { title: edit.title, description: edit.description, location: edit.location, year: edit.year, images: edit.images, cover_image: edit.images[0] || '', status: edit.status };
    try {
      if (edit.id) await api.put(`/professional-services/me/projects/${edit.id}`, body); else await api.post('/professional-services/me/projects', body);
      toast.success('Project saved'); setEdit(null); await load();
    } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true);
    try { await api.delete(`/professional-services/me/projects/${del.id}`); toast.success('Project removed'); setDel(null); await load(); } catch (x) { toast.error(errMsg(x)); } finally { setBusy(false); }
  }

  if (failed) return <LoadError message={failed} onRetry={load} />;
  if (!rows) return <SkeletonGrid count={3} cols="g-3" />;
  const set = (k) => (e) => setEdit((x) => ({ ...x, [k]: e.target.value }));

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div><Link to="/dashboard/provider/portfolio" className="small muted">← Portfolio</Link><h2 className="mt-1">Projects</h2><p className="muted small">Work you want visitors to see. Published projects show on your profile.</p></div>
        <button className="btn btn-primary" onClick={() => { setEdit({ ...BLANK }); setErr(''); }}><Plus /> Add project</button>
      </div>

      {rows.length === 0 ? <Empty icon={Layers} title="No projects yet" action={<button className="btn btn-primary" onClick={() => setEdit({ ...BLANK })}>Add your first project</button>}>Photos and a short story of past work build trust.</Empty> : (
        <div className="pf-projects">
          {rows.map((p) => (
            <div key={p.id} className="pf-proj" style={{ cursor: 'default' }}>
              <div className="im" style={p.cover_image ? { backgroundImage: `url(${p.cover_image})` } : undefined}>{!p.cover_image && <Layers />}</div>
              <div className="tx">
                <div className="row-between"><h4>{p.title}</h4><span className={`badge ${p.status === 'published' ? 'badge-green' : 'badge-outline'}`}>{p.status === 'published' ? 'Published' : 'Draft'}</span></div>
                <small>{[p.location, p.year].filter(Boolean).join(' · ')}</small>
                <div className="row mt-2" style={{ gap: 6 }}>
                  <button className="btn btn-xs btn-outline" onClick={() => { setEdit({ ...BLANK, ...p, year: p.year ?? '' }); setErr(''); }}><Edit /> Edit</button>
                  <button className="btn btn-xs btn-danger" onClick={() => setDel(p)}><Trash /> Remove</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {edit && (
        <Modal title={edit.id ? 'Edit project' : 'Add project'} onClose={() => setEdit(null)}
          footer={<><button type="button" className="btn btn-ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" form="proj-form" disabled={busy}>{busy ? <span className="spinner" /> : 'Save'}</button></>}>
          <form id="proj-form" className="stack" onSubmit={save}>
            {err && <Notice type="err">{err}</Notice>}
            <Field label="Title" required><input className="input" value={edit.title} onChange={set('title')} /></Field>
            <div className="hs-grid2">
              <Field label="Location"><input className="input" value={edit.location} onChange={set('location')} /></Field>
              <Field label="Year"><input className="input" type="number" value={edit.year} onChange={set('year')} /></Field>
            </div>
            <Field label="Description"><textarea className="textarea" rows={4} maxLength={3000} value={edit.description} onChange={set('description')} /></Field>
            <Field label="Photos" hint="The first one is the cover. Up to 12. Do not upload ID or certificate scans."><ImagePicker max={12} value={edit.images} onChange={(v) => setEdit((x) => ({ ...x, images: v }))} /></Field>
            <Field label="Visibility"><select className="select" value={edit.status} onChange={set('status')}><option value="published">Published</option><option value="draft">Draft (hidden)</option></select></Field>
          </form>
        </Modal>
      )}
      {del && (
        <Modal title="Remove this project?" onClose={() => setDel(null)}
          footer={<><button className="btn btn-ghost" onClick={() => setDel(null)}>Cancel</button><button className="btn btn-danger" disabled={busy} onClick={remove}>{busy ? <span className="spinner" /> : 'Remove'}</button></>}>
          <p><b>{del.title}</b> will be removed from your portfolio.</p>
        </Modal>
      )}
    </div>
  );
}
