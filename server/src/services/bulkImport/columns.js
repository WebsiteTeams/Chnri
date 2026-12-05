// The import contract: every column of every sheet, and where it is stored.
// The downloadable template, the parser and the mapping document all come from
// this one list.
const DOC_TYPES = {
  'Sale Deed': 'sale_deed',
  'Parent Document': 'parent_document',
  Patta: 'patta',
  'Encumbrance Certificate': 'encumbrance_certificate',
  'FMB Sketch': 'fmb_sketch',
  'Approved Layout': 'approved_layout',
  'Building Approval': 'building_approval',
  'Authorization Letter': 'authorisation_letter',
};

const PROPERTY_TYPE = {
  Apartment: 'apartment', Villa: 'villa', 'Independent House': 'independent-house', 'Plot / Land': 'plot',
  'Office Space': 'office', 'Shop / Showroom': 'shop', Warehouse: 'warehouse', 'Farm House': 'farmhouse',
};
const PURPOSE = { Sale: 'sale', Rent: 'rent', PG: 'pg', Lease: 'lease' };
const AREA_UNIT = { 'sq.ft': 'sqft', 'sq.yd': 'sqyd', cent: 'cent', acre: 'acre', 'sq.m': 'sqm' };
const AREA_UNIT_ALIASES = {
  sqft: 'sqft', 'sq ft': 'sqft', 'square feet': 'sqft', sqyd: 'sqyd', 'sq yd': 'sqyd', 'square yards': 'sqyd',
  cents: 'cent', acres: 'acre', sqm: 'sqm', 'sq m': 'sqm', 'square metres': 'sqm',
};
const AVAILABILITY = { Available: 'available', 'Under Construction': 'under-construction' };
const UNIT_AVAILABILITY = { Available: 'available', Reserved: 'reserved', Booked: 'booked', Sold: 'sold', Unavailable: 'unavailable' };
const FURNISHING = { Unfurnished: 'unfurnished', 'Semi-furnished': 'semi-furnished', 'Fully furnished': 'fully-furnished' };
const OWNERSHIP = { Single: 'single', Joint: 'joint' };
const YES_NO = { Yes: true, No: false };

const MEDIA_TYPES = {
  'Parent Image': { kind: 'image', category: 'exterior', cover: true },
  'Gallery Image': { kind: 'image', category: 'gallery' },
  'Interior Image': { kind: 'image', category: 'interior' },
  'Exterior Image': { kind: 'image', category: 'exterior' },
  'Floor Plan': { kind: 'image', category: 'floor-plan' },
  'Layout Plan': { kind: 'image', category: 'layout-plan' },
  'Unit Image': { kind: 'image', category: 'gallery', unitOnly: true },
  Video: { kind: 'video' },
  '360 View': { kind: 'tour' },
};

// c(header, key, extra): `to` says where the value is kept.
const c = (header, key, extra = {}) => ({ header, key, ...extra });

const PROPERTY_COLUMNS = [
  c('Import Property Key', 'key', { required: true, to: 'importSource.key', help: 'Your own reference, unique in the file, e.g. SKY-01', width: 20 }),
  c('Property Title', 'title', { required: true, to: 'title', help: 'At least 8 characters', width: 32 }),
  c('Property Type', 'property_type', { required: true, choices: PROPERTY_TYPE, to: 'propertyType' }),
  c('Listing Type', 'purpose', { required: true, choices: PURPOSE, to: 'purpose' }),
  c('Description', 'description', { to: 'description', width: 40 }),
  c('Availability Date', 'availability_date', { type: 'date', to: 'availabilityDate', help: 'YYYY-MM-DD' }),
  c('Country', 'country', { to: 'location.country' }),
  c('State', 'state', { to: 'state' }),
  c('District', 'district', { to: 'location.district' }),
  c('City', 'city', { required: true, to: 'city' }),
  c('Locality/Area', 'locality', { required: true, to: 'locality' }),
  c('Street Name', 'street', { to: 'location.street', help: 'Kept private' }),
  c('Door Number', 'door_number', { to: 'location.doorNumber', help: 'Private' }),
  c('Survey Number', 'survey_number', { to: 'location.surveyNumber', help: 'Private' }),
  c('Pincode', 'pincode', { to: 'pincode' }),
  c('Google Maps URL/Coordinates', 'map', { to: 'latitude + longitude, or location.mapUrl', help: 'Private. "13.0067, 80.2573" or a Google Maps link. Coordinates are never guessed from a link', width: 34 }),
  c('Nearby Landmarks', 'landmark', { to: 'location.landmark' }),
  c('Total Area', 'total_area', { type: 'number', to: 'specs.totalArea' }),
  c('Area Unit', 'area_unit', { required: true, choices: AREA_UNIT, aliases: AREA_UNIT_ALIASES, to: 'areaUnit' }),
  c('Plot Area', 'plot_area', { type: 'number', to: 'specs.plotArea' }),
  c('Built-up Area', 'built_up_area', { type: 'number', to: 'builtUpArea', help: 'Give at least one of Built-up, Total or Plot Area' }),
  c('BHK', 'bhk', { type: 'bhk', to: 'bhk', help: 'For a single home. Leave empty for a building with units' }),
  c('Bathrooms', 'bathrooms', { type: 'number', to: 'bathrooms' }),
  c('Balcony', 'balconies', { type: 'number', to: 'balconies' }),
  c('Floor Number', 'floor_no', { type: 'number', to: 'floorNo' }),
  c('Total Floors', 'total_floors', { type: 'number', to: 'totalFloors' }),
  c('Furnishing', 'furnishing', { choices: FURNISHING, to: 'furnishing' }),
  c('Carpet Area', 'carpet_area', { type: 'number', to: 'carpetArea' }),
  c('Facing', 'facing', { to: 'facing' }),
  c('Road Width', 'road_width', { type: 'number', to: 'specs.roadWidth', help: 'Feet' }),
  c('Parking', 'parking', { type: 'parking', to: 'specs.coveredParking / openParking', help: 'e.g. "2 Covered" or "1 Covered, 1 Open"' }),
  c('Property Age', 'age_years', { type: 'number', to: 'ageYears', help: 'Years' }),
  c('Water Facility', 'water', { to: 'specs.water' }),
  c('Electricity', 'electricity', { to: 'specs.electricity' }),
  c('Amenities', 'amenities', { type: 'list', to: 'amenities', help: 'Separate with commas', width: 34 }),
  c('Availability Status', 'availability', { choices: AVAILABILITY, to: 'availability' }),
  c('Expected Price', 'price', { type: 'number', to: 'price', help: 'Selling price in rupees, digits only' }),
  c('Price per Sq.ft', 'rate', { type: 'number', to: '(calculated, not stored)', help: 'Optional cross-check: the portal calculates this itself' }),
  c('Negotiable', 'negotiable', { choices: YES_NO, to: 'priceNegotiable' }),
  c('Advance Amount', 'advance', { type: 'number', to: 'pricing.advance' }),
  c('Monthly Rent', 'rent', { type: 'number', to: 'price (rent, lease, PG)' }),
  c('Maintenance Charges', 'maintenance', { type: 'number', to: 'maintenance' }),
  c('Brokerage', 'brokerage', { to: 'pricing.brokerage' }),
  c('Owner Minimum Expected Price', 'owner_min_price', { type: 'number', to: 'pricing.ownerMinPrice', help: 'Private' }),
  c('Payment Terms', 'payment_terms', { to: 'pricing.paymentTerms' }),
  c('RERA Registration Number', 'rera_number', { to: 'reraNumber' }),
  c('Owner Information', 'owner_name', { to: 'ownerInfo.name', help: "Private. The owner's name only" }),
  c('Ownership Type', 'ownership_type', { choices: OWNERSHIP, to: 'ownerInfo.ownershipType' }),
  c('Joint Owner Details', 'joint_owners', { to: 'ownerInfo.jointOwnersEnc', help: 'Private, stored encrypted. No identity numbers' }),
  c('Authorization Letter Reference', 'authorization_ref', { to: 'Documents sheet reference', help: 'Must match a "Document Reference" on the Documents sheet' }),
];

const UNIT_COLUMNS = [
  c('Parent Property Key', 'parent', { required: true, help: 'The Import Property Key of the building', width: 20 }),
  c('Unit Number', 'unit_number', { required: true, to: 'unitNumber', help: 'Unique inside the building' }),
  c('Unit Type', 'unit_type', { to: 'unitType', help: 'e.g. Flat, Penthouse' }),
  c('BHK', 'bhk', { required: true, type: 'bhk', to: 'bhk' }),
  c('Bathrooms', 'bathrooms', { type: 'number', to: 'bathrooms' }),
  c('Balcony', 'balconies', { type: 'number', to: 'balconies' }),
  c('Floor Number', 'floor_no', { type: 'number', to: 'floorNo' }),
  c('Total Floors', 'total_floors', { type: 'number', to: 'totalFloors' }),
  c('Built-up Area', 'built_up_area', { required: true, type: 'number', to: 'builtUpArea' }),
  c('Area Unit', 'area_unit', { choices: AREA_UNIT, aliases: AREA_UNIT_ALIASES, to: 'areaUnit', help: "Defaults to the building's unit" }),
  c('Facing', 'facing', { to: 'facing' }),
  c('Expected Price', 'price', { type: 'number', to: 'price', help: 'Required for sale' }),
  c('Price per Sq.ft', 'rate', { type: 'number', to: '(calculated, not stored)' }),
  c('Monthly Rent', 'rent', { type: 'number', to: 'rent', help: 'Required for rent and lease' }),
  c('Advance Amount', 'advance', { type: 'number', to: 'advance' }),
  c('Maintenance Charges', 'maintenance', { type: 'number', to: 'maintenance' }),
  c('Availability Status', 'availability', { choices: UNIT_AVAILABILITY, to: 'availability' }),
  c('Unit Description', 'description', { to: 'description', width: 40 }),
  c('Unit-specific Amenities', 'amenities', { type: 'list', to: 'amenities', width: 30 }),
];

const MEDIA_COLUMNS = [
  c('Parent Property Key', 'parent', { required: true, width: 20 }),
  c('Unit Number', 'unit_number', { help: 'Only for a picture of one unit' }),
  c('Media Type', 'media_type', { required: true, choices: MEDIA_TYPES, width: 18 }),
  c('File Name', 'file_name', { help: 'Pictures: the file you will upload after the import, e.g. front.jpg', width: 28 }),
  c('URL', 'url', { help: 'Only for Video and 360 View (https). Picture links are not downloaded', width: 40 }),
  c('Caption', 'caption', { width: 30 }),
];

const DOCUMENT_COLUMNS = [
  c('Parent Property Key', 'parent', { required: true, width: 20 }),
  c('Document Type', 'document_type', { required: true, choices: DOC_TYPES, width: 24 }),
  c('Document Reference', 'reference', { required: true, help: 'Your own label for this document, e.g. DOC-SKY-01', width: 22 }),
  c('File Name', 'file_name', { required: true, help: 'The PDF or image you will upload securely after the import', width: 28 }),
];

const SHEETS = [
  { name: 'Properties', columns: PROPERTY_COLUMNS, maxRows: 200 },
  { name: 'Units', columns: UNIT_COLUMNS, maxRows: 1000 },
  { name: 'Media', columns: MEDIA_COLUMNS, maxRows: 1000 },
  { name: 'Documents', columns: DOCUMENT_COLUMNS, maxRows: 500 },
];

/** Columns no workbook may carry: these are decided by the portal. */
const FORBIDDEN = [
  'verification status', 'verified by', 'admin remarks', 'publishing status', 'publish status', 'status', 'verified',
  'is verified', 'approval status', 'owner id', 'user id', 'created by', 'featured', 'property id', 'review note',
];

/** "Locality / Area *" and "locality/area" are the same heading. */
const headingKey = (text) => String(text ?? '').toLowerCase().replace(/\*/g, '').replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ').trim();

module.exports = { SHEETS, FORBIDDEN, headingKey, DOC_TYPES, MEDIA_TYPES, PROPERTY_TYPE, PURPOSE, AREA_UNIT, UNIT_AVAILABILITY };
