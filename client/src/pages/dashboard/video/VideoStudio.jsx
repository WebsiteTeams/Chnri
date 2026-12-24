import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { Empty, LoadError, PageLoader, Modal } from '../../../components/ui.jsx';
import { useToast } from '../../../context/ToastContext.jsx';
import { Plus, Edit, Trash, Download, Play } from '../../../components/Icons.jsx';
import { AuthImg } from '../../../components/videoStudio/Blob.jsx';
import { STATUS, LANG_LABEL, ASPECTS, seconds, when } from '../../../utils/videoStudio.js';
import FeatureTour, { TourHelp } from '../../../components/onboarding/FeatureTour.jsx';
import { useFeatureTour } from '../../../components/onboarding/useFeatureTour.js';
import { VIDEO_STEPS } from '../../../components/onboarding/videoTour.jsx';

const TABS = [['all', 'My Videos'], ['draft', 'Draft Videos'], ['history', 'Video History']];
const isDraft = (p) => ['draft', 'preview_ready', 'outdated'].includes(p.status) && !p.video;
const VOICE = { none: 'No voice-over', ai: 'AI voice', own: 'Own voice' };

/** /dashboard/video-studio: every video this person has started, finished or not. */
export default function VideoStudio() {
  const toast = useToast();
  const nav = useNavigate();
  const [tab, setTab] = useState('all'); const [rows, setRows] = useState(null); const [error, setError] = useState(''); const [del, setDel] = useState(null);
  const load = () => { setError(''); api.get('/video-studio/projects').then((r) => setRows(r.data.data)).catch((e) => setError(errMsg(e))); };
  useEffect(load, []);
  // first look at Video Studio and no video yet: show how it works once
  const tour = useFeatureTour('video', { auto: !!rows && rows.length === 0 });
  // something is being made: look again every few seconds
  useEffect(() => {
    if (!rows?.some((r) => ['queued', 'processing'].includes(r.status))) return undefined;
    const id = setInterval(load, 4000); return () => clearInterval(id);
  }, [rows]);

  if (error) return <LoadError title="We could not load your videos" message={error} onRetry={load} />;
  if (!rows) return <PageLoader label="Loading your videos…" />;
  const shown = rows.filter((p) => (tab === 'draft' ? isDraft(p) : tab === 'history' ? ['completed', 'failed', 'cancelled'].includes(p.status) || p.video : true));
  const remove = async () => { try { await api.delete(`/video-studio/projects/${del.id}`); toast.success('Video deleted'); setDel(null); load(); } catch (e) { toast.error(errMsg(e)); } };

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between wrap" style={{ gap: 12 }}>
        <div><h2>Video Studio</h2><p className="muted small mt-1">Turn a listing into a promotional video: pick a template, a voice and some music, then edit the scenes.</p></div>
        <div className="row wrap" style={{ gap: 8 }}>
          <TourHelp tour={tour} />
          <Link to="/dashboard/video-studio/new" className="btn btn-primary"><Plus /> Create New Video</Link>
        </div>
      </div>
      <FeatureTour tour={tour} steps={VIDEO_STEPS} theme="video" label="How Video Studio works"
                   ctaLabel="Create Promotional Video" onCta={() => nav('/dashboard/video-studio/new')} />
      <div className="tabs">{TABS.map(([k, label]) => <button key={k} type="button" className={tab === k ? 'on active' : ''} onClick={() => setTab(k)}>{label}</button>)}</div>
      {!shown.length ? <Empty title={tab === 'draft' ? 'No drafts' : 'No videos yet'} action={<Link to="/dashboard/video-studio/new" className="btn btn-primary"><Plus /> Create your first video</Link>}>Your videos will appear here.</Empty> : (
        <div className="vs-list">
          {shown.map((p) => {
            const [label, cls] = STATUS[p.status] || [p.status, 'badge-outline'];
            return (
              <div key={p.id} className="card vs-vcard">
                <div className="vs-cover">{p.video ? <AuthImg path={`/video-studio/versions/${p.video.id}/thumb`} /> : <span>{['queued', 'processing'].includes(p.status) ? 'Making your video…' : 'No video yet'}</span>}</div>
                <div className="vs-meta">
                  <div className="row-between" style={{ gap: 8 }}><strong style={{ fontSize: '.95rem' }}>{p.title}</strong><span className={`badge ${cls}`}>{label}</span></div>
                  <div className="muted small">{p.reference} · {p.template.replace(/-/g, ' ')}</div>
                  <div className="muted small">{LANG_LABEL[p.language]} · {VOICE[p.voice?.mode || 'none']} · {ASPECTS[p.aspect]?.name} {p.aspect}{p.video ? ` · ${seconds(p.video.duration)}` : ''}</div>
                  <div className="muted small">{when(p.updatedAt)}</div>
                  <div className="row wrap" style={{ gap: 6, marginTop: 'auto' }}>
                    {p.video && <Link to={`/dashboard/video-studio/${p.id}?step=generate`} className="btn btn-xs btn-dark"><Download /> Download</Link>}
                    <Link to={`/dashboard/video-studio/${p.id}`} className="btn btn-xs btn-outline"><Edit /> Edit</Link>
                    {p.video && <Link to={`/dashboard/video-studio/${p.id}?step=generate`} className="btn btn-xs btn-outline"><Play /> Regenerate</Link>}
                    <button type="button" className="btn btn-xs btn-outline" onClick={() => setDel(p)} disabled={['queued', 'processing'].includes(p.status)}><Trash /></button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {del && <Modal title="Delete this video?" onClose={() => setDel(null)} footer={<><button className="btn btn-outline" onClick={() => setDel(null)}>Keep</button><button className="btn btn-danger" onClick={remove}>Delete</button></>}>
        <p>“{del.title}” and its settings will be removed. Videos you already downloaded are not affected.</p></Modal>}
    </div>
  );
}
