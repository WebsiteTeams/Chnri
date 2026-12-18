// The small answers the bank auction import screens give before any request.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fileProblem, rupees, MAX_BYTES } from '../src/utils/auctionImport.js';

const file = (name, size = 100) => ({ name, size });

describe('fileProblem', () => {
  test('accepts .xlsx and .csv, in any case', () => {
    assert.equal(fileProblem(file('auctions.xlsx')), '');
    assert.equal(fileProblem(file('AUCTIONS.CSV')), '');
  });
  test('refuses other types, empty files, oversized files and no file', () => {
    assert.match(fileProblem(file('a.xls')), /\.xlsx|\.csv/);
    assert.match(fileProblem(file('a.pdf')), /\.xlsx|\.csv/);
    assert.match(fileProblem(file('a.csv.exe')), /\.xlsx|\.csv/);
    assert.match(fileProblem(file('a.csv', 0)), /empty/);
    assert.match(fileProblem(file('a.csv', MAX_BYTES + 1)), /5 MB/);
    assert.match(fileProblem(null), /Choose/);
  });
});

describe('rupees', () => {
  test('formats amounts the Indian way and leaves other text alone', () => {
    assert.equal(rupees('5000000'), '₹50,00,000');
    assert.equal(rupees('₹5,00,000'), '₹5,00,000');
    assert.equal(rupees('lots'), 'lots');
    assert.equal(rupees(''), '—');
  });
});
