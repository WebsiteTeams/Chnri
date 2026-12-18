import { useEffect, useMemo, useRef, useState } from 'react';
import { DndContext, closestCenter, PointerSensor, KeyboardSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy, verticalListSortingStrategy, useSortable, arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Plus, Trash, Refresh, Upload } from '../Icons.jsx';
import { AuthImg, useBlobUrl } from './Blob.jsx';
import { TRANSITIONS, TEXT_ANIMS, IMAGE_ANIMS, newSceneId, seconds, starts, total, RECORDING_TYPES } from '../../utils/videoStudio.js';

export const cleanScene = (s) => ({ id: s.id, kind: s.kind, title: s.title, duration: Number(s.duration), image: s.image || null, voiceAsset: s.voiceAsset || null, displayText: s.displayText || '', narration: s.narration || '', transition: s.transition, textAnim: s.textAnim, imageAnim: s.imageAnim });

function Row({ scene, index, on, onPick }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: scene.id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.6 : 1 }} className={`vs-scene ${on ? 'on' : ''}`} onClick={onPick}>
      <span className="vs-grip" {...attributes} {...listeners} aria-label="Drag to reorder" title="Drag to reorder">⠿</span>
      {scene.image ? <img src={scene.image} alt="" loading="lazy" /> : <div className="vs-noimg" />}
      <div style={{ minWidth: 0 }}><b>{String(index + 1).padStart(2, '0')} · {scene.title || 'Scene'}</b><small>{Number(scene.duration).toFixed(1)}s</small></div>
    </div>
  );
}

/** Step 7: the scene list, a preview, the settings of one scene, and the tracks underneath. */
export default function TimelineEditor({ project, facts, scenes, setScenes, saving, plan, refreshPlan, reload, go }) {
  const toast = useToast();
  const [sel, setSel] = useState(0); const [at, setAt] = useState(1.5); const [key, setKey] = useState('');
  const idx = Math.min(sel, scenes.length - 1); const scene = scenes[idx];
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const portrait = project.aspect === '9:16';
  const t0 = useMemo(() => starts(scenes), [scenes]); const T = total(scenes);

  // the preview picture follows unsaved edits, after a short pause in typing
  const sig = JSON.stringify([idx, Math.round(at * 10), project.template, project.aspect, scenes.map(cleanScene)]);
  useEffect(() => { const t = setTimeout(() => setKey(sig), 450); return () => clearTimeout(t); }, [sig]);
  const frame = useBlobUrl(key ? `/video-studio/projects/${project.id}/frame` : '', { method: 'post', body: { scene: idx, at: Math.min(at, Math.max(0.1, (scene?.duration || 1) - 0.05)), width: 800, scenes: scenes.map(cleanScene) }, deps: [key] });

  if (!scene) return null;
  const patchScene = (p) => setScenes(scenes.map((s, i) => (i === idx ? { ...s, ...p } : s)));
  const add = () => { const s = { id: newSceneId(), kind: 'gallery', title: 'New scene', duration: 4, image: facts.images[0] || null, displayText: '', narration: '', transition: scene.transition, textAnim: scene.textAnim, imageAnim: scene.imageAnim }; const n = [...scenes]; n.splice(idx + 1, 0, s); setScenes(n); setSel(idx + 1); };
  const dup = () => { const n = [...scenes]; n.splice(idx + 1, 0, { ...scene, id: newSceneId(), voiceAsset: null }); setScenes(n); setSel(idx + 1); };
  const del = () => { if (scene.kind === 'disclaimer') { toast.error('An auction video must keep its disclaimer.'); return; } if (scenes.length <= 1) { toast.error('A video needs at least one scene.'); return; } setScenes(scenes.filter((_, i) => i !== idx)); setSel(Math.max(0, idx - 1)); };
  const onDrag = ({ active, over }) => { if (!over || active.id === over.id) return; const a = scenes.findIndex((s) => s.id === active.id); const b = scenes.findIndex((s) => s.id === over.id); setScenes(arrayMove(scenes, a, b)); setSel(b); };
  const reset = async () => { if (!window.confirm('Start the scenes again from the template? Your edits to the scenes will be lost.')) return; try { await api.post(`/video-studio/projects/${project.id}/rebuild`, {}); await reload(true); toast.success('Scenes reset'); } catch (e) { toast.error(errMsg(e)); } };
  const fit = async () => { try { await api.post(`/video-studio/projects/${project.id}/audio/fit`); await reload(true); toast.success('Scenes lengthened to fit the narration'); } catch (e) { toast.error(errMsg(e)); } };
  const own = async (file) => {
    if (!file) return; const fd = new FormData(); fd.append('file', file); fd.append('consent', 'true'); fd.append('scene', scene.id);
    try { await api.post(`/video-studio/projects/${project.id}/voice`, fd, { headers: { 'Content-Type': 'multipart/form-data' } }); await reload(true); toast.success('Recording added to this scene'); } catch (e) { toast.error(errMsg(e)); }
  };
  const ownOff = async () => { try { await api.delete(`/video-studio/projects/${project.id}/voice`, { params: { scene: scene.id } }); await reload(true); } catch (e) { toast.error(errMsg(e)); } };

  const rowOf = (id) => plan?.plan.scenes.find((s) => s.id === id);
  const overflow = plan?.plan.scenes.filter((s) => s.overflow) || []; const pending = plan?.plan.scenes.some((s) => s.pending);
  const pps = Math.max(26, Math.min(60, 900 / Math.max(T, 1)));

  return (
    <div>
      <div className="row-between wrap" style={{ marginBottom: 10, gap: 8 }}>
        <span className="small muted">{scenes.length} scenes · {seconds(T)} · {saving === 'saving' ? 'Saving…' : saving === 'error' ? 'Not saved' : 'Saved'}</span>
        <div className="row wrap" style={{ gap: 6 }}>
          <button type="button" className="btn btn-xs btn-outline" onClick={reset}><Refresh /> Reset to template layout</button>
          <button type="button" className="btn btn-xs btn-primary" onClick={() => go('preview')}>Play full preview</button>
        </div>
      </div>
      {(overflow.length > 0 || (pending && project.voice.mode === 'ai')) && <div className="vs-warn" style={{ marginBottom: 10 }}>
        {overflow.length > 0 ? <>The narration of {overflow.length} scene{overflow.length > 1 ? 's' : ''} is longer than the scene, so it would be cut off. <button type="button" className="btn btn-xs btn-dark" onClick={fit}>Lengthen the scenes to fit</button> (the final video does this automatically, too).</>
          : 'Narration has not been made yet, so its length is not known. Make it in the Voice step to check the timing.'}</div>}

      <div className="vs-editor">
        <div className="vs-panel">
          <div className="row-between mb-2"><b className="small">Scenes</b>
            <span className="row" style={{ gap: 4 }}><button type="button" className="btn btn-xs btn-outline" onClick={add} title="Add a scene"><Plus /></button><button type="button" className="btn btn-xs btn-outline" onClick={dup}>Copy</button><button type="button" className="btn btn-xs btn-outline" onClick={del} title="Delete this scene"><Trash /></button></span></div>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDrag}>
            <SortableContext items={scenes.map((s) => s.id)} strategy={window.innerWidth <= 1024 ? horizontalListSortingStrategy : verticalListSortingStrategy}>
              <div className="vs-scenes">{scenes.map((s, i) => <Row key={s.id} scene={s} index={i} on={i === idx} onPick={() => setSel(i)} />)}</div>
            </SortableContext>
          </DndContext>
        </div>

        <div className="stack" style={{ gap: 10, minWidth: 0 }}>
          <div className="vs-canvas" style={portrait ? { minHeight: 360 } : undefined}>
            {frame.url ? <img src={frame.url} alt={`Scene ${idx + 1} preview`} style={portrait ? { maxHeight: 460 } : undefined} /> : <span style={{ color: '#94a3b8' }}>{frame.error || 'Drawing preview…'}</span>}
            <span className="vs-draft">DRAFT PREVIEW</span>
          </div>
          <label className="field"><span>Show the scene at {at.toFixed(1)}s</span><input type="range" min="0" max={Math.max(0.5, scene.duration - 0.05)} step="0.1" value={Math.min(at, scene.duration)} onChange={(e) => setAt(Number(e.target.value))} /></label>
          <label className="field"><span>Scene title</span><input className="input" maxLength={120} value={scene.title || ''} onChange={(e) => patchScene({ title: e.target.value })} /></label>
          <label className="field"><span>On-screen text <span className="muted small">(a new line makes a new line on screen)</span></span><textarea className="textarea" rows={3} maxLength={400} value={scene.displayText || ''} onChange={(e) => patchScene({ displayText: e.target.value })} /></label>
          <label className="field"><span>Narration</span><textarea className="textarea" rows={3} maxLength={1200} value={scene.narration || ''} onChange={(e) => patchScene({ narration: e.target.value })} /></label>
        </div>

        <div className="vs-panel stack" style={{ gap: 12 }}>
          <div><b className="small">Template</b><div className="small muted">{project.template.replace(/-/g, ' ')} · {project.aspect}</div></div>
          <label className="field"><span>Duration: {Number(scene.duration).toFixed(1)}s</span><input type="range" min="1.5" max="30" step="0.5" value={scene.duration} onChange={(e) => patchScene({ duration: Number(e.target.value) })} /></label>
          {rowOf(scene.id)?.speechSeconds > 0 && <div className="small" style={{ color: rowOf(scene.id).overflow ? 'var(--red)' : 'var(--muted)' }}>Narration {rowOf(scene.id).speechSeconds.toFixed(1)}s{rowOf(scene.id).overflow ? ` · needs ${rowOf(scene.id).suggested}s` : ' · fits'}</div>}
          <label className="field"><span>Transition in</span><select className="select" value={scene.transition} onChange={(e) => patchScene({ transition: e.target.value })}>{TRANSITIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="field"><span>Text animation</span><select className="select" value={scene.textAnim} onChange={(e) => patchScene({ textAnim: e.target.value })}>{TEXT_ANIMS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="field"><span>Picture movement</span><select className="select" value={scene.imageAnim} onChange={(e) => patchScene({ imageAnim: e.target.value })}>{IMAGE_ANIMS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <div><b className="small">Picture</b>
            <div className="vs-photos mt-2">
              <button type="button" className={!scene.image ? 'on' : ''} onClick={() => patchScene({ image: null })} style={{ display: 'grid', placeItems: 'center', fontSize: '.65rem', background: 'var(--line-2)' }}>None</button>
              {facts.images.map((u) => <button key={u} type="button" className={scene.image === u ? 'on' : ''} onClick={() => patchScene({ image: u })}><img src={u} alt="" loading="lazy" /></button>)}
            </div>
            {!facts.images.length && <p className="small muted mt-2">This listing has no photos uploaded to RNI. Add photos to the listing to use them here.</p>}</div>
          <div><b className="small">Voice-over</b>
            {project.voice.mode === 'ai' && <p className="small muted mt-1">AI {project.voice.gender} voice reads this scene's narration.</p>}
            {project.voice.mode === 'none' && <p className="small muted mt-1">No voice-over. Choose one in the Voice step.</p>}
            {project.voice.mode === 'own' && <div className="mt-1 stack" style={{ gap: 6 }}>
              {scene.voiceAsset ? <><span className="small">This scene uses its own recording.</span><button type="button" className="btn btn-xs btn-outline" onClick={ownOff}><Trash /> Use the main recording</button></>
                : <label className="btn btn-xs btn-outline"><Upload /> Record for this scene only<input type="file" accept={RECORDING_TYPES} hidden onChange={(e) => { own(e.target.files[0]); e.target.value = ''; }} /></label>}
            </div>}</div>
        </div>
      </div>

      <div className="vs-time" aria-label="Timeline">
        <div style={{ position: 'relative', width: Math.max(520, T * pps) + 74 }}>
          <div className="vs-track"><span className="vs-track-label">Picture</span>
            {scenes.map((s, i) => <button key={s.id} type="button" className={`vs-block ${i === idx ? 'on' : ''}`} style={{ left: t0[i] * pps, width: Math.max(14, s.duration * pps - 2) }} onClick={() => setSel(i)} title={`${s.title} · ${s.duration}s`}>{i + 1}. {s.title}</button>)}
            <i className="vs-playhead" style={{ left: (t0[idx] + Math.min(at, scene.duration)) * pps }} /></div>
          <div className="vs-track"><span className="vs-track-label">Voice</span>
            {(plan?.clips || []).map((c, n) => { const i = c.scene ? scenes.findIndex((s) => s.id === c.scene) : -1; const bad = i >= 0 && rowOf(c.scene)?.overflow; return <div key={n} className={`vs-block voice ${bad ? 'warn' : ''}`} style={{ left: c.start * pps, width: Math.max(8, (c.seconds || 0) * pps) }} title={`${(c.seconds || 0).toFixed(1)}s`}>{bad ? 'cut off' : 'voice'}</div>; })}
            {!(plan?.clips || []).length && <span className="small muted" style={{ position: 'absolute', top: 10 }}>{project.voice.mode === 'none' ? 'No voice-over' : 'Make the narration to see it here'}</span>}</div>
          <div className="vs-track"><span className="vs-track-label">Music</span>
            {project.music?.track && !project.music.muted ? <div className="vs-block music" style={{ left: 0, width: T * pps }}>♪ music · {Math.round((project.music.volume ?? 0.25) * 100)}% (lowers under speech)</div> : <span className="small muted" style={{ position: 'absolute', top: 10 }}>{project.music?.muted ? 'Muted' : 'No music'}</span>}</div>
        </div>
      </div>
    </div>
  );
}
