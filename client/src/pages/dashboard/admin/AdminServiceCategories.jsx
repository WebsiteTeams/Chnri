import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, Field, LoadError, Modal, Notice, SkeletonGrid } from '../../../components/ui.jsx';
import { Edit, Plus, Trash } from '../../../components/Icons.jsx';

const BLANK = { division: 'professional', key: '', label: '', description: '', order: 0, active: true };

/** The categories each division uses. A key is what portfolios and businesses refer to, so it cannot change. */
export default function AdminServiceCategories() {
  const toast = useToast();
  const [division, setDivision] = useState('professional');
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState('');
  const [edit, setEdit] = useState(null);
  const [del, setDel] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setFailed('');
    return api.get('/service-categories', { params: { include_inactive: 1 } }).then((r) => setRows(r.data.data)).catch((e) => setFailed(errMsg(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function save(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const body = { label: edit.label, description: edit.description || undefined, order: Number(edit.order) || 0, active: edit.active };
      if (edit.id) await api.put(`/service-categories/${edit.id}`, body); else await api.post('/service-categories', { ...body, division: edit.division, key: edit.key });
      toast.success('Category saved'); setEdit(null); await load();
    } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true);
    try { await api.delete(`/service-categories/${del.id}`); toast.success('Category removed'); setDel(null); await load(); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  }

  if (failed) return <LoadError message={failed} onRetry={load} />;
  if (!rows) return <SkeletonGrid count={4} cols="g-2" />;
  const shown = rows.filter((r) => r.division === division);
  const set = (k) => (e) => setEdit((x) => ({ ...x, [k]: e.target.value }));

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div><h2>Service categories</h2><p className="muted small mt-1">What providers choose from and customers filter by. Switch one off to hide it without losing existing links.</p></div>
        <button className="btn btn-primary" onClick={() => { setEdit({ ...BLANK, division }); setErr(''); }}><Plus /> Add category</button>
      </div>
      <div className="pills">
        <button className={`pill ${division === 'professional' ? 'on' : ''}`} onClick={() => setDivision('professional')}>Professional</button>
        <button className={`pill ${division === 'home' ? 'on' : ''}`} onClick={() => setDivision('home')}>Home services</button>
      </div>

      {shown.length === 0 ? <Empty title="No categories">Add the first one.</Empty> : (
        <div className="stack" style={{ gap: 8 }}>
          {shown.map((c) => (
            <div key={c.id} className="card card-p row-between" style={{ gap: 12, flexWrap: 'wrap' }}>
              <div><b>{c.label}</b> <span className="tiny muted">· {c.key} · order {c.order}</span>{c.description && <div className="small muted">{c.description}</div>}</div>
              <div className="row" style={{ gap: 6 }}>
                <span className={`badge ${c.active ? 'badge-green' : 'badge-outline'}`}>{c.active ? 'Active' : 'Off'}</span>
                <button className="btn btn-xs btn-outline" onClick={() => { setEdit({ ...c }); setErr(''); }}><Edit /> Edit</button>
                <button className="btn btn-xs btn-danger" onClick={() => { setDel(c); setErr(''); }}><Trash /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      {edit && (
        <Modal title={edit.id ? 'Edit category' : 'Add category'} onClose={() => setEdit(null)}
          footer={<><button type="button" className="btn btn-ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" form="cat-form" disabled={busy}>{busy ? <span className="spinner" /> : 'Save'}</button></>}>
          <form id="cat-form" className="stack" onSubmit={save}>
            {err && <Notice type="err">{err}</Notice>}
            {!edit.id && <Field label="Division"><select className="select" value={edit.division} onChange={set('division')}><option value="professional">Professional</option><option value="home">Home services</option></select></Field>}
            {!edit.id && <Field label="Key" required hint="Lowercase letters, numbers and underscores. Cannot be changed later."><input className="input" value={edit.key} onChange={set('key')} placeholder="solar_installer" /></Field>}
            <Field label="Name" required><input className="input" value={edit.label} onChange={set('label')} /></Field>
            <Field label="Description"><input className="input" maxLength={300} value={edit.description || ''} onChange={set('description')} /></Field>
            <Field label="Order"><input className="input" type="number" min="0" value={edit.order} onChange={set('order')} /></Field>
            <label className="checkline"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit((x) => ({ ...x, active: e.target.checked }))} /> Active</label>
          </form>
        </Modal>
      )}
      {del && (
        <Modal title={`Remove ${del.label}?`} onClose={() => setDel(null)}
          footer={<><button className="btn btn-ghost" onClick={() => setDel(null)}>Cancel</button><button className="btn btn-danger" disabled={busy} onClick={remove}>{busy ? <span className="spinner" /> : 'Remove'}</button></>}>
          {err && <Notice type="err">{err}</Notice>}
          <p>If portfolios use it, switch it off instead.</p>
        </Modal>
      )}
    </div>
  );
}
