import api from '../api/client.js';

// FAIRA membership: option lists and labels shared by the registration step,
// the member's page and the admin review. Option text matches the server
// (server/src/services/faira.js), which is what actually validates.
export const DESIGNATIONS = [
  'Founder / President', 'National President', 'National Vice President', 'National Secretary',
  'National Joint Secretary', 'National Treasurer', 'State President', 'State Vice President',
  'State Secretary', 'State Joint Secretary', 'State Treasurer', 'District President',
  'District Secretary', 'District Coordinator', 'Executive Member', 'Board Member', 'Member', 'Other',
];
export const BOARDS = ['National Board', 'State Board', 'District Board', 'General Member', 'Other'];

export const STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana',
  'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
];

export const STATUS = {
  not_member: { label: 'Not a member', cls: 'badge-outline' },
  pending: { label: 'Pending verification', cls: 'badge-amber' },
  verified: { label: 'Verified', cls: 'badge-green' },
  rejected: { label: 'Rejected', cls: 'badge-red' },
  expired: { label: 'Expired', cls: 'badge-red' },
  correction_required: { label: 'Correction required', cls: 'badge-blue' },
};

export const FILE_LABEL = { certificate: 'Membership certificate', id_card: 'Member ID card', photo: 'Profile photo' };

export const designationOf = (f) => (f?.designation === 'Other' ? f.custom_designation : f?.designation) || '—';
export const boardOf = (f) => (f?.board_affiliation === 'Other' ? f.custom_board_affiliation : f?.board_affiliation) || '—';
export const placeOf = (f) => [f?.district, f?.state].filter(Boolean).join(', ') || '—';

/** Private documents need the sign-in token, so they are fetched and opened as a blob
 *  (an <img src> or link could not send it). `path` is relative to the API base. */
export async function openPrivateFile(path) {
  const { data } = await api.get(path, { responseType: 'blob' });
  const url = URL.createObjectURL(data);
  const w = window.open(url, '_blank', 'noopener');
  if (!w) { // pop-up blocked: download instead
    const a = document.createElement('a'); a.href = url; a.download = 'faira-document'; a.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
