import { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, X, Expand } from '../Icons.jsx';

/** Full-window photo viewer: arrows or arrow keys to move, Escape to close. */
export default function Lightbox({ photos, index, onIndex, onClose }) {
  const box = useRef(null);
  const closeButton = useRef(null);
  const step = (by) => onIndex((index + by + photos.length) % photos.length);

  useEffect(() => {
    const opener = document.activeElement;
    closeButton.current?.focus();
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; opener?.focus?.(); };
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') step(-1);
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'Tab') { // keep focus inside the viewer
        const items = [...box.current.querySelectorAll('button')];
        const at = items.indexOf(document.activeElement);
        e.preventDefault();
        items[(at + (e.shiftKey ? -1 : 1) + items.length) % items.length]?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const photo = photos[index];
  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen?.());

  return (
    <div className="lightbox" ref={box} role="dialog" aria-modal="true" aria-label="Photo viewer">
      <div className="lightbox-bar">
        <span aria-live="polite">{index + 1} / {photos.length}</span>
        <span className="row" style={{ gap: 8 }}>
          <button type="button" onClick={fullscreen} aria-label="Full screen"><Expand /></button>
          <button type="button" ref={closeButton} onClick={onClose} aria-label="Close"><X /></button>
        </span>
      </div>
      <div className="lightbox-stage" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        {photos.length > 1 && <button type="button" className="gallery-nav prev" onClick={() => step(-1)} aria-label="Previous photo"><ChevronLeft /></button>}
        <img key={photo.url} src={photo.url} alt={photo.alt || photo.caption || `Photo ${index + 1}`} />
        {photos.length > 1 && <button type="button" className="gallery-nav next" onClick={() => step(1)} aria-label="Next photo"><ChevronRight /></button>}
      </div>
      {photo.caption && <p className="lightbox-caption">{photo.caption}</p>}
      <div className="lightbox-thumbs">
        {photos.map((p, i) => (
          <button type="button" key={`${p.url}-${i}`} className={i === index ? 'on' : ''} onClick={() => onIndex(i)} aria-label={`Photo ${i + 1}`}>
            <img src={p.url} alt="" loading="lazy" />
          </button>
        ))}
      </div>
    </div>
  );
}
