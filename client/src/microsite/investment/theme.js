// Design choices → a few CSS variables. Only the approved values are ever sent
// by the server, and an unknown one falls back to a default here as well.
export const ACCENTS = {
  navy: '#0e2a4e', teal: '#0f766e', emerald: '#047857', gold: '#a16207',
  burgundy: '#9f1239', indigo: '#3730a3', slate: '#334155', copper: '#9a3412',
};
export const THEMES = {
  'classic-light': { label: 'Classic light', mode: 'light' },
  'modern-light': { label: 'Modern light', mode: 'light' },
  'warm-neutral': { label: 'Warm neutral', mode: 'light' },
  'premium-dark': { label: 'Premium dark', mode: 'dark' },
  midnight: { label: 'Midnight', mode: 'dark' },
};
const RADIUS = { none: '0px', sm: '6px', md: '12px', lg: '20px' };

export function themeProps(design = {}) {
  const theme = THEMES[design.theme] ? design.theme : 'classic-light';
  return {
    'data-theme': theme,
    'data-mode': THEMES[theme].mode,
    'data-typo': design.typography || 'modern',
    'data-btn': design.buttonStyle || 'solid',
    'data-space': design.spacing || 'normal',
    style: { '--imx-accent': ACCENTS[design.accent] || ACCENTS.navy, '--imx-radius': RADIUS[design.radius] || RADIUS.md },
  };
}
