import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../../../api/client.js';
import { Empty, LoadError, Notice, PageLoader } from '../../../components/ui.jsx';
import { useToast } from '../../../context/ToastContext.jsx';
import { Search, Check, ArrowRight, ChevronLeft } from '../../../components/Icons.jsx';
import { AuthImg } from '../../../components/videoStudio/Blob.jsx';
import { LANGS, ASPECTS } from '../../../utils/videoStudio.js';
import { rupees } from '../../../utils/format.js';
import FeatureTour, { TourHelp } from '../../../components/onboarding/FeatureTour.jsx';
import { useFeatureTour } from '../../../components/onboarding/useFeatureTour.js';
import { VIDEO_STEPS } from '../../../components/onboarding/videoTour.jsx';

const STEPS = ['Property', 'Template', 'Language & format'];

/** /dashboard/video-studio/new: steps 1 to 3. The studio itself (voice, music, script, scenes) follows. */
export default function NewVideo() {
  const nav = useNavigate(); const toast = useToast(); const [qs] = useSearchParams();
  const [step, setStep] = useState(0);
  const [group, setGroup] = useState(qs.get('kind') === 'bankAuction' ? 'bankAuction' : 'property');
  const [q, setQ] = useState(''); const [list, setList] = useState(null); const [error, setError] = useState('');
  const [pick, setPick] = useState(null);
  const [templates, setTemplates] = useState(null);
  const tour = useFeatureTour('video', { auto: true });
  const [tpl, setTpl] = useState(null); const [lang, setLang] = useState('en'); const [aspect, setAspect] = useState(''); const [busy, setBusy] = useState(false);

  // a property opened from its own page arrives already chosen
  useEffect(() => {
    const kind = qs.get('kind'); const id = qs.get('id');
    if (kind && id) api.get(`/video-studio/facts/${kind}/${id}`).then((r) => { setPick({ kind, id, title: r.data.data.title, reference: r.data.data.reference }); setStep(1); }).catch((e) => setError(errMsg(e)));
  }, [qs]);

  useEffect(() => {
    setList(null); const t = setTimeout(() => api.get('/video-studio/properties', { params: { kind: group, q: q || undefined } }).then((r) => setList(r.data.data)).catch((e) => setError(errMsg(e))), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [group, q]);

  useEffect(() => {
    if (step !== 1 || !pick) return;
    setTemplates(null); api.get('/video-studio/templates', { params: { kind: pick.kind, id: pick.id } }).then((r) => setTemplates(r.data.data)).catch((e) => setError(errMsg(e)));
  }, [step, pick]);

  const chosen = templates?.find((t) => t.key === tpl);
  useEffect(() => { if (chosen && !chosen.aspects.includes(aspect)) setAspect(chosen.aspects[0]); }, [chosen]); // eslint-disable-line

  const create = async () => {
    setBusy(true);
    try { const r = await api.post('/video-studio/projects', { kind: pick.kind, id: pick.id, template: tpl, language: lang, aspect }); nav(`/dashboard/video-studio/${r.data.data.id}`); }
    catch (e) { toast.error(errMsg(e)); setBusy(false); }
  };

  if (error && !list && !templates) return <LoadError title="We could not load this" message={error} onRetry={() => { setError(''); setQ(''); }} />;
  const ready = [!!pick, !!chosen?.suitable && chosen?.enabled && !chosen?.needsPlan, !!aspect][step];

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between wrap"><div><h2>Create a video</h2><p className="muted small mt-1">Step {step + 1} of 3 · then voice, music, script and scenes.</p></div><div className="row" style={{ gap: 8 }}><TourHelp tour={tour} /><Link to="/dashboard/video-studio" className="btn btn-outline btn-sm">Back</Link></div></div>
      <FeatureTour tour={tour} steps={VIDEO_STEPS} theme="video" label="How Video Studio works" ctaLabel="Create Promotional Video" />
      <ol className="vs-steps">{STEPS.map((s, i) => <li key={s} className={i === step ? 'now' : i < step ? 'done' : ''}><button type="button" disabled={i > step} onClick={() => setStep(i)}><i>{i < step ? <Check /> : i + 1}</i>{s}</button></li>)}</ol>

      {step === 0 && <>
        <div className="row wrap" style={{ gap: 10 }}>
          <div className="seg">{[['property', 'My Properties'], ['bankAuction', 'My Bank Auction Properties']].map(([k, l]) => <button key={k} type="button" className={group === k ? 'on' : ''} onClick={() => setGroup(k)}>{l}</button>)}</div>
          <div className="input-icon" style={{ flex: '1 1 220px' }}><Search /><input className="input" placeholder="Search by title, place or bank" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
        {!list ? <PageLoader label="Loading your listings…" /> : !list.length ? <Empty title={q ? 'Nothing matches' : group === 'property' ? 'No properties yet' : 'No bank auction listings yet'}>Only listings you own appear here.</Empty> : (
          <div className="vs-pick">{list.map((p) => (
            <button key={p.id} type="button" className={`vs-prop ${pick?.id === p.id ? 'on' : ''}`} onClick={() => setPick({ kind: p.kind, id: p.id, title: p.title, reference: p.reference })}>
              {p.thumb ? <img src={p.thumb} alt="" loading="lazy" /> : <div className="vs-noimg" />}
              <div style={{ minWidth: 0 }}>
                <h4>{p.title}</h4>
                <div className="small muted">{p.reference} · {String(p.type).replace('-', ' ')}</div>
                <div className="small muted">{p.location || '—'}</div>
                <div className="small"><b>{p.amount != null ? rupees(p.amount) : '—'}</b> <span className="muted">{p.amount != null ? p.amountLabel : ''}</span></div>
                <span className="badge badge-outline" style={{ marginTop: 4 }}>{p.status}</span>
              </div>
            </button>))}</div>)}
      </>}

      {step === 1 && (!templates ? <PageLoader label="Loading templates…" /> : <>
        <p className="muted small">For <b>{pick.title}</b>. Templates marked “Not for this listing” do not suit its type.</p>
        <div className="vs-tpls">{templates.map((t) => {
          const off = !t.suitable || !t.enabled || t.needsPlan; const tall = t.aspects[0] === '9:16';
          return (
            <button key={t.key} type="button" disabled={off} className={`vs-tpl ${tpl === t.key ? 'on' : ''} ${off ? 'off' : ''} ${tall ? 'tall' : ''}`} onClick={() => setTpl(t.key)}>
              <AuthImg className="vs-thumb" path={`/video-studio/templates/${t.key}/sample?aspect=${t.aspects[0]}&lang=en`} alt={`${t.name} sample`} />
              <div className="vs-body">
                <div className="row-between"><h4>{t.name}</h4>{t.recommended && <span className="badge badge-green">Recommended</span>}</div>
                <p className="small muted" style={{ margin: 0 }}>{t.description}</p>
                <div className="vs-chips">{t.categories.slice(0, 4).map((c) => <span key={c} className="vs-chip">{c.replace('-', ' ')}</span>)}</div>
                <div className="small muted">About {t.seconds}s · {t.aspects.join(' · ')}</div>
                {off && <div className="small" style={{ color: 'var(--red)' }}>{!t.enabled ? 'Switched off' : !t.suitable ? 'Not for this listing' : 'Needs a plan with Video Studio'}</div>}
                <span className={`btn btn-xs ${tpl === t.key ? 'btn-primary' : 'btn-outline'}`} style={{ alignSelf: 'flex-start' }}>{tpl === t.key ? 'Selected' : 'Use this template'}</span>
              </div>
            </button>);
        })}</div></>)}

      {step === 2 && chosen && <div className="stack" style={{ gap: 20 }}>
        <div><h4 className="mb-2">Language</h4>
          <div className="vs-opts">{LANGS.map(([k, l, d]) => <button key={k} type="button" className={`vs-opt ${lang === k ? 'on' : ''}`} onClick={() => setLang(k)}><b>{l}</b><span className="small muted">{d}</span></button>)}</div>
          <p className="small muted mt-2">Names, bank names and notice numbers are never translated.</p></div>
        <div><h4 className="mb-2">Format</h4>
          <div className="vs-opts">{Object.entries(ASPECTS).map(([k, a]) => <button key={k} type="button" disabled={!chosen.aspects.includes(k)} className={`vs-opt ${aspect === k ? 'on' : ''}`} onClick={() => setAspect(k)}><b>{a.name} · {k}</b><span className="small muted">{a.size}</span><span className="small muted">{a.use}</span></button>)}</div></div>
        <Notice type="info">You will choose the voice, music and script next, and can edit every scene before anything is made.</Notice>
      </div>}

      <div className="row-between" style={{ marginTop: 6 }}>
        <button type="button" className="btn btn-outline" disabled={step === 0} onClick={() => setStep(step - 1)}><ChevronLeft /> Back</button>
        {step < 2 ? <button type="button" className="btn btn-primary" disabled={!ready} onClick={() => setStep(step + 1)}>Continue <ArrowRight /></button>
          : <button type="button" className="btn btn-primary" disabled={!ready || busy} onClick={create}>{busy ? 'Creating…' : 'Open the studio'} <ArrowRight /></button>}
      </div>
    </div>
  );
}
