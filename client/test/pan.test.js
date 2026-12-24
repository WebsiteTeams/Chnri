import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPan, cleanPanInput } from '../src/utils/pan.js';

test('empty is allowed, a real PAN is valid', () => {
  assert.equal(checkPan('').ok, true);
  assert.equal(checkPan('   ').state, 'empty');
  assert.deepEqual([checkPan('ABCPE1234F').ok, checkPan('abcpe1234f').state], [true, 'valid']);
  for (const c of 'PCHFATBLJG') assert.equal(checkPan(`ABC${c}E1234F`).ok, true, c);
});

test('wrong structure or holder letter is refused', () => {
  for (const bad of ['ABCDE1234F', 'ABC1E1234F', 'ABCPE12345', '1234567890', 'ABCPE1234FG']) {
    const r = checkPan(bad);
    assert.equal(r.ok, false, bad);
    assert.ok(r.message);
  }
});

test('short input is incomplete, not invalid', () => {
  assert.equal(checkPan('ABCP').state, 'incomplete');
  assert.match(checkPan('ABCP').message, /10-character/);
});

test('typing is uppercased, spaceless and capped at 10', () => {
  assert.equal(cleanPanInput('abc pe1234fxyz'), 'ABCPE1234F');
});
