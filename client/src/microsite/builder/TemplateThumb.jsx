import { resolveTheme, onColor } from '../property/theme.js';

/** A small drawing of a template: its colours and the order of its sections.
 *  Cheap enough to show every template at once. */
export default function TemplateThumb({ theme: input, navbar = {}, sections = [] }) {
  const t = resolveTheme(input);
  const radius = { none: 0, sm: 2, md: 3, lg: 5, full: 7 }[t.borderRadius] ?? 3;
  const bar = navbar.background || '#ffffff';
  const serif = t.fontStyle !== 'modern';
  return (
    <span className={`tthumb ${serif ? 'serif' : ''}`} aria-hidden="true" style={{ background: t.backgroundColor }}>
      <span className="tt-nav" style={{ background: bar }}>
        <i style={{ background: onColor(bar) }} />
        <b style={{ background: t.secondaryColor, borderRadius: radius }} />
      </span>
      {sections.map((s, i) => {
        const dark = s.settings?.tone === 'dark';
        const bg = dark ? t.primaryColor : 'transparent';
        const ink = dark ? onColor(t.primaryColor) : t.textColor;
        const type = s.sectionType;
        if (type === 'hero') {
          return (
            <span key={i} className="tt-hero" style={{ background: `linear-gradient(135deg, ${t.primaryColor}, color-mix(in srgb, ${t.primaryColor} 55%, ${t.secondaryColor}))` }}>
              <em>Aa</em>
              <i style={{ background: '#fff', width: '46%' }} />
              <b style={{ background: t.secondaryColor, borderRadius: radius }} />
            </span>
          );
        }
        if (type === 'splitHero') {
          return (
            <span key={i} className="tt-split">
              <span><em style={{ color: t.textColor }}>Aa</em><i style={{ background: t.textColor }} /><b style={{ background: t.primaryColor, borderRadius: radius }} /></span>
              <span style={{ background: `linear-gradient(135deg, ${t.secondaryColor}, ${t.primaryColor})`, borderRadius: radius }} />
            </span>
          );
        }
        if (type === 'footer') return <span key={i} className="tt-foot" style={{ background: t.primaryColor }} />;
        const tiles = ['gallery', 'masonryGallery', 'amenities', 'highlights'].includes(type) ? 3 : 0;
        return (
          <span key={i} className="tt-row" style={{ background: bg }}>
            <i style={{ background: ink }} />
            {tiles ? (
              <span className="tt-tiles">
                {Array.from({ length: tiles }, (_, n) => <u key={n} style={{ background: dark ? onColor(t.primaryColor) : t.primaryColor, borderRadius: radius, height: type === 'masonryGallery' ? 10 + ((n * 5) % 9) : 12 }} />)}
              </span>
            ) : type === 'enquiryForm' || type.endsWith('Cta') ? (
              <b style={{ background: t.secondaryColor, borderRadius: radius }} />
            ) : (
              <s style={{ background: ink }} />
            )}
          </span>
        );
      })}
    </span>
  );
}
