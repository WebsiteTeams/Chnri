import { fileSize } from '../../utils/bulkImport.js';

function Names({ title, list }) {
  if (!list?.length) return null;
  return (
    <details className="mt-2">
      <summary className="small strong">{title} ({list.length})</summary>
      <ul className="bi-issues">{list.map((x, i) => <li key={i} className="warning">{x}</li>)}</ul>
    </details>
  );
}

/** What the ZIP holds, set against what the sheet names. */
export default function ZipSummary({ zip, name, size }) {
  if (!zip) return null;
  const cards = [
    ['Total files', zip.total_files], ['Valid media', zip.valid_media, 'ok'], ['Valid documents', zip.valid_documents, 'ok'],
    ['Missing referenced', zip.missing_references, zip.missing_references ? 'bad' : ''], ['Unreferenced', zip.unreferenced_files, zip.unreferenced_files ? 'warn' : ''],
    ['Invalid files', zip.invalid_files, zip.invalid_files ? 'bad' : ''], ['Duplicate filenames', zip.duplicate_filenames, zip.duplicate_filenames ? 'warn' : ''],
  ];
  return (
    <section className="card card-p" data-zip-summary>
      <h4>ZIP validation</h4>
      {name && <p className="tiny muted mt-1">{name}{size ? ` · ${fileSize(size)}` : ''}</p>}
      <div className="bi-cards mt-2">
        {cards.map(([label, value, tone]) => <div key={label} className={`card bi-card ${tone || ''}`} data-card={label}><b>{value}</b><span>{label}</span></div>)}
      </div>
      {zip.unreferenced_files > 0 && <p className="tiny muted mt-1">Files that no row names are not attached to anything.</p>}
      <Names title="Unreferenced files" list={zip.unreferenced} />
      <Names title="Invalid files" list={zip.invalid?.map((f) => `${f.path}: ${f.problem}`)} />
      <Names title="Duplicate filenames" list={zip.duplicates} />
    </section>
  );
}

/** The pictures and documents one record gets. */
export function RecordFiles({ files }) {
  if (!files?.length) return null;
  return (
    <ul className="bi-files" data-record-files>
      {files.map((f, i) => (
        <li key={i}>
          <span style={{ minWidth: 0, flex: 1 }}>
            <b className="small clamp-1">{f.name}</b>
            <small className="tiny muted">
              {f.kind === 'image' ? 'Picture' : 'Document'}{f.label ? ` · ${f.label}` : ''}{f.unit ? ` · unit ${f.unit}` : ''}
              {f.order ? ` · order ${f.order}` : ''}{f.size ? ` · ${fileSize(f.size)}` : ''}
            </small>
          </span>
          {f.cover && <span className="badge badge-blue">Cover</span>}
          {f.ok === false && <span className="badge badge-red" title={f.error}>Problem</span>}
        </li>
      ))}
    </ul>
  );
}
