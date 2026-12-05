import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Empty, LoadError, SkeletonGrid } from '../../components/ui.jsx';
import { timeAgo, titleCase, LEAD_STATUS } from '../../utils/format.js';
import { LIFECYCLE } from '../../utils/serviceProvider.js';
import { Wrench, Inbox, Check, Clock, Phone, Shield, Plus, ArrowRight, Settings } from '../../components/Icons.jsx';

/** The service provider's dashboard home. */
export default function ServiceOverview() {
  const { user } = useAuth();
  const [d, setD] = useState(null);
  const [failed, setFailed] = useState('');

  const load = useCallback(() => {
    setFailed(''); setD(null);
    api.get('/service-provider/dashboard').then((r) => setD(r.data.data)).catch((e) => setFailed(errMsg(e, 'Your dashboard could not be loaded')));
  }, []);
  useEffect(load, [load]);

  if (failed) return <LoadError title="We could not load your dashboard" message={failed} onRetry={load} />;
  if (!d) return <SkeletonGrid count={8} />;

  const { services, enquiries, verification, recent } = d;
  const [label, cls, help] = LIFECYCLE[verification.status] || LIFECYCLE.draft;
  const kpis = [
    ['Total services', services.total, Wrench, '/dashboard/services'],
    ['Active services', services.active, Check, '/dashboard/services'],
    ['Inactive services', services.inactive, Clock, '/dashboard/services'],
    ['Total enquiries', enquiries.total, Inbox, '/dashboard/leads'],
    ['New enquiries', enquiries.new, Inbox, '/dashboard/leads'],
    ['Contacted leads', enquiries.contacted, Phone, '/dashboard/leads'],
    ['Converted leads', enquiries.converted, Check, '/dashboard/leads'],
  ];
  const stage = (s) => LEAD_STATUS?.[s]?.label || titleCase(s.replace(/-/g, ' '));
  const links = [
    ['Verification', '/dashboard/service/verification', Shield],
    ['My services', '/dashboard/services', Wrench],
    ...(verification.can_publish ? [['Add new service', '/dashboard/service/new', Plus]] : []),
    ['Enquiries and leads', '/dashboard/leads', Inbox],
    ['Profile and business', '/dashboard/profile', Settings],
  ];

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div>
        <h2>Welcome, {user.name}</h2>
        <p className="muted small mt-1">Your services and the enquiries they bring in.</p>
      </div>

      <div className="card card-p row-between" style={{ flexWrap: 'wrap', gap: 14 }}>
        <div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <b>Verification</b> <span className={`badge ${cls}`}>{label}</span>
            {verification.verified && <span className="badge badge-green"><Shield style={{ width: 11, height: 11 }} /> Verified badge shown</span>}
          </div>
          <p className="small muted mt-1">
            {verification.category ? `${verification.category}. ` : ''}
            {verification.can_publish && !verification.verified ? 'Your account can publish. The verified badge appears once your verification application is approved.' : help}
          </p>
        </div>
        <Link to="/dashboard/service/verification" className="btn btn-dark btn-sm">{verification.status === 'draft' ? 'Complete verification' : 'View details'} <ArrowRight /></Link>
      </div>

      <div className="grid g-4">
        {kpis.map(([name, value, Icon, to]) => (
          <Link key={name} to={to} className="card card-p card-hover">
            <Icon style={{ width: 18, height: 18, color: 'var(--navy-700)' }} />
            <div style={{ fontSize: '1.7rem', fontWeight: 800 }}>{value}</div>
            <div className="tiny muted">{name}</div>
          </Link>
        ))}
      </div>

      <div className="pills" style={{ flexWrap: 'wrap' }}>
        {links.map(([name, to, Icon]) => <Link key={to} to={to} className="pill row" style={{ gap: 6 }}><Icon style={{ width: 14, height: 14 }} /> {name}</Link>)}
      </div>

      {recent.length === 0 ? (
        <Empty icon={Inbox} title="No enquiries yet">Enquiries from your service pages appear here and in Leads.</Empty>
      ) : (
        <div className="card card-p">
          <div className="row-between mb-2"><h3>Latest enquiries</h3><Link to="/dashboard/leads" className="small strong">All leads</Link></div>
          <ul className="stack" style={{ gap: 10 }}>
            {recent.map((l) => (
              <li key={l.id} className="row-between" style={{ borderBottom: '1px solid var(--line-2)', paddingBottom: 8, gap: 12, flexWrap: 'wrap' }}>
                <div><div className="small strong">{l.name}</div><div className="tiny muted">{l.service || 'Removed service'}</div></div>
                <div className="row" style={{ gap: 8 }}><span className="badge badge-outline">{stage(l.status)}</span><span className="tiny muted">{timeAgo(l.created_at)}</span></div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
