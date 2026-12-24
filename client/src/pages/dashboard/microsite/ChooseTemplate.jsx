import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Check, Maximize2, Minimize2, Pipette, ArrowLeft, ArrowRight } from 'lucide-react';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Notice, PageLoader } from '../../../components/ui.jsx';
import { Monitor, Tablet, Smartphone } from '../../../components/Icons.jsx';
import MicrositeRenderer from '../../../microsite/property/MicrositeRenderer.jsx';
import IframePreview from '../../../microsite/property/IframePreview.jsx';
import { SECTION_REGISTRY } from '../../../microsite/property/registry.js';
import { TEMPLATES } from '../../../microsite/property/templates.js';
import { extractAccentColor } from '../../../microsite/property/colorFromImage.js';
import TemplateThumb from '../../../microsite/builder/TemplateThumb.jsx';
import { sectionIcon } from '../../../microsite/builder/sectionIcons.js';
import { PALETTES, withAccent } from '../../../microsite/builder/assist.js';
import { useSlugCheck, toSlugInput } from '../../../microsite/builder/dialogs.jsx';
import FeatureTour, { TourHelp } from '../../../components/onboarding/FeatureTour.jsx';
import { useFeatureTour } from '../../../components/onboarding/useFeatureTour.js';
import { MICROSITE_STEPS } from '../../../components/onboarding/micrositeTour.jsx';

const WIDTHS = { desktop: '100%', tablet: '768px', mobile: '390px' };
const DEVICES = [['desktop', 'Desktop', Monitor], ['tablet', 'Tablet', Tablet], ['mobile', 'Mobile', Smartphone]];

export default function ChooseTemplate() {
  const [params] = useSearchParams();
  const propertyId = params.get('propertyId');
  const projectId = params.get('projectId');
  const isProject = !!projectId;
  const entityId = projectId || propertyId;
  const nav = useNavigate();
  const toast = useToast();

  const [property, setProperty] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [previewId, setPreviewId] = useState(TEMPLATES[0].id);
  const [logoColor, setLogoColor] = useState(null);
  // undefined: follow the logo when there is one; null: the template's own colours
  const [accent, setAccent] = useState(undefined);
  const [width, setWidth] = useState('desktop');
  const [full, setFull] = useState(false);
  const [slug, setSlug] = useState(''); // blank = made from the listing's title
  const check = useSlugCheck(slug);
  const slugBlocked = !!slug && !check?.available;
  const frame = useRef(null);
  const cards = useRef({});
  // picking a design is the first real step of a microsite: show how it works once, here too
  const tour = useFeatureTour('microsite', { auto: !!property });

  useEffect(() => {
    if (!entityId) { setError(`No ${isProject ? 'project' : 'property'} selected.`); return; }
    api.get(`/microsites/${isProject ? 'project' : 'property'}/${entityId}/preview`)
      .then((r) => setProperty(r.data.data))
      .catch((e) => setError(errMsg(e, `Could not load this ${isProject ? 'project' : 'property'}`)));
  }, [entityId, isProject]);

  useEffect(() => {
    if (!property?.owner_avatar) return;
    let live = true;
    extractAccentColor(property.owner_avatar).then((c) => { if (live) setLogoColor(c); });
    return () => { live = false; };
  }, [property?.owner_avatar]);

  // keep the chosen card in sight where the cards scroll sideways
  useEffect(() => {
    const show = () => {
      const card = cards.current[previewId];
      const strip = card?.parentElement;
      if (!strip) return;
      const left = card.offsetLeft - strip.offsetLeft;
      if (left < strip.scrollLeft || left + card.offsetWidth > strip.scrollLeft + strip.clientWidth) {
        strip.scrollLeft = left - (strip.clientWidth - card.offsetWidth) / 2;
      }
    };
    show();
    window.addEventListener('resize', show);
    return () => window.removeEventListener('resize', show);
  }, [previewId, property]);

  // each template is shown from its top
  useEffect(() => { frame.current?.contentWindow?.scrollTo(0, 0); }, [previewId]);

  useEffect(() => {
    if (!full) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);

  const at = Math.max(0, TEMPLATES.findIndex((t) => t.id === previewId));
  const active = TEMPLATES[at];
  const color = accent === undefined ? logoColor : accent;
  const branded = withAccent(active.theme, active.navbar, color);

  function pick(step, focus = false) {
    const next = TEMPLATES[(at + step + TEMPLATES.length) % TEMPLATES.length];
    setPreviewId(next.id);
    if (focus) cards.current[next.id]?.focus();
  }
  function onCardKey(e) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step) { e.preventDefault(); pick(step, true); }
  }
  function jumpTo(type) {
    const anchor = SECTION_REGISTRY[type]?.anchor;
    const target = anchor && frame.current?.contentDocument?.getElementById(anchor);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function useTemplate() {
    if (creating || slugBlocked) return;
    setCreating(true);
    try {
      const { data } = await api.post('/microsites', {
        entity_type: isProject ? 'project' : 'property',
        entity_id: entityId,
        template_id: active.id,
        sections: active.sections,
        theme: branded.theme,
        navbar: branded.navbar,
        slug: slug || undefined,
      });
      toast.success('Microsite created — now customize it');
      nav(`/dashboard/microsites/${data.data.microsite.id}/build`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setCreating(false);
    }
  }

  if (error) {
    return (
      <div className="stack" style={{ gap: 16 }}>
        <Notice type="err">{error}</Notice>
        <Link to={isProject ? '/dashboard/projects' : '/dashboard/properties'} className="btn btn-dark" style={{ alignSelf: 'flex-start' }}>
          Back to {isProject ? 'My Projects' : 'My Properties'}
        </Link>
      </div>
    );
  }
  if (!property) return <PageLoader label={`Loading ${isProject ? 'project' : 'property'}…`} />;

  const devices = DEVICES.map(([k, label, Icon]) => (
    <button key={k} type="button" className={`seg-btn ${width === k ? 'on' : ''}`} aria-pressed={width === k} onClick={() => setWidth(k)} aria-label={label} title={label}>
      <Icon style={{ width: 14, height: 14 }} /> <span>{label}</span>
    </button>
  ));
  const preview = (height) => (
    <IframePreview key={full ? 'full' : 'inline'} frameRef={frame} width={WIDTHS[width]} fit={width === 'desktop' ? 1024 : undefined} style={{ maxWidth: '100%', height }}>
      <MicrositeRenderer property={property} sections={active.sections} theme={branded.theme} navbar={branded.navbar} />
    </IframePreview>
  );
  const accents = [
    [null, 'Template colour', active.theme.primaryColor],
    ...(logoColor ? [[logoColor, 'Your logo colour', logoColor]] : []),
    ...PALETTES.filter((p) => p.primaryColor !== active.theme.primaryColor).map((p) => [p.primaryColor, p.label, p.primaryColor]),
  ];
  const custom = !!color && !accents.some(([k]) => k === color);
  const slugState = !slug ? '' : !check ? 'checking' : check.available ? 'ok' : 'bad';

  return (
    <div className="stack tpick" style={{ gap: 18 }}>
      <FeatureTour tour={tour} steps={MICROSITE_STEPS} theme="microsite" label="How microsites work" ctaLabel="Start Creating Microsite" />
      <div className="ob-corner">
        <TourHelp tour={tour} />
        <h2>Create a microsite for "{property.title}"</h2>
        <p className="muted small mt-1">Tap a design to try it on. The preview uses this {isProject ? 'project' : 'property'}'s real details, and everything can be changed later.</p>
      </div>

      <div className="tcards" role="radiogroup" aria-label="Template">
        {TEMPLATES.map((t) => {
          const on = t.id === active.id;
          const look = withAccent(t.theme, t.navbar, color);
          return (
            <button key={t.id} ref={(el) => { cards.current[t.id] = el; }} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1}
                    className={`tcard ${on ? 'on' : ''}`} onClick={() => setPreviewId(t.id)} onKeyDown={onCardKey}>
              <TemplateThumb theme={look.theme} navbar={look.navbar} sections={t.sections} />
              <span className="tcard-text">
                <b>{t.label}</b>
                <small>{t.sections.length} sections</small>
              </span>
              <span className="tcard-tick" aria-hidden="true"><Check size={14} /></span>
            </button>
          );
        })}
      </div>

      <div className="tpick-grid">
        <aside className="stack" style={{ gap: 14 }}>
          <div className="card card-p stack panel-in" key={active.id} style={{ gap: 10 }}>
            <div className="strong">{active.label}</div>
            <p className="muted small">{active.description}</p>
            <div className="tiny muted">On this page — tap to jump there</div>
            <div className="tsections">
              {active.sections.map((s, i) => {
                const Icon = sectionIcon(s.sectionType);
                const label = SECTION_REGISTRY[s.sectionType]?.label || s.sectionType;
                return (
                  <button key={`${s.sectionType}-${i}`} type="button" disabled={!SECTION_REGISTRY[s.sectionType]?.anchor} onClick={() => jumpTo(s.sectionType)}>
                    <span>{i + 1}</span><Icon size={14} /> {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="card card-p stack" style={{ gap: 8 }}>
            <div className="small strong">Brand colour</div>
            <div className="swatches" role="group" aria-label="Brand colour">
              {accents.map(([k, label, hex]) => (
                <button key={label} type="button" className={`swatch ${(color || null) === k ? 'on' : ''}`} aria-pressed={(color || null) === k}
                        aria-label={label} title={label} style={{ background: hex }} onClick={() => setAccent(k)}>
                  {k === null ? <em>T</em> : (color || null) === k && <Check size={14} />}
                </button>
              ))}
              <label className={`swatch custom ${custom ? 'on' : ''}`} title="Pick any colour" style={custom ? { background: color } : undefined}>
                <Pipette size={14} />
                <input type="color" aria-label="Pick any colour" value={color || active.theme.primaryColor} onChange={(e) => setAccent(e.target.value)} />
              </label>
            </div>
            {logoColor && color === logoColor && <p className="tiny muted">Matched to your logo's colour.</p>}
          </div>

          <div className="card card-p stack" style={{ gap: 6 }}>
            <label className="small strong" htmlFor="ms-slug">Web address (optional)</label>
            <input id="ms-slug" className="input" value={slug} placeholder="Leave blank to use the title" aria-invalid={slugState === 'bad'}
                   onChange={(e) => setSlug(toSlugInput(e.target.value))} />
            <p className={`tiny slug-state ${slugState}`} role="status">
              {slug ? `${window.location.origin}/site/${slug} — ${!check ? 'checking…' : check.available ? 'available' : check.reason}`
                : `The page will be at ${window.location.origin}/site/…`}
            </p>
          </div>
        </aside>

        <div className="card pframe">
          <div className="pframe-bar">
            <div className="seg" role="group" aria-label="Preview size">{devices}</div>
            <span style={{ flex: 1 }} />
            <button type="button" className="btn btn-xs btn-outline" onClick={() => setFull(true)}><Maximize2 size={14} /> Full screen</button>
          </div>
          <div className="pframe-body">{!full && preview('68vh')}</div>
        </div>
      </div>

      <div className="tpick-bar">
        <button type="button" className="btn btn-outline btn-sm" aria-label="Previous design" onClick={() => pick(-1)}><ArrowLeft size={15} /></button>
        <button type="button" className="btn btn-outline btn-sm" aria-label="Next design" onClick={() => pick(1)}><ArrowRight size={15} /></button>
        <span className="tpick-name"><small className="muted">Design {at + 1} of {TEMPLATES.length}</small><b>{active.label}</b></span>
        <button type="button" className="btn btn-primary" disabled={creating || slugBlocked} onClick={useTemplate}>
          {creating ? <><span className="spinner" /> Creating…</> : `Use ${active.label}`}
        </button>
      </div>

      {full && (
        <div role="dialog" aria-modal="true" aria-label="Full screen preview" className="fullpreview">
          <div className="pframe-bar">
            <div className="seg" role="group" aria-label="Preview size">{devices}</div>
            <span style={{ flex: 1 }} />
            <button type="button" className="btn btn-xs btn-dark" autoFocus onClick={() => setFull(false)}><Minimize2 size={14} /> Close (Esc)</button>
          </div>
          <div className="fullpreview-body">{preview('100%')}</div>
        </div>
      )}
    </div>
  );
}
