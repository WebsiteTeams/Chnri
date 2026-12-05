// The builder's logic: documents, undo/redo, autosave and draft recovery.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/microsite/builder/document.js';
import { createHistory, record, undo, redo, canUndo, canRedo, HISTORY_LIMIT } from '../src/microsite/builder/history.js';
import { createAutosave } from '../src/microsite/builder/autosave.js';
import { writeBackup, findRecoverable, clearBackup } from '../src/microsite/builder/backup.js';
import { isSafeUrl } from '../src/utils/safeUrl.js';

const server = () => ({
  microsite: { theme: { primaryColor: '#111111' }, navbar: { items: [] } },
  sections: [
    { id: 'a', sectionType: 'hero', isVisible: true, sectionData: { title: 'A' }, settings: { tone: 'light', images: ['x.jpg'], height: 'tall' } },
    { id: 'b', sectionType: 'faq', sectionData: { items: [{ question: 'q' }] }, settings: { tone: 'dark' } },
  ],
});
const ids = (doc) => doc.sections.map((s) => s._localId);
const types = (doc) => doc.sections.map((s) => s.sectionType);

describe('document operations', () => {
  test('add, delete, reorder, hide and edit return new documents', () => {
    const doc = D.fromServer(server());
    const [a, b] = ids(doc);
    assert.deepEqual(types(D.addSection(doc, 'footer', {})), ['hero', 'faq', 'footer']);
    assert.deepEqual(types(D.removeSection(doc, a)), ['faq']);
    assert.deepEqual(types(D.moveSection(doc, b, a)), ['faq', 'hero']);
    assert.equal(D.toggleVisible(doc, a).sections[0].isVisible, false);
    assert.equal(D.patchData(doc, a, { title: 'New' }).sections[0].sectionData.title, 'New');
    assert.equal(D.patchTheme(doc, { primaryColor: '#222222' }).theme.primaryColor, '#222222');
    assert.equal(D.patchNavbar(doc, { ctaLabel: 'Go' }).navbar.ctaLabel, 'Go');
    assert.deepEqual(types(doc), ['hero', 'faq'], 'the original is untouched');
    assert.equal(doc.sections[0].sectionData.title, 'A');
  });

  test('the last section cannot be removed', () => {
    const doc = D.removeSection(D.fromServer(server()), 'nope');
    const one = D.removeSection(doc, ids(doc)[0]);
    assert.equal(D.removeSection(one, ids(one)[0]), one);
  });

  test('a duplicate sits after its original, with its own id and no shared data', () => {
    const doc = D.fromServer(server());
    const next = D.duplicateSection(doc, ids(doc)[1]);
    assert.deepEqual(types(next), ['hero', 'faq', 'faq']);
    assert.equal(new Set(ids(next)).size, 3);
    next.sections[2].sectionData.items[0].question = 'changed';
    assert.equal(next.sections[1].sectionData.items[0].question, 'q');
  });

  test('styles paste fully onto the same type, only shared settings onto others, never pictures', () => {
    let doc = D.fromServer(server());
    doc = D.addSection(doc, 'hero', {});
    const [hero, faq, other] = ids(doc);
    const style = D.copyStyle(doc.sections[0]);
    assert.equal(style.settings.images, undefined);
    assert.deepEqual(D.pasteStyle(doc, other, style).sections[2].settings, { tone: 'light', height: 'tall' });
    assert.deepEqual(D.pasteStyle(doc, faq, style).sections[1].settings, { tone: 'light' });
    assert.deepEqual(doc.sections.find((s) => s._localId === hero).settings.images, ['x.jpg']);
  });

  test('what is saved carries order and visibility but none of the local ids', () => {
    const payload = D.toPayload(D.fromServer(server()));
    assert.deepEqual(payload.sections.map((s) => s.sectionOrder), [0, 1]);
    assert.ok(!JSON.stringify(payload).includes('_localId'));
  });
});

describe('undo and redo', () => {
  test('steps back and forward; a new edit drops the redo list', () => {
    let h = createHistory(1);
    assert.equal(canUndo(h), false);
    h = record(h, 2); h = record(h, 3);
    h = undo(h); assert.equal(h.present, 2);
    h = undo(h); assert.equal(h.present, 1);
    assert.equal(undo(h), h);
    h = redo(h); assert.equal(h.present, 2);
    h = record(h, 9);
    assert.equal(canRedo(h), false);
    assert.equal(undo(h).present, 2);
  });

  test('typing in one field is one step; a pause or another field starts a new one', () => {
    let h = createHistory('');
    h = record(h, 'a', { key: 't', now: 1000 });
    h = record(h, 'ab', { key: 't', now: 1200 });
    h = record(h, 'abc', { key: 't', now: 1400 });
    assert.equal(h.past.length, 1);
    h = record(h, 'abcd', { key: 't', now: 9000 });
    h = record(h, 'abcde', { key: 'other', now: 9100 });
    assert.equal(h.past.length, 3);
  });

  test('the list is capped', () => {
    let h = createHistory(0);
    for (let i = 1; i <= HISTORY_LIMIT + 20; i += 1) h = record(h, i);
    assert.equal(h.past.length, HISTORY_LIMIT);
  });
});

describe('autosave', () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const failure = (status, message = 'no') => Object.assign(new Error(message), { response: status ? { status, data: { message } } : undefined });
  function rig({ behaviour = [] } = {}) {
    const calls = [];
    const states = [];
    let active = 0; let most = 0;
    const saver = createAutosave({
      revision: 0, delay: 10, retryDelays: [15],
      onState: (s) => states.push(s.state),
      save: async (doc, revision) => {
        calls.push({ doc, revision });
        active += 1; most = Math.max(most, active);
        await wait(20);
        active -= 1;
        const planned = behaviour.shift();
        if (planned) throw planned;
        return { revision: revision + 1 };
      },
    });
    return { saver, calls, states, most: () => most };
  }

  test('a burst of edits becomes one save of the newest version', async () => {
    const r = rig();
    ['a', 'b', 'c'].forEach((d) => r.saver.change(d));
    await wait(80);
    assert.deepEqual(r.calls, [{ doc: 'c', revision: 0 }]);
    assert.equal(r.saver.isDirty(), false);
    assert.equal(r.states.at(-1), 'saved');
  });

  test('edits during a save follow it, one request at a time, on the new revision', async () => {
    const r = rig();
    r.saver.change('first');
    await wait(15);
    r.saver.change('second');
    await r.saver.flush();
    assert.deepEqual(r.calls, [{ doc: 'first', revision: 0 }, { doc: 'second', revision: 1 }]);
    assert.equal(r.most(), 1);
    assert.equal(r.saver.getRevision(), 2);
  });

  test('a lost connection is reported and retried until it works', async () => {
    const r = rig({ behaviour: [failure(undefined), failure(503)] });
    r.saver.change('x');
    await wait(200);
    assert.equal(r.calls.length, 3);
    assert.ok(r.states.includes('error'));
    assert.equal(r.states.at(-1), 'saved');
  });

  test('a rejected value is not retried until the next edit', async () => {
    const r = rig({ behaviour: [failure(422, 'bad link')] });
    r.saver.change('x');
    await wait(100);
    assert.equal(r.calls.length, 1);
    assert.equal(r.saver.isDirty(), true);
    r.saver.change('fixed');
    await r.saver.flush();
    assert.equal(r.saver.isDirty(), false);
  });

  test('after a conflict nothing more is sent and flush refuses', async () => {
    const r = rig({ behaviour: [failure(409, 'changed elsewhere')] });
    r.saver.change('x');
    await wait(60);
    r.saver.change('y');
    await wait(60);
    assert.equal(r.calls.length, 1);
    assert.equal(r.states.at(-1), 'conflict');
    await assert.rejects(r.saver.flush(), /changed elsewhere/);
  });
});

describe('draft recovery', () => {
  const memory = () => {
    const map = new Map();
    return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
  };
  const payload = (title) => ({ sections: [{ sectionType: 'hero', sectionData: { title } }], theme: { a: 1, b: 2 }, navbar: {} });

  test('unsaved edits are offered back, flagged when the page has moved on', () => {
    const s = memory();
    writeBackup('1', payload('mine'), 3, s);
    assert.equal(findRecoverable('1', payload('server'), 3, s).outdated, false);
    assert.equal(findRecoverable('1', payload('server'), 5, s).outdated, true);
    assert.equal(findRecoverable('2', payload('server'), 3, s), null);
    clearBackup('1', s);
    assert.equal(findRecoverable('1', payload('server'), 3, s), null);
  });

  test('a backup matching the server is dropped, whatever the key order', () => {
    const s = memory();
    writeBackup('1', payload('same'), 1, s);
    const reordered = { navbar: {}, theme: { b: 2, a: 1 }, sections: [{ sectionData: { title: 'same' }, sectionType: 'hero' }] };
    assert.equal(findRecoverable('1', reordered, 2, s), null);
    assert.equal(s.getItem('rni_microsite_draft_1'), null);
  });

  test('unavailable or damaged storage never breaks the builder', () => {
    const broken = { getItem: () => '{not json', setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('blocked'); } };
    assert.equal(writeBackup('1', payload('x'), 0, broken), false);
    assert.equal(findRecoverable('1', payload('y'), 0, broken), null);
    clearBackup('1', broken);
  });
});

describe('link safety', () => {
  test('script and data addresses are rejected, ordinary ones allowed', () => {
    for (const bad of ['javascript:alert(1)', 'JavaScript:x', 'java\nscript:x', 'data:text/html,x', 'vbscript:x']) assert.equal(isSafeUrl(bad), false, bad);
    for (const good of ['', '#ms-enquiry', '/a', 'https://a.example', 'tel:+9144', 'mailto:a@b.co', 'www.example.com']) assert.equal(isSafeUrl(good), true, good);
  });
});
