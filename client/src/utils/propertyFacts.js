// The [label, value] rows of a public listing. A detail the listing does not
// state is left out, never shown as a dash or guessed.
import { area, rupees, titleCase, TYPE_LABEL } from './format.js';

const given = (v) => v !== undefined && v !== null && v !== '';
const yesNo = (v) => (v === true ? 'Yes' : v === false ? 'No' : undefined);
const clean = (rows) => rows.filter(([, v]) => given(v));

export function propertyFacts(p) {
  const s = p.specs || {};
  const r = p.residential || {};
  const l = p.land || {};
  const c = p.commercial || {};
  const w = p.warehouse || {};
  const g = p.pg || {};
  const size = (v) => (v ? area(v, p.area_unit) : undefined);
  const feet = (v) => (given(v) ? `${v} ft` : undefined);
  const word = (v) => (v ? titleCase(v) : undefined);
  return clean([
    ['Property type', TYPE_LABEL[p.property_type] || word(p.property_type)],
    ['Configuration', p.bhk ? `${p.bhk} BHK` : undefined],
    ['Bathrooms', p.bathrooms], ['Balconies', p.balconies],
    ['Total area', size(s.total_area)], ['Plot area', size(s.plot_area)],
    ['Built-up area', size(p.built_up_area)], ['Carpet area', size(p.carpet_area)],
    ['Furnishing', word(p.furnishing)], ['Facing', p.facing],
    ['Floor', given(p.floor_no) ? `${p.floor_no}${p.total_floors ? ` of ${p.total_floors}` : ''}` : undefined],
    ['Age of property', given(p.age_years) ? `${p.age_years} years` : undefined],
    ['Condition', word(p.condition)], ['Possession', word(p.possession)],
    ['Available from', p.availability_date ? new Date(p.availability_date).toLocaleDateString('en-IN') : undefined],
    ['Road width', feet(s.road_width)], ['Covered parking', s.covered_parking], ['Open parking', s.open_parking],
    ['Water', s.water], ['Electricity', s.electricity],
    ['Building', r.building_name], ['Lift', yesNo(r.lift)], ['Floors', r.floors], ['Garden', yesNo(r.garden)], ['Water source', r.water_source],
    ['Length', feet(l.length)], ['Width', feet(l.width)], ['Corner plot', yesNo(l.corner_plot)], ['Land classification', l.classification], ['Layout approval', word(l.layout_approval)],
    ['Commercial type', c.subtype], ['Power capacity', c.power_capacity], ['Washroom', yesNo(c.washroom)], ['Road access', c.road_access],
    ['Ceiling height', feet(w.ceiling_height)], ['Loading access', w.loading_access], ['Truck access', yesNo(w.truck_access)], ['Office space', yesNo(w.office_space)], ['Storage', w.storage],
    ['Sharing', word(g.sharing_type)], ['Total rooms', g.total_rooms], ['Available beds', g.available_beds], ['Food', word(g.food)], ['For', word(g.gender_preference)],
    ['RERA number', p.rera_number], ['Pincode', p.pincode],
  ]);
}

export function pricingRows(p) {
  const q = p.pricing || {};
  const money = (v) => (given(v) ? rupees(v) : undefined);
  return clean([
    [p.purpose === 'sale' ? 'Selling price' : 'Monthly rent', money(p.price)],
    ['Price per unit area', q.rate_per_unit ? `${rupees(q.rate_per_unit)} / ${p.area_unit} (${q.area_basis} area)` : undefined],
    ['Maintenance', p.maintenance ? `${rupees(p.maintenance)} / month` : undefined],
    ['Advance', money(q.advance)], ['Security deposit', money(q.security_deposit)],
    ['Brokerage', q.brokerage], ['Payment terms', q.payment_terms],
    ['Negotiable', p.price_negotiable ? 'Yes' : undefined],
  ]);
}
