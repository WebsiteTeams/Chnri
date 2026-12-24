import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';

/**
 * Who each walk-through is for. This mirrors server/src/services/onboarding.js (which is the one that
 * decides): the same people who can actually use the feature, so nobody is taught what they cannot do.
 */
export const TOUR_ROLES = {
  microsite: ['owner', 'agent', 'builder', 'admin'],
  video: ['owner', 'agent', 'builder', 'service'],
  tour: ['owner', 'agent', 'builder', 'admin', 'employee'],
};

/**
 * One feature's walk-through: when it opens by itself, and how an answer is remembered.
 *
 * - How the person left it last time (completed / skipped) comes with the session (`user.onboarding`),
 *   so opening a feature costs no request at all.
 * - `auto` is the page saying "this is the first look at the feature": it opens once, only for an
 *   eligible person who has not answered yet. A page that already shows the person has used the
 *   feature simply passes auto={false}.
 * - Finishing or skipping saves once (the server keeps the first answer). Reopening it from Help
 *   afterwards never writes.
 */
export function useFeatureTour(feature, { auto = false } = {}) {
  const { user, setUser } = useAuth();
  const eligible = !!user && (TOUR_ROLES[feature] || []).includes(user.role);
  const saved = user?.onboarding?.[feature]?.status || null;
  const [open, setOpen] = useState(false);
  const asked = useRef(false);   // already shown by itself in this visit: never twice, even if saving failed
  const sent = useRef(false);

  useEffect(() => {
    if (auto && eligible && !saved && !asked.current) { asked.current = true; setOpen(true); }
  }, [auto, eligible, saved]);

  const show = useCallback(() => setOpen(true), []);

  const finish = useCallback((status) => {
    setOpen(false);
    asked.current = true;
    if (!eligible || saved || sent.current) return;
    sent.current = true;
    setUser((u) => u && { ...u, onboarding: { ...(u.onboarding || {}), [feature]: { status, at: new Date().toISOString() } } });
    // if this fails the walk-through simply offers itself again next time; nothing to tell the person
    api.put(`/onboarding/${feature}`, { status }).catch(() => {});
  }, [eligible, saved, feature, setUser]);

  return { feature, eligible, saved, open, show, finish };
}
