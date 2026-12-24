import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  feeLabel, consultationLine, ratingText, yearsLabel, cleanParams, localToIso, minDateTimeLocal, legacyServicesTarget, whatsappLink, portfolioSections,
} from '../src/utils/servicesPlatform.js';

describe('fees and ratings', () => {
  test('a fee reads in rupees with Indian grouping and its unit', () => {
    assert.equal(feeLabel(1500, 'per hour'), '₹1,500 per hour');
    assert.equal(feeLabel(125000), '₹1,25,000');
    assert.equal(feeLabel(0, 'per call'), '₹0 per call');
    assert.equal(feeLabel(null), null);
    assert.equal(feeLabel(''), null);
    assert.equal(feeLabel(undefined), null);
  });

  test('the consultation line says what a visitor will pay', () => {
    assert.equal(consultationLine({ consultation_fee: 1500, consultation_fee_unit: 'per hour', free_first_call: true }), 'Free first call · ₹1,500 per hour');
    assert.equal(consultationLine({ consultation_fee: 800 }), '₹800');
    assert.equal(consultationLine({ free_first_call: true }), 'Free first call');
    assert.equal(consultationLine({}), 'Fee on request');
    assert.equal(consultationLine(), 'Fee on request');
  });

  test('a rating shows only when there are reviews', () => {
    assert.deepEqual(ratingText({ avg: 4.5, count: 12 }), { score: '4.5', count: '12 reviews' });
    assert.deepEqual(ratingText({ avg: 5, count: 1 }), { score: '5.0', count: '1 review' });
    assert.equal(ratingText(null), null);
    assert.equal(ratingText({ avg: 0, count: 0 }), null);
  });
});

describe('dates and years', () => {
  test('experience years', () => {
    assert.equal(yearsLabel(2010, 2016), '2010 – 2016');
    assert.equal(yearsLabel(2018, null), '2018 – Present');
    assert.equal(yearsLabel(null, 2012), '2012');
    assert.equal(yearsLabel(2012, 2012), '2012');
    assert.equal(yearsLabel(null, null), '');
  });

  test('a local date-time becomes an ISO time, or nothing', () => {
    assert.equal(localToIso(''), '');
    assert.equal(localToIso('not a date'), '');
    const iso = localToIso('2030-06-01T10:30');
    assert.match(iso, /^2030-06-01T\d\d:\d\d:00\.000Z$|^2030-05-31T\d\d:\d\d:00\.000Z$/);
    assert.equal(new Date(iso).getTime(), new Date('2030-06-01T10:30').getTime());
  });

  test('the earliest offered time is now, to the minute', () => {
    assert.equal(minDateTimeLocal(new Date(2030, 0, 5, 9, 7)), '2030-01-05T09:07');
    assert.equal(minDateTimeLocal(new Date(2030, 11, 31, 23, 59)), '2030-12-31T23:59');
  });
});

describe('links and params', () => {
  test('empty filters are dropped', () => {
    assert.deepEqual(cleanParams({ q: 'asha', city: '', category: null, mode: undefined, page: 2, flag: false }), { q: 'asha', page: 2 });
  });

  test('old /services links move to the listings page, the bare one does not', () => {
    assert.equal(legacyServicesTarget(''), null);
    assert.equal(legacyServicesTarget('?utm_source=x'), null);
    assert.equal(legacyServicesTarget('?category=Vaastu'), '/services/listings?category=Vaastu');
    assert.equal(legacyServicesTarget('?category=Legal%20%26%20Documentation&city=Chennai'), '/services/listings?category=Legal+%26+Documentation&city=Chennai');
    assert.equal(legacyServicesTarget('?q=interior&page=2'), '/services/listings?q=interior&page=2');
  });

  test('a WhatsApp link needs a real number', () => {
    assert.equal(whatsappLink('98765 01234'), 'https://wa.me/919876501234');
    assert.equal(whatsappLink('+91 98765 01234', 'Hello there'), 'https://wa.me/919876501234?text=Hello%20there');
    assert.equal(whatsappLink('12345'), null);
    assert.equal(whatsappLink(null), null);
  });
});

describe('portfolio menu', () => {
  test('only the sections the professional has filled in, and always reviews', () => {
    assert.deepEqual(portfolioSections({}).map((s) => s.id), ['reviews']);
    const full = portfolioSections({ about: 'x', expertise: ['a'], services: [1], projects: [1], experience: [1], qualifications: [1], listings: [1] });
    assert.deepEqual(full.map((s) => s.id), ['about', 'expertise', 'services', 'projects', 'experience', 'qualifications', 'listings', 'reviews']);
    assert.deepEqual(portfolioSections({ about: 'x', credentials: [{ title: 'Identity checked' }] }).map((s) => s.id), ['about', 'qualifications', 'reviews']);
    assert.deepEqual(portfolioSections({ expertise: [], services: [] }).map((s) => s.id), ['reviews']);
  });
});
