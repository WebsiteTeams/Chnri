import { useState } from 'react';
import { ArrowUp, ArrowDown, X } from 'lucide-react';
import { amenityMeta } from '../property/amenityMeta.js';
import { AMENITY_LIST } from '../../utils/format.js';
import { addFeatures, removeFeature, moveFeature, featureOptions, cleanFeatures, FEATURE_LIMIT, FEATURE_LENGTH } from './features.js';

const OWN = '__own';

/** Features are chosen from a dropdown, or typed when the list has none that
 *  fits. `amenities` are the listing's own, offered first. */
export default function FeaturePicker({ value, amenities, onChange, empty = 'No features added yet. Only add what the property really has.' }) {
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const chosen = cleanFeatures(value);
  const full = chosen.length >= FEATURE_LIMIT;
  const options = featureOptions(amenities, chosen, AMENITY_LIST);

  function pick(name) {
    if (name === OWN) { setTyping(true); return; }
    if (name) onChange(addFeatures(chosen, name));
  }
  function addOwn() {
    if (!text.trim()) return;
    onChange(addFeatures(chosen, text));
    setText('');
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      <label className="stack" style={{ gap: 4 }}>
        <span className="tiny muted">Features ({chosen.length} of {FEATURE_LIMIT})</span>
        <select className="select select-sm" value="" disabled={full} onChange={(e) => pick(e.target.value)}>
          <option value="">{full ? 'Feature limit reached' : 'Choose a feature to add…'}</option>
          {options.listing.length > 0 && (
            <optgroup label="In your listing">
              {options.listing.map((f) => <option key={f} value={f}>{f}</option>)}
            </optgroup>
          )}
          <optgroup label="Other features">
            {options.other.map((f) => <option key={f} value={f}>{f}</option>)}
          </optgroup>
          <option value={OWN}>✎ Write your own…</option>
        </select>
      </label>

      {typing && !full && (
        <div className="row" style={{ gap: 6 }}>
          <input className="input input-sm" style={{ flex: 1, minWidth: 0 }} autoFocus maxLength={FEATURE_LENGTH} aria-label="Your own feature"
                 placeholder="e.g. 40 ft road frontage" value={text} onChange={(e) => setText(e.target.value)}
                 onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOwn(); } }} />
          <button type="button" className="btn btn-xs btn-dark" disabled={!text.trim()} onClick={addOwn}>Add feature</button>
        </div>
      )}

      {options.listing.length > 1 && !full && (
        <button type="button" className="btn btn-xs btn-outline" onClick={() => onChange(addFeatures(chosen, ...options.listing))}>
          Add all {options.listing.length} from your listing
        </button>
      )}

      {chosen.length > 0 ? (
        <ol className="featlist">
          {chosen.map((f, i) => {
            const Icon = amenityMeta(f).icon;
            return (
              <li key={f}>
                <Icon style={{ width: 14, height: 14 }} />
                <span>{f}</span>
                <button type="button" aria-label={`Move feature up: ${f}`} title="Move up" disabled={i === 0} onClick={() => onChange(moveFeature(chosen, i, -1))}><ArrowUp size={13} /></button>
                <button type="button" aria-label={`Move feature down: ${f}`} title="Move down" disabled={i === chosen.length - 1} onClick={() => onChange(moveFeature(chosen, i, 1))}><ArrowDown size={13} /></button>
                <button type="button" className="danger" aria-label={`Take off feature: ${f}`} title="Take off" onClick={() => onChange(removeFeature(chosen, i))}><X size={13} /></button>
              </li>
            );
          })}
        </ol>
      ) : <p className="tiny muted">{empty}</p>}
    </div>
  );
}
