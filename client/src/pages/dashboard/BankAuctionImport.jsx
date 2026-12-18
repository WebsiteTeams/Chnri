import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { LoadError } from '../../components/ui.jsx';
import TemplateStep from '../../components/auctionImport/TemplateStep.jsx';
import UploadStep from '../../components/auctionImport/UploadStep.jsx';
import MappingStep from '../../components/auctionImport/MappingStep.jsx';
import PreviewStep from '../../components/auctionImport/PreviewStep.jsx';
import ConfirmStep from '../../components/auctionImport/ConfirmStep.jsx';
import ResultStep from '../../components/auctionImport/ResultStep.jsx';

const STEPS = ['Template', 'Upload', 'Columns', 'Preview', 'Confirm', 'Result'];

/**
 * /dashboard/bank-auction-imports/new: bulk import of bank auction listings.
 * The batch in the address (?batch=) is the saved state, so a reload or a visit
 * from the history picks up where it stands.
 */
export default function BankAuctionImport() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const id = params.get('batch');
  const [batch, setBatch] = useState(null);
  const [error, setError] = useState('');
  const [intro, setIntro] = useState(true); // the template step, before a file is chosen
  const [phase, setPhase] = useState(null); // 'map' | 'preview' | 'confirm' for a checked batch
  const [retrying, setRetrying] = useState(false);
  const current = batch && batch.id === id ? batch : null;

  const load = useCallback(() => (id
    ? api.get(`/bank-auction-imports/${id}`).then((r) => { setBatch(r.data.data); setError(''); }).catch((e) => setError(errMsg(e)))
    : Promise.resolve()), [id]);
  useEffect(() => { setError(''); load(); }, [load]);

  const running = current?.status === 'processing' && !current.stalled;
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(load, 1200);
    return () => clearInterval(timer);
  }, [running, load]);

  const show = (data, next) => { setBatch(data); setParams({ batch: data.id }); if (next !== undefined) setPhase(next); window.scrollTo({ top: 0 }); };
  const restart = () => { setBatch(null); setPhase(null); setIntro(true); setParams({}); };

  async function discard() {
    try { await api.delete(`/bank-auction-imports/${current.id}`); restart(); } catch (e) { toast.error(errMsg(e)); }
  }
  async function retry() {
    setRetrying(true);
    try { show((await api.post(`/bank-auction-imports/${current.id}/confirm`, { confirm: true, declared: true })).data.data); }
    catch (e) { toast.error(errMsg(e)); await load(); } finally { setRetrying(false); }
  }

  let step = 0;
  if (!id) step = intro ? 0 : 1;
  else if (current) {
    if (current.status === 'uploaded') step = 2;
    else if (current.status === 'validated') step = phase === 'map' ? 2 : phase === 'confirm' ? 4 : 3;
    else step = 5;
  } else step = 1;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between wrap" style={{ gap: 10 }}>
        <div>
          <h2>Bulk import bank auctions</h2>
          <p className="muted small mt-1">Add many bank auction properties from one Excel or CSV file and a ZIP of their pictures and documents. Every listing is verified by RNI before it is public.</p>
        </div>
        <Link to="/dashboard/bank-auction-imports" className="btn btn-outline btn-sm">Import history</Link>
      </div>

      <ol className="bi-steps" aria-label="Import steps">
        {STEPS.map((s, i) => <li key={s} className={i < step ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}><i>{i < step ? '✓' : i + 1}</i><span>{s}</span></li>)}
      </ol>

      {!id && intro && <TemplateStep onNext={() => setIntro(false)} />}
      {!id && !intro && <UploadStep onBack={() => setIntro(true)} onUploaded={(b) => show(b, 'map')} />}
      {id && !current && !error && <div className="stack"><div className="skel" style={{ height: 90 }} /><div className="skel" style={{ height: 220 }} /></div>}
      {id && !current && error && <LoadError title="We could not load this import" message={error} onRetry={load} />}

      {current?.status === 'uploaded' && <MappingStep key={`m${current.id}`} batch={current} onMapped={(b) => show(b, 'preview')} onDiscard={discard} />}
      {current?.status === 'validated' && phase === 'map' && <MappingStep key={`m${current.id}`} batch={current} onMapped={(b) => show(b, 'preview')} onDiscard={discard} />}
      {current?.status === 'validated' && phase !== 'map' && phase !== 'confirm' && (
        <PreviewStep key={current.id} batch={current} onTotals={() => load()} onContinue={() => setPhase('confirm')} onChangeColumns={() => setPhase('map')} onReplaced={(b) => show(b, b.status === 'uploaded' ? 'map' : 'preview')} />
      )}
      {current?.status === 'validated' && phase === 'confirm' && <ConfirmStep batch={current} onBack={() => setPhase('preview')} onStarted={(b) => show(b)} />}
      {current && ['processing', 'completed', 'partial', 'failed'].includes(current.status) && (
        <>
          <ResultStep batch={current} onRetry={retry} retrying={retrying} />
          {!running && <button type="button" className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }} onClick={restart}>Import another file</button>}
        </>
      )}
      {current?.status === 'cancelled' && (
        <section className="card card-p"><p>This upload was discarded; nothing was imported.</p><button type="button" className="btn btn-primary mt-2" onClick={restart}>Upload a file</button></section>
      )}
    </div>
  );
}
