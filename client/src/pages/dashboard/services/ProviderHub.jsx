import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { LoadError, Modal, Notice, PageLoader } from '../../../components/ui.jsx';
import { Briefcase, Wrench } from '../../../components/Icons.jsx';
import { chip } from '../../../components/services/FormKit.jsx';

const NEXT = {
  professional: {
    draft: 'Complete your portfolio, then submit your documents for verification.',
    submitted: 'RNI is reviewing your details. You can keep editing your portfolio.',
    under_review: 'RNI is reviewing your details. You can keep editing your portfolio.',
    active: 'Approved. Publish your portfolio to appear in search.',
    rejected: 'RNI asked for changes. Open Verification to see what to fix.',
    suspended: 'Your professional profile is suspended. Contact support.',
  },
  home: {
    draft: 'Build your business and services, then submit for review.',
    submitted: 'RNI is reviewing your application. You can keep building your business.',
    active: 'Approved. Publish your business so customers can book.',
    rejected: 'RNI asked for changes. Fix the items below and submit again.',
    suspended: 'Your home services account is suspended. Contact support.',
  },
};

/** /dashboard/provider — the provider's home: both divisions, their state and what to do next. */
export default function ProviderHub() {
  const toast = useToast();
  const [s, setS] = useState(null);
  const [home, setHome] = useState(null); // verification status for the home division
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState('');
  const [drop, setDrop] = useState(null);

  const load = useCallback(() => {
    setFailed('');
    return api.get('/service-providers/me').then(async ({ data }) => {
      setS(data.data);
      if (data.data.divisions.includes('home')) api.get('/service-verification/status').then((r) => setHome(r.data.data.home)).catch(() => {});
    }).catch((e) => setFailed(errMsg(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function add(division) {
    setBusy(division);
    try { await api.post('/service-providers/me/divisions', { division }); toast.success(division === 'home' ? 'Home services added' : 'Professional services added'); await load(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(''); }
  }
  async function remove() {
    setBusy('drop');
    try { await api.delete(`/service-providers/me/divisions/${drop}`); toast.success('Removed'); setDrop(null); await load(); } catch (e) { toast.error(errMsg(e)); setDrop(null); } finally { setBusy(''); }
  }
  async function submitHome() {
    setBusy('submit');
    try { await api.post('/service-verification/divisions/home/submit'); toast.success('Submitted for review'); await load(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(''); }
  }

  if (failed) return <LoadError message={failed} onRetry={load} />;
  if (!s) return <PageLoader />;
  const has = (d) => s.divisions.includes(d);
  const st = s.division_status;
  const missing = ['professional', 'home'].filter((d) => !has(d));

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div><h2>Services</h2><p className="muted small mt-1">One account, one or both kinds of work. Each is verified and run separately.</p></div>
      {!s.account.can_publish && <Notice type="info">Your account is waiting for approval or is restricted, so nothing you publish is visible yet. <Link to="/dashboard/service/verification" className="strong">Check verification</Link></Notice>}

      <div className="hs-hubgrid">
        {has('professional') && (
          <section className="card card-p">
            <div className="row-between"><h3><Briefcase width={20} height={20} /> Professional services</h3><span className={`badge ${chip(st.professional)[1]}`}>{chip(st.professional)[0]}</span></div>
            <p className="small muted mt-2">{NEXT.professional[st.professional] || ''}</p>
            <div className="hs-stats">
              <div><b>{s.professional?.new_enquiries || 0}</b><span>New enquiries</span></div>
              <div><b>{s.professional?.projects || 0}</b><span>Projects</span></div>
              <div><b>{chip(s.professional?.portfolio_status)[0]}</b><span>Portfolio</span></div>
            </div>
            <div className="row mt-3" style={{ gap: 8, flexWrap: 'wrap' }}>
              <Link className="btn btn-primary btn-sm" to="/dashboard/provider/portfolio">Edit portfolio</Link>
              <Link className="btn btn-outline btn-sm" to="/dashboard/provider/projects">Projects</Link>
              <Link className="btn btn-outline btn-sm" to="/dashboard/leads">Enquiries</Link>
              <Link className="btn btn-outline btn-sm" to="/dashboard/service/verification">Verification</Link>
              {s.professional?.slug && s.professional.portfolio_status === 'published' && <Link className="btn btn-ghost btn-sm" to={`/professionals/${s.professional.slug}`} target="_blank">View public page</Link>}
            </div>
            {s.divisions.length > 1 && ['none', 'draft', 'rejected'].includes(st.professional) && <button className="btn btn-ghost btn-sm mt-2" onClick={() => setDrop('professional')}>Remove this division</button>}
          </section>
        )}

        {has('home') && (
          <section className="card card-p">
            <div className="row-between"><h3><Wrench width={20} height={20} /> Home services</h3><span className={`badge ${chip(st.home)[1]}`}>{chip(st.home)[0]}</span></div>
            <p className="small muted mt-2">{NEXT.home[st.home] || ''}</p>
            {s.verification.home_reason && st.home === 'rejected' && <Notice type="err">{s.verification.home_reason}</Notice>}
            <div className="hs-stats">
              <div><b>{s.home?.pending_bookings || 0}</b><span>Awaiting you</span></div>
              <div><b>{s.home?.active_services || 0}</b><span>Active services</span></div>
              <div><b>{chip(s.home?.business_status)[0]}</b><span>Business</span></div>
            </div>
            {home && ['draft', 'rejected'].includes(home.status) && (
              <div className="mt-3">
                {home.blockers.length > 0
                  ? <Notice type="info"><b>To submit for review:</b><ul style={{ margin: '6px 0 0 18px' }}>{home.blockers.map((b) => <li key={b}>{b}</li>)}</ul><Link to="/dashboard/service/verification" className="strong">Upload documents</Link></Notice>
                  : <button className="btn btn-primary btn-sm" disabled={busy === 'submit'} onClick={submitHome}>{busy === 'submit' ? <span className="spinner" /> : 'Submit for review'}</button>}
              </div>
            )}
            <div className="row mt-3" style={{ gap: 8, flexWrap: 'wrap' }}>
              <Link className="btn btn-primary btn-sm" to="/dashboard/provider/bookings">Bookings{s.home?.pending_bookings ? ` (${s.home.pending_bookings})` : ''}</Link>
              <Link className="btn btn-outline btn-sm" to="/dashboard/provider/business">Business</Link>
              <Link className="btn btn-outline btn-sm" to="/dashboard/provider/home-services">Services</Link>
              {s.home?.slug && s.home.business_status === 'published' && <Link className="btn btn-ghost btn-sm" to={`/services/home/${s.home.slug}`} target="_blank">View public page</Link>}
            </div>
            {s.divisions.length > 1 && ['none', 'draft', 'rejected'].includes(st.home) && <button className="btn btn-ghost btn-sm mt-2" onClick={() => setDrop('home')}>Remove this division</button>}
          </section>
        )}

        {missing.map((d) => (
          <section key={d} className="card card-p hs-add">
            <h3>{d === 'home' ? <Wrench width={20} height={20} /> : <Briefcase width={20} height={20} />} {d === 'home' ? 'Add home services' : 'Add professional services'}</h3>
            <p className="small muted mt-2">{d === 'home' ? 'Take bookings for repairs, cleaning and upkeep. Verified separately.' : 'Show a portfolio and receive enquiries. Verified separately.'}</p>
            <button className="btn btn-outline btn-sm mt-3" disabled={busy === d} onClick={() => add(d)}>{busy === d ? <span className="spinner" /> : 'Add'}</button>
          </section>
        ))}
      </div>

      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Link className="btn btn-ghost btn-sm" to="/dashboard/provider/reviews">Reviews</Link>
        <Link className="btn btn-ghost btn-sm" to="/dashboard/services">My service listings</Link>
      </div>

      {drop && (
        <Modal title="Remove this division?" onClose={() => setDrop(null)}
          footer={<><button className="btn btn-ghost" onClick={() => setDrop(null)}>Cancel</button><button className="btn btn-danger" disabled={busy === 'drop'} onClick={remove}>Remove</button></>}>
          <p>You can add it again later. Your other division is not affected.</p>
        </Modal>
      )}
    </div>
  );
}
