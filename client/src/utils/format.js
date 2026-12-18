import { apiBase } from '../api/client.js';

/** ₹ formatting the way Indian property portals do it: Cr / Lac / K. */
export function money(value) {
  const n = Number(value || 0);
  if (n >= 10000000) return `₹${trim(n / 10000000)} Cr`;
  if (n >= 100000) return `₹${trim(n / 100000)} Lac`;
  if (n >= 1000) return `₹${trim(n / 1000)} K`;
  return `₹${n}`;
}

const trim = (n) => {
  const s = n.toFixed(2);
  return s.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
};

/** Full rupee figure with Indian digit grouping. */
export const rupees = (value) =>
  `₹${Number(value || 0).toLocaleString('en-IN')}`;

/** "₹32,000 / month" for rentals, plain amount for sale. */
export function priceLabel(purpose, price) {
  if (purpose === 'rent' || purpose === 'pg' || purpose === 'lease') {
    return { main: rupees(price), suffix: purpose === 'pg' ? '/ month' : '/ month' };
  }
  return { main: money(price), suffix: '' };
}

export const area = (v, unit = 'sqft') =>
  v ? `${Number(v).toLocaleString('en-IN')} ${unit}` : '—';

/** Bot-aware share link — WhatsApp/Facebook/etc. get a rich preview card
 *  (real photo, price, title); real visitors are bounced straight to the
 *  normal interactive property page (see server property.routes.js /share). */
export const shareUrl = (property) => `${apiBase}/properties/share/${property.slug || property.id}`;

export function timeAgo(dateStr) {
  if (!dateStr) return '';
  const then = new Date(String(dateStr).replace(' ', 'T'));
  const secs = Math.floor((Date.now() - then.getTime()) / 1000);
  if (secs < 60) return 'just now';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days} day${days > 1 ? 's' : ''} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months > 1 ? 's' : ''} ago`;
  return `${Math.floor(months / 12)} year${months >= 24 ? 's' : ''} ago`;
}

export const shortDate = (d) =>
  d ? new Date(String(d).replace(' ', 'T')).toLocaleDateString('en-IN',
    { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const initials = (name = '') =>
  name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'U';

export const titleCase = (s = '') =>
  s.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export const PURPOSE_LABEL = { sale: 'For Sale', rent: 'For Rent', pg: 'PG / Co-living', lease: 'For Lease' };

export const TYPE_LABEL = {
  apartment: 'Apartment', villa: 'Villa', 'independent-house': 'Independent House',
  plot: 'Plot / Land', office: 'Office Space', shop: 'Shop / Showroom',
  warehouse: 'Warehouse', farmhouse: 'Farm House',
};

export const ROLE_LABEL = {
  owner: 'Owner', buyer: 'User', agent: 'Agent', builder: 'Builder', service: 'Service Partner',
  admin: 'Admin', employee: 'Employee', telecaller: 'Telecaller',
};

export const EMPLOYMENT_STATUS = {
  invited: { label: 'Invited', cls: 'badge-blue' },
  active: { label: 'Active', cls: 'badge-green' },
  inactive: { label: 'Inactive', cls: 'badge-navy' },
  suspended: { label: 'Suspended', cls: 'badge-amber' },
  terminated: { label: 'Terminated', cls: 'badge-red' },
};

export const TELECALLING_STATUS = {
  new: { label: 'New', cls: 'badge-blue' },
  assigned: { label: 'Assigned', cls: 'badge-navy' },
  contacted: { label: 'Contacted', cls: 'badge-amber' },
  interested: { label: 'Interested', cls: 'badge-gold' },
  'not-interested': { label: 'Not interested', cls: 'badge-red' },
  'follow-up': { label: 'Follow-up', cls: 'badge-amber' },
  'site-visit-requested': { label: 'Visit requested', cls: 'badge-gold' },
  'site-visit-scheduled': { label: 'Visit scheduled', cls: 'badge-gold' },
  converted: { label: 'Converted', cls: 'badge-green' },
  lost: { label: 'Lost', cls: 'badge-red' },
  'ready-for-reassignment': { label: 'Ready for reassignment', cls: 'badge-brand' },
  reassigned: { label: 'Reassigned', cls: 'badge-green' },
};

// a lead taken up for verification is described in those terms
const VERIFYING_LABEL = {
  assigned: 'Verification pending', contacted: 'In progress', 'follow-up': 'Follow-up scheduled', interested: 'Customer interested',
};
export const telecallingLabel = (status, trigger) => (trigger && VERIFYING_LABEL[status]) || TELECALLING_STATUS[status].label;

export const TRIGGER_LABEL = { STALE_NO_FOLLOWUP: 'No follow-up', USER_REJECTED: 'Rejected by user' };

export const ENQUIRY_TYPE = { property: 'Property', project: 'Project', service: 'Service', 'bank-auction': 'Bank auction', contact: 'General' };

export const DISPOSITION_LABEL = {
  answered: 'Answered', 'no-answer': 'No answer', busy: 'Busy', 'switched-off': 'Switched off',
  'wrong-number': 'Wrong number', 'callback-requested': 'Asked to be called back',
  'not-interested': 'Not interested', interested: 'Interested',
};

export const CHANNEL_LABEL = { website: 'Website', microsite: 'Microsite', chatbot: 'Chatbot', admin: 'Added by admin' };

export const ACTIVITY_STATUS = {
  available: 'Available', 'on-call': 'On call', busy: 'Busy', 'on-break': 'On break', offline: 'Offline',
};

export const PORTAL_LABEL = { owner: 'Owner', buyer: 'User', agent: 'Agent', builder: 'Builder', service: 'Service' };

/** What an employee is called by the user types they are in charge of. */
export const ADMIN_TYPE = { owner: 'Owner Admin', agent: 'Agent Admin', builder: 'Builder Admin', service: 'Service Admin' };
export const adminTitle = (portals = []) => (portals.length === 1 ? ADMIN_TYPE[portals[0]] : 'Admin');
/** "Agents" for an agent admin; "Users" when the employee has several types. */
export const portalNoun = (portals = []) => (portals.length === 1 ? { owner: 'Owners', agent: 'Agents', builder: 'Builders', service: 'Service Providers' }[portals[0]] : 'Users');

export const LEAD_STATUS = {
  new: { label: 'New', cls: 'badge-blue' },
  contacted: { label: 'Contacted', cls: 'badge-amber' },
  'visit-scheduled': { label: 'Visit Scheduled', cls: 'badge-gold' },
  nurturing: { label: 'Nurturing', cls: 'badge-navy' },
  negotiation: { label: 'Negotiation', cls: 'badge-brand' },
  booked: { label: 'Booked', cls: 'badge-green' },
  closed: { label: 'Closed', cls: 'badge-green' }, // legacy alias of 'booked'
  lost: { label: 'Lost', cls: 'badge-red' },
};

export const LEAD_BOARD_COLUMNS = ['new', 'contacted', 'visit-scheduled', 'nurturing', 'negotiation', 'booked'];
/** Pre-pipeline leads were marked 'closed' as their terminal "won" state —
 *  group those into the Booked column alongside new 'booked' leads rather
 *  than giving legacy data its own dead-end column. */
export const normalizeLeadStatus = (s) => (s === 'closed' ? 'booked' : s);

export const AMENITY_LIST = [
  'Lift', 'Power Backup', 'Covered Parking', 'Security', 'CCTV', 'Gym',
  'Swimming Pool', "Children's Play Area", 'Clubhouse', 'Park', 'Gas Pipeline',
  'Rain Water Harvesting', 'Intercom', 'Fire Safety', 'Visitor Parking',
  'Water Purifier', 'Servant Room', 'Wi-Fi', 'Jogging Track', 'Indoor Games',
];

export const CITIES = ['Chennai', 'Bengaluru', 'Coimbatore', 'Hyderabad', 'Madurai', 'Trichy', 'Salem'];
