import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MotionConfig, motion, useScroll, useSpring, AnimatePresence } from 'framer-motion';
import '../microsite.css';
import './premium.css';
import { SECTION_REGISTRY } from './registry.js';
import { resolveTheme, TEXT_SCALE } from './theme.js';
import MicrositeNavbar from './MicrositeNavbar.jsx';
import ThemedButton from './ThemedButton.jsx';
import { Phone } from '../../components/Icons.jsx';
import FloatingContact from './FloatingActions.jsx';

/** Thin reading-progress line across the top of a full-page microsite. */
function ScrollProgress() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 140, damping: 28, mass: 0.4 });
  return <motion.div aria-hidden="true" className="ms-scrollbar-progress" style={{ scaleX }} />;
}

/** Phones: Call + Enquire stay one thumb away once the hero has scrolled off,
 *  and step aside again when the enquiry form itself is on screen. */
function MobileActionBar({ rootRef, property: p, navbar, hasEnquiry }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const root = rootRef.current;
    const win = root?.ownerDocument?.defaultView;
    if (!root || !win) return undefined;
    const update = () => {
      const form = root.querySelector('#ms-enquiry');
      const rect = form?.getBoundingClientRect();
      const formOnScreen = rect ? rect.top < win.innerHeight * 0.8 && rect.bottom > 0 : false;
      setShow(win.scrollY > win.innerHeight * 0.6 && !formOnScreen);
    };
    update();
    win.addEventListener('scroll', update, { passive: true });
    win.addEventListener('resize', update);
    return () => { win.removeEventListener('scroll', update); win.removeEventListener('resize', update); };
  }, [rootRef]);

  // On a full page the floating assistant moves up to make room (premium.css).
  useEffect(() => {
    const root = rootRef.current;
    const body = root?.ownerDocument?.body;
    if (!body || root.parentElement?.tagName !== 'MAIN') return undefined;
    body.classList.toggle('ms-has-bar', show);
    return () => body.classList.remove('ms-has-bar');
  }, [show, rootRef]);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ y: 90, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 90, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 300, damping: 30 }}
          className="ms-glass-panel ms-invert fixed inset-x-3 bottom-3 z-50 flex items-center gap-2 p-2 md:hidden"
          style={{ background: 'color-mix(in srgb, var(--ms-primary) 88%, transparent)', color: 'var(--ms-on-primary)' }}
        >
          {p.owner_phone && (
            <ThemedButton variant="ghost" size="sm" href={`tel:${p.owner_phone}`} icon={Phone} className="flex-1">Call</ThemedButton>
          )}
          {(navbar.ctaLink || hasEnquiry) && (
            <ThemedButton size="sm" href={navbar.ctaLink || '#ms-enquiry'} className="flex-[1.4]">{navbar.ctaLabel || 'Enquire Now'}</ThemedButton>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * The one renderer shared by template previews, the drag-and-drop builder's
 * live canvas, and the published public page. It reads the property once and
 * paints whichever sections/theme/navbar it's handed — swapping those is the
 * only thing that should ever change the output (see registry.js).
 */
//
// `editor` ({ selectedId, onSelect, onNavbar }) is only given by the builder:
// a click then picks the section to edit instead of using the page.
export default function MicrositeRenderer({ property, sections = [], theme: themeInput, navbar = {}, className = '', editor = null }) {
  const rootRef = useRef(null);
  const [fullPage, setFullPage] = useState(false);
  const theme = resolveTheme(themeInput);

  // Rendered straight into <main> = this IS the page (not a builder or
  // template preview). Only then does it own page-level things: the progress
  // line, and the assistant launcher (which lives outside this tree, so the
  // theme colours are mirrored onto <body> for it — see premium.css).
  useLayoutEffect(() => {
    const root = rootRef.current;
    const body = root?.ownerDocument?.body;
    if (!body || root.parentElement?.tagName !== 'MAIN') return undefined;
    setFullPage(true);
    body.classList.add('ms-themed');
    body.style.setProperty('--ms-primary', theme.cssVars['--ms-primary']);
    body.style.setProperty('--ms-on-primary', theme.cssVars['--ms-on-primary']);
    return () => {
      body.classList.remove('ms-themed');
      body.style.removeProperty('--ms-primary');
      body.style.removeProperty('--ms-on-primary');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme.primaryColor]);

  if (!property) return null;
  const visible = sections.filter((s) => s.isVisible !== false).sort((a, b) => (a.sectionOrder ?? 0) - (b.sectionOrder ?? 0));
  const hasEnquiry = visible.some((s) => s.sectionType === 'enquiryForm');
  // Call CTA / WhatsApp CTA sections are painted as floating icons, not panels,
  // and only a microsite that has the section gets the icon.
  const FLOAT = { callCta: 'call', whatsappCta: 'whatsapp' };
  const isFloat = (s) => Boolean(FLOAT[s.sectionType]);
  const kinds = [...new Set(visible.filter(isFloat).map((s) => FLOAT[s.sectionType]))];
  // Template previews and other embeds keep the ordinary panels; the live page and the builder use icons.
  const useIcons = fullPage || Boolean(editor);
  const inFlow = !useIcons || editor ? visible : visible.filter((s) => !isFloat(s));

  // Each section gets a unique id: the first of its anchor keeps the plain
  // one (what links point at), later ones are numbered.
  const seen = {};
  const anchorFor = (type) => {
    const anchor = SECTION_REGISTRY[type]?.anchor;
    if (!anchor) return undefined;
    seen[anchor] = (seen[anchor] || 0) + 1;
    return seen[anchor] === 1 ? anchor : `${anchor}-${seen[anchor]}`;
  };

  const pick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const section = e.target.closest?.('[data-ms-edit]');
    if (section) editor.onSelect(section.getAttribute('data-ms-edit'));
    else if (e.target.closest?.('header')) editor.onNavbar();
  };
  const editing = editor ? { onClickCapture: pick, onSubmitCapture: (e) => { e.preventDefault(); e.stopPropagation(); } } : {};

  return (
    <MotionConfig reducedMotion="user">
      <div ref={rootRef} className={`ms-root msb ${editor ? 'ms-editing' : ''} ${className}`} style={theme.cssVars} {...theme.data} {...editing}>
        {fullPage && <ScrollProgress />}
        <MicrositeNavbar property={property} navbar={navbar} theme={theme} overHero={visible[0]?.sectionType === 'hero'} />
        {inFlow.map((s, i) => {
          const entry = SECTION_REGISTRY[s.sectionType];
          if (!entry) return null;
          const Comp = entry.component;
          const key = s.id || `${s.sectionType}-${i}`;
          const own = TEXT_SCALE[s.settings?.textSize];
          const section = (
            <Comp
              key={key}
              anchorId={anchorFor(s.sectionType)}
              property={property}
              data={s.sectionData || {}}
              settings={s.settings || {}}
              theme={theme}
            />
          );
          // `contents`: passes the section's own text size down without adding a box
          const body = own ? <div key={key} style={{ display: 'contents', '--ms-fs': own }}>{section}</div> : section;
          if (!editor) return body;
          return (
            <div key={key} className={`ms-edit ${editor.selectedId === s.id ? 'on' : ''}`} data-ms-edit={s.id}
                 data-label={entry.label} data-empty={`${entry.label}: nothing to show yet. Click to add content.`}>
              {isFloat(s) && useIcons ? (
                <p className="tiny" style={{ margin: 0, padding: '14px 12px', textAlign: 'center', background: 'rgba(0,0,0,.05)' }}>
                  {entry.label}: shown as a floating {FLOAT[s.sectionType] === 'call' ? 'Call' : 'WhatsApp'} icon in the corner of the page.
                </p>
              ) : body}
            </div>
          );
        })}
        {(fullPage || editor) && kinds.length > 0 && <FloatingContact property={property} kinds={kinds} inBuilder={Boolean(editor)} />}
        {!editor && (hasEnquiry || property.owner_phone) && <MobileActionBar rootRef={rootRef} property={property} navbar={navbar} hasEnquiry={hasEnquiry} />}
      </div>
    </MotionConfig>
  );
}
