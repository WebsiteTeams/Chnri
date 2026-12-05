import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Code2 } from 'lucide-react';

import '../../microsite/microsite.css';
import '../plotmap.css';
import usePlotToast from '../toast';
import { ConfirmProvider, useConfirm } from '../confirm';
import { mapService, floorService, propertyService } from '../services';
import ImageMapper from '../components/mapping/ImageMapper';
import PropertyForm from '../components/mapping/PropertyForm';
import MapPreview from '../components/map/MapPreview';
import Modal from '../components/common/Modal';
import EmbedCodeGenerator from '../components/embed/EmbedCodeGenerator';
import { PageLoader, ErrorState, EmptyState } from '../components/common/Feedback';
import MappingOverview from '../components/workflow/MappingOverview';
import FloorManager from '../components/workflow/FloorManager';
import LayoutUpload from '../components/workflow/LayoutUpload';
import PublishReview from '../components/workflow/PublishReview';
import Guide, { guideSeen } from '../components/workflow/Guide';
import { statusConfig } from '../utils/statusConfig';
import { propertyTitle } from '../utils/format';

const BACK_TO = '/dashboard/properties';

function Mapping() {
  const { id } = useParams();
  const toast = usePlotToast();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();

  const [project, setProject] = useState(null);
  const [floors, setFloors] = useState([]);
  const [error, setError] = useState(null);
  const [units, setUnits] = useState([]);
  const [unitsLoading, setUnitsLoading] = useState(true);
  const [unitsError, setUnitsError] = useState('');
  const [busyIds, setBusyIds] = useState([]);
  const [open, setOpen] = useState(null); // 'preview' | 'publish' | 'replace' | 'embed' | 'floors' | 'guide'
  const [editing, setEditing] = useState(null); // a unit edited from the overview
  const wantedId = useRef(id);
  wantedId.current = id;

  const apply = useCallback((data) => { setProject(data.project); setFloors(data.floors); }, []);

  const load = useCallback(() => {
    setError(null);
    setProject(null);
    mapService.get(id)
      .then((data) => wantedId.current === id && apply(data))
      .catch((err) => setError(err.status === 403 ? `You do not have permission to map this property. ${err.message}` : err.message));
  }, [id, apply]);
  useEffect(load, [load]);

  // After a change: fresh counts, save time and publish state. The change itself
  // is already saved, so a failure here only leaves the figures a moment old.
  const refresh = useCallback(() => {
    mapService.get(id).then(apply).catch((err) => toast.error(`Saved, but the page could not refresh: ${err.message}`));
  }, [id, apply, toast]);

  const view = params.get('view') === 'editor' ? 'editor' : 'overview';
  const isApartment = project?.type === 'APARTMENT';
  const floor = isApartment ? floors.find((f) => f._id === params.get('floor')) || floors[0] || null : null;
  const inEditor = view === 'editor' && Boolean(project?.layoutImage?.url) && (!isApartment || Boolean(floor));
  const mapId = project?._id;
  const ready = Boolean(project);

  const loadUnits = useCallback(() => {
    if (!mapId) { setUnits([]); setUnitsLoading(false); return; }
    setUnitsLoading(true);
    setUnitsError('');
    propertyService.list(mapId)
      .then(setUnits)
      .catch((err) => setUnitsError(err.message))
      .finally(() => setUnitsLoading(false));
  }, [mapId]);
  // the overview lists every unit; it reads them again each time it comes back
  useEffect(() => { if (ready && !inEditor) loadUnits(); }, [ready, inEditor, loadUnits]);

  useEffect(() => { if (ready && !guideSeen()) setOpen('guide'); }, [ready]);

  if (error) return <div className="pm-root p-6"><ErrorState message={error} onRetry={load} /></div>;
  if (!project) return <div className="pm-root"><PageLoader /></div>;

  const toEditor = (floorId, unitId) => {
    const next = { view: 'editor' };
    if (isApartment && (floorId || floors[0]?._id)) next.floor = String(floorId || floors[0]._id);
    if (unitId) next.unit = unitId;
    setParams(next);
  };
  const toOverview = () => setParams({});
  const close = () => setOpen(null);
  const changed = () => setProject((p) => ({ ...p, hasUnpublishedChanges: true }));

  const addFloors = async (list) => {
    const updated = await floorService.create(mapId, list.length === 1 ? list[0] : { floors: list });
    setFloors(updated);
    changed();
    toast.success(list.length === 1 ? `${list[0].floorName} added` : `${list.length} floors added`);
    refresh();
  };

  const renameFloor = async (target, floorName) => {
    setFloors(await floorService.update(mapId, target._id, { floorName }));
    changed();
    toast.success('Floor renamed');
    refresh();
  };

  const deleteFloor = async (target) => {
    const flats = target.stats?.total || 0;
    const ok = await confirm({
      title: `Delete ${target.floorName}?`,
      message: (flats ? `Its ${flats} mapped flat${flats > 1 ? 's' : ''} will be deleted too.` : 'The floor will be removed.')
        + (inEditor && target._id === floor?._id ? ' Anything unsaved on it is lost.' : '') + ' This cannot be undone.',
      confirmText: 'Delete floor',
    });
    if (!ok) return;
    try {
      const data = await floorService.remove(mapId, target._id);
      setFloors(data.floors);
      setUnits((list) => list.filter((u) => String(u.floorId) !== String(target._id)));
      changed();
      toast.success(`${target.floorName} deleted`);
      refresh();
    } catch (err) {
      toast.error(`The floor was not deleted: ${err.message}`);
    }
  };

  const setStatus = async (list, status) => {
    const targets = list.filter((u) => u.status !== status);
    if (!targets.length) return true;
    if (targets.length > 1 && !(await confirm({
      title: `Mark ${targets.length} units ${statusConfig[status].label.toLowerCase()}?`,
      message: 'This changes your draft. Visitors see it after you publish.',
      confirmText: 'Update',
      danger: false,
    }))) return false;
    setBusyIds(targets.map((u) => u._id));
    const results = await Promise.allSettled(targets.map((u) => propertyService.update(u._id, { status })));
    const saved = new Map(results.filter((r) => r.status === 'fulfilled').map((r) => [r.value._id, r.value]));
    setUnits((all) => all.map((u) => saved.get(u._id) || u));
    setBusyIds([]);
    const failed = results.filter((r) => r.status === 'rejected');
    if (failed.length) toast.error(`${failed.length} of ${targets.length} not updated: ${failed[0].reason.message}`);
    else toast.success(`${targets.length === 1 ? propertyTitle(targets[0]) : `${targets.length} units`} marked ${statusConfig[status].label.toLowerCase()} in your draft`);
    if (saved.size) { changed(); refresh(); }
    return !failed.length;
  };

  const deleteUnit = async (unit) => {
    const ok = await confirm({ title: `Delete ${propertyTitle(unit)}?`, message: 'The shape and all of its details will be removed. This cannot be undone.', confirmText: 'Delete' });
    if (!ok) return;
    try {
      await propertyService.remove(unit._id);
      setUnits((all) => all.filter((u) => u._id !== unit._id));
      setEditing(null);
      toast.success(`${propertyTitle(unit)} deleted`);
      changed();
      refresh();
    } catch (err) {
      toast.error(`Not deleted: ${err.message}`);
    }
  };

  const saveUnit = async (values) => {
    const saved = await propertyService.update(editing._id, values); // the form shows a failure
    setUnits((all) => all.map((u) => (u._id === saved._id ? saved : u)));
    setEditing(null);
    toast.success(`${propertyTitle(saved)} saved`);
    changed();
    refresh();
  };

  const removeImage = async () => {
    const ok = await confirm({ title: 'Remove the layout image?', message: 'Nothing is drawn on it. You can upload another afterwards.', confirmText: 'Remove' });
    if (!ok) return;
    try {
      apply(await mapService.save(project.propertyId, { layoutImage: null }));
      toast.success('Image removed');
    } catch (err) {
      toast.error(`The image was not removed: ${err.message}`);
    }
  };

  const imageSaved = (data) => { apply(data); setOpen(null); };

  return (
    <>
      {inEditor ? (
        <div className="h-screen supports-[height:100dvh]:h-[100dvh]">
          <ImageMapper
            key={floor?._id || 'land'}
            project={project}
            floor={floor}
            floors={isApartment ? floors : []}
            imageUrl={project.layoutImage.url}
            initialUnitId={params.get('unit')}
            onBack={toOverview}
            onFloor={(next) => toEditor(next)}
            onManageFloors={() => setOpen('floors')}
            onHelp={() => setOpen('guide')}
            onProjectChange={(patch) => setProject((p) => ({ ...p, ...patch }))}
            onChanged={() => { changed(); refresh(); }}
          />
        </div>
      ) : (
        <MappingOverview
          backTo={BACK_TO}
          project={project}
          floors={floors}
          units={units}
          unitsLoading={unitsLoading}
          unitsError={unitsError}
          onRetryUnits={loadUnits}
          busyIds={busyIds}
          onMap={toEditor}
          onPreview={() => { loadUnits(); setOpen('preview'); }}
          onPublish={() => { loadUnits(); setOpen('publish'); }}
          onHelp={() => setOpen('guide')}
          onEmbed={() => setOpen('embed')}
          onReplace={() => setOpen('replace')}
          onRemoveImage={removeImage}
          onImageSaved={imageSaved}
          onAddFloors={addFloors}
          onRenameFloor={renameFloor}
          onDeleteFloor={deleteFloor}
          onStatus={setStatus}
          onEditUnit={setEditing}
          onDeleteUnit={deleteUnit}
        />
      )}

      {!inEditor && (
        <>
          <MapPreview
            open={open === 'preview'}
            onClose={close}
            project={project}
            floors={floors}
            units={units}
            loading={unitsLoading}
            error={unitsError}
            onRetry={loadUnits}
            imageUrl={project.layoutImage?.url}
            onPublish={() => setOpen('publish')}
          />
          <PublishReview
            open={open === 'publish'}
            onClose={close}
            project={project}
            floors={floors}
            units={units}
            loading={unitsLoading}
            onPublished={(result) => setProject((p) => ({ ...p, ...result.project }))}
          />
          <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title={editing ? propertyTitle(editing) : ''} variant="drawer">
            {editing && (
              <PropertyForm key={editing._id} property={editing} projectType={project.type} floors={floors} compact
                            onSave={saveUnit} onCancel={() => setEditing(null)} onDelete={() => deleteUnit(editing)} />
            )}
          </Modal>
        </>
      )}

      <Modal open={open === 'replace'} onClose={close} title="Replace the layout image" size="lg">
        <div className="p-5">
          <LayoutUpload project={project} shapeCount={units.length} onSaved={imageSaved} onCancel={close} />
        </div>
      </Modal>

      <Modal open={open === 'floors'} onClose={close} title="Floors" size="md">
        <FloorManager floors={floors} totalFloors={project.totalFloors} activeId={floor?._id}
                      onAdd={addFloors} onRename={renameFloor} onDelete={deleteFloor} />
      </Modal>

      <Modal open={open === 'embed'} onClose={close} title="Embed this map on any website" size="full">
        {project.publishStatus === 'PUBLISHED' ? <EmbedCodeGenerator project={project} /> : (
          <div className="p-5">
            <EmptyState icon={Code2} title="Publish the map to get the embed code"
                        message="The iframe always loads the latest PUBLISHED version, so there is nothing to show until you publish." />
          </div>
        )}
      </Modal>

      <Guide open={open === 'guide'} onClose={close} isApartment={isApartment} />
    </>
  );
}

/**
 * /dashboard/property/:id/mapping — the plot / flat map of one listing: an
 * overview that guides through image, floors, units and publishing, and the
 * full-screen editor (?view=editor&floor=…). A LAND listing maps every plot on
 * one layout image; an APARTMENT listing maps each floor's flats on it.
 */
export default function PropertyMappingPage() {
  return <ConfirmProvider><Mapping /></ConfirmProvider>;
}
