import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categoriesFor, canEdit, parseTags, articlePath, articleBlocks, FILTERS } from '../src/utils/community.js';
import { isPrivatePath, article } from '../src/seo/seo.js';

test('only administrators can choose Announcements, and only that', () => {
  assert.deepEqual(categoriesFor(true).map(([k]) => k), ['announcement']);
  assert.equal(categoriesFor(false).some(([k]) => k === 'announcement'), false);
  assert.equal(FILTERS.length, 7);
});

test('only your own open posts can be edited', () => {
  assert.equal(canEdit({ mine: true, status: 'changes_requested' }), true);
  assert.equal(canEdit({ mine: true, status: 'rejected' }), false);
  assert.equal(canEdit({ mine: false, status: 'approved' }), false);
});

test('tags are read from commas, spaces and hashes', () => {
  assert.deepEqual(parseTags('#Chennai, plots  resale, chennai'), ['chennai', 'plots', 'resale']);
  assert.deepEqual(parseTags('  '), []);
});

test('community pages are never indexed', () => {
  assert.equal(isPrivatePath('/community'), true);
  assert.equal(isPrivatePath('/community/post/abc'), true);
});

test('articles have readable, indexable addresses', () => {
  assert.equal(articlePath({ id: 'a1', title: 'Patta & Chitta: a Guide!' }), '/community/article/patta-chitta-a-guide-a1');
  assert.equal(isPrivatePath('/community/article/x-a1'), false);
  assert.deepEqual(articleBlocks('Intro\n\n## First\nOne\nTwo').map((b) => [b.heading, b.text]), [[false, 'Intro'], [true, 'First'], [false, 'One\nTwo']]);
  const seo = article({ title: 'A guide', content: '## Start\nWhat it proves.', published_at: '2026-12-18', author: { name: 'Meena' } }, { path: '/community/article/a-guide-a1', cover: '' });
  assert.equal(seo.description, 'Start What it proves.');
  assert.equal(seo.jsonLd['@type'], 'Article');
  assert.ok(seo.canonical.endsWith('/community/article/a-guide-a1'));
});
