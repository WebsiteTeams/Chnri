import { useState } from 'react';
import { Monitor, Rocket, Save, Smartphone, Tablet } from 'lucide-react';
import IframePreview from '../../../microsite/property/IframePreview.jsx';
import Modal from '../common/Modal';
import { ErrorState, Spinner } from '../common/Feedback';
import MapViewer from './MapViewer';

const DEVICES = [
  { key: 'desktop', label: 'Desktop', icon: Monitor, width: '100%', fit: 1100 },
  { key: 'tablet', label: 'Tablet', icon: Tablet, width: 768 },
  { key: 'mobile', label: 'Mobile', icon: Smartphone, width: 390 },
];

/**
 * The DRAFT map in the very viewer visitors get, inside a frame of the chosen
 * width so its phone and tablet layouts are the real ones.
 */
export default function MapPreview({
  open, onClose, project, floors, units, loading, error, onRetry, imageUrl, initialFloorId,
  onSaveDraft, onPublish, savingDraft, hasUnsaved,
}) {
  const [device, setDevice] = useState('desktop');
  const chosen = DEVICES.find((d) => d.key === device);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Buyer preview"
      size="full"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-500">
            {hasUnsaved ? 'You have unsaved shape changes. ' : ''}This is your draft. Visitors see it only after you publish; contact
            details then follow your listing&apos;s settings.
          </p>
          <div className="flex gap-2">
            {onSaveDraft && (
              <button type="button" className="pm-btn-secondary flex-1 sm:flex-none" onClick={onSaveDraft} disabled={savingDraft || !hasUnsaved}>
                {savingDraft ? <Spinner size={16} /> : <Save size={16} />} Save draft
              </button>
            )}
            {onPublish && (
              <button type="button" className="pm-btn-primary flex-1 sm:flex-none" onClick={onPublish} disabled={Boolean(project.publishBlocked)}
                      title={project.publishBlocked || undefined}>
                <Rocket size={16} /> Review &amp; publish
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="bg-slate-100 p-3">
        <div className="mb-3 hidden justify-center gap-1 sm:flex" role="group" aria-label="Preview size">
          {DEVICES.map(({ key, label, icon: Icon }) => (
            <button key={key} type="button" aria-pressed={device === key} onClick={() => setDevice(key)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
                      device === key ? 'bg-pm-navy text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>
        {error ? <ErrorState message={error} onRetry={onRetry} /> : loading ? (
          <div className="flex h-[60vh] items-center justify-center"><Spinner size={28} className="text-pm-600" /></div>
        ) : open && (
          <div className="flex h-[62vh] min-h-[320px] justify-center" data-preview={device}>
            <IframePreview width={chosen.width} fit={chosen.fit} title="Buyer preview of the map"
                           style={{ height: '100%', maxWidth: '100%', borderRadius: 16, boxShadow: '0 8px 30px rgba(15,27,45,.14)' }}>
              <MapViewer key={initialFloorId || 'all'} project={project} floors={floors} properties={units} imageUrl={imageUrl}
                         initialFloorId={initialFloorId} heightClass="min-h-0 flex-1" className="h-screen !rounded-none !border-0" />
            </IframePreview>
          </div>
        )}
      </div>
    </Modal>
  );
}
