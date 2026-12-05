// Calls for a listing's private documents. A file is fetched with the signed-in
// session and shown from memory: it never has an address of its own.
import api from '../../api/client.js';

export const DOCUMENT_TYPES = [
  ['sale_deed', 'Sale deed'], ['parent_document', 'Parent document'], ['patta', 'Patta'],
  ['encumbrance_certificate', 'Encumbrance certificate (EC)'], ['fmb_sketch', 'FMB sketch'],
  ['approved_layout', 'Approved layout'], ['building_approval', 'Building approval'],
  ['rera_certificate', 'RERA certificate'], ['authorisation_letter', 'Authorisation letter'], ['other', 'Other supporting document'],
];

export const DOCUMENT_STATUS = {
  uploaded: ['Uploaded', 'badge-blue'], under_review: ['Under review', 'badge-amber'], verified: ['Verified', 'badge-green'],
  rejected: ['Rejected', 'badge-red'], expired: ['Expired', 'badge-red'],
};

export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;

export function uploadDocument(propertyId, { type, file, expiresOn }, onProgress) {
  const body = new FormData();
  body.append('type', type);
  if (expiresOn) body.append('expires_on', expiresOn);
  body.append('file', file);
  return api.post(`/properties/${propertyId}/documents`, body, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (e) => onProgress?.(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
  });
}

export async function openDocument(propertyId, documentId) {
  // the tab is opened at once, while the browser still counts it as a click
  const tab = window.open('', '_blank');
  try {
    const { data } = await api.get(`/properties/${propertyId}/documents/${documentId}/file`, { responseType: 'blob' });
    const address = URL.createObjectURL(data);
    if (tab) { tab.opener = null; tab.location.href = address; }
    setTimeout(() => URL.revokeObjectURL(address), 60 * 1000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}
