// The home page lists an administrator curates. A record is shown only while it
// is both chosen and public, so a project that goes back for verification or a
// listing that is paused or sold drops off the page by itself.
const Project = require('../models/Project');
const Property = require('../models/Property');

const PROJECTS = { Model: Project, owner: 'builder', name: 'name', eligible: { verificationStatus: 'verified' }, notEligible: 'Verify this project first' };

const SECTIONS = {
  'featured-projects': { ...PROJECTS, flag: 'isFeatured', at: 'featuredAt', limit: 6 },
  'trending-projects': { ...PROJECTS, flag: 'isTrending', at: 'trendingAt', limit: 6 },
  'elite-properties': {
    Model: Property, owner: 'user', name: 'title', eligible: { status: 'active' }, notEligible: 'Only a live listing can be added',
    flag: 'isElite', at: 'eliteAt', limit: 8,
  },
};

const isEligible = (section, doc) => Object.entries(section.eligible).every(([k, v]) => doc[k] === v);

/** Most recently added first; records flagged before dates were kept follow. */
const orderOf = (section) => ({ [section.at]: -1, createdAt: -1, _id: 1 });

module.exports = { SECTIONS, isEligible, orderOf };
