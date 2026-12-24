// Admin: review the pages providers build for their investment listings.
// An admin sees exactly what visitors would see, a list of what changed, and
// approves, asks for changes, or takes a live page down. The figures on a page
// are the listing's own and cannot be edited by the provider's page.
import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from '../../../api/client.js';
import IframePreview from '../../../microsite/property/IframePreview.jsx';
import InvestmentMicrosite from '../../../microsite/investment/InvestmentMicrosite.jsx';
import { Empty, LoadError, Notice, PageLoader } from '../../../components/ui.jsx';

const STATES = [['submitted', 'Waiting for review'], ['live', 'Live'], ['suspended', 'Taken down']];
const date = (d) => (d ? new Date(d).toLocaleString('en-IN') : '–');

function Review({ ids, onBack }) {
  const [d, setD] = useState(null);
  const [failed, setFailed] = useState(false);
  const [msg, setMsg] = useState(null);
  const [device, setDevice] = useState('desktop');
  const [busy, setBusy] = useState(false);
  const url = `/admin/investments/microsites/${ids.microsite}`;
  const load = useCallback(() => { setFailed(false); api.get(`${url}/versions/${ids.version}`).then((r) => setD(r.data.data)).catch(() => setFailed(true)); }, [url, ids.version]);
  useEffect(load, [load]);

  const act = async (fn) => { setBusy(true); setMsg(null); try { await fn(); await load(); } catch (e) { setMsg(['err', errMsg(e)]); } finally { setBusy(false); } };
  const decide = (decision) => {
    const note = decision === 'reject' ? window.prompt('What should the provider change? They will see this.') : window.prompt('Optional note for the provider:') || '';
    if (note === null || (decision === 'reject' && !note.trim())) return;
    act(async () => { await api.post(`${url}/versions/${ids.version}/decision`, { decision, ...(note.trim() ? { note: note.trim() } : {}) }); setMsg(['ok', decision === 'approve' ? 'Approved. The provider can now publish it.' : 'Sent back to the provider.']); });
  };
  const suspend = () => { const reason = window.prompt('Why is this page being taken down? The provider will see this.'); if (reason?.trim()) act(async () => { await api.post(`${url}/suspend`, { reason: reason.trim() }); setMsg(['ok', 'The page is taken down.']); }); };
  const unsuspend = () => act(async () => { await api.post(`${url}/unsuspend`); setMsg(['ok', 'The page can be shown again.']); });

  if (failed) return <LoadError message="Could not load this version." onRetry={load} />;
  if (!d) return <PageLoader label="Loading…" />;
  const v = d.version;
  const isLive = d.live?.id === v.id;
  const width = device === 'mobile' ? 390 : '100%';
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className="btn btn-sm btn-outline" onClick={onBack}>← Back to the list</button>
        <b>{d.preview.title}</b><span className="badge badge-outline">Version {v.number} · {v.status}</span>
        {d.suspended && <span className="badge badge-red">Taken down</span>}
      </div>
      {msg && <Notice type={msg[0]}>{msg[1]}</Notice>}
      {d.opportunityStatus !== 'approved' && d.opportunityStatus !== 'published' && <Notice type="info">The listing itself is "{d.opportunityStatus}", so the provider cannot publish this page yet.</Notice>}
      {d.adminHold && <Notice type="info">The listing is on hold.</Notice>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {v.status === 'submitted' && <><button className="btn btn-sm btn-primary" disabled={busy} onClick={() => decide('approve')}>Approve</button><button className="btn btn-sm btn-outline" disabled={busy} onClick={() => decide('reject')}>Ask for changes</button></>}
        {isLive && !d.suspended && <button className="btn btn-sm btn-outline" disabled={busy} onClick={suspend}>Take this page down</button>}
        {d.suspended && <button className="btn btn-sm btn-primary" disabled={busy} onClick={unsuspend}>Let it be shown again</button>}
      </div>
      {d.suspended && <Notice type="err">Taken down: {d.suspended.reason}</Notice>}
      {v.note && <p className="small muted" style={{ margin: 0 }}>Provider's note: {v.note}</p>}
      {v.reviewNote && <p className="small" style={{ margin: 0 }}><b>Review note:</b> {v.reviewNote}</p>}

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 1fr)', alignItems: 'start', gap: 14 }}>
        <div className="card" style={{ padding: 8 }}>
          <div className="row" style={{ gap: 6, marginBottom: 8 }}>{[['desktop', 'Desktop'], ['mobile', 'Mobile']].map(([k, l]) => <button key={k} className={`btn btn-xs ${device === k ? 'btn-primary' : 'btn-outline'}`} onClick={() => setDevice(k)}>{l}</button>)}</div>
          <div style={{ height: '72vh', background: '#e9ebf1' }}>
            <IframePreview width={width} fit={1100} title="Page under review" style={{ margin: '0 auto', height: '100%', background: '#fff' }}>
              <InvestmentMicrosite o={d.preview} microsite={d.preview.microsite} ctx={{ openDoc: () => {}, isAuthed: false }} />
            </IframePreview>
          </div>
        </div>
        <div className="stack" style={{ gap: 12 }}>
          <div className="card card-p stack" style={{ gap: 6 }}>
            <b>What changed{d.live && !isLive ? ' since the live page' : ''}</b>
            <ul style={{ margin: 0, paddingLeft: 18 }}>{d.changes.map((c, i) => <li key={i} className="small">{c}</li>)}</ul>
          </div>
          <div className="card card-p stack" style={{ gap: 6 }}>
            <b>History</b>
            {d.history.length === 0 ? <span className="small muted">Nothing yet.</span> : d.history.map((h, i) => <div key={i} className="small"><b>{h.action.replace('microsite_', '').replace(/_/g, ' ')}</b>{h.to ? ` · ${h.to}` : ''}{h.reason ? ` — ${h.reason}` : ''}<div className="tiny muted">{h.by || ''} · {date(h.at)}</div></div>)}
          </div>
          <p className="tiny muted" style={{ margin: 0 }}>Amounts, terms, the risk disclosure and the verified badge come from the listing and cannot be changed by the page.</p>
        </div>
      </div>
    </div>
  );
}

export default function AdminMicrosites() {
  const [state, setState] = useState('submitted');
  const [d, setD] = useState(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(null);
  const load = useCallback(() => { setFailed(false); api.get('/admin/investments/microsites', { params: { state } }).then((r) => setD(r.data)).catch(() => setFailed(true)); }, [state]);
  useEffect(load, [load]);
  if (open) return <Review ids={open} onBack={() => { setOpen(null); setD(null); load(); }} />;
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>{STATES.map(([k, l]) => <button key={k} className={`btn btn-sm ${state === k ? 'btn-primary' : 'btn-outline'}`} onClick={() => { setD(null); setState(k); }}>{l}</button>)}</div>
      {failed ? <LoadError message="Could not load pages." onRetry={load} /> : !d ? <PageLoader label="Loading…" /> : d.data.length === 0 ? <Empty title="Nothing here">No pages in this state.</Empty> : (
        <div className="card table-wrap"><table className="tbl"><thead><tr><th>Listing</th><th>Provider</th><th>Version</th><th>{state === 'submitted' ? 'Submitted' : 'Published'}</th><th></th></tr></thead><tbody>
          {d.data.map((r) => (
            <tr key={`${r.micrositeId}-${r.versionId}`}>
              <td>{r.title}{r.suspended && <span className="badge badge-red" style={{ marginLeft: 6 }}>Taken down</span>}</td><td>{r.provider}</td><td>{r.number ? `v${r.number}` : '–'}</td><td>{date(state === 'submitted' ? r.submittedAt : r.publishedAt)}</td>
              <td>{r.versionId && <button className="btn btn-xs btn-primary" onClick={() => setOpen({ microsite: r.micrositeId, version: r.versionId })}>{state === 'submitted' ? 'Review' : 'Open'}</button>}</td>
            </tr>))}
        </tbody></table></div>
      )}
    </div>
  );
}
