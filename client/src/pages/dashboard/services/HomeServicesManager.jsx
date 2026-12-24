import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, Field, LoadError, Modal, Notice, SkeletonGrid } from '../../../components/ui.jsx';
import ImagePicker from '../../../components/ImagePicker.jsx';
import { TagsInput } from '../../../components/services/FormKit.jsx';
import { Edit, Plus, Trash, Wrench } from '../../../components/Icons.jsx';
import { priceLabel } from '../../../utils/homeServices.js';

const BLANK = { title: '', category_key: '', description: '', inclusions: [], images: [], model: 'fixed', amount: '', unit_label: '', min_qty: '', max_qty: '', duration_minutes: 60, status: 'active' };
const toForm = (s) => ({ ...BLANK, title: s.title, category_key: s.category_key, description: s.description, inclusions: s.inclusions, images: s.images, model: s.pricing.model, amount: s.pricing.amount, unit_label: s.pricing.unit_label || '', min_qty: s.pricing.min_qty, max_qty: s.pricing.max_qty, duration_minutes: s.duration_minutes, status: s.status, id: s.id });
const toBody = (e) => ({
  title: e.title, category_key: e.category_key, description: e.description, inclusions: e.inclusions, images: e.images, duration_minutes: Number(e.duration_minutes), status: e.status,
  pricing: { model: e.model, amount: Number(e.amount), unit_label: e.unit_label || undefined, ...(e.model !== 'fixed' ? { min_qty: e.min_qty ? Number(e.min_qty) : undefined, max_qty: e.max_qty ? Number(e.max_qty) : undefined } : {}) },
});

/** The services a home business sells, with their prices. */
export default function HomeServicesManager() {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [cats, setCats] = useState([]);
  const [failed, setFailed] = useState('');
  const [edit, setEdit] = useState(null);
  const [del, setDel] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setFailed('');
    return Promise.all([
      api.get('/home-services/me/services').then((r) => r.data.data),
      api.get('/service-categories', { params: { division: 'home' } }).then((r) => r.data.data),
    ]).then(([s, c]) => { setRows(s); setCats(c); }).catch((e) => setFailed(errMsg(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function save(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      if (edit.id) await api.put(`/home-services/me/services/${edit.id}`, toBody(edit)); else await api.post('/home-services/me/services', toBody(edit));
      toast.success('Service saved'); setEdit(null); await load();
    } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true);
    try { await api.delete(`/home-services/me/services/${del.id}`); toast.success('Service removed'); setDel(null); await load(); } catch (x) { toast.error(errMsg(x)); } finally { setBusy(false); }
  }
  async function flip(s) {
    try { await api.put(`/home-services/me/services/${s.id}`, { status: s.status === 'active' ? 'inactive' : 'active' }); await load(); } catch (x) { toast.error(errMsg(x)); }
  }

  if (failed) return <LoadError message={failed} onRetry={load} />;
  if (!rows) return <SkeletonGrid count={3} cols="g-2" />;
  const set = (k) => (e) => setEdit((x) => ({ ...x, [k]: e.target.value }));
  const label = (k) => cats.find((c) => c.key === k)?.label || k;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div><Link to="/dashboard/provider/business" className="small muted">← Business</Link><h2 className="mt-1">Services and prices</h2><p className="muted small">Customers book these. A price is fixed at the moment they book.</p></div>
        <button className="btn btn-primary" onClick={() => { setEdit({ ...BLANK }); setErr(''); }}><Plus /> Add service</button>
      </div>

      {rows.length === 0 ? <Empty icon={Wrench} title="No services yet" action={<button className="btn btn-primary" onClick={() => setEdit({ ...BLANK })}>Add your first service</button>}>You need at least one active service to publish your business.</Empty> : (
        <div className="stack" style={{ gap: 10 }}>
          {rows.map((s) => (
            <div key={s.id} className="card card-p hs-svc" style={{ alignItems: 'center' }}>
              {s.images[0] && <img src={s.images[0]} alt="" />}
              <div className="grow"><h4>{s.title}</h4><p className="small muted">{label(s.category_key)} · {s.duration_minutes} min</p><p className="strong">{priceLabel(s.pricing)}{s.pricing.model !== 'fixed' ? ` (${s.pricing.min_qty}–${s.pricing.max_qty})` : ''}</p></div>
              <div className="act">
                <span className={`badge ${s.status === 'active' ? 'badge-green' : 'badge-outline'}`}>{s.status === 'active' ? 'Active' : 'Inactive'}</span>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <button className="btn btn-xs btn-outline" onClick={() => { setEdit(toForm(s)); setErr(''); }}><Edit /> Edit</button>
                  <button className="btn btn-xs btn-outline" onClick={() => flip(s)}>{s.status === 'active' ? 'Deactivate' : 'Activate'}</button>
                  <button className="btn btn-xs btn-danger" onClick={() => setDel(s)}><Trash /></button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {edit && (
        <Modal title={edit.id ? 'Edit service' : 'Add service'} onClose={() => setEdit(null)}
          footer={<><button type="button" className="btn btn-ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" form="svc-form" disabled={busy}>{busy ? <span className="spinner" /> : 'Save'}</button></>}>
          <form id="svc-form" className="stack" onSubmit={save}>
            {err && <Notice type="err">{err}</Notice>}
            <Field label="Service name" required><input className="input" value={edit.title} onChange={set('title')} placeholder="e.g. AC deep cleaning" /></Field>
            <Field label="Category" required><select className="select" value={edit.category_key} onChange={set('category_key')}><option value="">Choose</option>{cats.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></Field>
            <Field label="Description"><textarea className="textarea" rows={3} maxLength={3000} value={edit.description} onChange={set('description')} /></Field>
            <Field label="What is included"><TagsInput value={edit.inclusions} onChange={(v) => setEdit((x) => ({ ...x, inclusions: v }))} max={15} placeholder="e.g. Filter cleaning" /></Field>
            <div className="hs-grid2">
              <Field label="Pricing"><select className="select" value={edit.model} onChange={set('model')}><option value="fixed">Fixed price per job</option><option value="hourly">Per hour</option><option value="per_unit">Per unit (sq ft, point…)</option></select></Field>
              <Field label="Price (₹)" required><input className="input" type="number" min="1" value={edit.amount} onChange={set('amount')} /></Field>
              {edit.model === 'per_unit' && <Field label="Unit name"><input className="input" placeholder="sq ft" value={edit.unit_label} onChange={set('unit_label')} /></Field>}
              {edit.model !== 'fixed' && <><Field label="Minimum"><input className="input" type="number" min="1" value={edit.min_qty} onChange={set('min_qty')} /></Field><Field label="Maximum"><input className="input" type="number" min="1" value={edit.max_qty} onChange={set('max_qty')} /></Field></>}
              <Field label="Typical duration (minutes)"><input className="input" type="number" min="15" step="15" value={edit.duration_minutes} onChange={set('duration_minutes')} /></Field>
              <Field label="Status"><select className="select" value={edit.status} onChange={set('status')}><option value="active">Active</option><option value="inactive">Inactive</option></select></Field>
            </div>
            <Field label="Photos"><ImagePicker max={8} value={edit.images} onChange={(v) => setEdit((x) => ({ ...x, images: v }))} /></Field>
          </form>
        </Modal>
      )}
      {del && (
        <Modal title="Remove this service?" onClose={() => setDel(null)}
          footer={<><button className="btn btn-ghost" onClick={() => setDel(null)}>Cancel</button><button className="btn btn-danger" disabled={busy} onClick={remove}>{busy ? <span className="spinner" /> : 'Remove'}</button></>}>
          <p><b>{del.title}</b> will stop being bookable. Past bookings keep their price and title.</p>
        </Modal>
      )}
    </div>
  );
}
