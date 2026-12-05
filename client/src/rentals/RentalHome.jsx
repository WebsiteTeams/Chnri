import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { Empty, LoadError, SkeletonGrid } from '../components/ui.jsx';
import { Building, Plus } from '../components/Icons.jsx';
import { BED_STATUS, PROPERTY_STATUS, occupancy, typeLabel } from '../utils/rental.js';
import { useLoad } from './forms.jsx';

const TODO = [
  ['open_enquiries', 'Open enquiries', '/rentals/leads'], ['overdue_follow_ups', 'Overdue follow-ups', '/rentals/leads?view=table&due=overdue&sort=follow_up'],
  ['upcoming_visits', 'Visits scheduled', '/rentals/leads?view=agenda'], ['current_tenants', 'Current tenants', '/rentals/bookings?view=current'],
  ['move_ins_due', 'Move-ins within 7 days', '/rentals/bookings?view=bookings'], ['move_outs_due', 'Move-outs within 7 days', '/rentals/bookings?view=notice'],
];

function Today({ orgId }) {
  const { data } = useLoad(`/rentals/organizations/${orgId}/today`);
  const rows = TODO.filter(([k]) => data?.data[k] !== undefined);
  if (!rows.length) return null;
  return <div className="rn-cards">{rows.map(([k, label, to]) => <Link key={k} to={to} className={`card card-hover rn-card ${k === 'overdue_follow_ups' && data.data[k] ? 'rn-overdue' : ''}`}><b>{data.data[k]}</b><span>{label}</span></Link>)}</div>;
}

export const BedBar = ({ counts }) => (
  <div className="rn-bar" role="img" aria-label={Object.entries(BED_STATUS).map(([k, label]) => `${counts[k]} ${label}`).join(', ')}>
    {Object.keys(BED_STATUS).filter((k) => counts[k]).map((k) => <i key={k} className={`rn-${k}`} style={{ flexGrow: counts[k] }} />)}
  </div>
);

export default function RentalHome() {
  const { org } = useOutletContext();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get(`/rentals/organizations/${org.id}/summary`)
    .then((r) => { setData(r.data); setError(''); }).catch((e) => setError(errMsg(e))), [org.id]);
  useEffect(() => { setData(null); load(); }, [load]);

  if (error && !data) return <LoadError title="We could not load the dashboard" message={error} onRetry={load} />;
  if (!data) return <SkeletonGrid count={4} />;
  const { totals, properties } = data;
  const canAdd = org.permissions.includes('property.create');

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between">
        <div><h2>{org.name}</h2><p className="muted small">{org.all_properties ? 'All properties' : 'Properties assigned to you'}</p></div>
        {canAdd && <Link to="/rentals/properties/new" className="btn btn-primary"><Plus /> Add property</Link>}
      </div>
      <Today orgId={org.id} />
      <div className="rn-cards">
        {[['Properties', totals.properties], ['Floors', totals.floors], ['Rooms', totals.rooms], ['Beds', totals.beds]].map(([label, n]) => <div key={label} className="card rn-card"><b>{n}</b><span>{label}</span></div>)}
        {Object.entries(BED_STATUS).map(([k, label]) => <div key={k} className="card rn-card"><b><i className={`rn-dot rn-${k}`} />{totals[k]}</b><span>{label}</span></div>)}
      </div>

      {properties.length === 0 ? (
        <Empty icon={Building} title="No properties yet" action={canAdd ? <Link to="/rentals/properties/new" className="btn btn-primary">Add your first property</Link> : null}>
          {canAdd ? 'Add a property, then its floors, rooms and beds.' : 'Ask the owner to assign a property to you.'}
        </Empty>
      ) : (
        <section className="card rn-table-wrap">
          <table className="tbl rn-tbl">
            <thead><tr><th>Property</th><th>Status</th><th>Rooms</th><th>Beds</th><th>Bed status</th><th>Occupancy</th></tr></thead>
            <tbody>
              {properties.map((p) => (
                <tr key={p.id}>
                  <td><Link to={`/rentals/properties/${p.id}`} className="strong">{p.name}</Link><div className="tiny muted">{typeLabel(p.type)} · {p.address.locality}, {p.address.city}</div></td>
                  <td><span className={`badge ${PROPERTY_STATUS[p.status][1]}`}>{PROPERTY_STATUS[p.status][0]}</span></td>
                  <td>{p.counts.rooms}</td>
                  <td>{p.counts.beds}</td>
                  <td style={{ minWidth: 150 }}>{p.counts.beds ? <BedBar counts={p.counts} /> : <span className="tiny muted">No beds yet</span>}</td>
                  <td>{occupancy(p.counts) === null ? '—' : `${occupancy(p.counts)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
