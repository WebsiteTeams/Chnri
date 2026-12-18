import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Empty, Field, LoadError, Modal, Notice, PageLoader } from '../../../components/ui.jsx';
import { AuthAudio, useBlobUrl } from '../../../components/videoStudio/Blob.jsx';
import { STATUS, ASPECTS, MUSIC_CATEGORIES, seconds, bytes, when } from '../../../utils/videoStudio.js';

const ADMIN = '/admin/video-studio';
const TABS = [['videos', 'Videos'], ['templates', 'Templates'], ['music', 'Music'], ['limits', 'Limits'], ['providers', 'Providers & usage'], ['audit', 'Audit log']];
const BADGE = { ...STATUS, removed: ['Removed', 'badge-red'] };

/** Loads one address, with a retry, and lets the tab ask again. */
function useData(url, params) {
  const [state, setState] = useState({ data: null, error: '' });
  const key = JSON.stringify(params || {});
  const load = useCallback(() => {
    setState((s) => ({ ...s, error: '' }));
    return api.get(`${ADMIN}/${url}`, { params: JSON.parse(key) }).then((r) => setState({ data: r.data, error: '' })).catch((e) => setState({ data: null, error: errMsg(e) }));
  }, [url, key]);
  useEffect(() => { load(); }, [load]);
  return { ...state, load };
}

function Watch({ video, onClose }) {
  const { url, error, loading } = useBlobUrl(`${ADMIN}/videos/${video.id}/video`);
  return (
    <Modal title={`${video.title} · version ${video.number}`} onClose={onClose}>
      {loading && <p className="muted">Loading the video…</p>}
      {error && <Notice type="error">{error}</Notice>}
      {url && <video src={url} controls playsInline style={{ width: '100%', maxHeight: '60vh' }} />}
    </Modal>
  );
}

function Videos() {
  const toast = useToast();
  const [status, setStatus] = useState(''); const [page, setPage] = useState(1);
  const [watch, setWatch] = useState(null); const [remove, setRemove] = useState(null);
  const { data, error, load } = useData('videos', { status, page, limit: 20 });
  async function confirmRemove() {
    try { await api.post(`${ADMIN}/videos/${remove.id}/remove`, { reason: remove.reason }); toast.success('Video removed'); setRemove(null); load(); } catch (e) { toast.error(errMsg(e)); }
  }
  if (error) return <LoadError message={error} onRetry={load} />;
  if (!data) return <PageLoader label="Loading videos…" />;
  const pages = Math.max(1, Math.ceil(data.total / data.limit));
  return (
    <div className="stack" style={{ gap: 12 }}>
      <select className="select" style={{ maxWidth: 220 }} aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
        <option value="">All statuses</option>
        {['queued', 'processing', 'completed', 'failed', 'cancelled', 'removed'].map((s) => <option key={s} value={s}>{BADGE[s][0]}</option>)}
      </select>
      <div className="card table-wrap">
        <table className="tbl">
          <thead><tr><th>Video</th><th>Made by</th><th>Format</th><th>Status</th><th>Asked</th><th /></tr></thead>
          <tbody>{data.data.length === 0 ? <tr><td colSpan={6}><Empty title="No videos here" /></td></tr> : data.data.map((v) => {
            const [l, c] = BADGE[v.status] || [v.status, 'badge-outline'];
            return (
              <tr key={v.id}>
                <td><div className="nm">{v.title}</div><div className="tiny muted">{v.template} · v{v.number}{v.duration ? ` · ${seconds(v.duration)} · ${bytes(v.bytes)}` : ''}</div>{v.error && <div className="tiny" style={{ color: 'var(--red)' }}>{v.error}</div>}</td>
                <td>{v.owner?.name || '—'}<div className="tiny muted">{v.owner?.email} · {v.owner?.role}</div></td>
                <td>{ASPECTS[v.aspect]?.name} {v.aspect}<div className="tiny muted">{v.language} · voice: {v.voiceMode}{v.characters ? ` (${v.characters} chars)` : ''}</div></td>
                <td><span className={`badge ${c}`}>{l}</span>{v.outdated && <div className="tiny muted">Listing changed since</div>}</td>
                <td className="nowrap">{when(v.createdAt)}</td>
                <td><div className="row" style={{ gap: 6 }}>
                  {v.status === 'completed' && <button type="button" className="btn btn-xs btn-outline" onClick={() => setWatch(v)}>Review</button>}
                  {v.status !== 'removed' && <button type="button" className="btn btn-xs btn-danger" onClick={() => setRemove({ id: v.id, title: v.title, reason: '' })}>Remove</button>}
                </div></td>
              </tr>);
          })}</tbody>
        </table>
      </div>
      {pages > 1 && <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn btn-sm btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span className="small muted">Page {page} of {pages}</span>
        <button type="button" className="btn btn-sm btn-outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
      </div>}
      {watch && <Watch video={watch} onClose={() => setWatch(null)} />}
      {remove && (
        <Modal title={`Remove "${remove.title}"`} onClose={() => setRemove(null)} footer={<><button className="btn btn-outline" onClick={() => setRemove(null)}>Keep it</button><button className="btn btn-danger" disabled={remove.reason.trim().length < 5} onClick={confirmRemove}>Remove video</button></>}>
          <p className="small muted">The file is deleted and cannot be brought back. The owner is told the reason.</p>
          <Field label="Reason" required className="mt-2"><textarea className="textarea" rows={3} maxLength={300} value={remove.reason} onChange={(e) => setRemove({ ...remove, reason: e.target.value })} /></Field>
        </Modal>)}
    </div>
  );
}

/** Templates are switched on or off, or kept for plan holders, through the same settings. */
function Templates() {
  const toast = useToast();
  const { data, error, load } = useData('templates');
  async function toggle(key, field) {
    const list = data.data;
    const next = list.map((t) => (t.key === key ? { ...t, [field]: !t[field] } : t));
    try {
      await api.put(`${ADMIN}/settings`, { disabledTemplates: next.filter((t) => !t.enabled).map((t) => t.key), premiumTemplates: next.filter((t) => t.premium).map((t) => t.key) });
      toast.success('Saved'); load();
    } catch (e) { toast.error(errMsg(e)); }
  }
  if (error) return <LoadError message={error} onRetry={load} />;
  if (!data) return <PageLoader label="Loading templates…" />;
  return (
    <div className="card table-wrap">
      <table className="tbl">
        <thead><tr><th>Template</th><th>Formats</th><th>Available</th><th>Plan holders only</th></tr></thead>
        <tbody>{data.data.map((t) => (
          <tr key={t.key}>
            <td><div className="nm">{t.name}</div><div className="tiny muted">{t.description}</div></td>
            <td>{t.aspects.join(', ')}</td>
            <td><label className="checkline"><input type="checkbox" checked={t.enabled} onChange={() => toggle(t.key, 'enabled')} aria-label={`${t.name} available`} /> {t.enabled ? 'On' : 'Off'}</label></td>
            <td><label className="checkline"><input type="checkbox" checked={t.premium} onChange={() => toggle(t.key, 'premium')} aria-label={`${t.name} for plan holders only`} /> {t.premium ? 'Yes' : 'No'}</label></td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}

function Music() {
  const toast = useToast();
  const { data, error, load } = useData('music');
  const [form, setForm] = useState({ title: '', category: 'ambient', licence: '', file: null });
  const [busy, setBusy] = useState(false); const [inputKey, setInputKey] = useState(0);
  async function add(e) {
    e.preventDefault(); setBusy(true);
    const body = new FormData();
    for (const k of ['title', 'category', 'licence']) body.append(k, form[k]);
    body.append('file', form.file);
    try { await api.post(`${ADMIN}/music`, body, { headers: { 'Content-Type': 'multipart/form-data' } }); toast.success('Track added'); setForm({ title: '', category: form.category, licence: '', file: null }); setInputKey((n) => n + 1); load(); } catch (err) { toast.error(errMsg(err)); }
    setBusy(false);
  }
  const call = async (fn, done) => { try { await fn(); toast.success(done); load(); } catch (err) { toast.error(errMsg(err)); } };
  if (error) return <LoadError message={error} onRetry={load} />;
  if (!data) return <PageLoader label="Loading music…" />;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <form className="card card-p" onSubmit={add}>
        <h4 className="mb-2">Add a track</h4>
        <div className="form-grid">
          <Field label="Title" required><input className="input" value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label="Category"><select className="select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{Object.entries(MUSIC_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Where the right to use it comes from" required className="full"><input className="input" value={form.licence} maxLength={300} placeholder="For example: original work, or the licence and its number" onChange={(e) => setForm({ ...form, licence: e.target.value })} /></Field>
          <Field label="Audio file (MP3, WAV, M4A or AAC, up to 20 MB)" required className="full"><input key={inputKey} className="input" type="file" accept=".mp3,.wav,.m4a,.aac,audio/*" onChange={(e) => setForm({ ...form, file: e.target.files[0] || null })} /></Field>
        </div>
        <button className="btn btn-primary mt-2" disabled={busy || form.title.trim().length < 2 || form.licence.trim().length < 5 || !form.file}>{busy ? 'Adding…' : 'Add track'}</button>
      </form>
      <div className="card table-wrap">
        <table className="tbl">
          <thead><tr><th>Track</th><th>Licence</th><th>Listen</th><th>Status</th><th /></tr></thead>
          <tbody>{data.data.length === 0 ? <tr><td colSpan={5}><Empty title="The library is empty">Videos can still be made without music.</Empty></td></tr> : data.data.map((m) => (
            <tr key={m.id}>
              <td><div className="nm">{m.title}</div><div className="tiny muted">{MUSIC_CATEGORIES[m.category]} · {seconds(m.duration)}</div></td>
              <td className="tiny">{m.licence}</td>
              <td>{m.active ? <AuthAudio path={`/video-studio/music/${m.id}/audio`} /> : <span className="tiny muted">Switched off</span>}</td>
              <td><span className={`badge ${m.active ? 'badge-green' : 'badge-outline'}`}>{m.active ? 'Active' : 'Off'}</span></td>
              <td><div className="row" style={{ gap: 6 }}>
                <button type="button" className="btn btn-xs btn-outline" onClick={() => call(() => api.patch(`${ADMIN}/music/${m.id}`, { active: !m.active }), 'Saved')}>{m.active ? 'Switch off' : 'Switch on'}</button>
                <button type="button" className="btn btn-xs btn-danger" onClick={() => window.confirm(`Delete "${m.title}"?`) && call(() => api.delete(`${ADMIN}/music/${m.id}`), 'Deleted')}>Delete</button>
              </div></td>
            </tr>))}</tbody>
        </table>
      </div>
    </div>
  );
}

const NUMBERS = [
  ['freeVideosPerMonth', 'Free videos a month (accounts without a video plan)'], ['rendersPerDay', 'Videos a day, per account'],
  ['regenerationsPerProject', 'Times one video may be made again'], ['maxStoredVideos', 'Finished videos kept per account'],
  ['retentionDays', 'Delete finished videos after (days, 0 = keep)'], ['aiCharactersPerMonth', 'AI voice characters a month, per account'],
  ['maxVoiceSeconds', 'Longest own recording (seconds)'], ['concurrency', 'Videos rendered at the same time (1 to 4)'],
];
const SWITCHES = [['requirePlan', 'A plan that includes Video Studio is required to make videos'], ['aiVoice', 'AI voice-over is allowed'], ['ownVoice', 'Own voice recordings are allowed']];

function Limits() {
  const toast = useToast();
  const { data, error, load } = useData('settings');
  const [form, setForm] = useState(null);
  useEffect(() => { if (data) setForm({ ...data.data, voiceMb: Math.round(data.data.maxVoiceBytes / 1048576), costPerMillionChars: data.data.costPerMillionChars ?? '' }); }, [data]);
  async function save() {
    const body = {
      ...Object.fromEntries(NUMBERS.map(([k]) => [k, Number(form[k])])), ...Object.fromEntries(SWITCHES.map(([k]) => [k, form[k]])),
      allowedFormats: form.allowedFormats, maxVoiceBytes: Math.round(Number(form.voiceMb) * 1048576),
      costPerMillionChars: form.costPerMillionChars === '' ? null : Number(form.costPerMillionChars),
    };
    try { await api.put(`${ADMIN}/settings`, body); toast.success('Limits saved'); load(); } catch (e) { toast.error(errMsg(e)); }
  }
  if (error) return <LoadError message={error} onRetry={load} />;
  if (!form) return <PageLoader label="Loading limits…" />;
  const format = (a) => setForm({ ...form, allowedFormats: form.allowedFormats.includes(a) ? form.allowedFormats.filter((x) => x !== a) : [...form.allowedFormats, a] });
  return (
    <div className="card card-p stack" style={{ gap: 10 }}>
      <p className="small muted">A plan with Video Studio (set in Plans &amp; Subscriptions) replaces the free monthly amount for the people who hold it. Administrators are not limited.</p>
      {SWITCHES.map(([k, label]) => <label key={k} className="checkline"><input type="checkbox" checked={!!form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.checked })} /> {label}</label>)}
      <div className="form-grid">
        {NUMBERS.map(([k, label]) => <Field key={k} label={label}><input className="input" inputMode="numeric" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value.replace(/\D/g, '') })} /></Field>)}
        <Field label="Largest own recording (MB)"><input className="input" inputMode="numeric" value={form.voiceMb} onChange={(e) => setForm({ ...form, voiceMb: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Voice provider's price per million characters (optional)"><input className="input" inputMode="decimal" value={form.costPerMillionChars} onChange={(e) => setForm({ ...form, costPerMillionChars: e.target.value.replace(/[^\d.]/g, '') })} /></Field>
      </div>
      <div className="row wrap" style={{ gap: 14 }}><b className="small">Formats offered</b>{Object.entries(ASPECTS).map(([k, v]) => <label key={k} className="checkline"><input type="checkbox" checked={form.allowedFormats.includes(k)} onChange={() => format(k)} /> {v.name} {k}</label>)}</div>
      <div><button type="button" className="btn btn-primary" disabled={!form.allowedFormats.length} onClick={save}>Save limits</button></div>
    </div>
  );
}

function Providers() {
  const overview = useData('overview'); const providers = useData('providers');
  if (overview.error || providers.error) return <LoadError message={overview.error || providers.error} onRetry={() => { overview.load(); providers.load(); }} />;
  if (!overview.data || !providers.data) return <PageLoader label="Loading usage…" />;
  const o = overview.data.data; const p = providers.data.data;
  const yes = (b) => <span className={`badge ${b ? 'badge-green' : 'badge-outline'}`}>{b ? 'Configured' : 'Not configured'}</span>;
  const voices = p.voice.languages ? Object.entries(p.voice.languages).map(([l, g]) => `${l === 'ta' ? 'Tamil' : 'English'}: ${Object.entries(g).filter(([, ok]) => ok).map(([k]) => k).join(' and ') || 'none'}`).join(' · ') : '';
  return (
    <div className="stack" style={{ gap: 14 }}>
      <dl className="vs-dl card card-p">
        <dt>Month</dt><dd>{o.month}</dd><dt>Videos asked for this month</dt><dd>{o.madeThisMonth}</dd>
        <dt>By status (all time)</dt><dd>{Object.entries(o.versions).map(([k, n]) => `${k}: ${n}`).join(' · ') || 'none yet'}</dd>
        <dt>Stored videos</dt><dd>{bytes(o.storedBytes)} · {seconds(o.storedSeconds)} of footage</dd>
        <dt>AI voice characters this month</dt><dd>{o.aiCharactersThisMonth}</dd>
        <dt>Estimated voice cost</dt><dd>{o.estimatedVoiceCost == null ? 'Enter the provider price under Limits to see it' : o.estimatedVoiceCost}</dd>
      </dl>
      <dl className="vs-dl card card-p">
        <dt>Voice-over</dt><dd>{p.voice.provider || 'none'} {yes(p.voice.configured)}<div className="tiny muted">{p.voice.error || voices}</div></dd>
        <dt>Script drafting</dt><dd>{p.scriptDraft.provider || 'plain wording only'} {yes(p.scriptDraft.configured)}</dd>
        <dt>Video rendering</dt><dd>{p.renderer.provider} {yes(p.renderer.configured)}</dd>
      </dl>
      <p className="tiny muted">Provider keys are set on the server (environment variables) and are never shown here.</p>
    </div>
  );
}

function Audit() {
  const [page, setPage] = useState(1);
  const { data, error, load } = useData('audit', { page, limit: 30 });
  if (error) return <LoadError message={error} onRetry={load} />;
  if (!data) return <PageLoader label="Loading the audit log…" />;
  const pages = Math.max(1, Math.ceil(data.total / data.limit));
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="card table-wrap">
        <table className="tbl">
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th></tr></thead>
          <tbody>{data.data.length === 0 ? <tr><td colSpan={4}><Empty title="Nothing recorded yet" /></td></tr> : data.data.map((a) => (
            <tr key={a.id}><td className="nowrap">{when(a.at)}</td><td>{a.by || '—'}<div className="tiny muted">{a.role}</div></td><td>{a.action}</td><td className="tiny" style={{ wordBreak: 'break-word' }}>{a.detail}</td></tr>))}</tbody>
        </table>
      </div>
      {pages > 1 && <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn btn-sm btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span className="small muted">Page {page} of {pages}</span>
        <button type="button" className="btn btn-sm btn-outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
      </div>}
    </div>
  );
}

const VIEWS = { videos: Videos, templates: Templates, music: Music, limits: Limits, providers: Providers, audit: Audit };

/** /dashboard/admin/video-studio: what an administrator manages in Video Studio. */
export default function AdminVideoStudio() {
  const [tab, setTab] = useState('videos');
  const View = VIEWS[tab];
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div><h2>Video Studio administration</h2><p className="muted small mt-1">Videos stay private to the person who made them. Nothing here publishes a video.</p></div>
      <div className="tabs" role="tablist" style={{ overflowX: 'auto' }}>
        {TABS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{label}</button>)}
      </div>
      <View />
    </div>
  );
}
