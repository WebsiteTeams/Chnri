import { useEffect, useRef, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Upload, X, Plus, Refresh, ChevronLeft, ChevronRight } from '../Icons.jsx';

export const IMAGE_CATEGORIES = [
  ['gallery', 'Gallery'], ['exterior', 'Exterior'], ['interior', 'Interior'], ['drone', 'Drone'],
  ['panorama', '360° image'], ['floor-plan', 'Floor plan'], ['layout-plan', 'Layout plan'],
];
const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'];
const SHRINK_ABOVE = 1.5 * 1024 * 1024;
const LONGEST_SIDE = 2400;

/** A large JPEG or PNG redrawn smaller before upload; anything else unchanged. */
export async function compress(file) {
  if (file.size <= SHRINK_ABOVE || !['image/jpeg', 'image/png'].includes(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

let nextKey = 0;

/** The listing's photos: upload with progress and retry, reorder, cover,
 *  category, caption and description for screen readers. */
export default function MediaManager({ images, cover, onChange, onBusy, max = 30 }) {
  const toast = useToast();
  const fileRef = useRef(null);
  const [queue, setQueue] = useState([]); // { key, file, progress, error }
  const [drag, setDrag] = useState(false);
  const [from, setFrom] = useState(null);
  const [url, setUrl] = useState('');
  const latest = useRef({ images, cover });
  latest.current = { images, cover };

  const sending = queue.some((q) => !q.error);
  useEffect(() => { onBusy?.(sending); }, [sending]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (nextImages, nextCover = latest.current.cover) => {
    const kept = nextImages.some((i) => i.url === nextCover) ? nextCover : (nextImages[0]?.url || '');
    latest.current = { images: nextImages, cover: kept };
    onChange(nextImages, kept);
  };
  const patch = (key, change) => setQueue((q) => q.map((x) => (x.key === key ? { ...x, ...change } : x)));

  async function send(item) {
    patch(item.key, { error: '', progress: 0 });
    try {
      const body = new FormData();
      body.append('images', await compress(item.file));
      const { data } = await api.post('/upload', body, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (e) => patch(item.key, { progress: e.total ? Math.round((e.loaded / e.total) * 100) : 0 }),
      });
      commit([...latest.current.images, { url: data.urls[0], category: 'gallery', caption: '', alt: '' }]);
      setQueue((q) => q.filter((x) => x.key !== item.key));
    } catch (e) {
      patch(item.key, { error: errMsg(e, 'Upload failed') });
    }
  }

  async function add(files) {
    const room = max - images.length - queue.length;
    const list = Array.from(files || []);
    if (list.length > room) toast.info(`A listing holds at most ${max} images`);
    const items = list.slice(0, Math.max(0, room)).map((file) => {
      nextKey += 1;
      const error = !ACCEPTED.includes(file.type) ? 'Only JPG, PNG, WEBP or GIF images'
        : (file.size > MAX_BYTES && !['image/jpeg', 'image/png'].includes(file.type)) ? 'Larger than 5 MB' : '';
      return { key: nextKey, file, progress: 0, error };
    });
    setQueue((q) => [...q, ...items]);
    // one at a time keeps the order the files were chosen in
    for (const item of items) if (!item.error) await send(item); // eslint-disable-line no-await-in-loop
  }

  function addUrl() {
    const clean = url.trim();
    if (!clean) return;
    if (!/^https?:\/\//i.test(clean)) { toast.error('Enter a full image address starting with https://'); return; }
    commit([...images, { url: clean, category: 'gallery', caption: '', alt: '' }]);
    setUrl('');
  }

  const move = (i, to) => {
    if (to < 0 || to >= images.length || i === to) return;
    const next = [...images];
    next.splice(to, 0, next.splice(i, 1)[0]);
    commit(next);
  };
  const edit = (i, change) => commit(images.map((x, k) => (k === i ? { ...x, ...change } : x)));

  return (
    <div className="media">
      <div className={`uploader ${drag ? 'drag' : ''}`} role="button" tabIndex={0}
           onClick={() => fileRef.current?.click()}
           onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileRef.current?.click(); } }}
           onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
           onDragLeave={() => setDrag(false)}
           onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) add(e.dataTransfer.files); }}>
        <Upload />
        <div className="strong small">Drag photos here or click to browse</div>
        <div className="tiny muted">JPG, PNG, WEBP or GIF · up to 5 MB (large photos are reduced first) · {images.length} of {max}</div>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      </div>

      <div className="row mt-2" style={{ gap: 8 }}>
        <input className="input" placeholder="…or paste an image address" value={url} onChange={(e) => setUrl(e.target.value)}
               onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addUrl(); } }} style={{ flex: 1 }} aria-label="Image address" />
        <button type="button" className="btn btn-outline btn-sm" onClick={addUrl}><Plus /> Add</button>
      </div>

      {queue.length > 0 && (
        <ul className="upload-queue mt-2" aria-live="polite">
          {queue.map((q) => (
            <li key={q.key}>
              <span className="clamp-1">{q.file.name}</span>
              {q.error ? (
                <>
                  <span className="err-text">{q.error}</span>
                  <button type="button" className="btn btn-xs btn-outline" onClick={() => send(q)}><Refresh /> Retry</button>
                  <button type="button" className="btn btn-xs btn-ghost" onClick={() => setQueue((x) => x.filter((y) => y.key !== q.key))} aria-label="Discard"><X /></button>
                </>
              ) : <progress max="100" value={q.progress} aria-label={`Uploading ${q.file.name}`} />}
            </li>
          ))}
        </ul>
      )}

      {images.length > 0 && (
        <ol className="media-grid mt-3">
          {images.map((image, i) => (
            <li key={`${image.url}-${i}`} className="media-item card" draggable
                onDragStart={() => setFrom(i)} onDragEnd={() => setFrom(null)}
                onDragOver={(e) => { if (from !== null) e.preventDefault(); }}
                onDrop={(e) => { if (from === null) return; e.preventDefault(); move(from, i); setFrom(null); }}>
              <div className="media-thumb">
                <img src={image.url} alt={image.alt || image.caption || `Photo ${i + 1}`} />
                {image.url === cover && <span className="badge badge-brand">Cover</span>}
                <button type="button" className="media-del" onClick={() => commit(images.filter((_, k) => k !== i))} aria-label={`Delete photo ${i + 1}`}><X /></button>
              </div>
              <div className="media-fields">
                <select className="select" value={image.category} onChange={(e) => edit(i, { category: e.target.value })} aria-label="Photo type">
                  {IMAGE_CATEGORIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <input className="input" placeholder="Caption" maxLength={160} value={image.caption} onChange={(e) => edit(i, { caption: e.target.value })} aria-label="Caption" />
                <input className="input" placeholder="Describe the photo (alt text)" maxLength={160} value={image.alt} onChange={(e) => edit(i, { alt: e.target.value })} aria-label="Alt text" />
                <div className="row-between">
                  <div className="row" style={{ gap: 4 }}>
                    <button type="button" className="btn btn-xs btn-outline" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label="Move earlier"><ChevronLeft /></button>
                    <button type="button" className="btn btn-xs btn-outline" disabled={i === images.length - 1} onClick={() => move(i, i + 1)} aria-label="Move later"><ChevronRight /></button>
                  </div>
                  <button type="button" className="btn btn-xs btn-ghost" disabled={image.url === cover} onClick={() => commit(images, image.url)}>Set as cover</button>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
