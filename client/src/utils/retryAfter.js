import { useCallback, useEffect, useState } from 'react';

/** How long the server said to wait (seconds) on a 429 — from its JSON body,
 *  or the standard Retry-After header. 0 when it did not say. */
export function retryAfterSeconds(error) {
  const fromBody = Number(error?.response?.data?.retry_after_seconds);
  if (Number.isFinite(fromBody) && fromBody > 0) return Math.ceil(fromBody);
  const fromHeader = Number(error?.response?.headers?.['retry-after']);
  return Number.isFinite(fromHeader) && fromHeader > 0 ? Math.ceil(fromHeader) : 0;
}

/** "45 seconds", "about 12 minutes", "about 1 hour" */
export function waitText(seconds) {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `about ${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.round(minutes / 60);
  return `about ${hours} hour${hours === 1 ? '' : 's'}`;
}

/**
 * A countdown for the wait a 429 asked for: `[secondsLeft, start]`.
 * It only saves the user pointless clicks — the server decides when another
 * attempt is actually accepted.
 */
export function useCooldown() {
  const [until, setUntil] = useState(0);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (!until) return undefined;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(remaining);
      if (remaining === 0) setUntil(0);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [until]);

  const start = useCallback((seconds) => { if (seconds > 0) setUntil(Date.now() + seconds * 1000); }, []);
  return [left, start];
}
