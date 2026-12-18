// Community management: counts, post moderation, reports and members.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api, { apiBase, errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, Field, LoadError, Modal, Pagination } from '../../../components/ui.jsx';
import FairaBadge from '../../../components/faira/FairaBadge.jsx';
import { ROLE_LABEL, shortDate } from '../../../utils/format.js';
import { CATEGORY_LABEL, MEMBER_ROLES, REPORT_LABEL, STATUS, TYPE_LABEL } from '../../../utils/community.js';
import { Video } from '../../../community/PostCard.jsx';

const CARDS = [
  ['members', 'Total Community Members'], ['verified_users', 'Verified RNI Members'], ['faira_verified', 'FAIRA Verified Members'],
  ['posts', 'Total Posts'], ['pending_posts', 'Pending Posts'], ['approved_posts', 'Approved Posts'], ['rejected_posts', 'Rejected Posts'],
  ['reported_posts', 'Reported Posts'], ['pending_reports', 'Pending Reports'], ['connections', 'Active Connections'],
];

/** Data for one admin screen, with a reload after an action. */
function useLoad(url, params) {
  const [state, setState] = useState({ data: null, error: '' });
  const [tick, setTick] = useState(0);
  const key = JSON.stringify(params);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, error: '' }));
    api.get(url, { params })
      .then((r) => live && setState({ data: r.data, error: '' }))
      .catch((e) => live && setState({ data: null, error: errMsg(e) }));
    return () => { live = false; };
  }, [url, key, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}

const Loading = ({ state, children }) => {
  if (state.error) return <LoadError message={state.error} onRetry={state.reload} />;
  if (!state.data) return <div className="skel skel-card" />;
  return children(state.data);
};

/** Ask for the reason an action needs, then run it. */
function ReasonModal({ title, onClose, onConfirm }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose}
      footer={<button type="button" className="btn btn-primary" disabled={busy || reason.trim().length < 3} onClick={async () => { setBusy(true); await onConfirm(reason.trim()); setBusy(false); }}>Confirm</button>}>
      <Field label="Reason (the member sees this)" required>
        <textarea className="textarea" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Modal>
  );
}

function History({ post, onClose }) {
  const state = useLoad(`/admin/community/posts/${post.id}/history`);
  return (
    <Modal title="Moderation history" onClose={onClose}>
      <Loading state={state}>
        {({ data }) => (data.length ? (
          <ul className="stack">
            {data.map((h) => (
              <li key={h.id} className="small">
                <b>{h.action.replace('_', ' ')}</b>{h.to && <> → {STATUS[h.to]?.label || h.to}</>} by {h.by}, {shortDate(h.at)}
                {h.reason && <div className="muted">Reason: {h.reason}</div>}
              </li>
            ))}
          </ul>
        ) : <p className="muted small">No decisions yet.</p>)}
      </Loading>
    </Modal>
  );
}

function Preview({ post }) {
  return (
    <>
      {post.type !== 'post' && <span className="badge badge-navy">{TYPE_LABEL[post.type]}</span>}
      {post.title && <h2 className="cm-post-title">{post.title}</h2>}
      <Video video={post.video} />
      <p className="cm-content">{post.content}</p>
      {post.link && <a className="cm-url" href={post.link} target="_blank" rel="noopener noreferrer nofollow">{post.link}</a>}
      {post.images.length > 0 && (
        <div className="cm-thumbs">
          {post.images.map((i) => <a className="cm-thumb" key={i.id} href={apiBase + i.url} target="_blank" rel="noopener noreferrer"><img src={apiBase + i.url} alt="Attachment" /></a>)}
        </div>
      )}
      {post.tags.length > 0 && <div className="tiny muted">{post.tags.map((t) => `#${t}`).join(' ')}</div>}
    </>
  );
}

const BY_STATUS = {
  pending_approval: ['approve', 'changes', 'reject'],
  approved: ['archive', 'remove'],
  archived: ['approve', 'remove'],
};
const ACTION = { approve: 'Approve', changes: 'Request changes', reject: 'Reject', archive: 'Archive', remove: 'Remove' };
const NEEDS_REASON = ['changes', 'reject', 'remove'];

function Moderation() {
  const toast = useToast();
  const [status, setStatus] = useState('pending_approval');
  const [page, setPage] = useState(1);
  const state = useLoad('/admin/community/posts', { status, page });
  const [asking, setAsking] = useState(null);
  const [history, setHistory] = useState(null);

  async function decide(post, action, reason) {
    try {
      await api.post(`/admin/community/posts/${post.id}/${action}`, { reason, revision: post.revision });
      toast.success(`${ACTION[action]}: done`);
      setAsking(null);
    } catch (e) { toast.error(errMsg(e)); }
    state.reload();
  }

  return (
    <div className="stack">
      <select className="select cm-select" aria-label="Post status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
        {Object.entries(STATUS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
      </select>
      <Loading state={state}>
        {({ data, pages }) => (data.length ? (
          <>
            {data.map((post) => (
              <article className="card card-p stack" key={post.id}>
                <div className="row-between">
                  <div>
                    <b>{post.author?.name}</b> <FairaBadge member={post.author?.faira} compact />
                    <div className="tiny muted">{ROLE_LABEL[post.author?.role]} · {CATEGORY_LABEL[post.category]} · {shortDate(post.created_at)}</div>
                  </div>
                  <span className={`badge ${STATUS[post.status].cls}`}>{STATUS[post.status].label}</span>
                </div>
                <Preview post={post} />
                {post.review_note && <p className="cm-note">{post.review_note}</p>}
                <div className="cm-member-actions">
                  {(BY_STATUS[post.status] || []).map((a) => (
                    <button type="button" key={a} className={`btn btn-sm ${a === 'approve' ? 'btn-primary' : a === 'reject' || a === 'remove' ? 'btn-danger' : 'btn-outline'}`}
                      onClick={() => (NEEDS_REASON.includes(a) ? setAsking({ post, action: a }) : decide(post, a))}>{ACTION[a]}</button>
                  ))}
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setHistory(post)}>History</button>
                </div>
              </article>
            ))}
            <Pagination page={page} pages={pages} onChange={setPage} />
          </>
        ) : <Empty title="No posts in this list" />)}
      </Loading>
      {asking && <ReasonModal title={`${ACTION[asking.action]} this post`} onClose={() => setAsking(null)} onConfirm={(reason) => decide(asking.post, asking.action, reason)} />}
      {history && <History post={history} onClose={() => setHistory(null)} />}
    </div>
  );
}

function Reports() {
  const toast = useToast();
  const [status, setStatus] = useState('open');
  const [page, setPage] = useState(1);
  const state = useLoad('/admin/community/reports', { status, page });
  const [asking, setAsking] = useState(null);

  async function resolve(report, action, reason) {
    try {
      await api.post(`/admin/community/reports/${report.id}`, { action, reason });
      toast.success(action === 'remove' ? 'Content removed' : 'Report dismissed');
      setAsking(null);
    } catch (e) { toast.error(errMsg(e)); }
    state.reload();
  }

  return (
    <div className="stack">
      <select className="select cm-select" aria-label="Report status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
        <option value="open">Open</option><option value="actioned">Content removed</option><option value="dismissed">Dismissed</option>
      </select>
      <Loading state={state}>
        {({ data, pages }) => (data.length ? (
          <>
            {data.map((r) => (
              <article className="card card-p stack" key={r.id}>
                <div className="row-between">
                  <b>{REPORT_LABEL[r.category]} · reported {r.type}</b>
                  <span className="tiny muted">{shortDate(r.at)}</span>
                </div>
                <div className="tiny muted">By {r.reporter} against {r.author?.name}</div>
                <blockquote className="cm-quote">{r.excerpt}</blockquote>
                {r.detail && <p className="small">“{r.detail}”</p>}
                {r.status === 'open' && (
                  <div className="cm-member-actions">
                    <button type="button" className="btn btn-sm btn-danger" onClick={() => setAsking(r)}>Remove {r.type}</button>
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => resolve(r, 'dismiss')}>Dismiss</button>
                  </div>
                )}
              </article>
            ))}
            <Pagination page={page} pages={pages} onChange={setPage} />
          </>
        ) : <Empty title="No reports here" />)}
      </Loading>
      {asking && <ReasonModal title={`Remove this ${asking.type}`} onClose={() => setAsking(null)} onConfirm={(reason) => resolve(asking, 'remove', reason)} />}
    </div>
  );
}

function Members() {
  const toast = useToast();
  const [filters, setFilters] = useState({ q: '', role: '', suspended: '' });
  const [page, setPage] = useState(1);
  const state = useLoad('/admin/community/members', { q: filters.q || undefined, role: filters.role || undefined, suspended: filters.suspended || undefined, page });
  const [asking, setAsking] = useState(null);
  const set = (key, value) => { setFilters((f) => ({ ...f, [key]: value })); setPage(1); };

  async function change(member, action, reason) {
    try {
      await api.post(`/admin/community/members/${member.id}/${action}`, { reason });
      toast.success(action === 'suspend' ? 'Posting suspended' : 'Posting restored');
      setAsking(null);
    } catch (e) { toast.error(errMsg(e)); }
    state.reload();
  }

  return (
    <div className="stack">
      <div className="cm-search">
        <input className="input" aria-label="Search members" placeholder="Name, email or company" value={filters.q} onChange={(e) => set('q', e.target.value)} />
        <select className="select" aria-label="Role" value={filters.role} onChange={(e) => set('role', e.target.value)}>
          <option value="">All roles</option>
          {MEMBER_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </select>
        <label className="checkline"><input type="checkbox" checked={filters.suspended === '1'} onChange={(e) => set('suspended', e.target.checked ? '1' : '')} /> Suspended only</label>
      </div>
      <Loading state={state}>
        {({ data, pages }) => (data.length ? (
          <>
            <div className="card table-wrap">
              <table className="tbl">
                <thead><tr><th>Member</th><th>Role</th><th>Posts</th><th>Reports</th><th>Posting</th><th /></tr></thead>
                <tbody>
                  {data.map((m) => (
                    <tr key={m.id}>
                      <td><b>{m.name}</b><div className="tiny muted">{m.email}{!m.verified && ' · not verified'}</div></td>
                      <td>{ROLE_LABEL[m.role]}</td>
                      <td>{m.posts}</td>
                      <td>{m.reports}</td>
                      <td>{m.suspended ? <span className="badge badge-red" title={m.suspended.reason}>Suspended</span> : <span className="badge badge-green">Allowed</span>}</td>
                      <td className="nowrap">
                        <a className="btn btn-xs btn-ghost" href={`/community/members/${m.id}`}>Profile</a>
                        {m.suspended
                          ? <button type="button" className="btn btn-xs btn-outline" onClick={() => change(m, 'restore')}>Restore</button>
                          : <button type="button" className="btn btn-xs btn-danger" onClick={() => setAsking(m)}>Suspend</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pages={pages} onChange={setPage} />
          </>
        ) : <Empty title="No members found" />)}
      </Loading>
      {asking && <ReasonModal title={`Suspend ${asking.name}'s posting`} onClose={() => setAsking(null)} onConfirm={(reason) => change(asking, 'suspend', reason)} />}
    </div>
  );
}

function Overview() {
  const state = useLoad('/admin/community/overview');
  return (
    <Loading state={state}>
      {({ data }) => (
        <div className="cm-stats">
          {CARDS.map(([key, label]) => <div className="card card-p" key={key}><b>{data[key]}</b><span className="tiny muted">{label}</span></div>)}
        </div>
      )}
    </Loading>
  );
}

const TABS = { overview: ['Overview', Overview], moderation: ['Moderation', Moderation], reports: ['Reports', Reports], members: ['Members', Members] };

export default function AdminCommunity() {
  const [query, setQuery] = useSearchParams();
  const tab = Object.hasOwn(TABS, query.get('tab')) ? query.get('tab') : 'overview';
  const View = TABS[tab][1];
  return (
    <div className="stack">
      <div className="row-between">
        <h1>Community Management</h1>
        <a className="btn btn-sm btn-outline" href="/community">Open Community</a>
      </div>
      <div className="tabs">
        {Object.entries(TABS).map(([k, [label]]) => <button type="button" key={k} className={tab === k ? 'on' : ''} onClick={() => setQuery({ tab: k })}>{label}</button>)}
      </div>
      <View />
    </div>
  );
}
