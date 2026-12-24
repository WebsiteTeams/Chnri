const router = require('express').Router();
const { z } = require('zod');
const { requireAuth } = require('../middleware/auth');
const { onboardingLimit } = require('../middleware/rateLimits');
const { asyncHandler } = require('../utils/helpers');
const onboarding = require('../services/onboarding');

// The current state of every walk-through comes with the session (GET /auth/me), so there is no
// read endpoint: opening a feature costs no extra request. This only records the answer.
router.put('/:feature', requireAuth, onboardingLimit, asyncHandler(async (req, res) => {
  const { status } = z.object({ status: z.string() }).parse(req.body);
  const saved = await onboarding.record(req.user, req.params.feature, status);
  res.json({ feature: req.params.feature, status: saved?.status || null, at: saved?.at || null });
}));

module.exports = router;
