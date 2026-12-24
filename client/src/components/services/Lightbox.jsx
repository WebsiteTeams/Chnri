import { useEffect, useState } from 'react';

/** Full-screen gallery for a project's images. Esc closes, arrows move. */
export default function Lightbox({ project, onClose }) {
  const images = project.images?.length ? project.images : (project.cover_image ? [project.cover_image] : []);
  const [i, setI] = useState(0);
  const n = images.length;

  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') onClose();
      if (n > 1 && e.key === 'ArrowRight') setI((v) => (v + 1) % n);
      if (n > 1 && e.key === 'ArrowLeft') setI((v) => (v - 1 + n) % n);
    };
    document.addEventListener('keydown', key);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = prev; };
  }, [n, onClose]);

  return (
    <div className="pf-lb" role="dialog" aria-modal="true" aria-label={project.title} onClick={onClose}>
      <button className="x" onClick={onClose} aria-label="Close">×</button>
      {n > 0 && <img src={images[i]} alt={project.title} onClick={(e) => e.stopPropagation()} />}
      <div className="cap" onClick={(e) => e.stopPropagation()}>
        <b>{project.title}</b>
        <div className="small" style={{ opacity: .8 }}>{[project.location, project.year].filter(Boolean).join(' · ')}</div>
        {project.description && <p className="small" style={{ opacity: .85, margin: '6px 0 0' }}>{project.description}</p>}
      </div>
      {n > 1 && (
        <div className="thumbs" onClick={(e) => e.stopPropagation()}>
          {images.map((src, k) => (
            <button key={src + k} className={k === i ? 'on' : ''} onClick={() => setI(k)} aria-label={`Image ${k + 1}`}>
              <img src={src} alt="" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
