import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { LoadError, PageLoader } from '../../../components/ui.jsx';
import { rupeeText, statusLabel } from '../../../utils/homeServices.js';

const Stat = ({ n, label, to, tone }) => {
  const body = <><b style={tone ? { color: tone } : undefined}>{n}</b><span>{label}</span></>;
  return to ? <Link to={to} className="hs-stat card card-p">{body}</Link> : <div className="hs-stat card card-p">{body}</div>;
};

/** Services at a glance for staff: providers, bookings, money, and what needs attention. */
export default function AdminServicesHub() {
  const [s, setS] = useState(null);
  const [rev, setRev] = useState(null);
  const [error, setError] = useState('');
  const load = () => {
    setError('');
    Promise.all([api.get('/admin/services/reports/summary').then((r) => r.data.data), api.get('/admin/services/reports/revenue').then((r) => r.data.data)])
      .then(([a, b]) => { setS(a); setRev(b); }).catch((e) => setError(errMsg(e)));
  };
  useEffect(load, []);

  if (error) return <LoadError message={error} onRetry={load} />;
  if (!s) return <PageLoader />;
  const days = Array.isArray(rev) ? rev : rev?.days || rev?.data || [];
  const by = s.home.bookings.by_status;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div><h2>Services platform</h2><p className="muted small mt-1">Professional and home services, side by side.</p></div>

      <section>
        <h3 className="mb-2">Needs attention</h3>
        <div className="hs-stats4">
          <Stat n={s.providers.pending_verification.home} label="Home applications" to="/dashboard/admin/service-divisions?division=home&status=submitted" tone={s.providers.pending_verification.home ? '#b8741a' : undefined} />
          <Stat n={s.providers.pending_verification.professional} label="Professional applications" to="/dashboard/admin/service-divisions?division=professional&status=submitted" tone={s.providers.pending_verification.professional ? '#b8741a' : undefined} />
          <Stat n={s.home.open_disputes} label="Open disputes" to="/dashboard/admin/service-bookings?dispute=open" tone={s.home.open_disputes ? '#c0392b' : undefined} />
          <Stat n={by.pending} label="Bookings awaiting providers" to="/dashboard/admin/service-bookings?status=pending" />
        </div>
      </section>

      <section>
        <h3 className="mb-2">Providers</h3>
        <div className="hs-stats4">
          <Stat n={s.providers.total} label="All providers" />
          <Stat n={`${s.providers.verified.professional} / ${s.providers.professional}`} label="Professional, approved" to="/dashboard/admin/service-divisions?division=professional" />
          <Stat n={`${s.providers.verified.home} / ${s.providers.home}`} label="Home, approved" to="/dashboard/admin/service-divisions?division=home" />
          <Stat n={s.professional.enquiries} label="Professional enquiries" />
        </div>
      </section>

      <section>
        <h3 className="mb-2">Home bookings</h3>
        <div className="hs-stats4">
          {['pending', 'accepted', 'assigned', 'in_progress', 'completed', 'cancelled', 'rejected'].map((k) => <Stat key={k} n={by[k]} label={statusLabel(k)[0]} to={`/dashboard/admin/service-bookings?status=${k}`} />)}
          <Stat n={s.reviews} label="Reviews showing" />
        </div>
      </section>

      <section>
        <h3 className="mb-2">Money recorded</h3>
        <div className="hs-stats4">
          <Stat n={rupeeText(s.revenue.collected)} label="Collected" />
          <Stat n={rupeeText(s.revenue.refunded)} label="Refunded" />
          <Stat n={rupeeText(s.revenue.net)} label="Net" />
        </div>
        <p className="tiny muted mt-2">Payments are recorded by providers after the service. RNI takes no online payment yet.</p>
        {days.length > 0 && (
          <div className="card card-p mt-3"><h4>Last 30 days</h4>
            <div className="mt-2">{days.map((d) => <div key={d.day || d.date} className="hs-line"><span>{d.day || d.date}</span><b>{rupeeText(d.net ?? d.collected ?? d.charge ?? 0)}</b></div>)}</div>
          </div>
        )}
      </section>

      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Link className="btn btn-outline btn-sm" to="/dashboard/admin/service-bookings">All bookings</Link>
        <Link className="btn btn-outline btn-sm" to="/dashboard/admin/service-divisions">Providers by division</Link>
        <Link className="btn btn-outline btn-sm" to="/dashboard/admin/service-categories">Categories</Link>
        <Link className="btn btn-ghost btn-sm" to="/dashboard/admin/services">Service listings</Link>
      </div>
    </div>
  );
}
