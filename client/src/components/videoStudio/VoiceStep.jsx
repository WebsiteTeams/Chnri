import { useEffect, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { Notice } from '../ui.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Upload, Trash, Refresh } from '../Icons.jsx';
import { AuthAudio } from './Blob.jsx';
import { RECORDING_TYPES } from '../../utils/videoStudio.js';

const need = (lang) => (lang === 'ta' ? ['ta'] : lang === 'en' ? ['en'] : ['ta', 'en']);

/** Step 4: who speaks. AI male, AI female, the person's own recording, or nobody. */
export default function VoiceStep({ project, save, reload }) {
  const toast = useToast();
  const v = project.voice || { mode: 'none' };
  const [caps, setCaps] = useState(null); const [sample, setSample] = useState({}); const [busy, setBusy] = useState(''); const [plan, setPlan] = useState(null);
  const [consent, setConsent] = useState(false);
  useEffect(() => { api.get('/video-studio/voice/capabilities').then((r) => setCaps(r.data.data)).catch(() => setCaps({ configured: false })); }, []);

  const langs = need(project.language);
  const has = (g) => caps?.configured && langs.every((l) => caps.languages?.[l]?.[g]);
  const why = (g) => (!caps ? 'Checking…' : !caps.configured ? 'AI voice is not set up on this server yet' : !has(g) ? `No ${g} voice for ${langs.map((l) => (l === 'ta' ? 'Tamil' : 'English')).join(' + ')}` : '');
  const set = (patch) => save({ voice: patch });

  const hear = async (language, gender) => {
    setBusy(`s-${language}-${gender}`);
    try { const r = await api.post('/video-studio/voice/sample', { language, gender, speed: v.speed || 1 }); setSample({ ...sample, [`${language}-${gender}`]: r.data.data.asset }); } catch (e) { toast.error(errMsg(e)); }
    setBusy('');
  };
  const regenerate = async () => {
    setBusy('narr');
    try { const r = await api.post(`/video-studio/projects/${project.id}/narration`); setPlan(r.data.data.plan); toast.success('Narration is ready'); } catch (e) { toast.error(errMsg(e)); }
    setBusy('');
  };
  const upload = async (file, scene) => {
    if (!file) return;
    if (!consent && !v.consent) { toast.error('Please confirm the recording is yours to use.'); return; }
    setBusy('up'); const fd = new FormData(); fd.append('file', file); fd.append('consent', 'true'); if (scene) fd.append('scene', scene);
    try { await api.post(`/video-studio/projects/${project.id}/voice`, fd, { headers: { 'Content-Type': 'multipart/form-data' } }); toast.success('Recording added'); await reload(); } catch (e) { toast.error(errMsg(e)); }
    setBusy('');
  };
  const removeOwn = async () => { try { await api.delete(`/video-studio/projects/${project.id}/voice`); await reload(); } catch (e) { toast.error(errMsg(e)); } };

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="vs-opts">
        <button type="button" className={`vs-opt ${v.mode === 'none' ? 'on' : ''}`} onClick={() => set({ mode: 'none' })}><b>No voice-over</b><span className="small muted">Music and on-screen text only</span></button>
        {['male', 'female'].map((g) => (
          <button key={g} type="button" disabled={!has(g)} className={`vs-opt ${v.mode === 'ai' && v.gender === g ? 'on' : ''}`} onClick={() => set({ mode: 'ai', gender: g })}>
            <b>AI {g === 'male' ? 'Male' : 'Female'}</b><span className="small muted">{why(g) || 'Natural narration in your language'}</span>
          </button>))}
        <button type="button" className={`vs-opt ${v.mode === 'own' ? 'on' : ''}`} onClick={() => set({ mode: 'own' })}><b>Upload Own Voice</b><span className="small muted">MP3, WAV, M4A or AAC</span></button>
      </div>

      {v.mode === 'ai' && <div className="card card-p stack" style={{ gap: 14 }}>
        <label className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={!!v.consent} onChange={(e) => set({ consent: e.target.checked })} style={{ marginTop: 4 }} />
          <span className="small">I agree that the narration text of this video is sent to the voice provider ({caps?.provider || 'AI voice service'}) to make the audio. Nothing else is sent.</span>
        </label>
        <div className="form-grid">
          <label className="field"><span>Speaking speed: {(v.speed || 1).toFixed(2)}×</span><input type="range" min="0.7" max="1.3" step="0.05" value={v.speed || 1} onChange={(e) => set({ speed: Number(e.target.value) })} /></label>
          <label className="field"><span>Voice volume: {Math.round((v.volume ?? 1) * 100)}%</span><input type="range" min="0" max="1" step="0.05" value={v.volume ?? 1} onChange={(e) => set({ volume: Number(e.target.value) })} /></label>
        </div>
        <div><h4 className="mb-2" style={{ fontSize: '.9rem' }}>Hear the voice</h4>
          <div className="row wrap" style={{ gap: 12 }}>{langs.map((l) => (
            <div key={l} className="row" style={{ gap: 8 }}>
              <button type="button" className="btn btn-sm btn-outline" disabled={busy.startsWith('s-') || !has(v.gender)} onClick={() => hear(l, v.gender)}>{l === 'ta' ? 'Tamil' : 'English'} sample</button>
              {sample[`${l}-${v.gender}`] && <AuthAudio path={`/video-studio/assets/${sample[`${l}-${v.gender}`]}/audio`} />}
            </div>))}</div></div>
        <div className="row wrap" style={{ gap: 10 }}>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy === 'narr' || !v.consent} onClick={regenerate}><Refresh /> {busy === 'narr' ? 'Making narration…' : 'Make / regenerate narration'}</button>
          <span className="small muted">The narration is also made automatically when you generate the video.</span>
        </div>
        {plan?.scenes.some((s) => s.overflow) && <div className="vs-warn">Some lines are longer than their scenes. The scenes will be lengthened so nothing is cut off. You can also adjust them in the Scenes step.</div>}
      </div>}

      {v.mode === 'own' && <div className="card card-p stack" style={{ gap: 12 }}>
        <label className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={consent || !!v.consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 4 }} />
          <span className="small">This is my own voice, or I have permission to use it. RNI uses the recording only to make this video. It is never sent to an AI provider and never used to copy a voice.</span>
        </label>
        {v.asset ? <div className="stack" style={{ gap: 8 }}>
          <AuthAudio path={`/video-studio/assets/${v.asset}/audio`} />
          <div className="row wrap" style={{ gap: 8 }}>
            <label className="btn btn-sm btn-outline"><Upload /> Replace<input type="file" accept={RECORDING_TYPES} hidden onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} /></label>
            <button type="button" className="btn btn-sm btn-outline" onClick={removeOwn}><Trash /> Remove</button>
          </div></div>
          : <label className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}><Upload /> {busy === 'up' ? 'Checking…' : 'Upload recording'}<input type="file" accept={RECORDING_TYPES} hidden disabled={busy === 'up'} onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} /></label>}
        <label className="field"><span>Voice volume: {Math.round((v.volume ?? 1) * 100)}%</span><input type="range" min="0" max="1" step="0.05" value={v.volume ?? 1} onChange={(e) => set({ volume: Number(e.target.value) })} /></label>
        <p className="small muted">A recording plays from the start of the video. To use a different recording for one scene, open that scene in the Scenes step.</p>
      </div>}
      {v.mode === 'none' && <Notice type="info">The video will have music (if you choose some) and on-screen text, without narration.</Notice>}
    </div>
  );
}
