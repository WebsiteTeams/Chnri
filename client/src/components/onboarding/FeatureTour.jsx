import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, ChevronLeft, Info, X } from '../Icons.jsx';

/**
 * The step-by-step walk-through shell shared by Microsite, Video Studio and the 3D tour. It owns only the
 * mechanics (progress, Back / Next / Skip, keyboard, focus, animation); every feature supplies its own steps,
 * wording and illustrations, so no two walk-throughs look or read alike.
 *
 *   steps: [{ key, eyebrow, title, text, points?: string[], note?: string, art: ReactNode }]
 */
export default function FeatureTour({ tour, steps, label, theme, ctaLabel, onCta }) {
  const [at, setAt] = useState(0);
  const [dir, setDir] = useState('fwd');
  const card = useRef(null);
  const opener = useRef(null);
  const { open, finish } = tour;

  useEffect(() => {
    if (!open) return undefined;
    setAt(0); setDir('fwd');
    opener.current = document.activeElement;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    card.current?.focus();
    return () => { document.body.style.overflow = prev; opener.current?.focus?.(); };
  }, [open]);

  if (!open) return null;
  const last = at === steps.length - 1;
  const step = steps[at];
  const go = (n) => { setDir(n > at ? 'fwd' : 'back'); setAt(Math.max(0, Math.min(steps.length - 1, n))); };
  const skip = () => finish(last ? 'completed' : 'skipped'); // closing on the last step means it was read
  const done = () => { finish('completed'); onCta?.(); };

  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); skip(); }
    else if (e.key === 'ArrowRight' && !last) go(at + 1);
    else if (e.key === 'ArrowLeft' && at > 0) go(at - 1);
    else if (e.key === 'Tab') {
      // keep the focus inside the dialog
      const items = [...card.current.querySelectorAll('button:not([disabled])')];
      if (!items.length) return;
      const first = items[0]; const lastEl = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); lastEl.focus(); }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); first.focus(); }
    }
  }

  return createPortal(
    <div className="ob-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) skip(); }}>
      <div ref={card} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label}
           className={`ob-card ob-${theme} ${dir === 'back' ? 'ob-back' : ''}`} onKeyDown={onKey}>
        <div className="ob-stage" aria-hidden="true">
          <div className="ob-art"><div className="ob-art-in" key={step.key}>{step.art}</div></div>
        </div>

        <div className="ob-body">
          <div className="ob-top">
            <span className="ob-count" aria-live="polite">Step {at + 1} of {steps.length}</span>
            <button type="button" className="ob-skip" onClick={skip}>{last ? 'Close' : 'Skip'} <X width={12} height={12} style={{ verticalAlign: -1 }} /></button>
          </div>
          <div className="ob-bar" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={at + 1} aria-label="Progress">
            <i style={{ width: `${((at + 1) / steps.length) * 100}%` }} />
          </div>

          <div className="ob-step" key={step.key}>
            <span className="ob-eyebrow">{step.eyebrow}</span>
            <h3>{step.title}</h3>
            <p>{step.text}</p>
            {step.points && <ul className="ob-points">{step.points.map((p) => <li key={p}>{p}</li>)}</ul>}
            {step.note && <div className="ob-note">{step.note}</div>}
          </div>

          <div className="ob-dots" role="group" aria-label="Steps">
            {steps.map((s, i) => <button key={s.key} type="button" aria-label={`Step ${i + 1}: ${s.title}`} aria-current={i === at ? 'step' : undefined} onClick={() => go(i)} />)}
          </div>
          <div className="ob-foot">
            {at > 0 ? <button type="button" className="btn btn-outline" onClick={() => go(at - 1)}><ChevronLeft /> Back</button> : <span />}
            <div className="ob-end">
              {last
                ? <button type="button" className="btn btn-primary btn-lg" onClick={done}>{ctaLabel} <ArrowRight /></button>
                : <button type="button" className="btn btn-primary" onClick={() => go(at + 1)}>Next <ArrowRight /></button>}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** The Learn button pages put beside their title: reopens the walk-through any time. */
export function TourHelp({ tour, children = 'How it works', className = 'btn btn-outline btn-sm' }) {
  if (!tour.eligible) return null;
  return <button type="button" className={`${className} ob-help`} onClick={tour.show}><Info /> {children}</button>;
}
