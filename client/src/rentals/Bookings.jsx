import { useState } from 'react';
import { Link, Navigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { useToast } from '../context/ToastContext.jsx';
import { Empty, LoadError, Pagination, SkeletonGrid } from '../components/ui.jsx';
import { Calendar, Plus } from '../components/Icons.jsx';
import { rupees } from '../utils/format.js';
import { BOOKING_STATUS, dayText } from '../utils/rentalCrm.js';
import AllocateDialog from './AllocateDialog.jsx';
import { CancelBookingDialog, CheckInDialog, MoveOutDialog, NoticeDialog } from './StayActions.jsx';
import { useLoad } from './forms.jsx';

const VIEWS = [['bookings', 'Open bookings', 'booking.view'], ['current', 'Living now', 'tenant.view'], ['notice', 'Under notice', 'tenant.view'], ['ended', 'Moved out', 'tenant.view'], ['all', 'All bookings', 'booking.view']];

export default function Bookings() {
  const { org, properties, reloadProperties } = useOutletContext();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState(null);
  const can = (p) => org.permissions.includes(p);
  const tabs = VIEWS.filter(([, , p]) => can(p));
  const view = tabs.find(([k]) => k === params.get('view'))?.[0] || tabs[0]?.[0];
  const page = Number(params.get('page')) || 1;
  const isBooking = view === 'bookings' || view === 'all';
  const base = `/rentals/organizations/${org.id}`;
  const { data, error, reload } = useLoad(!view ? null : isBooking
    ? `${base}/bookings?limit=20&page=${page}${view === 'bookings' ? '&status=confirmed' : ''}`
    : `${base}/stays?limit=20&page=${page}&view=${view}`);

  if (!view) return <Navigate to="/rentals" replace />;
  const done = async (message) => { toast.success(message); setDialog(null); reload(); reloadProperties(); };
  const shared = { org, onClose: () => setDialog(null), onDone: done };
  const money = can('pricing.view');
  const tenantLink = (row) => (can('tenant.view') ? <Link className="strong" to={`/rentals/tenants/${row.tenant_id}`}>{row.tenant_name}</Link> : <b>{row.tenant_name}</b>);
  const button = (label, kind, row) => <button type="button" className="btn btn-sm btn-outline" onClick={() => setDialog({ kind, row })}>{label}</button>;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <h2>Bookings and stays</h2>
        {(can('booking.manage') || can('tenant.manage')) && (
          <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'new' })}><Plus /> {can('booking.manage') ? 'New booking' : 'Move someone in'}</button>
        )}
      </div>
      <div className="rn-tabs" role="tablist">
        {tabs.map(([k, label]) => <button type="button" role="tab" key={k} aria-selected={view === k} onClick={() => setParams({ view: k }, { replace: true })}>{label}</button>)}
      </div>
      {error ? <LoadError message={error} onRetry={reload} /> : !data ? <SkeletonGrid count={3} cols="g-3" />
        : data.data.length === 0 ? <Empty icon={Calendar} title={view === 'bookings' ? 'No open bookings' : 'Nothing here'} />
          : (
            <section className="card rn-table-wrap">
              <table className="tbl rn-tbl">
                <thead>
                  <tr>
                    <th>Tenant</th><th>Bed</th><th>{isBooking ? 'Move-in' : view === 'ended' ? 'Left on' : view === 'notice' ? 'Leaving on' : 'Since'}</th>
                    {money && <th>Rent</th>}<th>Status</th><th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {data.data.map((row) => (
                    <tr key={row.id}>
                      <td>{tenantLink(row)}</td>
                      <td>{isBooking ? `${row.property_name} · Room ${row.room_number ?? '—'} · Bed ${row.bed_number ?? '—'}` : row.label}</td>
                      <td>{dayText(isBooking ? row.move_in_date : view === 'ended' ? row.end_date : view === 'notice' ? row.expected_move_out : row.start_date)}
                        {isBooking && row.due && <div><span className="badge badge-amber">Due</span></div>}</td>
                      {money && <td>{row.rent !== null && row.rent !== undefined ? rupees(row.rent) : '—'}{isBooking && row.token_amount ? <div className="tiny muted">Token {rupees(row.token_amount)}</div> : null}</td>}
                      <td>{isBooking
                        ? <span className={`badge ${BOOKING_STATUS[row.status][1]}`} title={row.cancel_reason}>{BOOKING_STATUS[row.status][0]}</span>
                        : <span className={`badge ${row.status === 'active' ? (row.expected_move_out ? 'badge-amber' : 'badge-green') : 'badge-outline'}`}>{row.status === 'active' ? (row.expected_move_out ? 'Under notice' : 'Living here') : row.end_reason === 'transferred' ? 'Transferred' : 'Moved out'}</span>}</td>
                      <td>
                        <div className="row wrap" style={{ gap: 6 }}>
                          {isBooking && row.status === 'confirmed' && can('tenant.manage') && button('Move in', 'checkin', row)}
                          {isBooking && row.status === 'confirmed' && can('booking.manage') && button('Cancel', 'cancel', row)}
                          {!isBooking && row.status === 'active' && can('tenant.manage') && <>{button('Notice', 'notice', row)}{button('Move out', 'moveout', row)}</>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
      {data && <Pagination page={data.pagination.page} pages={data.pagination.pages} onChange={(n) => setParams({ view, page: String(n) })} />}
      {dialog?.kind === 'new' && <AllocateDialog {...shared} properties={properties} mode={can('booking.manage') ? 'book' : 'move'} />}
      {dialog?.kind === 'checkin' && <CheckInDialog {...shared} booking={dialog.row} />}
      {dialog?.kind === 'cancel' && <CancelBookingDialog {...shared} booking={dialog.row} />}
      {dialog?.kind === 'notice' && <NoticeDialog {...shared} stay={dialog.row} />}
      {dialog?.kind === 'moveout' && <MoveOutDialog {...shared} stay={dialog.row} />}
    </div>
  );
}
