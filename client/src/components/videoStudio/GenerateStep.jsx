import { useEffect, useRef, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { Notice } from '../ui.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Download, Refresh } from '../Icons.jsx';
import { useBlobUrl } from './Blob.jsx';
import { STATUS, LANG_LABEL, ASPECTS, seconds, bytes, when } from '../../utils/videoStudio.js';

const VOICE = { none: 'No voice-over', ai: 'AI voice-over', own: 'Own voice recording' };

function Player({ version, project }) {
  const { url, error, loading } = useBlobUrl(`/video-studio/versions/${version.id}/video`);
  const name = `rni-${project.title.replace(/[^\w]+/g, '-').slice(0, 40)}-v${version.number}.mp4`;
  if (loading) return <div className="vs-skel" style={{ aspectRatio: project.aspect.replace(':', '/'), maxHeight: 520 }} />;
  if (error) return <Notice type="error">{error}. Please reload the page and try again.</Notice>;
  return <div className="stack" style={{ gap: 10 }}>
    <video src={url} controls playsInline style={project.aspect === '9:16' ? { maxWidth: 320, margin: '0 auto' } : undefined} />
    <a className="btn btn-primary" href={url} download={name}><Download /> Download MP4</a>
  </div>;
}

/** Step 9: make the real MP4, watch it, download it. Earlier versions are kept. */
export default function GenerateStep({ project, reload, flush }) {
  const toast = useToast();
  const [check, setCheck] = useState(null); const [versions, setVersions] = useState(null); const [busy, setBusy] = useState(false); const [open, setOpen] = useState('');
  const load = () => api.get(`/video-studio/projects/${project.id}/versions`).then((r) => setVersions(r.data.data)).catch(() => setVersions([]));
  useEffect(() => { load(); }, [project.id]); // eslint-disable-line
  const [left, setLeft] = useState(null);
  const stamp = (versions || []).map((v) => v.status).join();
  useEffect(() => { api.get('/video-studio/usage').then((r) => setLeft(r.data.data)).catch(() => {}); }, [stamp]);
  const working = versions?.find((v) => ['queued', 'processing'].includes(v.status));
  useEffect(() => { if (!working) return undefined; const id = setInterval(async () => { await load(); await reload(); }, 2500); return () => clearInterval(id); }, [working?.id, working?.status]); // eslint-disable-line

  const done = versions?.filter((v) => v.status === 'completed') || [];
  const shown = done.find((v) => v.id === open) || done[0];
  const start = async (force, acknowledge) => {
    setBusy(true);
    try { await flush(); const r = await api.post(`/video-studio/projects/${project.id}/render`, { force, ...(acknowledge ? { acknowledge } : {}) }); setCheck(null); toast.success(r.data.created ? 'Your video is being made' : 'Already made: showing it'); await load(); await reload(); setOpen(''); } catch (e) { const d = e.response?.data; if (e.response?.status === 409 && d?.issues) setCheck({ ...d, force }); else toast.error(errMsg(e)); }
    setBusy(false);
  };
  const update = async () => {
    if (!window.confirm('This makes the scenes again from the listing. Your edits to the scenes and a pasted script will be replaced.')) return;
    try { await api.post(`/video-studio/projects/${project.id}/rebuild`, {}); await reload(); setCheck(null); toast.success('Scenes updated from the listing'); } catch (e) { toast.error(errMsg(e)); }
  };
  const cancel = async (v) => { try { await api.post(`/video-studio/versions/${v.id}/cancel`); await load(); await reload(); } catch (e) { toast.error(errMsg(e)); } };
  const retry = async (v) => { try { await api.post(`/video-studio/versions/${v.id}/retry`); await load(); await reload(); } catch (e) { toast.error(errMsg(e)); } };
  const drop = async (v) => { if (!window.confirm(`Delete version ${v.number}? The video file cannot be brought back.`)) return; try { await api.delete(`/video-studio/versions/${v.id}`); if (open === v.id) setOpen(''); await load(); await reload(); } catch (e) { toast.error(errMsg(e)); } };
  if (!versions) return <p className="muted">Loading…</p>;

  return (
    <div className="stack" style={{ gap: 18 }}>
      {project.status === 'outdated' && <div className="vs-warn">The listing changed after this video was made, so it may be out of date. Generate a new version.</div>}
      {check && !working && <div className="vs-warn stack" style={{ gap: 8 }} role="alert">
        <b>{check.message}</b>
        {check.issues.length > 0 && <ul style={{ margin: 0, paddingLeft: 18 }}>{check.issues.map((i) => <li key={`${i.code}-${i.quote}`}>{i.message}</li>)}</ul>}
        <div className="row wrap" style={{ gap: 8 }}>
          {check.changed && <button type="button" className="btn btn-xs btn-dark" onClick={update}>Update scenes from the listing</button>}
          <button type="button" className="btn btn-xs btn-outline" disabled={busy} onClick={() => start(check.force, true)}>Keep my text and generate</button>
          <button type="button" className="btn btn-xs btn-ghost" onClick={() => setCheck(null)}>Cancel</button>
        </div>
      </div>}

      {working ? <div className="card card-p stack" style={{ gap: 8 }}>
        <b>{working.status === 'queued' ? 'Waiting in the queue…' : `Making your video… ${working.progress}%`}</b>
        <div className="bi-bar busy"><i style={{ width: `${working.status === 'queued' ? 4 : Math.max(4, working.progress)}%` }} /></div>
        <p className="small muted">You can leave this page. We will tell you when it is ready.{working.attempts > 1 ? ` (attempt ${working.attempts})` : ''}</p>
        <div><button type="button" className="btn btn-sm btn-outline" onClick={() => cancel(working)}>Cancel</button></div>
      </div> : (
        <div className="card card-p row-between wrap" style={{ gap: 12 }}>
          <div><b>{done.length ? 'Make another version' : 'Ready to make the video'}</b><p className="small muted">The finished MP4 is different from the draft preview. Making it can take a few minutes. Your earlier versions are kept.</p></div>
          <div className="row wrap" style={{ gap: 8 }}>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => start(false)}>{busy ? 'Starting…' : 'Generate video'}</button>
            {done.length > 0 && <button type="button" className="btn btn-outline" disabled={busy} onClick={() => start(true)}><Refresh /> New version of the same</button>}
          </div>
        </div>)}
      {left && !left.unlimited && <p className="small muted">{left.source === 'none' ? 'You need a plan that includes Video Studio to make videos.' : `${left.remaining} of ${left.quota} videos left ${left.source === 'plan' ? 'in your plan' : 'this month'}.`}{left.retentionDays ? ` Finished videos are deleted after ${left.retentionDays} days, so download yours.` : ''}</p>}

      {versions.some((v) => v.status === 'failed') && !working && <Notice type="error">{versions.find((v) => v.status === 'failed').error || 'The last attempt failed.'} <button type="button" className="btn btn-xs btn-dark" onClick={() => retry(versions.find((v) => v.status === 'failed'))}>Try again</button></Notice>}

      {shown && <div className="vs-result">
        <div><div className="row" style={{ gap: 8, marginBottom: 8 }}><span className="badge badge-green">FINAL MP4</span><span className="small muted">Version {shown.number}</span>{shown.outdated && <span className="badge badge-amber">Listing changed since</span>}</div><Player key={shown.id} version={shown} project={project} /></div>
        <dl className="vs-dl card card-p">
          <dt>Title</dt><dd>{project.title}</dd><dt>Property</dt><dd>{project.reference || project.subject.id.slice(-6).toUpperCase()}</dd>
          <dt>Template</dt><dd>{project.template.replace(/-/g, ' ')}</dd><dt>Language</dt><dd>{LANG_LABEL[shown.language]}</dd>
          <dt>Voice</dt><dd>{VOICE[shown.voiceMode || 'none']}</dd><dt>Format</dt><dd>{ASPECTS[shown.aspect]?.name} {shown.aspect}</dd>
          <dt>Length</dt><dd>{seconds(shown.duration)} · {bytes(shown.bytes)}</dd><dt>Made</dt><dd>{when(shown.updatedAt)}</dd>
        </dl></div>}

      {versions.length > 0 && <div><h4 className="mb-2">Version history</h4>
        <div className="card"><table className="table"><thead><tr><th>Version</th><th>Status</th><th>Made</th><th>Format</th><th /></tr></thead><tbody>
          {versions.map((v) => { const [l, c] = STATUS[v.status] || [v.status, 'badge-outline']; return <tr key={v.id}><td>#{v.number}</td><td><span className={`badge ${c}`}>{l}</span></td><td>{when(v.updatedAt)}</td><td>{v.aspect}</td>
            <td style={{ textAlign: 'right' }}>{v.status === 'completed' && <button type="button" className="btn btn-xs btn-outline" onClick={() => setOpen(v.id)}>Watch</button>}{['failed', 'cancelled'].includes(v.status) && <button type="button" className="btn btn-xs btn-outline" onClick={() => retry(v)}>Try again</button>}{!['queued', 'processing'].includes(v.status) && <button type="button" className="btn btn-xs btn-ghost" onClick={() => drop(v)}>Delete</button>}{v.status === 'removed' && <div className="tiny muted">{v.error}</div>}</td></tr>; })}
        </tbody></table></div></div>}
    </div>
  );
}
