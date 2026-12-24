const User = require('../models/User');
const { HttpError } = require('../utils/helpers');

/**
 * Feature walk-throughs. Each is shown the first time an eligible person reaches the feature and is
 * remembered on their account (User.onboarding.<feature>), so it follows them across devices.
 * Who is eligible mirrors who can actually use the feature, so nobody is taught something they cannot do.
 */
const FEATURES = {
  microsite: ['owner', 'agent', 'builder', 'admin'],                       // property / project microsites
  video: ['owner', 'agent', 'builder', 'service'],                         // Video Studio (the dashboard screens are for listers)
  tour: ['owner', 'agent', 'builder', 'admin', 'employee'],                // the 3D tour field of the property form
};

const STATUSES = ['completed', 'skipped'];

/**
 * Records how the person left a walk-through. The first answer stays: a second call, from another tab
 * or device, or a double click, changes nothing and writes nothing. Returns the saved state.
 */
async function record(user, feature, status) {
  const roles = FEATURES[feature];
  if (!roles) throw new HttpError(404, 'Unknown walk-through');
  if (!roles.includes(user.role)) throw new HttpError(403, 'This walk-through is not available for your account');
  if (!STATUSES.includes(status)) throw new HttpError(422, 'Status must be completed or skipped');

  const path = `onboarding.${feature}`;
  await User.updateOne({ _id: user._id, [`${path}.status`]: { $exists: false } }, { $set: { [path]: { status, at: new Date() } } });
  const fresh = await User.findById(user._id).select('onboarding').lean();
  return fresh?.onboarding?.[feature] || null;
}

module.exports = { FEATURES, STATUSES, record };
