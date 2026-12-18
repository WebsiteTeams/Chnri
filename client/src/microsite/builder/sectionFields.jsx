// The inputs for what a section shows beyond its heading: pictures, the gallery's
// choice of photos, the location, the footer's contacts and the navbar's menu.
import { useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import api, { errMsg } from '../../api/client.js';
import { compress } from '../../components/property/MediaManager.jsx';
import { Trash } from '../../components/Icons.jsx';
import { propertyImages, FOOTER_LINKS } from '../property/media.js';

export function Row({ label, children }) {
  return (
    <label className="stack" style={{ gap: 4 }}>
      <span className="tiny muted">{label}</span>
      {children}
    </label>
  );
}

export function TextRow({ label, value, onChange, ...rest }) {
  return (
    <Row label={label}>
      <input className="input input-sm" value={value || ''} onChange={(e) => onChange(e.target.value)} {...rest} />
    </Row>
  );
}

/** Thumbnails of the listing's own photos to pick from — `selected` is the
 *  list of chosen URLs, in the order they were picked. */
export function ImageChooser({ images, selected, onToggle }) {
  if (!images.length) return <p className="tiny muted">This listing has no photos yet.</p>;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
      {images.map((src) => {
        const pos = selected.indexOf(src);
        return (
          <button key={src} type="button" onClick={() => onToggle(src)} title={pos >= 0 ? 'Selected' : 'Select'} aria-pressed={pos >= 0}
                  style={{ position: 'relative', padding: 0, border: pos >= 0 ? '2px solid var(--navy-800, #0e2a4e)' : '2px solid transparent', borderRadius: 6, overflow: 'hidden', aspectRatio: '4 / 3', cursor: 'pointer', background: 'var(--line)' }}>
            <img src={src} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', opacity: pos >= 0 ? 1 : 0.7 }} />
            {pos >= 0 && selected.length > 1 && (
              <span style={{ position: 'absolute', top: 2, left: 2, minWidth: 16, height: 16, borderRadius: 8, background: 'var(--navy-800, #0e2a4e)', color: '#fff', fontSize: 10, fontWeight: 700, lineHeight: '16px', textAlign: 'center' }}>{pos + 1}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** One picture: from the listing's photos, uploaded now, or by its address. */
export function ImagePicker({ label, property, value, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function upload(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true); setError('');
    try {
      const body = new FormData();
      body.append('images', await compress(file));
      const { data } = await api.post('/upload', body, { headers: { 'Content-Type': 'multipart/form-data' } });
      onChange(data.urls[0]);
    } catch (err) {
      setError(errMsg(err, 'Upload failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ gap: 6 }}>
      <span className="tiny muted">{label}</span>
      <ImageChooser images={propertyImages(property)} selected={value ? [value] : []} onToggle={(src) => onChange(src === value ? '' : src)} />
      <label className="btn btn-xs btn-outline" style={{ alignSelf: 'flex-start' }}>
        {busy ? 'Uploading…' : 'Upload a picture'}
        <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={busy} onChange={upload} />
      </label>
      {error && <span className="tiny" style={{ color: 'var(--red-600, #dc2626)' }}>{error}</span>}
      <TextRow label="…or picture address" value={value} onChange={onChange} placeholder="https://…" />
      {value && <button type="button" className="btn btn-xs btn-outline" style={{ alignSelf: 'flex-start' }} onClick={() => onChange('')}>Remove picture</button>}
    </div>
  );
}

/** Which of the listing's photos a gallery shows, in what order, with captions. */
export function GalleryPhotos({ property, data, onData }) {
  const all = propertyImages(property);
  const chosen = (Array.isArray(data.images) ? data.images : []).filter((src) => all.includes(src));
  const captions = Array.isArray(data.captions) ? data.captions : [];
  const shown = chosen.length ? chosen : all;
  const caption = (src) => captions.find((c) => c.src === src)?.caption || '';
  const setCaption = (src, text) => onData({ captions: [...captions.filter((c) => c.src !== src), ...(text ? [{ src, caption: text }] : [])] });
  return (
    <div className="stack" style={{ gap: 6 }}>
      <span className="tiny muted">Photos {chosen.length ? `(${chosen.length} chosen, numbered in page order)` : '(all shown — click to choose some, in the order you want)'}</span>
      <ImageChooser images={all} selected={chosen} onToggle={(src) => onData({ images: chosen.includes(src) ? chosen.filter((u) => u !== src) : [...chosen, src] })} />
      {chosen.length > 0 && <button type="button" className="btn btn-xs btn-outline" style={{ alignSelf: 'flex-start' }} onClick={() => onData({ images: [] })}>Show all photos</button>}
      {shown.map((src, i) => (
        <TextRow key={src} label={`Caption for photo ${i + 1}`} maxLength={80} value={caption(src)} onChange={(v) => setCaption(src, v)} />
      ))}
    </div>
  );
}

export function LocationFields({ data, onData }) {
  const nearby = Array.isArray(data.nearby) ? data.nearby : [];
  const update = (i, patch) => onData({ nearby: nearby.map((n, at) => (at === i ? { ...n, ...patch } : n)) });
  return (
    <>
      <TextRow label="Address shown (blank = listing address)" maxLength={200} value={data.address} onChange={(v) => onData({ address: v })} />
      <TextRow label="Map pin: place name or latitude,longitude (blank = listing)" maxLength={200} value={data.mapQuery} onChange={(v) => onData({ mapQuery: v })} />
      <div className="stack" style={{ gap: 6 }}>
        <span className="tiny muted">Nearby places</span>
        {nearby.map((n, i) => (
          <div key={i} className="row" style={{ gap: 6 }}>
            <input className="input input-sm" style={{ flex: 2, minWidth: 0 }} aria-label={`Nearby place ${i + 1}`} placeholder="Place (e.g. Adyar Metro)" maxLength={80} value={n.name || ''} onChange={(e) => update(i, { name: e.target.value })} />
            <input className="input input-sm" style={{ flex: 1, minWidth: 0 }} aria-label={`Nearby distance ${i + 1}`} placeholder="Distance" maxLength={30} value={n.distance || ''} onChange={(e) => update(i, { distance: e.target.value })} />
            <button type="button" className="btn btn-xs" style={{ background: 'transparent' }} aria-label={`Remove nearby place ${i + 1}`} onClick={() => onData({ nearby: nearby.filter((_, at) => at !== i) })}><Trash style={{ width: 14, height: 14 }} /></button>
          </div>
        ))}
        <button type="button" className="btn btn-xs btn-outline" style={{ alignSelf: 'flex-start' }} disabled={nearby.length >= 12} onClick={() => onData({ nearby: [...nearby, { name: '', distance: '' }] })}>+ Add a place</button>
      </div>
    </>
  );
}

export function FooterFields({ data, onData }) {
  return (
    <>
      <TextRow label="Footer title (blank = property title)" maxLength={120} value={data.text} onChange={(v) => onData({ text: v })} />
      <TextRow label="Phone" maxLength={20} type="tel" value={data.phone} onChange={(v) => onData({ phone: v })} />
      <TextRow label="Email" maxLength={120} type="email" value={data.email} onChange={(v) => onData({ email: v })} />
      {FOOTER_LINKS.map(([key, name]) => (
        <TextRow key={key} label={`${name} link`} maxLength={300} placeholder="https://…" value={data[key]} onChange={(v) => onData({ [key]: v })} />
      ))}
    </>
  );
}

/** The navbar's menu: rename, show, move, remove, and add a link to any section
 *  on the page that has none yet. `targets` are [anchor, label] pairs. */
export function MenuItems({ items: saved = [], targets, onChange, eye }) {
  const items = [...saved].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const commit = (next) => onChange(next.map((it, order) => ({ ...it, order })));
  const patch = (i, change) => commit(items.map((it, at) => (at === i ? { ...it, ...change } : it)));
  const move = (i, step) => { const next = [...items]; [next[i], next[i + step]] = [next[i + step], next[i]]; commit(next); };
  const free = targets.filter(([key]) => !items.some((it) => it.key === key));
  const icon = { background: 'transparent', padding: '4px 3px' };
  return (
    <div>
      <div className="tiny muted mb-1">Menu items</div>
      <div className="stack" style={{ gap: 6 }}>
        {items.map((it, i) => (
          <div key={it.key} className="row" style={{ gap: 2 }}>
            <input className="input input-sm" style={{ flex: 1, minWidth: 0 }} aria-label={`Menu item ${i + 1}`} value={it.label} onChange={(e) => patch(i, { label: e.target.value })} />
            <button type="button" className="btn btn-xs" style={icon} aria-label={`Move menu item ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={14} /></button>
            <button type="button" className="btn btn-xs" style={icon} aria-label={`Move menu item ${i + 1} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)}><ArrowDown size={14} /></button>
            <button type="button" className="btn btn-xs" style={icon} aria-label={`Show or hide menu item ${i + 1}`} onClick={() => patch(i, { visible: it.visible === false })}>{eye(it.visible !== false)}</button>
            <button type="button" className="btn btn-xs" style={icon} aria-label={`Remove menu item ${i + 1}`} onClick={() => commit(items.filter((_, at) => at !== i))}><Trash style={{ width: 14, height: 14 }} /></button>
          </div>
        ))}
        {free.length > 0 && (
          <select className="input input-sm" aria-label="Add a menu item" value="" onChange={(e) => {
            const [key, label] = free.find(([k]) => k === e.target.value);
            commit([...items, { key, label: label.slice(0, 60), visible: true }]);
          }}>
            <option value="" disabled>+ Add a menu item…</option>
            {free.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        )}
      </div>
    </div>
  );
}
