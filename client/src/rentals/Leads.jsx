import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Empty, LoadError, Notice, Pagination, SkeletonGrid } from '../components/ui.jsx';
import { Inbox, Plus, Search } from '../components/Icons.jsx';
import { rupees } from '../utils/format.js';
import { LEAD_SOURCES, LEAD_STAGES, agendaDays, dayText, labelOf, manualStages, timeText } from '../utils/rentalCrm.js';
import { ImportDialog, LeadDialog, LostDialog } from './LeadDialogs.jsx';
import { useLoad } from './forms.jsx';

const VIEWS = [['board', 'Board'], ['table', 'Table'], ['agenda', 'Follow-ups'], ['insights', 'Insights']];

function Card({ lead, canManage, onMove }) {
  return (
    <article className="rn-lead" draggable={canManage && lead.stage !== 'booked'} onDragStart={(e) => e.dataTransfer.setData('text/plain', JSON.stringify({ id: lead.id, name: lead.name, stage: lead.stage }))}>
      <Link to={`/rentals/leads/${lead.id}`} className="strong">{lead.name}</Link>
      <small>{lead.property_name}</small>
      <small>{[lead.phone, lead.budget && rupees(lead.budget)].filter(Boolean).join(' · ')}</small>
      {lead.follow_up_at && <span className={`badge ${lead.overdue ? 'badge-red' : 'badge-outline'}`}>{lead.overdue ? 'Overdue ' : 'Follow up '}{timeText(lead.follow_up_at)}</span>}
      {canManage && lead.stage !== 'booked' && (
        <select className="select rn-move" aria-label={`Move ${lead.name}`} value={lead.stage} onChange={(e) => onMove(lead, e.target.value)}>
          {manualStages.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
      )}
    </article>
  );
}

function Board({ url, canManage, onMove, round }) {
  const { data, error, reload } = useLoad(url);
  useEffect(() => { if (round) reload(); }, [round, reload]);
  const [kept, setKept] = useState(null);
  if (data && data !== kept) setKept(data);
  const view = data || kept;
  if (error) return <LoadError message={error} onRetry={reload} />;
  if (!view) return <SkeletonGrid count={4} />;
  const drop = (stage) => (e) => {
    e.preventDefault();
    try {
      const lead = JSON.parse(e.dataTransfer.getData('text/plain'));
      if (lead.id && lead.stage !== stage) onMove(lead, stage);
    } catch { /* something else was dropped */ }
  };
  return (
    <div className="rn-kanban">
      {view.data.map((col) => (
        <section key={col.stage} aria-label={labelOf(LEAD_STAGES, col.stage)} onDragOver={(e) => { if (canManage && col.stage !== 'booked') e.preventDefault(); }} onDrop={drop(col.stage)}>
          <h4>{labelOf(LEAD_STAGES, col.stage)} <span>{col.total}</span></h4>
          {col.leads.map((lead) => <Card key={lead.id} lead={lead} canManage={canManage} onMove={onMove} />)}
          {col.total > col.leads.length && <p className="tiny muted">{col.total - col.leads.length} more in the table view</p>}
        </section>
      ))}
    </div>
  );
}

function Table({ url, onPage }) {
  const { data, error, reload } = useLoad(url);
  if (error) return <LoadError message={error} onRetry={reload} />;
  if (!data) return <SkeletonGrid count={3} cols="g-3" />;
  if (!data.data.length) return <Empty icon={Inbox} title="No enquiries match" />;
  return (
    <>
      <section className="card rn-table-wrap">
        <table className="tbl rn-tbl">
          <thead><tr><th>Name</th><th>Property</th><th>Stage</th><th>Source</th><th>Follow-up</th><th>Assigned</th><th>Added</th></tr></thead>
          <tbody>
            {data.data.map((l) => (
              <tr key={l.id}>
                <td><Link className="strong" to={`/rentals/leads/${l.id}`}>{l.name}</Link><div className="tiny muted">{l.phone}</div></td>
                <td>{l.property_name}</td>
                <td>{labelOf(LEAD_STAGES, l.stage)}</td>
                <td>{labelOf(LEAD_SOURCES, l.source)}</td>
                <td>{l.follow_up_at ? <span className={l.overdue ? 'badge badge-red' : ''}>{timeText(l.follow_up_at)}</span> : '—'}</td>
                <td>{l.assigned_name || '—'}</td>
                <td>{dayText(l.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <Pagination page={data.pagination.page} pages={data.pagination.pages} onChange={onPage} />
    </>
  );
}

function Agenda({ url }) {
  const { data, error, reload } = useLoad(url);
  if (error) return <LoadError message={error} onRetry={reload} />;
  if (!data) return <SkeletonGrid count={3} cols="g-3" />;
  const days = agendaDays(data.follow_ups, data.visits);
  if (!days.length) return <Empty icon={Inbox} title="Nothing due in the next two weeks" />;
  return (
    <div className="stack">
      {days.map((d) => (
        <section key={d.day} className={`card card-p ${d.day === 'overdue' ? 'rn-overdue' : ''}`}>
          <h3>{d.title}</h3>
          <ul className="rn-history">{d.items.map((i) => <li key={i.id}><Link to={`/rentals/leads/${i.lead}`} className="strong">{i.kind}: {i.name}</Link><small>{i.where} · {timeText(i.at)}</small></li>)}</ul>
        </section>
      ))}
    </div>
  );
}

function Insights({ url }) {
  const { data, error, reload } = useLoad(url);
  if (error) return <LoadError message={error} onRetry={reload} />;
  if (!data) return <SkeletonGrid count={3} cols="g-3" />;
  const top = Math.max(1, ...Object.values(data.stages));
  return (
    <div className="stack">
      <div className="rn-cards">
        {[['Enquiries', data.total], ['Booked', data.stages.booked], ['Lost', data.stages.lost], ['Conversion of closed', data.conversion === null ? '—' : `${data.conversion}%`]].map(([k, v]) => <div key={k} className="card rn-card"><b>{v}</b><span>{k}</span></div>)}
      </div>
      <section className="card card-p stack">
        <h3>By stage</h3>
        {LEAD_STAGES.map(([k, label]) => <div key={k} className="rn-meter"><span>{label}</span><i><b style={{ width: `${(data.stages[k] / top) * 100}%` }} /></i><em>{data.stages[k]}</em></div>)}
      </section>
      <section className="card card-p stack">
        <h3>By source</h3>
        {Object.entries(data.sources).map(([k, v]) => <div key={k} className="row-between"><span>{labelOf(LEAD_SOURCES, k)}</span><span className="muted small">{v.total} enquiries · {v.booked} booked</span></div>)}
        {!data.total && <p className="small muted">No enquiries yet.</p>}
      </section>
      {data.lost_reasons.length > 0 && <section className="card card-p stack"><h3>Why enquiries were lost</h3>{data.lost_reasons.map((r) => <div key={r.reason} className="row-between"><span>{r.reason}</span><b>{r.count}</b></div>)}</section>}
    </div>
  );
}

export default function Leads() {
  const { org, properties } = useOutletContext();
  const toast = useToast();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [typed, setTyped] = useState(params.get('q') || '');
  const [dialog, setDialog] = useState(null);
  const [round, setRound] = useState(0);
  const allowed = org.permissions.includes('lead.view');
  const view = VIEWS.some(([k]) => k === params.get('view')) ? params.get('view') : 'board';
  const base = `/rentals/organizations/${org.id}`;
  const today = useLoad(allowed ? `${base}/today?r=${round}` : null);

  const set = (key, value) => setParams((p) => {
    const next = new URLSearchParams(p);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    return next;
  }, { replace: true });
  useEffect(() => {
    if (typed === (params.get('q') || '')) return undefined;
    const timer = setTimeout(() => set('q', typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!allowed) return <Navigate to="/rentals" replace />;
  const manage = org.permissions.includes('lead.manage');
  const filters = new URLSearchParams([...params].filter(([k]) => k !== 'view')).toString();

  async function move(lead, stage) {
    if (stage === 'booked') return;
    if (stage === 'lost') { setDialog({ kind: 'lost', lead }); return; }
    try { await api.post(`${base}/leads/${lead.id}/stage`, { stage }); setRound((n) => n + 1); } catch (e) { toast.error(errMsg(e)); }
  }
  const done = async (message, lead) => {
    toast.success(message);
    setDialog(null);
    if (dialog.kind === 'new') nav(`/rentals/leads/${lead.id}`); else setRound((n) => n + 1);
  };
  const select = (key, label, options) => <select className="select" aria-label={label} value={params.get(key) || ''} onChange={(e) => set(key, e.target.value)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>;
  const overdue = today.data?.data.overdue_follow_ups;

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row-between">
        <h2>Enquiries</h2>
        {manage && properties.length > 0 && (
          <div className="row wrap" style={{ gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setDialog({ kind: 'import' })}>Import from listing</button>
            <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'new' })}><Plus /> New enquiry</button>
          </div>
        )}
      </div>
      {overdue > 0 && <Notice type="info">{overdue} follow-up(s) overdue. <button type="button" className="rn-link" onClick={() => setParams({ view: 'table', due: 'overdue', sort: 'follow_up' })}>Show them</button></Notice>}
      <div className="rn-tabs" role="tablist">{VIEWS.map(([k, label]) => <button type="button" role="tab" key={k} aria-selected={view === k} onClick={() => set('view', k)}>{label}</button>)}</div>
      {(view === 'board' || view === 'table') && (
        <div className="rn-filters">
          <div className="input-icon rn-grow"><Search /><input className="input" type="search" placeholder="Search name, phone or email" aria-label="Search enquiries" value={typed} onChange={(e) => setTyped(e.target.value)} /></div>
          {select('property', 'Property', [['', 'All properties'], ...properties.map((p) => [p.id, p.name])])}
          {select('source', 'Source', [['', 'Any source'], ...LEAD_SOURCES])}
          {select('mine', 'Assignment', [['', 'Everyone'], ['true', 'Assigned to me']])}
          {view === 'table' && select('stage', 'Stage', [['', 'Any stage'], ...LEAD_STAGES])}
          {view === 'table' && select('due', 'Follow-up due', [['', 'Any time'], ['overdue', 'Overdue'], ['today', 'Due by today']])}
          {view === 'table' && select('sort', 'Sort by', [['', 'Newest first'], ['follow_up', 'Follow-up date']])}
        </div>
      )}
      {view === 'board' && <Board url={`${base}/leads-board?${filters}`} canManage={manage} onMove={move} round={round} />}
      {view === 'table' && <Table key={round} url={`${base}/leads?limit=20&${filters}`} onPage={(n) => set('page', n > 1 ? String(n) : '')} />}
      {view === 'agenda' && <Agenda url={`${base}/agenda`} />}
      {view === 'insights' && <Insights url={`${base}/lead-insights`} />}
      {dialog?.kind === 'new' && <LeadDialog org={org} properties={properties} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'import' && <ImportDialog org={org} properties={properties} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'lost' && <LostDialog org={org} lead={dialog.lead} onClose={() => setDialog(null)} onDone={done} />}
    </div>
  );
}
