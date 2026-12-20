import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';

/** Calls `advance` every `ms` while nothing asks for stillness: the visitor's
 *  reduced-motion setting, the pause button, a pointer or keyboard focus on the
 *  content, or a hidden tab. */
export function useAutoplay(advance, ms, enabled = true) {
  const still = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const latest = useRef(advance);
  latest.current = advance;
  const available = enabled && !!ms && !still;

  useEffect(() => {
    if (!available || paused || held) return undefined;
    const timer = setInterval(() => { if (!document.hidden) latest.current(); }, ms);
    return () => clearInterval(timer);
  }, [available, paused, held, ms]);

  const hold = {
    onMouseEnter: () => setHeld(true),
    onMouseLeave: () => setHeld(false),
    onFocus: () => setHeld(true),
    onBlur: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false); },
    onTouchStart: () => setHeld(true),
    onTouchEnd: () => setHeld(false),
    onTouchCancel: () => setHeld(false),
  };
  return { available, paused, toggle: () => setPaused((p) => !p), hold };
}
