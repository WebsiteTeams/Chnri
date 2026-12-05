// Enquiries, tenants, bookings and stays: labels and shared client rules.
export const LEAD_STAGES = [
  ['new', 'New enquiry'], ['contacted', 'Contacted'], ['interested', 'Interested'], ['visit_scheduled', 'Visit scheduled'],
  ['visit_completed', 'Visit completed'], ['token_paid', 'Token received'], ['booked', 'Booked'], ['lost', 'Lost'],
];
export const LEAD_SOURCES = [['phone', 'Phone'], ['walk_in', 'Walk-in'], ['whatsapp', 'WhatsApp'], ['website', 'Website'], ['listing', 'Listing'], ['referral', 'Referral'], ['other', 'Other']];
export const VISIT_STATUS = { scheduled: ['Scheduled', 'badge-blue'], completed: ['Completed', 'badge-green'], cancelled: ['Cancelled', 'badge-outline'], no_show: ['Did not come', 'badge-amber'] };
export const TENANT_STATUS = { prospective: ['Prospective', 'badge-outline'], booked: ['Booked', 'badge-blue'], active: ['Living here', 'badge-green'], moved_out: ['Moved out', 'badge-amber'] };
export const KYC_STATUS = { pending: ['Not checked', 'badge-outline'], submitted: ['Awaiting check', 'badge-amber'], verified: ['Identity checked', 'badge-green'], rejected: ['Rejected', 'badge-red'] };
export const BOOKING_STATUS = { confirmed: ['Confirmed', 'badge-blue'], checked_in: ['Moved in', 'badge-green'], cancelled: ['Cancelled', 'badge-outline'] };
export const DOCUMENT_TYPES = [['id_proof', 'Identity proof'], ['address_proof', 'Address proof'], ['photo', 'Photo'], ['joining_form', 'Signed joining form'], ['agreement', 'Rental agreement'], ['police_verification', 'Police verification'], ['other', 'Other']];

export const labelOf = (list, key) => list.find(([k]) => k === key)?.[1] || key;

/** The stages staff may set by hand; a booking alone marks an enquiry booked. */
export const manualStages = LEAD_STAGES.filter(([k]) => k !== 'booked');

/** Today in India as YYYY-MM-DD, matching how the server reads dates. */
export const todayText = (now = Date.now()) => new Date(now + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

export const dayText = (ymd) => (ymd ? new Date(`${ymd.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const timeText = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

/** A wa.me link; a ten-digit number is taken to be Indian. */
export function whatsappLink(phone) {
  const digits = String(phone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length < 7) return null;
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
}

/** An ISO moment → the value a datetime-local input expects, in local time. */
export function localInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export const fromLocalInput = (value) => (value ? new Date(value).toISOString() : '');

/** Follow-ups and visits as one list grouped by day, overdue first. */
export function agendaDays(followUps, visits, now = new Date()) {
  const key = (iso) => localInput(iso).slice(0, 10);
  const today = key(now.toISOString());
  const items = [
    ...followUps.map((l) => ({ id: `f${l.id}`, kind: 'Follow up', at: l.follow_up_at, name: l.name, where: l.property_name, lead: l.id })),
    ...visits.map((v) => ({ id: `v${v.id}`, kind: 'Visit', at: v.scheduled_at, name: v.lead_name, where: v.property_name, lead: v.lead_id })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));
  const groups = new Map();
  for (const item of items) {
    const day = new Date(item.at) < now && key(item.at) < today ? 'overdue' : key(item.at);
    groups.set(day, [...(groups.get(day) || []), item]);
  }
  return [...groups].map(([day, list]) => ({ day, title: day === 'overdue' ? 'Overdue' : day === today ? 'Today' : dayText(day), items: list }));
}
