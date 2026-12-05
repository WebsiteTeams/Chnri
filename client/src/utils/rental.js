// Rental management: labels and the small rules the screens share. The server
// enforces every permission; these only decide what is worth showing.
export const PROPERTY_TYPES = [['pg', 'PG'], ['hostel', 'Hostel'], ['apartment', 'Apartment'], ['flat', 'Flat'], ['coliving', 'Co-living']];
export const PROPERTY_STATUS = { active: ['Active', 'badge-green'], inactive: ['Inactive', 'badge-outline'], maintenance: ['Under maintenance', 'badge-amber'] };
export const SHARING = [['single', 'Single'], ['double', 'Double'], ['triple', 'Triple'], ['dormitory', 'Dormitory']];
export const BED_STATUS = {
  available: 'Available', occupied: 'Occupied', reserved: 'Reserved', blocked: 'Blocked', maintenance: 'Under maintenance',
};
export const ROLES = {
  owner: 'Owner', admin: 'RNI admin', manager: 'Property manager', warden: 'Warden', accountant: 'Accountant',
  receptionist: 'Receptionist', maintenance: 'Maintenance staff', security: 'Security staff',
};
export const ROLE_HELP = {
  manager: 'Everything for assigned properties: rooms, prices, enquiries, bookings, tenants and identity checks',
  warden: 'Registers tenants, moves them in and out, and changes bed status. No prices or documents',
  accountant: 'Views properties, prices, bookings, tenants and history',
  receptionist: 'Enquiries, visits, bookings, tenant registration and documents',
  maintenance: 'Moves beds in and out of maintenance',
  security: 'Views assigned properties',
};
export const AMENITIES = ['Wi-Fi', 'Power backup', 'Lift', 'Parking', 'CCTV', 'Security guard', 'Laundry', 'Housekeeping', 'RO water', 'Hot water', 'Common kitchen', 'Dining hall', 'Gym', 'Study room', 'TV lounge'];

export const SHARED_LIVING = ['pg', 'hostel', 'coliving'];
export const typeLabel = (type) => PROPERTY_TYPES.find(([k]) => k === type)?.[1] || type;
export const sharingLabel = (s) => SHARING.find(([k]) => k === s)?.[1] || s;

/** '' → null (clears the field); otherwise a number. */
export const toNumber = (v) => (v === '' || v === null || v === undefined ? null : Number(v));

/** Share of beds with a tenant, or null while there are no beds to measure. */
export const occupancy = (counts) => (counts?.beds ? Math.round((counts.occupied / counts.beds) * 100) : null);

/** Which statuses this person may give this bed by hand. */
export function bedChoices(bed, permissions) {
  if (bed.status === 'occupied' || bed.status === 'reserved') return [];
  if (permissions.includes('bed.status')) return ['available', 'blocked', 'maintenance'];
  if (permissions.includes('bed.maintenance') && ['available', 'maintenance'].includes(bed.status)) return ['available', 'maintenance'];
  return [];
}

export const NO_FILTER = { q: '', sharing: '', ac: '', status: '' };

/** Floors with only the rooms that match; a status filter keeps rooms that have
 *  such a bed. With no filter, empty floors stay visible. */
export function filterBoard(floors, f) {
  const active = Object.values(f).some(Boolean);
  if (!active) return floors;
  const q = f.q.trim().toLowerCase();
  return floors.map((floor) => ({
    ...floor,
    rooms: floor.rooms.filter((r) => (!q || r.number.toLowerCase().includes(q))
      && (!f.sharing || r.sharing === f.sharing)
      && (!f.ac || String(r.ac) === f.ac)
      && (!f.status || r.beds.some((b) => b.status === f.status))),
  })).filter((floor) => floor.rooms.length);
}
