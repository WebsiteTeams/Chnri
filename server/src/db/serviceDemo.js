// Demo content for the sample service listings, so their microsites have
// something to show in development. Sample data only: no ratings, reviews,
// customer names, websites or verification claims.
const IMG = (id) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=1200&q=80`;
const points = (list) => list.map(([title, text]) => ({ title, text }));
const questions = (list) => list.map(([question, answer]) => ({ question, answer }));
const plans = (list) => list.map(([name, price, unit, ...items]) => ({ name, ...(price === null ? {} : { price }), unit, text: items.join('\n') }));

const HOURS = 'Monday to Saturday, 9.30 am to 6.30 pm';
const SOUTH = ['Adyar', 'Velachery', 'OMR', 'Thiruvanmiyur', 'Pallikaranai', 'Tambaram'];
const CENTRAL = ['T. Nagar', 'Anna Nagar', 'Mylapore', 'Nungambakkam', 'Guindy', 'Porur'];

const NIRMAL = { providerName: 'Nirmal Interiors & Modular', experienceYears: 8, brandColor: '#8a4b2a', workingHours: HOURS };
const SUNDAR = { providerName: 'Sundar Legal Associates', experienceYears: 15, brandColor: '#1f3a5f', workingHours: HOURS };

const CONTENT = {
  'Turnkey Home Interiors — 2/3 BHK Packages': {
    ...NIRMAL,
    tagline: 'One team from the first measurement to the day you move in',
    gallery: ['1600607687939-ce8a6c25118c', '1522708323590-d24dbb6b0267', '1493809842364-78817add7ffb', '1600566753190-17f0baa2a6c3', '1600047509807-ba8f99d2cdde'].map(IMG),
    inclusions: ['Site measurement', '3D design of every room', 'Modular kitchen', 'Wardrobes', 'False ceiling and lighting', 'Painting', 'Installation and cleaning', 'Written warranty'],
    features: points([['One point of contact', 'A project lead stays with your home from design to handover.'], ['Design before you pay for work', 'You approve 3D views and a material list first.'], ['Written quotation', 'Items, materials and finishes are listed, so changes are easy to price.']]),
    processSteps: points([['Visit and brief', 'We measure the home and note how you live in it.'], ['Design and quote', '3D views, materials and an itemised price.'], ['Production', 'Modular units are made in the workshop.'], ['Installation', 'Fitting, finishing and a joint snag check.']]),
    packages: plans([['Essential', 450000, 'per home', 'Modular kitchen', 'Two wardrobes', 'Basic painting'], ['Comfort', 650000, 'per home', 'Everything in Essential', 'False ceiling and lighting', 'TV and storage units'], ['Complete', 900000, 'per home', 'Everything in Comfort', 'Premium finishes', 'Loose furniture planning']]),
    pricingNote: 'Package prices are starting figures for a typical flat. The final price depends on the measured area, materials and finishes.',
    serviceAreas: SOUTH,
    faqs: questions([['How long does a full home take?', 'It depends on the scope and the site being ready. A dated schedule is given with the quotation.'], ['Can I choose my own materials?', 'Yes. The quotation is revised to match what you pick.'], ['Is the site visit chargeable?', 'Ask when you enquire; the answer depends on the location.']]),
  },
  'Modular Kitchen Design & Installation': {
    ...NIRMAL,
    tagline: 'A kitchen planned around the way you cook',
    gallery: ['1484154218962-a197022b5858', '1600566753190-17f0baa2a6c3', '1502672260266-1c1ef2d93688'].map(IMG),
    inclusions: ['Layout planning', '3D preview', 'Cabinets and shutters', 'Soft-close hardware', 'Countertop coordination', 'Installation'],
    features: points([['3D preview first', 'See the layout and finishes before production.'], ['Hardware you can inspect', 'Hinges and channels are named in the quotation.'], ['Clean installation', 'Units arrive ready to fit, which shortens work at home.']]),
    processSteps: points([['Measure', 'Walls, plumbing and electrical points.'], ['Design', 'Layout, finish and hardware choices.'], ['Make', 'Cabinets are produced to size.'], ['Fit', 'Installation and alignment.']]),
    packages: plans([['Straight', 185000, 'starting', 'Single wall layout', 'Laminate finish'], ['L-shaped', 260000, 'starting', 'Two wall layout', 'Tall unit', 'Choice of finish'], ['U-shaped or island', null, 'on measurement', 'Three walls or island', 'Priced after the site visit']]),
    pricingNote: 'Appliances, civil work and stone are quoted separately.',
    serviceAreas: SOUTH,
    faqs: questions([['Which finish lasts best?', 'That depends on use and budget. Laminate and acrylic samples are shown during design.'], ['Can you reuse my appliances?', 'Yes, if their sizes are shared before the design is fixed.']]),
  },
  'Home Painting & Waterproofing': {
    ...NIRMAL,
    tagline: 'Surface preparation first, then paint',
    gallery: ['1493809842364-78817add7ffb', '1522708323590-d24dbb6b0267', '1600047509807-ba8f99d2cdde'].map(IMG),
    inclusions: ['Moisture and crack check', 'Surface preparation', 'Primer and putty', 'Two finish coats', 'Furniture covering', 'Clean up'],
    features: points([['Problem checked before painting', 'Damp patches are traced so the new coat is not wasted.'], ['Furniture protected', 'Rooms are covered and cleaned after work.']]),
    processSteps: points([['Inspect', 'Walls, ceiling and terrace.'], ['Quote', 'Area, system and number of coats.'], ['Prepare', 'Repairs, putty and primer.'], ['Finish', 'Coats, check and clean up.']]),
    packages: plans([['Repaint', 28000, 'starting', 'Interior walls', 'Light preparation'], ['Terrace waterproofing', null, 'per sq.ft', 'Crack treatment', 'Membrane coating']]),
    pricingNote: 'Priced on the measured area and the condition of the surface.',
    serviceAreas: CENTRAL,
    faqs: questions([['Can we stay at home during painting?', 'Usually yes, working room by room.'], ['Do you work during rain?', 'Exterior and terrace work waits for dry weather.']]),
  },
  'Packers & Movers — Local and Intercity': {
    ...NIRMAL,
    tagline: 'Packed, moved and unpacked with a supervisor on site',
    gallery: ['1600518464441-9154a4dea21b', '1502672260266-1c1ef2d93688'].map(IMG),
    inclusions: ['Pre-move survey', 'Packing material', 'Loading and unloading', 'Transport', 'Unpacking of large items', 'Item list'],
    features: points([['Item list before loading', 'You and the supervisor check the same list at both ends.'], ['Fragile items packed separately', 'Glass and electronics are wrapped and marked.']]),
    processSteps: points([['Survey', 'Volume, floors and access.'], ['Pack', 'Room by room with labels.'], ['Move', 'Loading and transport.'], ['Settle', 'Unloading and checking the list.']]),
    packages: plans([['Local move', 9500, 'starting', 'Within the city', 'Packing and transport'], ['Intercity move', null, 'on survey', 'Priced by distance and volume']]),
    pricingNote: 'Insurance terms and charges are confirmed in the quotation.',
    serviceAreas: [...SOUTH, ...CENTRAL],
    faqs: questions([['How early should I book?', 'A week or more is helpful, especially at month end.'], ['Do you move vehicles?', 'Mention it when you enquire so it can be quoted.']]),
  },
  'Property Title Verification & EC Check': {
    ...SUNDAR,
    tagline: 'Know what the records show before you pay an advance',
    gallery: ['1450101499163-c8848c66ca85', '1589829545856-d10d557cf95f', '1486406146926-c627a92ad1ab'].map(IMG),
    inclusions: ['Document checklist', 'Title chain review', 'Encumbrance certificate review', 'Patta and tax record check', 'Written legal opinion'],
    features: points([['Written opinion', 'Findings and open points are set out in a letter.'], ['Plain explanation', 'We go through what each finding means for your purchase.'], ['Limits stated', 'The opinion says what was checked and what was not available.']]),
    processSteps: points([['Share documents', 'Copies of the deeds and certificates you have.'], ['Search and review', 'Records are traced and compared.'], ['Queries', 'Missing links are listed for the seller.'], ['Opinion', 'You receive the written opinion.']]),
    packages: plans([['Records check', 12000, 'per property', 'Encumbrance certificate review', 'Summary of entries'], ['Full opinion', null, 'on documents', '30 year title trace', 'Legal opinion letter']]),
    pricingNote: 'Government fees for certificates and searches are extra.',
    serviceAreas: ['Chennai', 'Chengalpattu', 'Kanchipuram', 'Tiruvallur'],
    faqs: questions([['Is a verification a guarantee of title?', 'No. It is a professional opinion on the documents and records examined.'], ['What do you need to start?', 'The sale deed, parent documents, encumbrance certificate and patta if you have them.']]),
  },
  'Sale Deed Drafting + Registration Assistance': {
    ...SUNDAR,
    tagline: 'A clear deed and a prepared registration day',
    gallery: ['1589829545856-d10d557cf95f', '1450101499163-c8848c66ca85'].map(IMG),
    inclusions: ['Deed drafting', 'Two rounds of changes', 'Stamp duty computation', 'Appointment booking', 'Support at the sub-registrar office'],
    features: points([['Read through together', 'Both sides see the draft before registration.'], ['Checklist for the day', 'Identity proofs, witnesses and payments are listed in advance.']]),
    processSteps: points([['Details', 'Parties, property schedule and payment terms.'], ['Draft', 'Shared for your review.'], ['Prepare', 'Duty, appointment and documents.'], ['Register', 'Assistance at the office.']]),
    packages: plans([['Drafting', 18000, 'per deed', 'Deed draft', 'Duty computation'], ['Drafting and registration', null, 'on request', 'Everything in Drafting', 'Registration day assistance']]),
    pricingNote: 'Stamp duty, registration charges and government fees are payable separately.',
    serviceAreas: ['Chennai', 'Chengalpattu', 'Kanchipuram', 'Tiruvallur'],
    faqs: questions([['How many witnesses are needed?', 'Two, each with identity proof.'], ['Can an NRI register through a representative?', 'Usually through a properly executed power of attorney. Ask us about your case.']]),
  },
  'Home Loan Advisory — Best Rate Match': {
    ...SUNDAR,
    tagline: 'Compare lenders before you apply',
    gallery: ['1450101499163-c8848c66ca85', '1497366754035-f200968a6e72'].map(IMG),
    inclusions: ['Eligibility estimate', 'Comparison of lenders', 'Document checklist', 'Application follow up'],
    features: points([['Side by side comparison', 'Rate, fees and conditions are shown together.'], ['Documents organised once', 'A single checklist for the lender you choose.']]),
    processSteps: points([['Profile', 'Income, existing loans and property.'], ['Compare', 'Options that match.'], ['Apply', 'Documents and submission.'], ['Follow up', 'Until the lender decides.']]),
    pricingNote: 'The consultation is free. Lenders charge their own processing fees, and approval and rates are their decision.',
    serviceAreas: CENTRAL,
    faqs: questions([['Can you guarantee approval?', 'No. The lender decides after its own checks.'], ['Do you help NRI applicants?', 'Yes. Mention the country you live in when you enquire.']]),
  },
  'Vaastu Consultation for Home & Plot': {
    ...SUNDAR,
    tagline: 'Practical suggestions without pulling walls down',
    gallery: ['1600585154526-990dced4db0d', '1600585154340-be6161a56a0c', '1580587771525-78b9dba3b914'].map(IMG),
    inclusions: ['Site or plan review', 'Direction check', 'Room by room notes', 'Non-demolition suggestions', 'Written report'],
    features: points([['Written report', 'Observations and suggestions you can keep.'], ['Works with your plan', 'Suggestions start from what you already have.']]),
    processSteps: points([['Share the plan', 'Floor plan or site details.'], ['Visit', 'On-site observation.'], ['Report', 'Notes and suggestions.']]),
    packages: plans([['Plan review', null, 'on request', 'Review of drawings', 'Short notes'], ['Site visit', 7500, 'per visit', 'On-site review', 'Written report']]),
    pricingNote: 'Travel outside the city is quoted separately.',
    serviceAreas: [...CENTRAL, 'ECR'],
    faqs: questions([['Will I have to demolish anything?', 'The aim is to suggest changes that need no demolition.'], ['Can you review before I buy?', 'Yes, share the plan and address.']]),
  },
};

/** The extra microsite fields for a demo listing, or nothing for any other. */
const demoSite = (title) => CONTENT[title] || {};

module.exports = { demoSite, DEMO_TITLES: Object.keys(CONTENT), DEMO_EMAILS: ['service@demo.com', 'legal@demo.com'] };
