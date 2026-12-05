import { Link } from 'react-router-dom';
import { ArrowLeft, Check, Code2, Eye, Globe, HelpCircle, ImagePlus, PenTool, Rocket, Trash2 } from 'lucide-react';
import LayoutUpload from './LayoutUpload';
import FloorManager from './FloorManager';
import UnitManager from './UnitManager';
import { PublishBadge } from '../common/StatusBadge';
import { ErrorState, PageLoader } from '../common/Feedback';
import { countByStatus, statusConfig, STATUS_KEYS } from '../../utils/statusConfig';
import { mappingStatus, progressSteps } from '../../utils/mapChecks';
import { timeAgo } from '../../utils/format';

const when = (value) => (value ? new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

function Stat({ label, value, note, dot }) {
  return (
    <div className="pm-card px-4 py-3" data-overview-stat={label}>
      <p className="flex items-center gap-1.5 text-xs text-slate-500">
        {dot && <span className="h-2 w-2 rounded-full" style={{ background: dot }} />}{label}
      </p>
      <p className="mt-0.5 text-xl font-bold tabular-nums text-pm-navy">{value}</p>
      {note && <p className="text-[11px] text-slate-500">{note}</p>}
    </div>
  );
}

function Card({ title, step, action, children, id }) {
  return (
    <section id={id} className="pm-card pm-enter overflow-hidden" aria-label={title}>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        {step && <span className="flex h-6 w-6 items-center justify-center rounded-full bg-pm-100 text-xs font-bold text-pm-700">{step}</span>}
        <h2 className="text-base font-bold text-pm-navy">{title}</h2>
        <div className="ml-auto flex flex-wrap gap-2">{action}</div>
      </div>
      {children}
    </section>
  );
}

/** Step 1 of the guided flow: where this listing's map stands and what is next. */
export default function MappingOverview({
  backTo, project, floors, units, unitsLoading, unitsError, onRetryUnits, busyIds,
  onMap, onPreview, onPublish, onHelp, onEmbed, onReplace, onRemoveImage, onImageSaved,
  onAddFloors, onRenameFloor, onDeleteFloor, onStatus, onEditUnit, onDeleteUnit,
}) {
  const isApartment = project.type === 'APARTMENT';
  const hasImage = Boolean(project.layoutImage?.url);
  const canMap = hasImage && (!isApartment || floors.length > 0);
  const published = project.publishStatus === 'PUBLISHED';
  const counts = countByStatus(units);
  const progress = progressSteps({ project, floors, units });
  const noun = isApartment ? 'flat' : 'plot';

  return (
    <div className="pm-root min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-6xl space-y-5 px-3 py-5 sm:px-5 sm:py-8">
        <Link to={backTo} className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-pm-600">
          <ArrowLeft size={16} /> Back to my properties
        </Link>

        {/* Step 1: overview */}
        <header className="pm-card pm-enter p-4 sm:p-6">
          <div className="flex flex-wrap items-start gap-4">
            <div className="w-full min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-pm-600">Interactive image mapping</p>
              <h1 className="mt-1 break-words text-xl font-bold text-pm-navy sm:text-2xl">{project.name}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500">
                <span>{isApartment ? 'Apartment · floor-wise flats' : 'Land · plots'}</span>
                {project.slug && <span className="break-all">Ref: {project.slug}</span>}
                <PublishBadge project={project} />
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-700" data-mapping-status>{mappingStatus(project, units.length)}</p>
            </div>
            <div className="flex w-full flex-wrap gap-2">
              <button type="button" className="pm-btn-primary w-full px-6 py-3 sm:w-auto" onClick={() => (canMap ? onMap() : document.getElementById(hasImage ? 'pm-floors' : 'pm-layout')?.scrollIntoView({ behavior: 'smooth' }))}>
                <PenTool size={17} /> {units.length ? 'Continue mapping' : 'Start mapping'}
              </button>
              <button type="button" className="pm-btn-secondary" onClick={onPreview} disabled={!hasImage}><Eye size={16} /> Preview map</button>
              {published && !project.publishBlocked && (
                <a className="pm-btn-secondary" href={`/embed/map/${project.propertyId}`} target="_blank" rel="noreferrer"><Globe size={16} /> View published map</a>
              )}
              <button type="button" className="pm-btn-ghost" onClick={onHelp}><HelpCircle size={16} /> Help</button>
            </div>
          </div>

          <div className="mt-5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{progress.next ? `Next: ${progress.next.label}` : 'Everything is done and published'}</span>
              <span className="font-semibold text-pm-700">{progress.percent}%</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-label="Mapping progress" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}>
              <div className="pm-bar h-full bg-pm-600" style={{ transform: `scaleX(${progress.percent / 100})` }} />
            </div>
            <ol className="pm-stagger mt-3 flex flex-wrap gap-2">
              {progress.steps.map((s, i) => (
                <li key={s.key} data-step={s.key} data-done={s.done}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${s.done ? 'border-pm-300 bg-pm-50 text-pm-700' : s === progress.next ? 'border-slate-400 text-slate-800' : 'border-slate-200 text-slate-500'}`}>
                  {s.done ? <Check size={13} aria-label="Done" /> : <span className="tabular-nums">{i + 1}.</span>} {s.label}
                  {s.note && !s.done && <span className="opacity-70">({s.note})</span>}
                </li>
              ))}
            </ol>
          </div>
        </header>

        {project.publishBlocked && (
          <p className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-blocked>
            {project.publishBlocked}{published ? ' The version published earlier is hidden from visitors meanwhile.' : ''}
          </p>
        )}

        <div className={`pm-stagger grid grid-cols-2 gap-3 sm:grid-cols-4 ${isApartment ? 'lg:grid-cols-8' : 'lg:grid-cols-7'}`}>
          {isApartment && <Stat label="Total floors" value={floors.length} note={project.totalFloors ? `Listing says ${project.totalFloors}` : ''} />}
          <Stat label="Mapped units" value={units.length} />
          {STATUS_KEYS.map((k) => <Stat key={k} label={statusConfig[k].label} value={counts[k]} dot={statusConfig[k].color} />)}
          <Stat label="Last saved" value={project.lastSavedAt ? timeAgo(project.lastSavedAt) : '—'} note={when(project.lastSavedAt)} />
          <Stat label="Published version" value={project.publishedVersion ? `v${project.publishedVersion}` : '—'}
                note={published ? when(project.publishedAt) : 'Not published'} />
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          {/* Step 2: layout image */}
          <Card id="pm-layout" step={2} title="Layout image" action={hasImage && (
            <>
              <button type="button" className="pm-btn-secondary px-3 py-1.5 text-xs" onClick={onReplace}><ImagePlus size={14} /> Replace</button>
              {!units.length && !unitsLoading && !unitsError && (
                <button type="button" className="pm-btn-ghost px-3 py-1.5 text-xs text-red-600" onClick={onRemoveImage}><Trash2 size={14} /> Remove</button>
              )}
            </>
          )}>
            <div className="p-4">
              {hasImage ? (
                <button type="button" className="pm-link-card block w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100" onClick={onPreview} aria-label="Preview map">
                  <img src={project.layoutImage.url} alt="Layout image of this property" className="mx-auto max-h-72 w-full object-contain"
                       onLoad={(e) => { const n = e.currentTarget; const out = n.parentElement.nextElementSibling; if (out) out.textContent = `${n.naturalWidth} × ${n.naturalHeight} px`; }} />
                </button>
              ) : (
                <LayoutUpload project={project} onSaved={onImageSaved} />
              )}
              {hasImage && <p className="mt-2 text-xs text-slate-500" data-dimensions />}
            </div>
          </Card>

          {/* Step 3: floors */}
          {isApartment ? (
            <Card id="pm-floors" step={3} title="Floors">
              {!project._id ? (
                <p className="p-4 text-sm text-slate-600">Upload the building image first; floors are added to it.</p>
              ) : <FloorManager floors={floors} totalFloors={project.totalFloors} onAdd={onAddFloors} onRename={onRenameFloor} onDelete={onDeleteFloor}
                            onOpen={hasImage ? (f) => onMap(f._id) : undefined} />}
            </Card>
          ) : (
            <Card step={3} title="Plot mapping">
              <div className="space-y-3 p-4 text-sm text-slate-600">
                <p>Every plot is drawn directly on the layout image — a land layout has no floors.</p>
                <button type="button" className="pm-btn-primary" onClick={() => onMap()} disabled={!hasImage}><PenTool size={16} /> Open the editor</button>
                {!hasImage && <p className="text-xs text-slate-500">Upload the layout image first.</p>}
              </div>
            </Card>
          )}
        </div>

        {/* Steps 4 and 5 */}
        <Card step={4} title={isApartment ? 'Flats' : 'Plots'}>
          {unitsLoading ? <PageLoader label={`Loading ${noun}s…`} /> : unitsError ? <div className="p-4"><ErrorState message={unitsError} onRetry={onRetryUnits} /></div> : (
            <UnitManager units={units} floors={floors} isApartment={isApartment} busyIds={busyIds} onStatus={onStatus} onEdit={onEditUnit}
                         onView={(u) => onMap(u.floorId, u._id)} onDelete={onDeleteUnit} onStart={canMap ? () => onMap() : undefined} />
          )}
        </Card>

        <Card step={5} title="Preview and publish">
          <div className="flex flex-wrap items-center gap-3 p-4">
            <p className="min-w-[200px] flex-1 text-sm text-slate-600">
              {published
                ? project.hasUnpublishedChanges ? 'Your draft has changes that visitors do not see yet.' : 'Visitors see your latest changes.'
                : 'Nothing is public yet. Check the buyer preview, then review and publish.'}
            </p>
            <button type="button" className="pm-btn-secondary" onClick={onPreview} disabled={!hasImage}><Eye size={16} /> Preview</button>
            {published && <button type="button" className="pm-btn-secondary" onClick={onEmbed}><Code2 size={16} /> Embed</button>}
            <button type="button" className="pm-btn-primary" onClick={onPublish} disabled={!hasImage || unitsLoading || Boolean(unitsError)}>
              <Rocket size={16} /> Review &amp; publish
            </button>
          </div>
        </Card>
      </div>
    </div>
  );
}
