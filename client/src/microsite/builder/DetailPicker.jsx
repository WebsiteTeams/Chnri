import { ArrowUp, ArrowDown, X, RotateCcw } from 'lucide-react';
import { listingDetails, pickedDetails, DETAIL_LENGTH } from './details.js';
import * as format from '../../utils/format.js';

/** Chooses which property details the About section shows, in what order and
 *  with what wording. `value` is the saved list of keys (nothing: all the
 *  listing states) and `own` the values the lister typed over the listing's.
 *  `onChange(patch, ownStep)` patches the section's data. */
export default function DetailPicker({ property, value, own, onChange }) {
  const all = listingDetails(property, format);
  const picked = pickedDetails(property, value, own, format);
  const keys = picked.map((d) => d.key);
  const hidden = all.filter((d) => !keys.includes(d.key));
  const changed = Array.isArray(value) || Object.keys(own || {}).length > 0;
  const choose = (details) => onChange({ details }, true);

  function move(i, step) {
    const next = [...keys];
    [next[i], next[i + step]] = [next[i + step], next[i]];
    choose(next);
  }
  function type(key, text) {
    onChange({ detailValues: { ...own, [key]: text } });
  }
  function useListing(key) {
    const next = { ...own };
    delete next[key];
    onChange({ detailValues: next }, true);
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      <label className="stack" style={{ gap: 4 }}>
        <span className="tiny muted">Property details ({picked.filter((d) => d.value !== null).length} showing)</span>
        <select className="select select-sm" value="" disabled={!hidden.length} onChange={(e) => e.target.value && choose([...keys, e.target.value])}>
          <option value="">{hidden.length ? 'Choose a detail to show…' : 'All details are added'}</option>
          {hidden.map((d) => (
            <option key={d.key} value={d.key}>{d.label} — {d.value ?? 'type your own'}</option>
          ))}
        </select>
      </label>

      {picked.length > 0 ? (
        <ol className="featlist">
          {picked.map((d, i) => (
            <li key={d.key} className="detail">
              <span>{d.label}{d.edited && <em>Edited</em>}</span>
              <button type="button" aria-label={`Move detail up: ${d.label}`} title="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={13} /></button>
              <button type="button" aria-label={`Move detail down: ${d.label}`} title="Move down" disabled={i === picked.length - 1} onClick={() => move(i, 1)}><ArrowDown size={13} /></button>
              <button type="button" className="danger" aria-label={`Take off detail: ${d.label}`} title="Take off" onClick={() => choose(keys.filter((k) => k !== d.key))}><X size={13} /></button>
              <div className="detail-value">
                <input className="input input-sm" aria-label={`Value: ${d.label}`} maxLength={DETAIL_LENGTH}
                       value={own?.[d.key] ?? d.listing ?? ''} placeholder={d.listing !== null ? String(d.listing) : 'Type a value to show this'}
                       onChange={(e) => type(d.key, e.target.value)} />
                {own?.[d.key] !== undefined && d.listing !== null && (
                  <button type="button" aria-label={`Use listing value: ${d.label}`} title={`Use the listing value: ${d.listing}`} onClick={() => useListing(d.key)}><RotateCcw size={13} /></button>
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : <p className="tiny muted">No property details are showing.</p>}

      {changed && (
        <button type="button" className="btn btn-xs btn-outline" onClick={() => onChange({ details: null, detailValues: {} }, true)}>Reset to listing details</button>
      )}
      <p className="tiny muted">
        Edits here change only this microsite, not your listing. A blank box shows the listing’s value.
        {property.entity_type !== 'project' && (
          <> <a href={`/dashboard/property/${property.id}/edit`} target="_blank" rel="noreferrer" className="strong">Edit listing details</a></>
        )}
      </p>
    </div>
  );
}
