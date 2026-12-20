import { useEffect, useState } from 'react';
import api from '../api/client.js';
import { useAutoplay } from './useAutoplay.js';

const SLIDE_MS = 5000;

/** The administrator's hero pictures, sliding behind the headline. It draws
 *  nothing when there are none, which leaves the built-in picture in place. */
export default function HeroSlides() {
  const [slides, setSlides] = useState([]);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    api.get('/home/banners')
      .then((r) => setSlides(Array.isArray(r.data?.data) ? r.data.data : []))
      .catch(() => {}); // decoration only: the built-in picture stays
  }, []);

  const count = slides.length;
  const current = count ? index % count : 0;
  const { available, paused, toggle } = useAutoplay(() => setIndex((i) => (i + 1) % count), SLIDE_MS, count > 1);
  if (!count) return null;

  return (
    <>
      <div className="hm-slides" aria-hidden="true">
        {slides.map((s, i) => {
          // the slide before the current one leaves to the left; the rest wait on the right
          const place = i === current ? 'on' : i === (current - 1 + count) % count ? 'left' : 'wait';
          const near = place !== 'wait' || i === (current + 1) % count;
          return (
            <div key={s.id} className={`hm-slide ${place}`}>
              {near && <img src={s.image} alt="" decoding="async" />}
            </div>
          );
        })}
      </div>

      {count > 1 && (
        <div className="hm-slide-ctl" role="group" aria-label="Banner pictures">
          {slides.map((s, i) => (
            <button key={s.id} type="button" className={`hm-dot ${i === current ? 'on' : ''}`} onClick={() => setIndex(i)}
                    aria-label={`Picture ${i + 1} of ${count}`} aria-current={i === current ? 'true' : undefined} />
          ))}
          {available && (
            <button type="button" className="hm-pause" onClick={toggle}>{paused ? 'Play' : 'Pause'}</button>
          )}
        </div>
      )}
    </>
  );
}
