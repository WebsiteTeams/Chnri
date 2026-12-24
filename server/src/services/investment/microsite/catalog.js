// What an investment microsite may contain.
//
// A microsite changes how an opportunity is PRESENTED. It never holds a money
// amount, a percentage, a model, a repayment or exit term, a risk disclosure, a
// verification status or a file: those are read live from the approved
// opportunity at render time ("bound" sections). Every section has a strict
// schema — unknown keys are rejected, so there is nowhere to put CSS, script,
// raw HTML or an address.
const { z } = require('zod');

const t = (max) => z.string().trim().max(max);
const heading = (d) => t(80).default(d);
const bool = (d) => z.boolean().default(d);

// A small safe block model for body text (rendered as plain text by the page).
const block = z.object({
  kind: z.enum(['heading', 'paragraph', 'list']),
  text: t(1500).default(''),
  items: z.array(t(200)).max(12).default([]),
}).strict();

const SECTIONS = {
  hero: {
    letter: 'A', label: 'Hero banner', bound: ['title', 'location', 'model badge', 'verified badge'],
    layouts: ['full', 'split', 'minimal'],
    content: z.object({ headline: t(120).default(''), subheadline: t(240).default(''), image: t(200).default(''), showBadges: bool(true), ctaLabel: t(30).default('Express interest') }).strict(),
  },
  overview: {
    letter: 'B', label: 'Investment overview', mandatory: true, bound: ['investment required', 'minimum / maximum', 'duration', 'closing date', 'model'],
    layouts: ['cards', 'table'],
    content: z.object({ heading: heading('Investment overview'), intro: t(600).default(''), highlights: z.array(z.object({ label: t(40), text: t(160) }).strict()).max(6).default([]) }).strict(),
  },
  gallery: {
    letter: 'C', label: 'Gallery', repeatable: true, bound: ['images and videos of the listing'],
    layouts: ['grid', 'masonry', 'carousel', 'featured'],
    content: z.object({ heading: heading('Gallery'), images: z.array(t(200)).max(12).default([]), captions: z.record(z.string(), t(120)).default({}), showVideos: bool(true) }).strict(),
  },
  projectOverview: {
    letter: 'D', label: 'Project overview', repeatable: true, bound: ['category', 'project status', 'project value'],
    layouts: ['single', 'two-column'],
    content: z.object({ heading: heading('About the project'), blocks: z.array(block).max(20).default([]) }).strict(),
  },
  structure: {
    letter: 'E', label: 'Investment model and terms', mandatory: true, bound: ['model', 'share / rate', 'return frequency', 'definitions'],
    layouts: ['cards', 'table'],
    content: z.object({ heading: heading('How this investment works'), intro: t(400).default(''), explainer: t(600).default('') }).strict(),
  },
  calculator: {
    letter: 'F', label: 'Returns calculator', bound: ['calculation (done by the server)'],
    layouts: ['card', 'wide'],
    content: z.object({ heading: heading('Estimate your return'), intro: t(300).default('') }).strict(),
  },
  financials: {
    letter: 'G', label: 'Financial breakdown', bound: ['project value', 'investment required', 'amounts'],
    layouts: ['cards', 'chart', 'breakdown'],
    content: z.object({ heading: heading('Financial breakdown'), intro: t(400).default('') }).strict(),
  },
  timeline: {
    letter: 'H', label: 'Project timeline', bound: ['project status', 'expected completion'],
    layouts: ['vertical', 'horizontal'],
    content: z.object({
      heading: heading('Project timeline'),
      showProgress: bool(false), // a bar of how many of the milestones below are marked done
      items: z.array(z.object({ label: t(80).min(1), date: t(10).regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Use a date like 2027-03-31').default(''), description: t(300).default(''), state: z.enum(['done', 'current', 'upcoming']).default('upcoming') }).strict()).max(12).default([]),
    }).strict(),
  },
  location: {
    letter: 'I', label: 'Location', bound: ['city', 'locality', 'address', 'map'],
    layouts: ['map-first', 'text-first'],
    content: z.object({
      heading: heading('Location'), description: t(800).default(''),
      nearby: z.array(z.object({ name: t(60).min(1), distance: t(30).default(''), kind: z.enum(['transport', 'school', 'hospital', 'shopping', 'work', 'other']).default('other') }).strict()).max(10).default([]),
    }).strict(),
  },
  provider: {
    letter: 'J', label: 'About the provider', bound: ['provider name', 'verified status'],
    layouts: ['card', 'wide'],
    content: z.object({ heading: heading('About the provider'), bio: t(1000).default(''), highlights: z.array(t(100)).max(6).default([]) }).strict(),
  },
  documents: {
    letter: 'K', label: 'Documents', bound: ['files and who may open them'],
    layouts: ['list', 'cards'],
    content: z.object({ heading: heading('Documents'), intro: t(300).default(''), groups: z.array(z.object({ title: t(60).min(1), docs: z.array(t(40)).max(12).default([]) }).strict()).max(6).default([]) }).strict(),
  },
  repayment: {
    letter: 'L', label: 'Repayment and exit', bound: ['repayment conditions', 'exit conditions'],
    layouts: ['cards', 'list'],
    content: z.object({ heading: heading('Repayment and exit'), intro: t(300).default('') }).strict(),
  },
  risk: {
    letter: 'M', label: 'Risk disclosure', mandatory: true, bound: ['risk disclosure text'],
    layouts: ['callout', 'plain'],
    // the provider's own risk text is shown below the approved one, never instead of it
    content: z.object({ heading: heading('Risks to understand'), extraNote: t(800).default('') }).strict(),
  },
  faq: {
    letter: 'N', label: 'Questions and answers', repeatable: true, bound: [],
    layouts: ['accordion', 'list'],
    content: z.object({
      heading: heading('Frequently asked questions'),
      groups: z.array(z.object({ title: t(60).default(''), items: z.array(z.object({ question: t(160).min(1), answer: t(800).min(1) }).strict()).max(15).default([]) }).strict()).max(6).default([]),
    }).strict(),
  },
  disclaimers: {
    letter: '', label: 'Legal disclaimers', mandatory: true, system: true, bound: ['platform disclaimer'],
    layouts: ['plain'],
    content: z.object({}).strict(),
  },
  cta: {
    letter: 'O', label: 'Express interest', mandatory: true, bound: ['the Express interest action'],
    layouts: ['banner', 'card'],
    content: z.object({ heading: heading('Interested in this opportunity?'), text: t(300).default(''), buttonLabel: t(30).default('Express interest') }).strict(),
  },
};

const TYPES = Object.keys(SECTIONS);
// the order a page falls back to when a mandatory section has to be put back
const CANONICAL = ['hero', 'overview', 'gallery', 'projectOverview', 'structure', 'calculator', 'financials', 'timeline', 'location', 'provider', 'documents', 'repayment', 'risk', 'faq', 'disclaimers', 'cta'];
const MANDATORY = TYPES.filter((k) => SECTIONS[k].mandatory);

const settingsSchema = (type) => z.object({
  layout: z.enum(SECTIONS[type].layouts).default(SECTIONS[type].layouts[0]),
  spacing: z.enum(['compact', 'normal', 'spacious']).default('normal'),
  background: z.enum(['default', 'tint', 'dark']).default('default'),
  align: z.enum(['left', 'center']).default('left'),
}).strict();

/* ---------------------------------------------------------------- design */

// Accent colours a provider may pick. Nothing else is accepted.
const ACCENTS = {
  navy: '#0e2a4e', teal: '#0f766e', emerald: '#047857', gold: '#a16207',
  burgundy: '#9f1239', indigo: '#3730a3', slate: '#334155', copper: '#9a3412',
};
const THEMES = {
  'classic-light': { label: 'Classic light', mode: 'light' },
  'modern-light': { label: 'Modern light', mode: 'light' },
  'warm-neutral': { label: 'Warm neutral', mode: 'light' },
  'premium-dark': { label: 'Premium dark', mode: 'dark' },
  'midnight': { label: 'Midnight', mode: 'dark' },
};
const TYPOGRAPHY = ['classic', 'modern', 'editorial', 'compact'];

const designSchema = z.object({
  template: z.enum(['investor-classic', 'data-first', 'story-led', 'minimal', 'custom']).default('investor-classic'),
  theme: z.enum(Object.keys(THEMES)).default('classic-light'),
  accent: z.enum(Object.keys(ACCENTS)).default('navy'),
  typography: z.enum(TYPOGRAPHY).default('modern'),
  buttonStyle: z.enum(['solid', 'outline', 'pill']).default('solid'),
  radius: z.enum(['none', 'sm', 'md', 'lg']).default('md'),
  spacing: z.enum(['compact', 'normal', 'spacious']).default('normal'),
}).strict();

// Templates only choose order and which optional sections are on. Content is
// never touched, so switching template loses nothing.
const TEMPLATES = {
  'investor-classic': { label: 'Investor classic', note: 'Overview first, then terms, numbers and risk.', on: ['hero', 'overview', 'gallery', 'projectOverview', 'structure', 'calculator', 'financials', 'location', 'provider', 'documents', 'repayment', 'risk', 'disclaimers', 'cta'], design: { theme: 'classic-light', accent: 'navy' } },
  'data-first': { label: 'Data first', note: 'Numbers and terms up front for analytical investors.', on: ['hero', 'overview', 'structure', 'financials', 'calculator', 'repayment', 'risk', 'projectOverview', 'gallery', 'location', 'provider', 'documents', 'disclaimers', 'cta'], design: { theme: 'modern-light', accent: 'teal' } },
  'story-led': { label: 'Story led', note: 'Pictures and the project story first.', on: ['hero', 'gallery', 'projectOverview', 'overview', 'location', 'timeline', 'structure', 'financials', 'calculator', 'provider', 'documents', 'repayment', 'risk', 'faq', 'disclaimers', 'cta'], design: { theme: 'warm-neutral', accent: 'copper' } },
  minimal: { label: 'Minimal', note: 'Only what an investor must see.', on: ['hero', 'overview', 'structure', 'risk', 'disclaimers', 'cta'], design: { theme: 'modern-light', accent: 'slate' } },
};

// Suggested wording a provider can insert and then edit. Neutral on purpose: no promises, no addresses.
// (A test runs every starter through the same checks as the provider's own text.)
const STARTERS = {
  faq: [{
    title: 'About this investment',
    items: [
      { question: 'What am I investing in?', answer: 'You would be taking part in the project described on this page, on the terms set out in a written agreement. Read the investment model and terms section carefully.' },
      { question: 'Can I be sure of a return?', answer: 'No. Real estate carries risk and you may lose some or all of the money you invest. Read the risks section before you decide.' },
      { question: 'What happens after I express interest?', answer: 'The provider is told and may contact you. Expressing interest is not a commitment. Nothing is agreed until both sides sign a written agreement.' },
      { question: 'Can I see the documents?', answer: 'Documents the provider chooses to share are visible to approved investors. Ask the provider if you need something that is not listed.' },
    ],
  }],
  timeline: [
    { label: 'Land and approvals', date: '', description: '', state: 'upcoming' },
    { label: 'Foundation', date: '', description: '', state: 'upcoming' },
    { label: 'Structure', date: '', description: '', state: 'upcoming' },
    { label: 'Finishing', date: '', description: '', state: 'upcoming' },
    { label: 'Handover', date: '', description: '', state: 'upcoming' },
  ],
};

module.exports = { STARTERS, SECTIONS, TYPES, CANONICAL, MANDATORY, settingsSchema, ACCENTS, THEMES, TYPOGRAPHY, designSchema, TEMPLATES };
