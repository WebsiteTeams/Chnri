import { useEffect, useState } from 'react';
import axios from 'axios';
import api from '../../api/client.js';

/** An address for a private file (video, audio, picture): fetched with the sign-in, shown from memory. */
export function useBlobUrl(path, { method = 'get', body, deps = [] } = {}) {
  const [state, setState] = useState({ url: '', error: '', loading: !!path });
  useEffect(() => {
    if (!path) { setState({ url: '', error: '', loading: false }); return undefined; }
    let live = true; let made = ''; const ctl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: '' }));
    const get = () => api.request({ url: path, method, data: body, responseType: 'blob', signal: ctl.signal, timeout: 180000 });
    // a dropped connection is tried once more; an answer such as 404 is final
    get().catch((e) => { if (axios.isCancel(e) || e.response) throw e; return new Promise((r) => setTimeout(r, 400)).then(() => { if (ctl.signal.aborted) throw e; return get(); }); })
      .then((r) => { if (!live) return; made = URL.createObjectURL(r.data); setState({ url: made, error: '', loading: false }); })
      .catch((e) => { if (live && !axios.isCancel(e)) setState({ url: '', error: e.response?.status === 404 ? 'Not available' : 'Could not load', loading: false }); });
    return () => { live = false; ctl.abort(); if (made) URL.revokeObjectURL(made); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  return state;
}

export function AuthImg({ path, alt = '', className, style, fallback = null }) {
  const { url, loading } = useBlobUrl(path);
  if (!url) return loading ? <div className={`vs-skel ${className || ''}`} style={style} /> : fallback;
  return <img src={url} alt={alt} className={className} style={style} />;
}

export function AuthAudio({ path, className }) {
  const { url, error } = useBlobUrl(path);
  if (error) return <span className="muted small">{error}</span>;
  return url ? <audio controls src={url} className={className} preload="metadata" /> : <span className="muted small">Loading…</span>;
}
