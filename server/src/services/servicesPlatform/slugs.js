const slugify = require('slugify');

/** A readable address that no other record of `Model` has. */
async function uniqueSlug(Model, name, fallback = 'item') {
  const base = slugify(String(name || fallback), { lower: true, strict: true }).slice(0, 120) || fallback;
  let slug = base;
  for (let n = 2; await Model.exists({ slug }); n += 1) slug = `${base}-${n}`;
  return slug;
}

module.exports = { uniqueSlug };
