import { useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Modal, Notice } from '../ui.jsx';
import { bhkMixText, download } from '../../utils/bulkImport.js';
import { TYPE_LABEL, PURPOSE_LABEL, rupees } from '../../utils/format.js';
import ZipSummary, { RecordFiles } from './ZipSummary.jsx';
import TwoUploads from './TwoUploads.jsx';
import { WORKBOOK } from './UploadStep.jsx';

const STATE = { valid: ['Ready', 'badge-green'], invalid: ['Has errors', 'badge-red'], duplicate: ['Already listed', 'badge-amber'] };

function Issues({ list }) {
  if (!list.length) return null;
  return (
    <ul className="bi-issues">
      {list.map((i, n) => (
        <li key={n} className={i.level}>
          <b>{i.sheet}{i.row ? ` · row ${i.row}` : ''}{i.field ? ` · ${i.field}` : ''}</b> {i.message}
        </li>
      ))}
    </ul>
  );
}

function Group({ group, issues, open, onToggle }) {
  const [label, cls] = STATE[group.status];
  return (
    <article className={`card bi-group ${group.status}`} data-group={group.key || group.row}>
      <button type="button" className="bi-group-head" aria-expanded={open} onClick={onToggle}>
        <span className="bi-caret" aria-hidden="true">▸</span>
        <span style={{ minWidth: 0, flex: 1 }}>
          <b className="clamp-1">{group.title}</b>
          <small className="tiny muted">
            Row {group.row} · {group.key || 'no key'} · {TYPE_LABEL[group.property_type] || '—'} · {PURPOSE_LABEL[group.purpose] || '—'} · {[group.locality, group.city].filter(Boolean).join(', ')}
            {group.price ? ` · ${rupees(group.price)}` : ''}
          </small>
        </span>
        <span className="row wrap" style={{ gap: 6, justifyContent: 'flex-end' }}>
          {group.units.length > 0 && <span className="badge badge-outline">{group.units.length} units</span>}
          {group.errors > 0 && <span className="badge badge-red">{group.errors} error{group.errors > 1 ? 's' : ''}</span>}
          {group.warnings > 0 && <span className="badge badge-amber">{group.warnings} warning{group.warnings > 1 ? 's' : ''}</span>}
          <span className={`badge ${cls}`}>{label}</span>
        </span>
      </button>
      {open && (
        <div className="bi-group-body bi-enter">
          <p className="tiny muted">{group.media} media row(s) · {group.documents} document row(s){group.bhk_mix.length ? ` · ${bhkMixText(group.bhk_mix)}` : ''}</p>
          <Issues list={issues} />
          <RecordFiles files={group.files} />
          {group.units.length > 0 && (
            <div className="table-wrap">
              <table className="tbl bi-tbl">
                <thead><tr><th>Row</th><th>Unit</th><th>BHK</th><th>Floor</th><th>Area</th><th>{group.purpose === 'sale' ? 'Price' : 'Rent'}</th><th>Check</th></tr></thead>
                <tbody>
                  {group.units.map((u) => {
                    const amount = group.purpose === 'sale' ? u.price : u.rent;
                    return (
                      <tr key={u.row} className={u.ok ? '' : 'bad'}>
                        <td>{u.row}</td><td className="strong">{u.unit_number || '—'}</td><td>{u.bhk ?? '—'}</td><td>{u.floor_no ?? '—'}</td>
                        <td>{u.area ? `${u.area} ${u.area_unit}` : '—'}</td><td>{amount ? rupees(amount) : '—'}</td>
                        <td><span className={`badge ${u.ok ? 'badge-green' : 'badge-red'}`}>{u.ok ? 'OK' : 'Error'}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

/** What the workbook holds, what is wrong with it, and the confirmation. */
export default function PreviewStep({ batch, onConfirmed, onRestart, onChecked }) {
  const toast = useToast();
  const t = batch.totals;
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState(() => new Set(batch.preview.filter((g) => g.status === 'invalid').slice(0, 3).map((g) => g.row)));
  const [asking, setAsking] = useState(false);
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState(false);

  const cards = [
    ['Properties', t.properties], ['Buildings with units', t.buildings], ['Units', t.units], ['Media references', t.media],
    ['Documents', t.documents], ['Ready to import', t.valid_properties, 'ok'], ['Errors', t.errors, t.errors ? 'bad' : ''], ['Warnings', t.warnings, t.warnings ? 'warn' : ''],
  ];
  const keys = new Set(batch.preview.map((g) => g.key).filter(Boolean));
  const loose = batch.issues.filter((i) => !i.key || !keys.has(i.key));
  const issuesOf = (g) => batch.issues.filter((i) => (g.key ? i.key === g.key : i.sheet === 'Properties' && i.row === g.row)
    && (i.sheet !== 'Properties' || i.row === g.row));
  const shown = batch.preview.filter((g) => filter === 'all' || g.status === filter);
  const toggle = (row) => setOpen((s) => { const next = new Set(s); if (!next.delete(row)) next.add(row); return next; });

  async function confirm() {
    setBusy(true);
    try {
      const { data } = await api.post(`/property-imports/${batch.id}/confirm`, { confirm: true, declared: true });
      onConfirmed(data.data);
    } catch (e) {
      toast.error(errMsg(e));
      setBusy(false);
    }
  }

  async function discard() {
    try { await api.delete(`/property-imports/${batch.id}`); onRestart(); } catch (e) { toast.error(errMsg(e)); }
  }

  return (
    <div className="stack bi-enter">
      <h4>Excel validation</h4>
      <div className="bi-cards">
        {cards.map(([label, value, tone]) => <div key={label} className={`card bi-card ${tone || ''}`} data-card={label}><b>{value}</b><span>{label}</span></div>)}
      </div>

      {t.errors > 0 && (
        <Notice type="info">
          {t.invalid_properties > 0 && `${t.invalid_properties} propert${t.invalid_properties > 1 ? 'ies are' : 'y is'} held back whole because of errors. `}
          {t.orphan_units > 0 && `${t.orphan_units} unit row(s) match no property. `}
          Correct the workbook and upload it again, or import only the ready ones.
        </Notice>
      )}

      <ZipSummary zip={batch.zip} name={batch.zip_name} size={batch.zip_size} />

      <details className="card card-p" data-replace>
        <summary className="strong small">Replace the Excel or ZIP file and check again</summary>
        <p className="tiny muted mt-1">Choose only what you changed; the other file is kept.</p>
        <div className="mt-2">
          <TwoUploads sheet={WORKBOOK} url={`/property-imports/${batch.id}/sources`} method="put" replace submitLabel="Check again" onDone={onChecked} />
        </div>
      </details>

      <div className="row-between">
        <div className="pills">
          {[['all', 'All'], ['valid', 'Ready'], ['invalid', 'Errors'], ['duplicate', 'Already listed']].map(([k, label]) => (
            <button key={k} type="button" className={`pill ${filter === k ? 'on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {label} <span className="tiny muted">({k === 'all' ? batch.preview.length : batch.preview.filter((g) => g.status === k).length})</span>
            </button>
          ))}
        </div>
        <div className="row wrap">
          {batch.issues.length > 0 && <button type="button" className="btn btn-xs btn-outline" onClick={() => download(api, `/property-imports/${batch.id}/errors`, 'import-errors.xlsx').catch(() => toast.error('The report could not be downloaded'))}>Download error report</button>}
          <button type="button" className="btn btn-xs btn-outline" onClick={onRestart}>Start again</button>
        </div>
      </div>

      {shown.map((g) => <Group key={g.row} group={g} issues={issuesOf(g)} open={open.has(g.row)} onToggle={() => toggle(g.row)} />)}
      {!shown.length && <p className="card card-p center muted small">Nothing in this view.</p>}

      {loose.length > 0 && (
        <section className="card card-p">
          <h4>Rows that belong to no property</h4>
          <Issues list={loose} />
        </section>
      )}

      <div className="card card-p bi-actions">
        <button type="button" className="btn btn-ghost" onClick={discard}>Discard</button>
        <span className="small muted" style={{ flex: 1 }}>Nothing has been created yet.</span>
        <button type="button" className="btn btn-primary" disabled={!t.valid_properties} onClick={() => setAsking(true)}>
          {t.valid_properties ? `Import ${t.valid_properties} propert${t.valid_properties > 1 ? 'ies' : 'y'}` : 'Nothing can be imported yet'}
        </button>
      </div>

      {asking && (
        <Modal title="Confirm import" onClose={() => !busy && setAsking(false)}
               footer={(
                 <>
                   <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
                   <button type="button" className="btn btn-primary" disabled={busy || !declared} onClick={confirm}>{busy ? 'Starting…' : 'Confirm import'}</button>
                 </>
               )}>
          <p className="strong" data-confirm-text>You are about to import {t.valid_properties} propert{t.valid_properties === 1 ? 'y' : 'ies'} and {t.valid_units} unit{t.valid_units === 1 ? '' : 's'}.</p>
          <ul className="bi-notes">
            <li>Each property is created as a separate listing. Units are linked to their building.</li>
            <li>Every listing goes to admin verification and stays private until then.</li>
            <li>Nothing is approved or published by this import. After approval you publish each listing yourself, and its microsite separately.</li>
            {t.invalid_properties + t.duplicate_properties > 0 && <li>Left out because of errors or because already listed: {t.invalid_properties + t.duplicate_properties}.</li>}
          </ul>
          <label className="checkline mt-2">
            <input type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} />
            <span>I own these properties or am authorised to list them.</span>
          </label>
        </Modal>
      )}
    </div>
  );
}
