import { useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Modal, Notice } from '../ui.jsx';

/** The confirmation for the lister's publish step after approval. */
export default function PublishListing({ property, onClose, onPublished }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function publish() {
    setBusy(true);
    setError('');
    try {
      await api.post(`/properties/${property.id}/publish`);
      toast.success('Your listing is published');
      await onPublished();
      onClose();
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  }

  return (
    <Modal title="Publish this listing?" onClose={() => !busy && onClose()}
           footer={(
             <>
               <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Not yet</button>
               <button type="button" className="btn btn-primary" disabled={busy} onClick={publish}>{busy ? 'Publishing…' : 'Publish listing'}</button>
             </>
           )}>
      <p><b>{property.title}</b> will be visible to everyone, and visitors will be able to enquire.</p>
      <p className="small muted mt-1">Its microsite is published separately.</p>
      {error && <div className="mt-2"><Notice type="err">{error}</Notice></div>}
    </Modal>
  );
}
