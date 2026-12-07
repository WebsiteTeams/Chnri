import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { carouselPages } from '../src/utils/carousel.js';

// four cards of 282px with 24px gaps in a 1200px track
const track = (cards, scrollLeft = 0) => ({ clientWidth: 1200, scrollWidth: cards * 282 + (cards - 1) * 24, scrollLeft });

describe('carousel pages', () => {
  test('no controls when everything fits', () => {
    assert.equal(carouselPages(track(4), 24).count, 1);
    assert.equal(carouselPages({ clientWidth: 0, scrollWidth: 0, scrollLeft: 0 }).count, 1);
  });

  test('full and part pages', () => {
    assert.equal(carouselPages(track(8), 24).count, 2);
    assert.equal(carouselPages(track(5), 24).count, 2);
    assert.equal(carouselPages(track(9), 24).count, 3);
  });

  test('position, including a short last page and fractional pixels', () => {
    assert.deepEqual(carouselPages(track(5), 24), { count: 2, page: 0, atStart: true, atEnd: false });
    const end = track(5).scrollWidth - 1200;
    assert.deepEqual(carouselPages(track(5, end - 0.5), 24), { count: 2, page: 1, atStart: false, atEnd: true });
    assert.equal(carouselPages(track(9, 1224), 24).page, 1);
  });
});
