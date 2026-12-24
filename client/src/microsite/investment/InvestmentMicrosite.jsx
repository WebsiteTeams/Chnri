import './investment-microsite.css';
import { MANDATORY, LABELS, SECTION_VIEWS } from './sections.jsx';
import { themeProps } from './theme.js';

/** True when a stored page is safe to show: every mandatory section is present and on. If not, callers show the standard page. */
export function isRenderable(microsite) {
  if (!microsite || !Array.isArray(microsite.sections)) return false;
  return MANDATORY.every((t) => microsite.sections.some((s) => s.type === t && s.enabled !== false)) && microsite.sections.every((s) => SECTION_VIEWS[s.type]);
}

/**
 * The public investment page, built from the provider's layout around the live
 * listing `o`. `ctx` carries what a section needs from the page (openDoc, isAuthed).
 */
export default function InvestmentMicrosite({ o, microsite, ctx, width }) {
  const sections = microsite.sections.filter((s) => s.enabled !== false);
  const navItems = sections.filter((s) => !['hero', 'disclaimers'].includes(s.type) && !(s.type === 'gallery' && sections.some((x) => x !== s && x.type === 'gallery' && sections.indexOf(x) < sections.indexOf(s))));
  return (
    <div className="imx" {...themeProps(microsite.design)} data-width={width}>
      <nav className="imx-nav" aria-label="Page sections"><div className="imx-wrap">
        <span className="imx-nav-title">{o.projectName || o.title}</span>
        <div className="imx-nav-links">{navItems.map((s) => <a key={s.id} href={`#${s.id}`}>{LABELS[s.type]}</a>)}</div>
      </div></nav>
      {sections.map((s) => {
        const View = SECTION_VIEWS[s.type];
        return (
          <section key={s.id} id={s.id} className={`imx-sec imx-sp-${s.settings.spacing} imx-bg-${s.settings.background} imx-al-${s.settings.align} imx-t-${s.type}`}>
            <View s={s} o={o} ctx={ctx} />
          </section>
        );
      })}
    </div>
  );
}
