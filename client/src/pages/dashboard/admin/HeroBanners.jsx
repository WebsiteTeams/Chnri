import { useCallback, useEffect, useRef, useState } from 'react';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { LoadError } from '../../../components/ui.jsx';
import { Upload, Plus } from '../../../components/Icons.jsx';

/** The pictures that slide behind the home page headline. */
export default function HeroBanners() {
  const toast = useToast();
  const fileRef = useRef(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setError('');
    return api.get('/admin/home-banners').then((r) => setData(r.data)).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  /** Runs one change, then shows what the server now holds. */
  async function change(work, done) {
    setBusy(true);
    try {
      await work();
      toast.success(done);
    } catch (e) {
      toast.error(errMsg(e));
    }
    await load();
    setBusy(false);
  }

  if (error) return <LoadError message={error} onRetry={load} />;
  if (!data) return <p className="muted small">Loading the banner pictures…</p>;
  const { data: items, limit } = data;
  const room = limit - items.length;

  function upload(files) {
    const list = Array.from(files || []).slice(0, room);
    if (!list.length) return;
    change(async () => {
      const form = new FormData();
      list.forEach((f) => form.append('images', f));
      const sent = await api.post('/upload', form, { headers: { 'Content-Type': 'multipart/form-data' } });
      for (const image of sent.data.urls) await api.post('/admin/home-banners', { image });
    }, list.length === 1 ? 'Banner picture added' : `${list.length} banner pictures added`);
  }

  function addUrl(e) {
    e.preventDefault();
    const image = url.trim();
    if (!image) return;
    change(async () => { await api.post('/admin/home-banners', { image }); setUrl(''); }, 'Banner picture added');
  }

  function move(i, by) {
    const ids = items.map((x) => x.id);
    [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
    change(() => api.put('/admin/home-banners/order', { ids }), 'Order saved');
  }

  return (
    <section className="card card-p" aria-label="Hero banner">
      <h3>Hero banner pictures: {items.length} of {limit}</h3>
      <p className="tiny muted mt-1">
        These slide behind the headline on the home page, in this order. With none shown, the built-in picture is used.
        Wide pictures of at least 1600 px look best.
      </p>

      {items.length > 0 && (
        <ul className="home-picks mt-2">
          {items.map((b, i) => (
            <li key={b.id} className="home-pick">
              <img src={b.image} alt={`Banner ${i + 1}`} />
              <div className="home-pick-text">
                <span className="strong">Picture {i + 1}</span>
                {!b.active && <span className="badge badge-amber mt-1">Hidden</span>}
              </div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-xs btn-outline" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={`Move picture ${i + 1} up`}>Up</button>
                <button type="button" className="btn btn-xs btn-outline" disabled={busy || i === items.length - 1} onClick={() => move(i, 1)} aria-label={`Move picture ${i + 1} down`}>Down</button>
                <button type="button" className="btn btn-xs btn-outline" disabled={busy}
                        onClick={() => change(() => api.patch(`/admin/home-banners/${b.id}`, { active: !b.active }), b.active ? 'Picture hidden' : 'Picture shown')}>
                  {b.active ? 'Hide' : 'Show'}
                </button>
                <button type="button" className="btn btn-xs btn-danger" disabled={busy} aria-label={`Delete picture ${i + 1}`}
                        onClick={() => window.confirm('Delete this banner picture?') && change(() => api.delete(`/admin/home-banners/${b.id}`), 'Picture deleted')}>
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {room > 0 && (
        <>
          <button type="button" className="btn btn-primary btn-sm mt-2" disabled={busy} onClick={() => fileRef.current?.click()}>
            <Upload /> {busy ? 'Working…' : 'Upload pictures'}
          </button>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple hidden
                 onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
          <form className="row mt-2" style={{ gap: 8 }} onSubmit={addUrl}>
            <input className="input" type="url" value={url} onChange={(e) => setUrl(e.target.value)} style={{ flex: 1 }}
                   placeholder="…or paste an image URL (https://)" aria-label="Banner image URL" />
            <button type="submit" className="btn btn-outline btn-sm" disabled={busy}><Plus /> Add</button>
          </form>
        </>
      )}
    </section>
  );
}
