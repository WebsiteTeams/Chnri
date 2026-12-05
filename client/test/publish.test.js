import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timeline } from '../src/components/property/lifecycle.js';

const states = (...args) => timeline(...args).map((s) => s.state).join(' ');

test('approval and publication are separate steps on the progress line', () => {
  assert.equal(states('pending', 'draft', 'unpublished'), 'done now todo todo');
  assert.equal(states('approved', 'draft', 'unpublished'), 'done done now todo');
  assert.equal(states('approved', 'ready_to_publish', 'published'), 'done done done now');
  assert.equal(states('approved', 'published', 'published'), 'done done done done');
  assert.equal(states('rejected', 'draft', 'unpublished'), 'done bad todo todo');
});
