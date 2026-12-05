import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Empty, LoadError, Modal, Notice, PageLoader, Pagination } from '../components/ui.jsx';
import { Clock, Edit, MapPin } from '../components/Icons.jsx';
import { PROPERTY_STATUS, SHARED_LIVING, occupancy, typeLabel } from '../utils/rental.js';
import RoomBoard from './RoomBoard.jsx';

const DETAIL_LABEL = { gender_policy: 'Open to', food_included: 'Food included', gate_closing_time: 'Gate closes', notice_period_days: 'Notice period (days)', total_units: 'Units', parking_slots: 'Parking slots' };
const DETAIL_VALUE = { male: 'Men', female: 'Women', any: 'Anyone', true: 'Yes', false: 'No' };
const shown = (v) => (v === null || v === undefined || v === '' ? 'empty' : typeof v === 'object' ? JSON.stringify(v) : String(v));

function History({ id }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get(`/rentals/properties/${id}/activity?limit=20&page=${page}`)
    .then((r) => { setData(r.data); setError(''); }).catch((e) => setError(errMsg(e))), [id, page]);
  useEffect(() => { load(); }, [load]);
  if (error) return <LoadError title="We could not load the history" message={error} onRetry={load} />;
  if (!data) return <PageLoader />;
  if (!data.data.length) return <Empty icon={Clock} title="No history yet" />;
  return (
    <section className="card card-p stack">
      <ul className="rn-history">
        {data.data.map((a) => (
          <li key={a.id}>
            <b>{a.summary}</b>
            <small>{a.actor || 'Removed account'} · {new Date(a.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</small>
            {a.changes.length > 0 && <ul>{a.changes.map((c) => <li key={c.field}>{c.field}: {shown(c.from)} → {shown(c.to)}</li>)}</ul>}
          </li>
        ))}
      </ul>
      <Pagination page={data.pagination.page} pages={data.pagination.pages} onChange={setPage} />
    </section>
  );
}

export default function RentalPropertyDetail() {
  const { id } = useParams();
  const { org, properties, reloadProperties } = useOutletContext();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.get(`/rentals/properties/${id}`).then((r) => { setData(r.data); setError(''); }).catch((e) => setError(errMsg(e))), [id]);
  useEffect(() => { setData(null); load(); }, [load]);

  if (error && !data) return <LoadError title="We could not open this property" message={error} onRetry={load} />;
  if (!data) return <PageLoader label="Loading property…" />;

  const p = data.data;
  const { permissions } = data.access;
  const can = (x) => permissions.includes(x);
  const tabs = [['rooms', 'Rooms and beds'], ['overview', 'Overview'], ...(can('activity.view') ? [['history', 'History']] : [])];
  const tab = tabs.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'rooms';

  async function act(work, message) {
    setBusy(true);
    try { await work(); toast.success(message); setConfirm(false); await load(); reloadProperties(); } catch (e) { toast.error(errMsg(e)); setConfirm(false); } finally { setBusy(false); }
  }

  const facts = [
    ['Address', [p.address.line1, p.address.locality, p.address.city, p.address.state, p.address.pincode].filter(Boolean).join(', ')],
    ...Object.entries(p.details).filter(([, v]) => v !== null).map(([k, v]) => [DETAIL_LABEL[k], DETAIL_VALUE[v] || v]),
    ['Contact', [p.contact.name, p.contact.phone, p.contact.email].filter(Boolean).join(' · ')],
    ['Managers', data.managers.map((m) => m.name).join(', ')],
    ['Amenities', p.amenities.join(', ')],
  ].filter(([, v]) => v !== '' && v !== undefined);
  const mapQuery = p.latitude !== null && p.longitude !== null ? `${p.latitude},${p.longitude}` : null;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <div>
          <div className="row wrap" style={{ gap: 8 }}>
            <h2>{p.name}</h2>
            <span className="badge badge-outline">{typeLabel(p.type)}</span>
            <span className={`badge ${PROPERTY_STATUS[p.status][1]}`}>{p.archived ? 'Archived' : PROPERTY_STATUS[p.status][0]}</span>
          </div>
          <p className="muted small">{p.address.locality}, {p.address.city}</p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          {can('property.edit') && !p.archived && (
            <>
              <select className="select rn-status" aria-label="Property status" value={p.status} disabled={busy}
                      onChange={(e) => act(() => api.put(`/rentals/properties/${id}/status`, { status: e.target.value }), 'Status updated')}>
                {Object.entries(PROPERTY_STATUS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}
              </select>
              <Link to={`/rentals/properties/${id}/edit`} className="btn btn-outline btn-sm"><Edit /> Edit</Link>
            </>
          )}
          {can('property.archive') && <button type="button" className="btn btn-outline btn-sm" onClick={() => setConfirm(true)}>{p.archived ? 'Restore' : 'Archive'}</button>}
        </div>
      </div>
      {p.archived && <Notice type="info">This property is archived and read-only.</Notice>}

      <div className="rn-cards">
        {[['Floors', p.counts.floors], ['Rooms', p.counts.rooms], ['Beds', p.counts.beds], ['Available', p.counts.available], ['Occupied', p.counts.occupied],
          ['Occupancy', occupancy(p.counts) === null ? '—' : `${occupancy(p.counts)}%`]].map(([label, n]) => <div key={label} className="card rn-card"><b>{n}</b><span>{label}</span></div>)}
      </div>

      <div className="rn-tabs" role="tablist">
        {tabs.map(([k, label]) => <button type="button" role="tab" aria-selected={tab === k} key={k} onClick={() => setParams({ tab: k }, { replace: true })}>{label}</button>)}
      </div>

      {tab === 'rooms' && <RoomBoard propertyId={id} org={data.access} properties={data.access.id === org.id ? properties : []} permissions={permissions} readOnly={p.archived} onChanged={() => { load(); reloadProperties(); }} />}
      {tab === 'history' && <History id={id} />}
      {tab === 'overview' && (
        <section className="card card-p stack">
          {p.description && <p style={{ whiteSpace: 'pre-line' }}>{p.description}</p>}
          <dl className="facts-list">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          {mapQuery && <a className="btn btn-outline btn-sm rn-self" href={`https://www.google.com/maps?q=${mapQuery}`} target="_blank" rel="noopener noreferrer"><MapPin /> Open in Google Maps</a>}
          {p.images.length > 0 && <div className="review-images">{p.images.map((src) => <a key={src} href={src} target="_blank" rel="noopener noreferrer"><img src={src} alt={p.name} loading="lazy" /></a>)}</div>}
          {SHARED_LIVING.includes(p.type) && <p className="tiny muted">This information is private to your organization. It is not published anywhere.</p>}
        </section>
      )}

      {confirm && (
        <Modal title={p.archived ? 'Restore this property?' : 'Archive this property?'} onClose={() => !busy && setConfirm(false)}
               footer={(
                 <>
                   <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
                   <button type="button" className="btn btn-primary" disabled={busy}
                           onClick={() => act(() => api.post(`/rentals/properties/${id}/${p.archived ? 'restore' : 'archive'}`), p.archived ? 'Property restored' : 'Property archived')}>
                     {p.archived ? 'Restore' : 'Archive'}
                   </button>
                 </>
               )}>
          <p>{p.archived ? 'It returns as inactive; mark it active when it is ready.' : 'It leaves your current list and becomes read-only. Nothing is deleted, and you can restore it.'}</p>
        </Modal>
      )}
    </div>
  );
}
