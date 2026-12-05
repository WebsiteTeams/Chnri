import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * Renders children inside a real <iframe> instead of a width-clamped <div>.
 * Tailwind's `sm:`/`md:` classes are media queries keyed to the *viewport*,
 * not the nearest container — so shrinking a wrapper div's width to 390px
 * does nothing to those breakpoints (the real browser window is still
 * desktop-wide), and the layout stays in its desktop arrangement, cramped
 * into a narrow box. An iframe has its own independent viewport, so setting
 * its width genuinely triggers mobile/tablet breakpoints, exactly like
 * opening the page on that size of device.
 *
 * `fit` is the narrowest viewport a desktop preview should pretend to have:
 * in a smaller column the iframe stays that wide and is scaled down, so
 * "Desktop" shows the desktop layout rather than the tablet or phone one.
 */
const MIN_SCALED = 480; // a narrower column is a phone: show its real layout
export default function IframePreview({ width, style, frameRef, fit, title = 'Microsite preview', children }) {
  const iframeRef = useRef(null);
  const boxRef = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [mountNode, setMountNode] = useState(null);

  useEffect(() => {
    const iframe = iframeRef.current;
    const doc = iframe?.contentDocument;
    if (!doc) return;

    doc.open();
    doc.write('<!doctype html><html><head></head><body></body></html>');
    doc.close();

    document.querySelectorAll('link[rel="stylesheet"], style').forEach((node) => {
      doc.head.appendChild(node.cloneNode(true));
    });
    const meta = doc.createElement('meta');
    meta.name = 'viewport';
    meta.content = 'width=device-width, initial-scale=1';
    doc.head.appendChild(meta);
    doc.body.style.margin = '0';

    // A link followed here would load a page inside the preview: a section link
    // scrolls to its section, everything else but a new tab stays put.
    doc.addEventListener('click', (e) => {
      const link = e.target.closest?.('a[href]');
      if (!link || link.target === '_blank') return;
      e.preventDefault();
      const href = link.getAttribute('href');
      if (href.startsWith('#') && href.length > 1) doc.getElementById(href.slice(1))?.scrollIntoView({ behavior: 'smooth' });
    }, true);

    if (frameRef) frameRef.current = iframe;
    setMountNode(doc.body);
  }, []);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const scale = fit && box.w >= MIN_SCALED && box.w < fit ? box.w / fit : 1;
  const size = scale < 1
    ? { width: fit, height: box.h / scale, transform: `scale(${scale})`, transformOrigin: '0 0' }
    : { width: '100%', height: '100%', transition: 'width .25s ease' };

  return (
    <div ref={boxRef} style={{ width, overflow: 'hidden', flex: '0 1 auto', transition: 'width .25s ease', ...style }}>
    <iframe
      ref={iframeRef}
      title={title}
      style={{ border: 0, display: 'block', background: '#fff', ...size }}
    >
      {mountNode && createPortal(children, mountNode)}
    </iframe>
    </div>
  );
}
