import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Globe, Rocket, XCircle } from 'lucide-react';
import api from '../../../api/client.js';
import Modal from '../common/Modal';
import { Spinner } from '../common/Feedback';
import StatusStats from '../common/StatusStats';
import { useConfirm } from '../../confirm';
import { projectService } from '../../services';
import { publishChecks } from '../../utils/mapChecks';
import { countByStatus } from '../../utils/statusConfig';

const MARK = {
  ok: { icon: CheckCircle2, tone: 'text-emerald-600' },
  warn: { icon: AlertTriangle, tone: 'text-amber-600' },
  block: { icon: XCircle, tone: 'text-red-600' },
};

function Success({ project, version, onClose }) {
  const [site, setSite] = useState(null); // the listing's published microsite, if the lister can see one

  useEffect(() => {
    let live = true;
    api.get('/microsites/mine')
      .then((r) => live && setSite(r.data.data.find((m) => m.property === project.propertyId && m.status === 'published') || null))
      .catch(() => {}); // only decides whether an extra button is offered
    return () => { live = false; };
  }, [project.propertyId]);

  return (
    <div className="pm-enter p-6 text-center" data-published>
      <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-pm-100 text-pm-600"><CheckCircle2 size={34} /></span>
      <h3 className="mt-3 text-lg font-bold text-pm-navy">Map published{version ? ` — version ${version}` : ''}</h3>
      <p className="mx-auto mt-1 max-w-sm text-sm text-slate-600">
        Visitors now see this version. Further edits stay in your draft until you publish again.
      </p>
      <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
        <a className="pm-btn-primary" href={`/embed/map/${project.propertyId}`} target="_blank" rel="noreferrer">
          <Globe size={16} /> View published map
        </a>
        {site && (
          <a className="pm-btn-secondary" href={`/site/${site.slug}`} target="_blank" rel="noreferrer">
            <ExternalLink size={16} /> Open microsite
          </a>
        )}
        <button type="button" className="pm-btn-ghost" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

/**
 * What is about to go public, then a confirmation, then the result. The checks
 * are advice: the server decides whether the map may be published.
 */
export default function PublishReview({ open, onClose, project, floors, units, loading, unsavedShapes = 0, unsavedDetails = 0, beforePublish, onPublished }) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const review = useMemo(
    () => (open ? publishChecks({ project, floors, units, unsavedShapes, unsavedDetails }) : null),
    [open, project, floors, units, unsavedShapes, unsavedDetails]
  );

  useEffect(() => { if (open) { setError(''); setResult(null); } }, [open]);

  const publish = async () => {
    const ok = await confirm({
      title: project.publishStatus === 'PUBLISHED' ? 'Publish your changes?' : 'Publish this map?',
      message: `${units.length} mapped unit${units.length === 1 ? '' : 's'} will become visible to the public, with their details and any contact numbers you entered on them. Your listing's own contact details show where its settings allow.`
        + (review.warnings.length ? `\n${review.warnings.length} warning${review.warnings.length === 1 ? '' : 's'} in the review remain.` : ''),
      confirmText: 'Publish',
      danger: false,
    });
    if (!ok) return;
    setBusy(true);
    setError('');
    try {
      if (beforePublish && !(await beforePublish())) {
        setError('Your shape changes could not be saved, so nothing was published.');
        return;
      }
      const published = await projectService.publish(project._id);
      setResult(published);
      onPublished?.(published);
    } catch (err) {
      const kept = project.publishedVersion ? ` Version ${project.publishedVersion} stays as it was.` : '';
      setError(`${err.status === 403 ? 'You do not have permission to publish this map. ' : ''}Publishing failed: ${err.message}${kept}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title={result ? 'Published' : 'Review before publishing'}
      size="md"
      footer={!result && review && (
        <div className="flex items-center justify-end gap-2">
          {!review.eligible && <p className="mr-auto text-xs font-medium text-red-700">Publishing is not available yet.</p>}
          <button type="button" className="pm-btn-secondary" onClick={onClose} disabled={busy}>Keep editing</button>
          <button type="button" className="pm-btn-primary" onClick={publish} disabled={busy || loading || !review.eligible}>
            {busy ? <Spinner size={16} /> : <Rocket size={16} />}
            {busy ? 'Publishing…' : 'Publish map'}
          </button>
        </div>
      )}
    >
      {result ? (
        <Success project={project} version={result.version} onClose={onClose} />
      ) : loading ? (
        <div className="flex justify-center p-10"><Spinner size={26} className="text-pm-600" /></div>
      ) : review && (
        <div className="space-y-4 p-5">
          <StatusStats counts={countByStatus(units)} noun="units" />
          <ul className="pm-stagger space-y-2">
            {review.checks.map((c) => {
              const { icon: Icon, tone } = MARK[c.level];
              return (
                <li key={c.key} className="flex gap-2.5 rounded-xl border border-slate-200 px-3 py-2.5" data-check={c.key} data-level={c.level}>
                  <Icon size={18} className={`mt-0.5 ${tone}`} aria-label={c.level === 'ok' ? 'Passed' : c.level === 'warn' ? 'Warning' : 'Blocking'} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">{c.label}</p>
                    {c.detail && <p className="text-xs text-slate-500">{c.detail}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
          {error && <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700" role="alert">{error}</p>}
        </div>
      )}
    </Modal>
  );
}
