import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { LoadError, Notice, PageLoader } from '../../../components/ui.jsx';
import { useToast } from '../../../context/ToastContext.jsx';
import { Check } from '../../../components/Icons.jsx';
import VoiceStep from '../../../components/videoStudio/VoiceStep.jsx';
import MusicStep from '../../../components/videoStudio/MusicStep.jsx';
import ScriptStep from '../../../components/videoStudio/ScriptStep.jsx';
import TimelineEditor, { cleanScene } from '../../../components/videoStudio/TimelineEditor.jsx';
import PreviewPlayer from '../../../components/videoStudio/PreviewPlayer.jsx';
import GenerateStep from '../../../components/videoStudio/GenerateStep.jsx';
import { STATUS, LANGS } from '../../../utils/videoStudio.js';

const STEPS = [['voice', 'Voice'], ['music', 'Music'], ['script', 'Script'], ['scenes', 'Scenes'], ['preview', 'Preview'], ['generate', 'Generate']];

/** /dashboard/video-studio/:id: steps 4 to 9 for one video. */
export default function VideoProject() {
  const { id } = useParams(); const nav = useNavigate(); const toast = useToast(); const [qs, setQs] = useSearchParams();
  const step = STEPS.some(([k]) => k === qs.get('step')) ? qs.get('step') : 'voice';
  const [project, setProject] = useState(null); const [scenes, setScenes] = useState([]); const [error, setError] = useState(''); const [saving, setSaving] = useState('saved');
  const [plan, setPlan] = useState(null); const [tpls, setTpls] = useState(null); const [change, setChange] = useState(null);
  const server = useRef('');   // the scenes as last saved, to tell edits from no change
  const lock = useRef(false);

  const load = useCallback(async (withScenes = true) => {
    try {
      const r = await api.get(`/video-studio/projects/${id}`); const p = r.data.data; setProject(p);
      if (withScenes) { setScenes(p.scenes); server.current = JSON.stringify(p.scenes.map(cleanScene)); }
    } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  const refreshPlan = useCallback(() => api.get(`/video-studio/projects/${id}/audio-plan`).then((r) => setPlan(r.data.data)).catch(() => setPlan(null)), [id]);
  useEffect(() => { if (project) refreshPlan(); }, [project?.voice?.mode, project?.voice?.gender, project?.voice?.asset, project?.language, project?.updatedAt, step]); // eslint-disable-line

  // scene edits save by themselves a moment after the last change
  const flush = useCallback(async () => {
    const body = scenes.map(cleanScene); const sig = JSON.stringify(body);
    if (!project || sig === server.current || lock.current) return;
    lock.current = true; setSaving('saving');
    try { const r = await api.patch(`/video-studio/projects/${id}`, { scenes: body }); server.current = sig; setProject(r.data.data); setSaving('saved'); }
    catch (e) { setSaving('error'); toast.error(errMsg(e)); }
    lock.current = false;
  }, [scenes, project, id]); // eslint-disable-line
  useEffect(() => { if (!project || JSON.stringify(scenes.map(cleanScene)) === server.current) return undefined; setSaving('dirty'); const t = setTimeout(flush, 1200); return () => clearTimeout(t); }, [scenes]); // eslint-disable-line

  // voice and music choices are saved one at a time, in the order they were made
  const saves = useRef(Promise.resolve()); const waiting = useRef(0);
  const save = async (patch) => {
    // show the change at once; the server's answer replaces it
    setProject((p) => ({ ...p, ...(patch.voice ? { voice: { ...p.voice, ...patch.voice } } : {}), ...(patch.music ? { music: { ...p.music, ...patch.music, track: patch.music.track === null ? undefined : (patch.music.track ?? p.music?.track) } } : {}) }));
    waiting.current += 1;
    saves.current = saves.current.then(async () => {
      try {
        const r = await api.patch(`/video-studio/projects/${id}`, patch); waiting.current -= 1;
        if (!waiting.current) setProject((p) => ({ ...r.data.data, scenes: p.scenes })); // an older answer must not undo a newer choice
      } catch (e) { waiting.current -= 1; toast.error(errMsg(e)); load(false); }
    });
    return saves.current;
  };
  const go = async (k) => { await saves.current; await flush(); setQs({ step: k }); };
  const reload = async (withScenes = false) => { await flush(); await load(withScenes); };

  useEffect(() => { if (project && !tpls) api.get('/video-studio/templates', { params: { kind: project.subject.kind, id: project.subject.id } }).then((r) => setTpls(r.data.data)).catch(() => setTpls([])); }, [project?.subject?.id]); // eslint-disable-line
  const applyChange = async () => {
    try { await api.post(`/video-studio/projects/${id}/rebuild`, change); setChange(null); await load(true); toast.success('Scenes made again'); } catch (e) { toast.error(errMsg(e)); }
  };

  if (error) return <LoadError title="We could not open this video" message={error} onRetry={() => { setError(''); load(); }} />;
  if (!project) return <PageLoader label="Opening the studio…" />;
  const facts = project.facts || { images: [] };
  const [label, cls] = STATUS[project.status] || [project.status, 'badge-outline'];
  const busy = ['queued', 'processing'].includes(project.status);
  const at = STEPS.findIndex(([k]) => k === step);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row-between wrap" style={{ gap: 10 }}>
        <div><div className="row wrap" style={{ gap: 8 }}><h2 style={{ margin: 0 }}>{project.title}</h2><span className={`badge ${cls}`}>{label}</span></div>
          <p className="muted small mt-1">{project.template.replace(/-/g, ' ')} · {project.aspect}</p></div>
        <Link to="/dashboard/video-studio" className="btn btn-outline btn-sm">All videos</Link>
      </div>
      {busy && step !== 'generate' && <Notice type="info">This video is being made. <button type="button" className="btn btn-xs btn-dark" onClick={() => go('generate')}>See progress</button> Editing opens again when it finishes.</Notice>}
      <ol className="vs-steps">{STEPS.map(([k, l], i) => <li key={k} className={k === step ? 'now' : i < at ? 'done' : ''}><button type="button" onClick={() => go(k)}><i>{i < at ? <Check /> : i + 4}</i>{l}</button></li>)}</ol>

      <fieldset disabled={busy && step !== 'generate'} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        {step === 'voice' && <VoiceStep project={project} save={save} reload={() => reload(false)} />}
        {step === 'music' && <MusicStep project={project} save={save} />}
        {step === 'script' && <ScriptStep key={project.updatedAt} project={project} reload={() => reload(true)} />}
        {step === 'scenes' && <TimelineEditor project={project} facts={facts} scenes={scenes} setScenes={setScenes} saving={saving} plan={plan} refreshPlan={refreshPlan} reload={(w) => reload(w)} go={go} />}
        {step === 'preview' && <PreviewPlayer project={project} scenes={scenes} plan={plan} go={go} />}
        {step === 'generate' && <GenerateStep project={project} reload={() => load(false)} flush={flush} />}
      </fieldset>

      {step !== 'generate' && <div className="row-between wrap" style={{ gap: 10 }}>
        <button type="button" className="btn btn-outline" disabled={at === 0} onClick={() => go(STEPS[at - 1][0])}>Back</button>
        <details className="small" style={{ flex: '1 1 260px' }}><summary className="muted" style={{ cursor: 'pointer' }}>Change template or language</summary>
          <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
            <select className="select" style={{ maxWidth: 220 }} value={change?.template || project.template} onChange={(e) => setChange({ ...change, template: e.target.value })}>{(tpls || []).filter((t) => t.suitable && t.enabled).map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select>
            <select className="select" style={{ maxWidth: 200 }} value={change?.language || project.language} onChange={(e) => setChange({ ...change, language: e.target.value })}>{LANGS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <button type="button" className="btn btn-sm btn-outline" disabled={!change} onClick={() => { if (window.confirm('This makes the scenes again from the new template or language. Edits to the scenes and a pasted script will be replaced.')) applyChange(); }}>Apply</button>
          </div></details>
        <button type="button" className="btn btn-primary" onClick={() => go(STEPS[Math.min(at + 1, STEPS.length - 1)][0])}>Continue</button>
      </div>}
    </div>
  );
}
