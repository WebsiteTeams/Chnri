/** @type {import('tailwindcss').Config} */
// Tailwind's own type scale, multiplied by --ms-fs: the microsite's "Text
// size" setting. It is 1 everywhere else, so nothing else changes.
const scaled = (rem) => `calc(${rem}rem * var(--ms-fs, 1))`;
const size = (font, line) => [scaled(font), { lineHeight: line === null ? '1' : scaled(line) }];

export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  // Preflight resets margins/typography globally, which would collide with
  // the rest of this app's hand-written CSS (globals.css). Tailwind is used
  // here only for the property microsite, as plain utility classes.
  // `container` is also disabled: this app has its own hand-written `.container`
  // class in globals.css (used by the navbar and every page), and Tailwind's
  // built-in `.container` utility has the same class name — it was winning the
  // cascade on pages that load the microsite bundle, shrinking the navbar's gutter.
  corePlugins: { preflight: false, container: false },
  theme: {
    extend: {
      fontSize: {
        xs: size(0.75, 1),
        sm: size(0.875, 1.25),
        base: size(1, 1.5),
        lg: size(1.125, 1.75),
        xl: size(1.25, 1.75),
        '2xl': size(1.5, 2),
        '3xl': size(1.875, 2.25),
        '4xl': size(2.25, 2.5),
        '5xl': size(3, null),
        '6xl': size(3.75, null),
      },
      colors: {
        cream: '#F5F2EC',
        ink: '#111111',
        charcoal: '#1C1C1C',
        stone: '#8A877F',
        gold: '#B89B5E',
        // PlotMapper, in the portal's own colours (styles/globals.css): brand
        // green for actions, 600 dark enough for white text.
        pm: { 50: '#f1fcee', 100: '#e8fbe3', 300: '#96eb84', 500: '#23cc01', 600: '#157a02', 700: '#106001', navy: '#0e2a4e' },
      },
      fontFamily: {
        display: ['"Playfair Display"', 'serif'],
        body: ['Inter', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
