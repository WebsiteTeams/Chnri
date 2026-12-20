import { Children, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from './Icons.jsx';
import { carouselPages } from '../utils/carousel.js';
import { useAutoplay } from './useAutoplay.js';

const GAP = 24;

/** The track's measurements without its own side padding, so one page is exactly
 *  the cards in view plus a gap. */
function metrics(el) {
  const style = getComputedStyle(el);
  const pad = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
  return { scrollLeft: el.scrollLeft, clientWidth: el.clientWidth - pad, scrollWidth: el.scrollWidth - pad };
}

/** Cards in one swipeable row. `perView` is how many fit on a wide screen; the
 *  stylesheet reduces it on smaller ones. Controls appear only when there is
 *  something to scroll to. It moves by itself only when `autoPlay` (milliseconds
 *  per page) is given, and then offers a pause button. */
export default function Carousel({ label, perView = 4, autoPlay, children }) {
  const track = useRef(null);
  const [state, setState] = useState({ count: 1, page: 0, atStart: true, atEnd: true });
  const total = Children.count(children);

  const measure = useCallback(() => {
    if (!track.current) return;
    const next = carouselPages(metrics(track.current), GAP);
    setState((now) => (Object.keys(next).every((k) => now[k] === next[k]) ? now : next));
  }, []);

  useEffect(() => {
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(track.current);
    return () => watcher.disconnect();
  }, [measure, total]);

  function go(page) {
    const el = track.current;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: page * (metrics(el).clientWidth + GAP), behavior: still ? 'auto' : 'smooth' });
  }

  const { count, page, atStart, atEnd } = state;
  // after the last page it starts again from the first
  const auto = useAutoplay(() => go(atEnd ? 0 : page + 1), autoPlay, count > 1);

  return (
    <div className="carousel" role="group" aria-roledescription="carousel" aria-label={label} {...(autoPlay ? auto.hold : {})}>
      <div className="carousel-track" ref={track} onScroll={measure} tabIndex={count > 1 ? 0 : undefined}
           style={{ '--per-view': perView, '--gap': `${GAP}px` }}>
        {Children.map(children, (child) => <div className="carousel-slide">{child}</div>)}
      </div>

      {count > 1 && (
        <div className="carousel-controls">
          <button type="button" className="carousel-arrow" onClick={() => go(page - 1)} disabled={atStart} aria-label={`Previous ${label}`}>
            <ChevronLeft />
          </button>
          <div className="carousel-dots">
            {Array.from({ length: count }, (_, i) => (
              <button key={i} type="button" className={i === page ? 'on' : ''} onClick={() => go(i)}
                      aria-label={`Page ${i + 1} of ${count}`} aria-current={i === page ? 'true' : undefined} />
            ))}
          </div>
          <button type="button" className="carousel-arrow" onClick={() => go(page + 1)} disabled={atEnd} aria-label={`Next ${label}`}>
            <ChevronRight />
          </button>
          {auto.available && (
            <button type="button" className="carousel-pause" onClick={auto.toggle} aria-label={`${auto.paused ? 'Play' : 'Pause'} ${label}`}>
              {auto.paused ? 'Play' : 'Pause'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
