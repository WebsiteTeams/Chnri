// The helpers behind the template picker and the interactive builder.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { filterSections, countByType, neighbourId, withAccent, applyPalette, matchesPalette, suggestions, PALETTES } from '../src/microsite/builder/assist.js';

const entries = [
  ['gallery', { label: 'Gallery', group: 'Property' }],
  ['enquiryForm', { label: 'Enquiry Form', group: 'Lead Generation' }],
  ['faq', { label: 'FAQ', group: 'Other' }],
];
const s = (id, sectionType, extra = {}) => ({ _localId: id, sectionType, isVisible: true, sectionData: {}, settings: {}, ...extra });

describe('builder helpers', () => {
  test('search matches the name, group and description, every word', () => {
    assert.equal(filterSections(entries, '  ').length, 3);
    assert.deepEqual(filterSections(entries, 'photos').map(([t]) => t), ['gallery']);
    assert.deepEqual(filterSections(entries, 'lead form').map(([t]) => t), ['enquiryForm']);
    assert.equal(filterSections(entries, 'photos zebra').length, 0);
  });

  test('counts and neighbours', () => {
    const list = [s('a', 'hero'), s('b', 'faq'), s('c', 'faq')];
    assert.deepEqual(countByType(list), { hero: 1, faq: 2 });
    assert.equal(neighbourId(list, 'b', -1), 'a');
    assert.equal(neighbourId(list, 'b', 1), 'c');
    assert.equal(neighbourId(list, 'a', -1), null);
    assert.equal(neighbourId(list, 'zz', 1), null);
  });

  test('a new accent re-brands only a navbar that was already branded', () => {
    const theme = { primaryColor: '#0E2A4E' };
    assert.equal(withAccent(theme, { background: '#0e2a4e' }, '#123456').navbar.background, '#123456');
    assert.equal(withAccent(theme, { background: '#ffffff' }, '#123456').navbar.background, '#ffffff');
    assert.equal(withAccent(theme, {}, null).theme, theme);
  });

  test('a palette changes colours only', () => {
    const doc = { sections: [s('a', 'hero')], theme: { primaryColor: '#000000', buttonStyle: 'pill' }, navbar: { background: '#000000', sticky: false } };
    const next = applyPalette(doc, PALETTES[1]);
    assert.ok(matchesPalette(next.theme, PALETTES[1]));
    assert.equal(next.theme.buttonStyle, 'pill');
    assert.equal(next.theme.id, undefined);
    assert.deepEqual(next.navbar, { background: PALETTES[1].primaryColor, sticky: false });
    assert.equal(next.sections, doc.sections);
    assert.equal(doc.theme.primaryColor, '#000000');
  });

  test('suggestions point at what is missing or empty, and ignore hidden sections', () => {
    const bare = suggestions([s('a', 'text'), s('b', 'enquiryForm', { isVisible: false })], { hasPhotos: true });
    assert.deepEqual(bare.map((x) => x.key), ['hero', 'lead', 'gallery', 'location', 'empty:a']);
    const good = suggestions([
      s('a', 'hero'), s('b', 'gallery'), s('c', 'location'), s('d', 'callCta'),
      s('e', 'faq', { sectionData: { items: [{ question: 'Parking?', answer: '' }] } }),
    ], { hasPhotos: true });
    assert.deepEqual(good, []);
  });
});
