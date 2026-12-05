import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_WORKBOOK_BYTES, bhkMixText, filterUnits, matchFiles, workbookProblem } from '../src/utils/bulkImport.js';

test('only a reasonably sized .xlsx is sent for checking', () => {
  assert.equal(workbookProblem({ name: 'Listings.XLSX', size: 2000 }), '');
  for (const bad of [null, { name: 'a.csv', size: 10 }, { name: 'a.xlsm', size: 10 }, { name: 'a.xlsx', size: 0 }, { name: 'a.xlsx', size: MAX_WORKBOOK_BYTES + 1 }]) {
    assert.notEqual(workbookProblem(bad), '');
  }
});

test('chosen files are matched by name to the files still awaited', () => {
  const items = [
    { id: 1, file_name: 'Front.jpg', status: 'awaiting' },
    { id: 2, file_name: 'front.jpg', status: 'awaiting' },
    { id: 3, file_name: 'deed.pdf', status: 'attached' },
  ];
  const { pairs, unmatched } = matchFiles(items, [{ name: 'front.JPG' }, { name: 'deed.pdf' }, { name: 'other.png' }]);
  assert.deepEqual(pairs.map((p) => p.item.id), [1, 2]);
  assert.deepEqual(unmatched.map((f) => f.name), ['deed.pdf', 'other.png']);
});

test('units are filtered by BHK, floor, availability, amount and area', () => {
  const units = [
    { id: 'a', bhk: 3, floor_no: 0, availability: 'available', price: 100, rent: 5, built_up_area: 1400 },
    { id: 'b', bhk: 4, floor_no: 4, availability: 'sold', price: 200, rent: 9, built_up_area: 1900 },
  ];
  const ids = (f, purpose = 'sale') => filterUnits(units, f, purpose).map((u) => u.id).join('');
  assert.equal(ids({}), 'ab');
  assert.equal(ids({ bhk: '4' }), 'b');
  assert.equal(ids({ floor: '0' }), 'a');
  assert.equal(ids({ availability: 'sold' }), 'b');
  assert.equal(ids({ maxPrice: '150' }), 'a');
  assert.equal(ids({ minPrice: '8' }, 'rent'), 'b');
  assert.equal(ids({ minArea: '1500', maxArea: '2000' }), 'b');
  assert.equal(bhkMixText([{ bhk: 3, count: 2 }, { bhk: 4, count: 2 }]), '2 × 3 BHK, 2 × 4 BHK');
});
