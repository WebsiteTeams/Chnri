import { useEffect, useRef, useState } from 'react';
import api from '../../api/client.js';
import { Play, Pause } from '../Icons.jsx';
import { cleanScene } from './TimelineEditor.jsx';
import { seconds, starts, total } from '../../utils/videoStudio.js';

const getBlob = (path) => api.get(path, { responseType: 'blob' }).then((r) => URL.createObjectURL(r.data));

/** Step 8: plays the draft: pictures drawn by the renderer, the narration made so far, and the music. It is a preview, not the MP4. */
export default function PreviewPlayer({ project, scenes, plan, go }) {
  const [t, setT] = useState(0); const [playing, setPlaying] = useState(false); const [img, setImg] = useState(''); const [ready, setReady] = useState(false);
  const T = total(scenes); const t0 = starts(scenes);
  const audios = useRef([]); const music = useRef(null); const clock = useRef({ from: 0, at: 0 }); const stale = useRef(0);
  const sceneAt = (x) => Math.max(0, t0.findLastIndex((s) => s <= x));
  const idx = sceneAt(t); const scene = scenes[idx];

  // load the sound once (again only if the clips or the music really change)
  const soundKey = JSON.stringify([(plan?.clips || []).map((c) => c.asset), project.music?.track, project.music?.muted]);
  useEffect(() => {
    let live = true; const made = [];
    (async () => {
      const clips = []; for (const c of plan?.clips || []) { if (!c.asset) continue; try { const url = await getBlob(`/video-studio/assets/${c.asset}/audio`); made.push(url); const a = new Audio(url); a.volume = Math.min(1, project.voice.volume ?? 1); clips.push({ ...c, a }); } catch { /* a clip that is missing stays silent */ } }
      let m = null; if (project.music?.track && !project.music.muted) { try { const url = await getBlob(`/video-studio/music/${project.music.track}/audio`); made.push(url); m = new Audio(url); m.loop = true; } catch { /* no music */ } }
      if (live) { audios.current = clips; music.current = m; setReady(true); }
    })();
    return () => { live = false; audios.current.forEach((c) => c.a.pause()); music.current?.pause(); made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [soundKey]); // eslint-disable-line

  // the picture for this moment
  useEffect(() => {
    const n = ++stale.current; const h = setTimeout(() => {
      api.post(`/video-studio/projects/${project.id}/frame`, { scene: idx, at: Math.min(Math.max(0, t - t0[idx]), scene.duration - 0.05), width: playing ? 480 : 640, scenes: scenes.map(cleanScene) }, { responseType: 'blob' })
        .then((r) => { if (n === stale.current) setImg((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(r.data); }); }).catch(() => {});
    }, playing ? 0 : 120);
    return () => clearTimeout(h);
  }, [Math.round(t * 4), idx]); // eslint-disable-line

  // the clock, and the sound that goes with it
  useEffect(() => {
    if (!playing) { audios.current.forEach((c) => c.a.pause()); music.current?.pause(); return undefined; }
    clock.current = { from: t, at: performance.now() };
    const id = setInterval(() => {
      const x = clock.current.from + (performance.now() - clock.current.at) / 1000;
      if (x >= T) { setPlaying(false); setT(0); return; }
      setT(x);
      let speaking = false;
      for (const c of audios.current) {
        const on = x >= c.start && x < c.start + (c.seconds || 0); speaking = speaking || on;
        if (on && c.a.paused) { c.a.currentTime = x - c.start; c.a.play().catch(() => {}); } else if (!on && !c.a.paused) c.a.pause();
      }
      if (music.current) { music.current.volume = Math.min(1, (project.music.volume ?? 0.25) * (speaking ? 0.35 : 1)); if (music.current.paused) { music.current.currentTime = x % (music.current.duration || 1e9); music.current.play().catch(() => {}); } }
    }, 100);
    return () => clearInterval(id);
  }, [playing]); // eslint-disable-line

  const seek = (x) => { setT(x); clock.current = { from: x, at: performance.now() }; audios.current.forEach((c) => c.a.pause()); };
  const subtitle = (scene?.narration || '').split(/\n\s*\n/).filter(Boolean);
  const portrait = project.aspect === '9:16';

  return (
    <div className="stack" style={{ gap: 12, maxWidth: 860 }}>
      <div className="vs-warn">This is a <b>draft preview</b>: a quick look at the scenes, text and sound. The finished MP4 is made in the next step and looks smoother.</div>
      <div className="vs-canvas" style={portrait ? { minHeight: 420 } : undefined}>
        {img ? <img src={img} alt="Draft preview" style={portrait ? { maxHeight: 520 } : undefined} /> : <span style={{ color: '#94a3b8' }}>Drawing preview…</span>}
        <span className="vs-draft">DRAFT PREVIEW</span>
      </div>
      {subtitle.length > 0 && <div className="card card-p small" style={{ textAlign: 'center' }}>{subtitle.map((l, i) => <div key={i}>{l}</div>)}</div>}
      <div className="row" style={{ gap: 10 }}>
        <button type="button" className="btn btn-primary" onClick={() => setPlaying(!playing)}>{playing ? <><Pause /> Pause</> : <><Play /> Play</>}</button>
        <input type="range" min="0" max={T} step="0.1" value={Math.min(t, T)} onChange={(e) => seek(Number(e.target.value))} style={{ flex: 1 }} aria-label="Position" />
        <span className="small muted" style={{ minWidth: 78, textAlign: 'right' }}>{seconds(t)} / {seconds(T)}</span>
      </div>
      <div className="row wrap" style={{ gap: 6 }}>{scenes.map((s, i) => <button key={s.id} type="button" className={`btn btn-xs ${i === idx ? 'btn-primary' : 'btn-outline'}`} onClick={() => seek(t0[i])}>{i + 1}. {s.title}</button>)}</div>
      {project.voice.mode === 'ai' && !(plan?.clips || []).length && <p className="small muted">Narration has not been made yet, so you will not hear it here. Make it in the Voice step.</p>}
      {!ready && <p className="small muted">Loading sound…</p>}
      <div className="row wrap" style={{ gap: 8 }}>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => go('scenes')}>Back to the scenes</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => go('voice')}>Change voice</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => go('music')}>Change music</button>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => go('generate')}>Generate the video</button>
      </div>
    </div>
  );
}
