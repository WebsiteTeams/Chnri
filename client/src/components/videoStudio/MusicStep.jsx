import { useEffect, useState } from 'react';
import api from '../../api/client.js';
import { Empty, PageLoader } from '../ui.jsx';
import { AuthAudio } from './Blob.jsx';
import { MUSIC_CATEGORIES } from '../../utils/videoStudio.js';
import { seconds } from '../../utils/videoStudio.js';

/** Step 5: background music. It lowers by itself while the narration speaks. */
export default function MusicStep({ project, save }) {
  const m = project.music || {};
  const [tracks, setTracks] = useState(null); const [hear, setHear] = useState('');
  useEffect(() => { api.get('/video-studio/music').then((r) => setTracks(r.data.data)).catch(() => setTracks([])); }, []);
  if (!tracks) return <PageLoader label="Loading music…" />;
  const groups = Object.keys(MUSIC_CATEGORIES).map((k) => [k, tracks.filter((t) => t.category === k)]).filter(([, l]) => l.length);
  const none = !m.track;
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="vs-opts">
        <button type="button" className={`vs-opt ${none ? 'on' : ''}`} onClick={() => save({ music: { track: null } })}><b>No music</b><span className="small muted">Voice and text only</span></button>
      </div>
      {!tracks.length ? <Empty title="The music library is empty">An administrator adds licensed tracks. You can still make a video without music.</Empty> : groups.map(([k, list]) => (
        <div key={k}><h4 className="mb-2" style={{ fontSize: '.92rem' }}>{MUSIC_CATEGORIES[k]}</h4>
          <div className="stack" style={{ gap: 8 }}>{list.map((t) => (
            <div key={t.id} className={`vs-opt ${m.track === t.id ? 'on' : ''}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 160px' }}><b>{t.title}</b> <span className="small muted">{seconds(t.duration)}</span></div>
              <button type="button" className="btn btn-xs btn-outline" onClick={() => setHear(hear === t.id ? '' : t.id)}>{hear === t.id ? 'Hide player' : 'Preview'}</button>
              {hear === t.id && <AuthAudio path={`/video-studio/music/${t.id}/audio`} />}
              <button type="button" className={`btn btn-xs ${m.track === t.id ? 'btn-primary' : 'btn-outline'}`} onClick={() => save({ music: { track: t.id, muted: false } })}>{m.track === t.id ? 'Selected' : 'Select'}</button>
            </div>))}</div></div>))}
      {m.track && <div className="card card-p stack" style={{ gap: 10 }}>
        <label className="field"><span>Music volume: {Math.round((m.volume ?? 0.25) * 100)}%</span><input type="range" min="0" max="1" step="0.05" value={m.volume ?? 0.25} onChange={(e) => save({ music: { volume: Number(e.target.value) } })} /></label>
        <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={!!m.muted} onChange={(e) => save({ music: { muted: e.target.checked } })} /> <span className="small">Mute the music (keeps the choice)</span></label>
        <p className="small muted">The music fades in and out, and goes quieter automatically while someone is speaking.</p>
      </div>}
    </div>
  );
}
