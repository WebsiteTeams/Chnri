import { useEffect, useState } from 'react';
import api from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Download, Document, ArrowRight } from '../Icons.jsx';
import { download } from '../../utils/bulkImport.js';

const RULES = [
  'One row per auction property. Row 1 holds the column headings.',
  'You upload two files: the Excel or CSV file, and one ZIP with pictures in a media/ folder and documents in a documents/ folder.',
  'Name the files on the Media and Documents sheets by Auction Key, or in the Image Files and Document Files columns (the only way in a CSV).',
  'Columns marked * are required. Optional columns can be left empty.',
  'Dates: 2027-02-10 or 10/02/2027. Times: 11:00 or 2:30 PM. Amounts: rupees, digits only.',
  'The same bank and auction notice number is one auction: repeats are held back as duplicates and never overwrite anything.',
  'Imported listings are never published automatically. They wait for RNI verification.',
  'Do not start a cell with = + - or @. Such cells are refused for your safety.',
];

export default function TemplateStep({ onNext }) {
  const toast = useToast();
  const [guide, setGuide] = useState(null);
  useEffect(() => { api.get('/bank-auction-imports/guide').then((r) => setGuide(r.data.data)).catch(() => setGuide(null)); }, []);

  const get = (format) => download(api, `/bank-auction-imports/template?format=${format}`, `RNI_Bank_Auction_Import_Template.${format}`)
    .catch(() => toast.error('The template could not be downloaded'));

  const fields = guide?.fields || [];
  return (
    <div className="stack bi-enter">
      <section className="card card-p bi-intro">
        <div>
          <h3>1. Download a template</h3>
          <p className="muted small mt-1">Start from our template so every column matches. Already have your own sheet? Skip ahead and upload it; you can match its columns to ours.</p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn btn-outline" onClick={() => get('xlsx')}><Document /> Excel template (.xlsx)</button>
          <button type="button" className="btn btn-outline" onClick={() => get('csv')}><Download /> CSV template (.csv)</button>
        </div>
      </section>

      <section className="card card-p">
        <h4>How to fill it in</h4>
        <ul className="bi-notes">{RULES.map((r) => <li key={r}>{r}</li>)}</ul>
      </section>

      <section className="card">
        <div className="card-p"><h4>Columns</h4><p className="tiny muted mt-1">The first {fields.filter((f) => f.required).length || 16} are required. An example row is included in both templates; delete it before uploading.</p></div>
        <div className="table-wrap">
          <table className="tbl bi-tbl">
            <thead><tr><th>Column</th><th>Required</th><th>What to enter</th><th>Example</th></tr></thead>
            <tbody>
              {fields.map((f) => (
                <tr key={f.key}>
                  <td className="strong nowrap">{f.header}</td>
                  <td>{f.required ? <span className="badge badge-red">Required</span> : <span className="badge badge-outline">Optional</span>}</td>
                  <td className="small">{[f.choices && `One of: ${f.choices.slice(0, 8).join(', ')}${f.choices.length > 8 ? '…' : ''}`, f.help].filter(Boolean).join('. ') || '—'}</td>
                  <td className="small"><code>{f.example || '—'}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn btn-primary" onClick={onNext}>I have my file <ArrowRight /></button>
      </div>
    </div>
  );
}
