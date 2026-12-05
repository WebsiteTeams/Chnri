import { useEffect, useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { Field, Modal, Notice } from '../../components/ui.jsx';

/** How taking the plot map live went. Silent when there is nothing to say. */
export function MapSyncNotice({ mapSync, busy, onRetry }) {
  if (!mapSync || ['not_applicable', 'up_to_date', 'published'].includes(mapSync.status)) return null;
  return (
    <Notice type={mapSync.status === 'failed' ? 'err' : 'info'}>
      Plot map not published: {mapSync.message}{' '}
      <button type="button" className="btn btn-xs btn-dark" disabled={busy} onClick={onRetry}>
        {mapSync.status === 'unpublished' ? 'Publish the map' : 'Try again'}
      </button>
    </Notice>
  );
}

export function PublishDialog({ url, isLive, visibleCount, hasMap, busy, onCancel, onConfirm }) {
  return (
    <Modal title={isLive ? 'Publish your changes?' : 'Publish this microsite?'} onClose={onCancel}
           footer={
             <>
               <button type="button" className="btn btn-outline" onClick={onCancel}>Cancel</button>
               <button type="button" className="btn btn-primary" disabled={busy || !visibleCount} onClick={onConfirm}>
                 {busy ? 'Publishing…' : 'Publish'}
               </button>
             </>
           }>
      <p>{isLive ? 'Visitors will see your current draft in place of the published page.' : 'Anyone with the link will be able to see this page.'}</p>
      <p className="mt-2 small"><b>Address:</b> {url}</p>
      <p className="small"><b>Visible sections:</b> {visibleCount}</p>
      {hasMap && <p className="small muted mt-2">The listing's plot map is published with it.</p>}
      {!visibleCount && <Notice type="err">Make at least one section visible first.</Notice>}
    </Modal>
  );
}

/** Asks the server whether an address is free, after a pause in typing. */
export function useSlugCheck(slug, micrositeId) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    setResult(null);
    if (!slug) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      api.get('/microsites/slug-check', { params: { slug, microsite: micrositeId || undefined } })
        .then((r) => live && setResult(r.data.data))
        .catch((e) => live && setResult({ available: false, reason: errMsg(e, 'Could not check this address') }));
    }, 400);
    return () => { live = false; clearTimeout(timer); };
  }, [slug, micrositeId]);
  return result;
}

export const toSlugInput = (value) => value.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-{2,}/g, '-').slice(0, 240);

export function SlugDialog({ micrositeId, current, isLive, onCancel, onSave }) {
  const [slug, setSlug] = useState(current);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const changed = slug !== current;
  const check = useSlugCheck(changed ? slug : '', micrositeId);

  async function submit() {
    setBusy(true); setError('');
    try { await onSave(slug); } catch (e) { setError(errMsg(e)); setBusy(false); }
  }

  return (
    <Modal title="Change the web address" onClose={onCancel}
           footer={
             <>
               <button type="button" className="btn btn-outline" onClick={onCancel}>Cancel</button>
               <button type="button" className="btn btn-primary" disabled={busy || !changed || !check?.available} onClick={submit}>Save address</button>
             </>
           }>
      {error && <Notice type="err">{error}</Notice>}
      <Field label="Address" hint="Lower-case letters, numbers and hyphens">
        <input className="input" value={slug} onChange={(e) => setSlug(toSlugInput(e.target.value))} autoFocus />
      </Field>
      <p className="small muted mt-1">{window.location.origin}/site/{slug}</p>
      {changed && <p className="small mt-1" role="status">{!check ? 'Checking…' : check.available ? 'Available' : check.reason}</p>}
      {isLive && changed && <Notice type="info">This page is published. Links to the old address will stop working.</Notice>}
    </Modal>
  );
}
