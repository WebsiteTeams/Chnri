const RADIUS = { none: '0px', sm: '6px', md: '12px', lg: '20px', full: '28px' };
export const TEXT_SCALE = { small: 0.9, normal: 1, large: 1.12, xlarge: 1.25 };
const SPACING = { compact: 'clamp(3rem, 6vw, 4.5rem)', normal: 'clamp(4rem, 8vw, 6.5rem)', spacious: 'clamp(5rem, 11vw, 9rem)' };

/** True if a hex color is dark enough that it needs light (not dark) text on
 *  top of it. */
export function isDarkColor(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
  if (!m) return false;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16));
  return (0.299 * r + 0.587 * g + 0.114 * b) < 150;
}

/** The text colour that stays readable on top of `hex`. */
export const onColor = (hex) => (isDarkColor(hex) ? '#ffffff' : '#111111');

const sixDigits = (hex) => (/^#[a-f\d]{3}$/i.test(hex) ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex);
const luminance = (hex) => [1, 3, 5].reduce((sum, at, i) => {
  const c = parseInt(sixDigits(hex).slice(at, at + 2), 16) / 255;
  return sum + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
}, 0);
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** The chosen colours, with any that would vanish into what is behind it
 *  replaced. `adjusted` names those, so the builder can say so. */
export function readableColors(t) {
  const bg = sixDigits(t.backgroundColor);
  const adjusted = [];
  let text = sixDigits(t.textColor);
  let primary = sixDigits(t.primaryColor);
  let secondary = sixDigits(t.secondaryColor);
  if (contrast(text, bg) < 3) { text = onColor(bg); adjusted.push('text colour'); }
  if (contrast(primary, bg) < 1.25) { primary = text; adjusted.push('primary colour'); }
  if (contrast(secondary, primary) < 1.5) { secondary = onColor(primary); adjusted.push('secondary colour'); }
  return { bg, text, primary, secondary, adjusted };
}

/** Turns a Microsite's theme doc into CSS custom properties. Every section
 *  reads its colours from these (through premium.css) rather than hardcoding
 *  a palette, so the same section looks right under any template or custom
 *  theme. `data` holds the attributes that switch the type and button style. */
export function resolveTheme(theme = {}) {
  const t = {
    primaryColor: theme.primaryColor || '#0e2a4e',
    secondaryColor: theme.secondaryColor || '#e4a11b',
    backgroundColor: theme.backgroundColor || '#ffffff',
    textColor: theme.textColor || '#111827',
    buttonStyle: theme.buttonStyle || 'solid',
    borderRadius: theme.borderRadius || 'md',
    fontStyle: theme.fontStyle || 'modern',
    sectionSpacing: theme.sectionSpacing || 'normal',
    textSize: theme.textSize || 'normal',
  };

  const c = readableColors(t);
  const cssVars = {
    '--ms-primary': c.primary,
    '--ms-secondary': c.secondary,
    '--ms-bg': c.bg,
    '--ms-text': c.text,
    '--ms-on-primary': onColor(c.primary),
    '--ms-on-secondary': onColor(c.secondary),
    // on a light section: the brand colour as type, and the face of a card
    '--ms-accent-light': contrast(c.primary, c.bg) >= 3 ? c.primary : c.text,
    '--ms-card-light': isDarkColor(c.bg) ? `color-mix(in srgb, ${c.bg} 90%, #ffffff)` : '#ffffff',
    '--ms-fs': TEXT_SCALE[t.textSize] || 1,
    '--ms-radius': RADIUS[t.borderRadius] || RADIUS.md,
    '--ms-pad-y': SPACING[t.sectionSpacing] || SPACING.normal,
  };

  const data = { 'data-ms-font': t.fontStyle, 'data-ms-button': t.buttonStyle };

  return { ...t, cssVars, data, adjusted: c.adjusted };
}

/** A single listing has one price; a project has a range across its unit
 *  types. `p.price_range` (set only by the project hydrator) switches this
 *  to "₹X – ₹Y" instead of the usual single priceLabel() output. */
export function priceDisplay(p, priceLabel, money) {
  if (p.price_range) {
    return { main: `${money(p.price_range.min)} – ${money(p.price_range.max)}`, suffix: '' };
  }
  return priceLabel(p.purpose, p.price);
}
