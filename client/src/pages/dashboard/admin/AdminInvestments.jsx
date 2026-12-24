// Admin: investment role approvals, legal gates and wording, audit trail.
import { useEffect, useState } from 'react';
import api, { apiBase, errMsg, TOKEN_KEY } from '../../../api/client.js';
import AdminAgreements from './AdminAgreements.jsx';
import AdminInvestmentOverview from './AdminInvestmentOverview.jsx';
import AdminPayments from './AdminPayments.jsx';
import AdminComplaints from './AdminComplaints.jsx';
import AdminMicrosites from './AdminMicrosites.jsx';
import { DOC_KIND_LABEL, FREQUENCY_LABEL, MODEL_LABEL, OPP_STATUS, paiseLabel, termsLine } from '../../../utils/investment.js';
import { Empty, LoadError, Notice, PageLoader, Pagination } from '../../../components/ui.jsx';
import { shortDate } from '../../../utils/format.js';

const ROLE_TABS = [['investor', 'Investors'], ['provider', 'Providers'], ['consultant', 'Consultants']];
const STATUSES = [['pending', 'Pending'], ['changes_requested', 'Changes requested'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['suspended', 'Suspended']];
const ACTIONS = {
  pending: [['approve', 'Approve'], ['request_changes', 'Ask for changes', true], ['reject', 'Reject', true]],
  changes_requested: [['reject', 'Reject', true]],
  approved: [['suspend', 'Suspend', true]],
  suspended: [['reinstate', 'Reinstate']],
  rejected: [['reinstate', 'Approve after all']],
};

function KycLink({ userId }) {
  const [docs, setDocs] = useState(null);
  const load = () => api.get(`/admin/investments/kyc/${userId}`).then((r) => setDocs(r.data.data)).catch(() => setDocs([]));
  if (!docs) return <button className="btn btn-xs btn-outline" onClick={load}>Verification papers</button>;
  if (!docs.length) return <span className="muted tiny">No papers uploaded</span>;
  const review = async (d, status) => {
    let note; if (status === 'rejected') { note = window.prompt('Why is this paper rejected?'); if (!note?.trim()) return; }
    try { await api.post(`/admin/investments/documents/${d.id}/review`, { status, note: note?.trim() }); load(); } catch (e) { window.alert(errMsg(e)); }
  };
  return (
    <ul className="tiny" style={{ paddingLeft: 14, margin: '4px 0 0' }}>
      {docs.map((d) => (
        <li key={d.id}>{DOC_KIND_LABEL[d.kind]} ({d.status}) <button className="btn btn-xs btn-outline" onClick={() => openFile(`/admin/investments/documents/${d.id}/file`)}>View</button>
          {d.status !== 'verified' && <button className="btn btn-xs btn-primary" onClick={() => review(d, 'verified')}>Verify</button>}
          {d.status !== 'rejected' && <button className="btn btn-xs btn-danger" onClick={() => review(d, 'rejected')}>Reject</button>}</li>
      ))}
    </ul>
  );
}

function Approvals() {
  const [role, setRole] = useState('provider');
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [msg, setMsg] = useState('');
  const [overview, setOverview] = useState(null);

  const load = () => {
    setRows(null); setFailed(false);
    api.get('/admin/investments/profiles', { params: { role, status, page } }).then((r) => setRows(r.data)).catch(() => setFailed(true));
    api.get('/admin/investments/overview').then((r) => setOverview(r.data.data)).catch(() => {});
  };
  useEffect(load, [role, status, page]);

  const decide = async (p, decision, needsReason) => {
    let reason;
    if (needsReason) { reason = window.prompt('Reason (shown to the applicant):'); if (!reason?.trim()) return; }
    setMsg('');
    try { await api.post(`/admin/investments/profiles/${p.id}/${role}/decision`, { decision, reason: reason?.trim() }); load(); } catch (e) { setMsg(errMsg(e)); }
  };

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {ROLE_TABS.map(([k, label]) => (
          <button key={k} className={`btn btn-sm ${role === k ? 'btn-primary' : 'btn-outline'}`} onClick={() => { setRole(k); setPage(1); }}>
            {label}{overview?.[k]?.pending ? ` (${overview[k].pending})` : ''}
          </button>
        ))}
        <select className="select" style={{ maxWidth: 200 }} aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          {STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <Notice type="err">{msg}</Notice>
      {failed ? <LoadError message="Could not load applications." onRetry={load} />
        : rows === null ? <PageLoader label="Loading…" />
          : rows.data.length === 0 ? <Empty title="Nothing here" />
            : (<>
              <div className="card table-wrap">
                <table className="tbl">
                  <thead><tr><th>Person</th><th>Account</th><th>Details</th><th>Applied</th><th></th></tr></thead>
                  <tbody>
                    {rows.data.map((p) => {
                      const d = p[role] || {};
                      return (
                        <tr key={p.id}>
                          <td><b>{p.user?.name}</b><div className="muted small">{p.user?.email}</div></td>
                          <td className="small">{p.user?.role}{p.user?.approvalStatus !== 'approved' ? ` (${p.user?.approvalStatus})` : ''}</td>
                          <td className="small">{[d.investorType, d.city, d.organisation, d.firmName, d.reraId && `RERA ${d.reraId}`, d.experienceYears != null && `${d.experienceYears} yrs`].filter(Boolean).join(' · ') || '–'}
                            {d.about && <div className="muted">{d.about}</div>}</td>
                          <td className="small">{shortDate(p.roles[role].appliedAt)}<div><KycLink userId={p.user?._id} /></div></td>
                          <td><div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                            {(ACTIONS[status] || []).map(([k, l, reason]) => (
                              <button key={k} className={`btn btn-xs ${k === 'approve' || k === 'reinstate' ? 'btn-primary' : k === 'request_changes' ? 'btn-outline' : 'btn-danger'}`} onClick={() => decide(p, k, reason)}>{l}</button>
                            ))}
                          </div></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={rows.page} pages={rows.pages} onChange={setPage} />
            </>)}
    </div>
  );
}

const OPP_FILTERS = ['submitted', 'under_review', 'approved', 'published', 'paused', 'rejected', 'closed'];
const OPP_ACTIONS = {
  submitted: [['start_review', 'Start review'], ['approve', 'Approve'], ['reject', 'Reject', true]],
  under_review: [['approve', 'Approve'], ['reject', 'Reject', true]],
  approved: [['suspend', 'Suspend', true]],
  published: [['suspend', 'Take offline', true]],
  paused: [['restore', 'Restore']],
};

const openFile = async (path) => {
  const r = await fetch(`${apiBase}${path}`, { headers: { Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}` } });
  if (!r.ok) return window.alert('That file could not be opened.');
  window.open(URL.createObjectURL(await r.blob()), '_blank', 'noopener');
};

function OpportunityReview({ id, onChanged }) {
  const [o, setO] = useState(null);
  const [msg, setMsg] = useState('');
  const load = () => api.get(`/admin/investments/opportunities/${id}`).then((r) => setO(r.data.data)).catch(() => setMsg('Could not load the opportunity.'));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!o) return <PageLoader label="Loading…" />;
  const t = o.terms || {};

  const decide = async (decision, needsReason) => {
    let reason; if (needsReason) { reason = window.prompt('Reason (shown to the provider):'); if (!reason?.trim()) return; }
    setMsg('');
    try { await api.post(`/admin/investments/opportunities/${id}/decision`, { decision, reason: reason?.trim() }); await load(); onChanged(); } catch (e) { setMsg(errMsg(e)); }
  };
  const reviewDoc = async (d, status) => {
    let note; if (status === 'rejected') { note = window.prompt('Why is this document rejected?'); if (!note?.trim()) return; }
    setMsg('');
    try { await api.post(`/admin/investments/documents/${d.id}/review`, { status, note: note?.trim() }); await load(); } catch (e) { setMsg(errMsg(e)); }
  };
  const [label, cls] = OPP_STATUS[o.status];
  const kv = (k, v) => v ? <div className="small" style={{ padding: '3px 0' }}><span className="muted">{k}: </span>{v}</div> : null;

  return (
    <div className="card card-p stack" style={{ gap: 12, background: 'var(--bg-soft, #fafafc)' }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>{o.title} <span className={`badge ${cls}`}>{label}</span>{o.adminHold && <span className="badge badge-red" style={{ marginLeft: 6 }}>Held by RNI</span>}</h3>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {(OPP_ACTIONS[o.status] || []).map(([k, l, reason]) => <button key={k} className={`btn btn-xs ${k === 'approve' || k === 'restore' ? 'btn-primary' : k === 'start_review' ? 'btn-outline' : 'btn-danger'}`} onClick={() => decide(k, reason)}>{l}</button>)}
        </div>
      </div>
      <Notice type="err">{msg}</Notice>
      {o.reviewNote && <Notice type="info">Last note: {o.reviewNote}</Notice>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
        <div>
          {kv('Provider', `${o.providerContact?.name}${o.providerContact?.companyName ? ` (${o.providerContact.companyName})` : ''} · ${o.providerContact?.email} · ${o.providerContact?.phone}`)}
          {kv('Project', `${o.projectName} · ${o.category} · ${o.projectStatus}`)}
          {kv('Address', [o.address, o.city].filter(Boolean).join(', '))}
          {kv('Project value', paiseLabel(o.totalProjectValuePaise))}
          {kv('Investment sought', `${paiseLabel(o.totalInvestmentPaise)} (min ${paiseLabel(o.minInvestmentPaise)}, max ${paiseLabel(o.maxInvestmentPaise)})`)}
          {kv('Duration', `${o.durationMonths} months, ${o.startDate} to ${o.closingDate}`)}
          {kv('Description', o.description)}
        </div>
        <div>
          {kv('Model', `${MODEL_LABEL[t.model]} (terms v${o.termsVersion})`)}
          {kv('Proposed terms', termsLine(t))}
          {kv('Payout timing', FREQUENCY_LABEL[t.returnFrequency])}
          {kv('Revenue counted', t.revenueDefinition)}{kv('Costs deducted', t.costDefinition)}
          {kv('Repayment', t.repaymentConditions)}{kv('Exit', t.exitConditions)}
          {kv('Risk disclosure', o.riskDisclosure)}
        </div>
      </div>
      {o.images.length > 0 && <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>{o.images.map((u) => <img key={u} src={u} alt="" style={{ width: 96, height: 64, objectFit: 'cover', borderRadius: 4 }} />)}</div>}
      <div>
        <b className="small">Documents</b>
        {o.documents.length === 0 ? <p className="muted small">None uploaded.</p> : (
          <div className="card table-wrap"><table className="tbl"><thead><tr><th>Type</th><th>File</th><th>Shared with investors</th><th>Status</th><th></th></tr></thead><tbody>
            {o.documents.map((d) => (
              <tr key={d.id}>
                <td className="small">{DOC_KIND_LABEL[d.kind]}</td><td className="small">{d.originalName}</td>
                <td className="small">{d.visibility === 'investors' ? 'Yes, once verified' : 'No'}</td><td className="small">{d.status}{d.reviewNote ? ` – ${d.reviewNote}` : ''}</td>
                <td><div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <button className="btn btn-xs btn-outline" onClick={() => openFile(`/admin/investments/documents/${d.id}/file`)}>View</button>
                  {d.status !== 'verified' && <button className="btn btn-xs btn-primary" onClick={() => reviewDoc(d, 'verified')}>Verify</button>}
                  {d.status !== 'rejected' && <button className="btn btn-xs btn-danger" onClick={() => reviewDoc(d, 'rejected')}>Reject</button>}
                </div></td>
              </tr>
            ))}
          </tbody></table></div>
        )}
        <p className="muted small mt-1">Verifying a document means RNI has seen it and it looks as described. It is not a legal opinion on title or approvals.</p>
      </div>
      {o.history.length > 0 && <div><b className="small">History</b><ul className="small" style={{ paddingLeft: 18 }}>{o.history.map((h, i) => <li key={i}>{h.from} → {h.to}, {new Date(h.at).toLocaleString('en-IN')}{h.note ? ` – ${h.note}` : ''}</li>)}</ul></div>}
    </div>
  );
}

function Opportunities() {
  const [status, setStatus] = useState('submitted');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(null);
  const load = () => { setRows(null); setFailed(false); api.get('/admin/investments/opportunities', { params: { status, page } }).then((r) => setRows(r.data)).catch(() => setFailed(true)); };
  useEffect(load, [status, page]);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {OPP_FILTERS.map((k) => <button key={k} className={`btn btn-sm ${status === k ? 'btn-primary' : 'btn-outline'}`} onClick={() => { setStatus(k); setPage(1); setOpen(null); }}>{OPP_STATUS[k][0]}</button>)}
      </div>
      {failed ? <LoadError message="Could not load opportunities." onRetry={load} />
        : rows === null ? <PageLoader label="Loading…" />
          : rows.data.length === 0 ? <Empty title="Nothing here" />
            : (<>
              {rows.data.map((o) => (
                <div key={o.id} className="stack" style={{ gap: 8 }}>
                  <div className="card card-p row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div><b>{o.title || o.projectName}</b><div className="muted small">{o.provider?.name}{o.provider?.companyName ? ` · ${o.provider.companyName}` : ''} · {MODEL_LABEL[o.terms?.model]} · {paiseLabel(o.totalInvestmentPaise)}</div></div>
                    <button className="btn btn-xs btn-outline" onClick={() => setOpen(open === o.id ? null : o.id)}>{open === o.id ? 'Close' : 'Review'}</button>
                  </div>
                  {open === o.id && <OpportunityReview id={o.id} onChanged={load} />}
                </div>
              ))}
              <Pagination page={rows.page} pages={rows.pages} onChange={setPage} />
            </>)}
    </div>
  );
}

function Settings() {
  const [s, setS] = useState(null);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState(null);
  const load = () => api.get('/admin/investments/settings').then((r) => { setS(r.data.data); setText(r.data.data.disclaimer || ''); }).catch(() => setMsg(['err', 'Could not load settings.']));
  useEffect(() => { load(); }, []);
  if (!s) return <PageLoader label="Loading…" />;

  const save = async (body) => {
    setMsg(null);
    try { const r = await api.put('/admin/investments/settings', body); setS(r.data.data); setMsg(['ok', 'Saved.']); } catch (e) { setMsg(['err', errMsg(e)]); }
  };
  const FLAGS = [
    ['newApplications', 'Accept new investment applications', 'Turn off to pause all investor, provider and consultant applications.'],
    ['fixedReturnListings', 'Allow fixed-return arrangements', 'Keep OFF until an India-specific legal assessment (SEBI, RBI, real estate law) confirms it is permitted.'],
    ['consultantCommissions', 'Allow consultant commission records', 'Keep OFF unless a lawful written commission arrangement exists.'],
  ];
  return (
    <div className="stack" style={{ gap: 16 }}>
      <Notice type={msg?.[0]}>{msg?.[1]}</Notice>
      <div className="card" style={{ padding: 18 }}>
        <h3 style={{ marginTop: 0 }}>Legal gates</h3>
        {FLAGS.map(([k, label, hint]) => (
          <label key={k} className="row" style={{ gap: 10, alignItems: 'flex-start', padding: '8px 0' }}>
            <input type="checkbox" checked={!!s.flags?.[k]} onChange={(e) => save({ flags: { [k]: e.target.checked } })} style={{ marginTop: 4 }} />
            <span><b>{label}</b><br /><span className="muted small">{hint}</span></span>
          </label>
        ))}
        <p className="muted small">RNI does not hold, pool or distribute investor money in this release. That cannot be switched on here.</p>
      </div>
      <div className="card" style={{ padding: 18 }}>
        <h3 style={{ marginTop: 0 }}>Disclaimer shown to everyone who applies <span className="muted small">(version {s.consentVersion})</span></h3>
        <textarea className="textarea" rows={10} value={text} onChange={(e) => setText(e.target.value)} maxLength={8000} />
        <p className="muted small">Saving changed wording raises the version, so people can be asked to accept it again.</p>
        <button className="btn btn-primary btn-sm" disabled={text.trim() === (s.disclaimer || '').trim()} onClick={() => save({ disclaimer: text })}>Save disclaimer</button>
      </div>
    </div>
  );
}

function Audit() {
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setRows(null); setFailed(false);
    api.get('/admin/investments/audit', { params: { page } }).then((r) => setRows(r.data)).catch(() => setFailed(true));
  }, [page]);
  if (failed) return <LoadError message="Could not load the audit log." onRetry={() => setPage((p) => p)} />;
  if (!rows) return <PageLoader label="Loading…" />;
  if (!rows.data.length) return <Empty title="No activity yet" />;
  return (
    <>
      <div className="card table-wrap">
        <table className="tbl">
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>About</th><th>Change</th><th>Reason</th></tr></thead>
          <tbody>
            {rows.data.map((e) => (
              <tr key={e._id}>
                <td className="small">{new Date(e.createdAt).toLocaleString('en-IN')}</td>
                <td className="small">{e.actor?.name || '–'}</td>
                <td className="small">{e.action.replace(/_/g, ' ')}</td>
                <td className="small">{e.subject?.name || '–'}</td>
                <td className="small">{e.from || e.to ? `${e.from || '–'} → ${e.to || '–'}` : '–'}</td>
                <td className="small">{e.reason || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={rows.page} pages={rows.pages} onChange={setPage} />
    </>
  );
}

export default function AdminInvestments() {
  const [tab, setTab] = useState('overview');
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div>
        <h2>Investments</h2>
        <p className="muted small mt-1">Approve who may invest, offer and refer. Approval is not a guarantee of any property, project or return.</p>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {[['overview', 'Overview'], ['payments', 'Payments'], ['complaints', 'Complaints'], ['pages', 'Listing pages'], ['opportunities', 'Opportunities'], ['agreements', 'Agreements'], ['approvals', 'People'], ['settings', 'Settings & disclaimer'], ['audit', 'Audit log']].map(([k, l]) => (
          <button key={k} className={`btn btn-sm ${tab === k ? 'btn-primary' : 'btn-outline'}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'overview' ? <AdminInvestmentOverview go={setTab} /> : tab === 'complaints' ? <AdminComplaints /> : tab === 'pages' ? <AdminMicrosites /> : tab === 'payments' ? <AdminPayments /> : tab === 'opportunities' ? <Opportunities /> : tab === 'agreements' ? <AdminAgreements /> : tab === 'approvals' ? <Approvals /> : tab === 'settings' ? <Settings /> : <Audit />}
    </div>
  );
}
