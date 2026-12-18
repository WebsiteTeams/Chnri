import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { LoadError, Notice } from '../../components/ui.jsx';
import UploadStep from '../../components/import/UploadStep.jsx';
import PreviewStep from '../../components/import/PreviewStep.jsx';
import ResultStep from '../../components/import/ResultStep.jsx';

const STEPS = ['Upload', 'Review', 'Import', 'Result'];
const stepOf = (batch) => (!batch ? 0 : batch.status === 'validated' || batch.status === 'cancelled' ? 1 : batch.status === 'processing' && !batch.stalled ? 2 : 3);

/** Bulk import of listings: upload → review → confirm → progress → result.
 *  The batch in the address (?batch=) is the saved state, so a reload or a
 *  visit from the history picks up where it stands. */
export default function BulkImport() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const id = params.get('batch');
  const [batch, setBatch] = useState(null);
  const [error, setError] = useState('');
  const [pollError, setPollError] = useState('');
  const [retrying, setRetrying] = useState(false);
  const current = batch && batch.id === id ? batch : null;

  const load = useCallback(() => (id
    ? api.get(`/property-imports/${id}`).then((r) => { setBatch(r.data.data); setError(''); setPollError(''); }).catch((e) => { setError(errMsg(e)); setPollError(errMsg(e)); })
    : Promise.resolve()), [id]);
  useEffect(() => { setError(''); load(); }, [load]);

  const running = current?.status === 'processing' && !current.stalled;
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(load, 1200);
    return () => clearInterval(timer);
  }, [running, load]);

  const show = (data) => { setBatch(data); setParams({ batch: data.id }); window.scrollTo({ top: 0 }); };
  const restart = () => { setBatch(null); setParams({}); };

  async function retry() {
    setRetrying(true);
    try { show((await api.post(`/property-imports/${current.id}/confirm`, { confirm: true, declared: true })).data.data); }
    catch (e) { toast.error(errMsg(e)); await load(); }
    finally { setRetrying(false); }
  }

  const step = stepOf(current);
  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between">
        <div>
          <h2>Bulk Import Properties</h2>
          <p className="muted small mt-1">Add many properties, and buildings with all their flats, from an Excel workbook and a ZIP of their files.</p>
        </div>
        <Link to="/dashboard/property/imports" className="btn btn-outline btn-sm">View Import History</Link>
      </div>

      <ol className="bi-steps" aria-label="Import steps">
        {STEPS.map((s, i) => <li key={s} className={i < step ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}><i>{i < step ? '✓' : i + 1}</i><span>{s}</span></li>)}
      </ol>

      {!id && <UploadStep onChecked={show} />}
      {id && !current && !error && <div className="stack"><div className="skel" style={{ height: 90 }} /><div className="skel" style={{ height: 220 }} /></div>}
      {id && !current && error && <LoadError title="We could not load this import" message={error} onRetry={load} />}

      {current?.status === 'validated' && <PreviewStep key={current.id} batch={current} onConfirmed={show} onRestart={restart} onChecked={setBatch} />}
      {current?.status === 'cancelled' && (
        <section className="card card-p"><p>This upload was discarded; nothing was imported.</p><button type="button" className="btn btn-primary mt-2" onClick={restart}>Upload a workbook</button></section>
      )}
      {running && (
        <section className="card card-p bi-enter" role="status" data-processing>
          <h3>Importing…</h3>
          <p className="muted small mt-1">{current.progress.done} of {current.progress.of} properties saved. You can leave this page; the import continues.</p>
          <div className="bi-bar mt-2"><i style={{ width: `${current.progress.of ? (current.progress.done / current.progress.of) * 100 : 0}%` }} /></div>
          {pollError && <div className="mt-2"><Notice type="err">Progress could not be read: {pollError} Trying again…</Notice></div>}
        </section>
      )}
      {current && (['completed', 'partial', 'failed'].includes(current.status) || current.stalled) && (
        <>
          <ResultStep batch={current} onRetry={retry} onChanged={load} retrying={retrying} />
          <button type="button" className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }} onClick={restart}>Import another workbook</button>
        </>
      )}
    </div>
  );
}
