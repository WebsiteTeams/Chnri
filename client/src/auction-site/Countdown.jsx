import { useEffect, useState } from 'react';
import { partsOf, stateOf, wordsOf } from './countdown.js';

const pad = (n) => String(n).padStart(2, '0');

/**
 * "AUCTION STARTS IN" with days, hours, minutes and seconds.
 * The clock follows the server's time (`offset` = server minus this device), so a wrong
 * device clock cannot show a wrong countdown. When it reaches zero the page is asked to
 * load the listing again, because the server is what decides that the auction is live.
 */
export default function Countdown({ listing, offset = 0, onElapsed, compact = false }) {
  const [now, setNow] = useState(() => Date.now() + offset);

  useEffect(() => {
    setNow(Date.now() + offset);
    const id = setInterval(() => setNow(Date.now() + offset), 1000);
    return () => clearInterval(id);
  }, [offset]);

  const state = stateOf(listing, now);

  // at zero, and while the server has not yet caught up, ask again: soon, then every ten seconds, a few times
  const due = state.kind === 'starting' || (state.kind === 'live' && listing.auctionStatus === 'UPCOMING');
  useEffect(() => {
    if (!due || !onElapsed) return undefined;
    let tries = 0; let timer;
    const again = () => { tries += 1; onElapsed(); if (tries < 6) timer = setTimeout(again, 10000); };
    timer = setTimeout(again, 1500);
    return () => clearTimeout(timer);
  }, [due, onElapsed]);

  const counting = state.ms !== undefined;
  const p = counting ? partsOf(state.ms) : null;
  const words = counting ? `${state.label} ${wordsOf(state.ms)}` : state.label;
  // the spoken text has no seconds, so it changes once a minute rather than every second

  if (compact) {
    return <span className="au-count-compact" role="timer" aria-label={words}>{counting ? <>{state.label}: <b>{p.days > 0 ? `${p.days}d ` : ''}{pad(p.hours)}:{pad(p.minutes)}:{pad(p.seconds)}</b></> : state.label}</span>;
  }

  return (
    <div className={`au-count au-count-${state.kind}`} role="timer" aria-label={words}>
      <span className="au-count-label">{state.label}</span>
      {counting ? (
        <div className="au-count-grid" aria-hidden="true">
          {[['days', 'Days'], ['hours', 'Hours'], ['minutes', 'Minutes'], ['seconds', 'Seconds']].map(([k, name]) => (
            <div key={k} className="au-count-cell"><b>{pad(p[k])}</b><span>{name}</span></div>
          ))}
        </div>
      ) : null}
      {state.kind === 'starting' && <span className="au-count-note">Checking the latest status…</span>}
    </div>
  );
}
