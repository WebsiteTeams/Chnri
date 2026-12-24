// Default service categories, written once when the collection is empty.
const ServiceCategory = require('../../models/ServiceCategory');
const { RULES } = require('../../config/serviceCategoryRules');

const HOME = [
  ['plumbing', 'Plumbing'], ['electrical', 'Electrical'], ['ac_services', 'AC Installation & Repair'], ['painting', 'Painting'],
  ['carpentry', 'Carpentry'], ['cleaning', 'Cleaning'], ['pest_control', 'Pest Control'], ['appliance_repair', 'Appliance Repair'],
  ['home_renovation', 'Home Renovation'],
];

const defaults = () => [
  ...Object.entries(RULES).filter(([key]) => key !== 'other').map(([key, r]) => ({ division: 'professional', key, label: r.label })),
  { division: 'professional', key: 'real_estate_consultant', label: 'Real Estate Consultant' },
  ...HOME.map(([key, label]) => ({ division: 'home', key, label })),
].map((c, i) => ({ ...c, order: (i + 1) * 10 }));

let seeded = null;
/** Safe to call on every request: one count, then nothing. */
function ensureDefaults() {
  if (!seeded) {
    seeded = (async () => {
      if (await ServiceCategory.estimatedDocumentCount()) return;
      await ServiceCategory.bulkWrite(defaults().map((c) => ({ updateOne: { filter: { division: c.division, key: c.key }, update: { $setOnInsert: c }, upsert: true } })));
    })().catch((e) => { seeded = null; throw e; });
  }
  return seeded;
}
/** For tests that reset the database. */
const resetSeedFlag = () => { seeded = null; };

module.exports = { ensureDefaults, resetSeedFlag, defaults };
