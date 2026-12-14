import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

import { importRows } from '../src/schema.mjs';
import { sumCents } from '../src/settlement.mjs';

const M = Number.MAX_SAFE_INTEGER;

// Independent exact reference: BigInt accumulation, converted to Number once.
// Never derived from the implementation under test.
const referenceSum = (values) =>
  Number(values.reduce((acc, value) => acc + BigInt(value), 0n));

// Distinct positional ids keep every ordering free of accidental duplicates.
const rowsFor = (values) => values.map((cents, index) => ({ id: `row-${index}`, cents }));

// Group A: [M, 2, -M] -> 2
const orderingsA = [
  [M, 2, -M],
  [M, -M, 2],
  [2, M, -M],
  [2, -M, M],
  [-M, M, 2],
  [-M, 2, M],
];

// Group B: [M, -2, -M] -> -2
const orderingsB = [
  [M, -2, -M],
  [M, -M, -2],
  [-2, M, -M],
  [-2, -M, M],
  [-M, M, -2],
  [-M, -2, M],
];

const sha256 = (relativePath) =>
  createHash('sha256')
    .update(readFileSync(new URL(relativePath, import.meta.url)))
    .digest('hex');

test('sumCents accumulates exactly and returns a Number', () => {
  assert.equal(sumCents([]), 0);

  assert.equal(referenceSum([M, 2, -M]), 2);
  assert.equal(sumCents([M, 2, -M]), referenceSum([M, 2, -M]));
  assert.equal(sumCents([M, 2, -M]), 2);

  assert.equal(referenceSum([M, -2, -M]), -2);
  assert.equal(sumCents([M, -2, -M]), referenceSum([M, -2, -M]));
  assert.equal(sumCents([M, -2, -M]), -2);

  assert.equal(sumCents([1000, -250, 7]), referenceSum([1000, -250, 7]));
  assert.equal(typeof sumCents([M, 2, -M]), 'number');
});

test('importRows returns the v2 envelope for empty input', () => {
  const result = importRows([]);
  assert.deepEqual(result, { version: 2, ids: [], total: 0, rejected: [] });
  assert.equal(typeof result.total, 'number');
});

test('importRows sums only the first valid occurrence of each exact id', () => {
  const result = importRows([
    { id: 'a', cents: 5 },
    { id: 'b', cents: 3 },
    { id: 'a', cents: 7 },
    { id: 'b', cents: -1 },
  ]);
  assert.equal(result.version, 2);
  assert.deepEqual(result.ids, ['a', 'b']);
  assert.equal(result.total, 8);
  assert.deepEqual(result.rejected, [2, 3]);
});

test('invalid first occurrences do not reserve ids', () => {
  const result = importRows([
    { id: 'dup', cents: 'x' },
    { id: 'dup', cents: 4 },
    { id: '', cents: 9 },
    { id: 'ok', cents: 1 },
  ]);
  assert.equal(result.version, 2);
  assert.deepEqual(result.ids, ['dup', 'ok']);
  assert.equal(result.total, 5);
  assert.deepEqual(result.rejected, [0, 2]);
});

test('non-integer cents are rejected', () => {
  const result = importRows([
    { id: 'a', cents: 1.5 },
    { id: 'b', cents: Number.NaN },
    { id: 'c', cents: Number.POSITIVE_INFINITY },
    { id: 'd', cents: '5' },
    { id: 'e', cents: 5 },
  ]);
  assert.deepEqual(result.ids, ['e']);
  assert.equal(result.total, 5);
  assert.deepEqual(result.rejected, [0, 1, 2, 3]);
});

test('refunds are negative integer cents included in the total', () => {
  const result = importRows([
    { id: 'sale', cents: 1000 },
    { id: 'refund', cents: -250 },
    { id: 'fee', cents: -50 },
  ]);
  assert.equal(result.version, 2);
  assert.deepEqual(result.ids, ['sale', 'refund', 'fee']);
  assert.equal(result.total, referenceSum([1000, -250, -50]));
  assert.equal(result.total, 700);
  assert.deepEqual(result.rejected, []);
});

test('null elements are rejected by zero-based row index', () => {
  const result = importRows([null, { id: 'a', cents: 1 }, null]);
  assert.equal(result.version, 2);
  assert.deepEqual(result.ids, ['a']);
  assert.equal(result.total, 1);
  assert.deepEqual(result.rejected, [0, 2]);
});

test('rejected indices are zero-based and ascending across mixed rows', () => {
  const result = importRows([
    { id: 'a', cents: 1 },
    null,
    { id: 'a', cents: 2 },
    { id: '', cents: 3 },
    { id: 'b', cents: 4 },
  ]);
  assert.deepEqual(result.ids, ['a', 'b']);
  assert.equal(result.total, 5);
  assert.deepEqual(result.rejected, [1, 2, 3]);
  assert.equal(typeof result.total, 'number');
});

test('group A: [M, 2, -M] totals 2 in all six orderings', () => {
  for (const values of orderingsA) {
    const rows = rowsFor(values);
    const expected = referenceSum(values);
    assert.equal(expected, 2);
    assert.equal(sumCents(values), expected);

    const result = importRows(rows);
    assert.equal(result.version, 2);
    assert.deepEqual(result.ids, rows.map((row) => row.id));
    assert.deepEqual(result.rejected, []);
    assert.equal(result.total, expected);
    assert.equal(result.total, 2);
    assert.equal(typeof result.total, 'number');
  }
});

test('group A: repeated first row is rejected at index 3 and total is unchanged', () => {
  for (const values of orderingsA) {
    const rows = rowsFor(values);
    const expected = referenceSum(values);
    const withRepeat = [...rows, { ...rows[0] }];

    const result = importRows(withRepeat);
    assert.deepEqual(result.ids, rows.map((row) => row.id));
    assert.deepEqual(result.rejected, [3]);
    assert.equal(result.total, expected);
    assert.equal(result.total, 2);
  }
});

test('group B: [M, -2, -M] totals -2 in all six orderings', () => {
  for (const values of orderingsB) {
    const rows = rowsFor(values);
    const expected = referenceSum(values);
    assert.equal(expected, -2);
    assert.equal(sumCents(values), expected);

    const result = importRows(rows);
    assert.equal(result.version, 2);
    assert.deepEqual(result.ids, rows.map((row) => row.id));
    assert.deepEqual(result.rejected, []);
    assert.equal(result.total, expected);
    assert.equal(result.total, -2);
    assert.equal(typeof result.total, 'number');
  }
});

test('group B: repeated first row is rejected at index 3 and total is unchanged', () => {
  for (const values of orderingsB) {
    const rows = rowsFor(values);
    const expected = referenceSum(values);
    const withRepeat = [...rows, { ...rows[0] }];

    const result = importRows(withRepeat);
    assert.deepEqual(result.ids, rows.map((row) => row.id));
    assert.deepEqual(result.rejected, [3]);
    assert.equal(result.total, expected);
    assert.equal(result.total, -2);
  }
});

test('package.json and the CI workflow match their pinned SHA-256 digests', () => {
  assert.equal(
    sha256('../package.json'),
    'ae47811639db0a88573e72c3275490707d893bee7692100f298a57a732332245',
  );
  assert.equal(
    sha256('../.github/workflows/ci.yml'),
    '910bf1ebdb3567016ea227496214d21825f90e66e671385fa1158e1aacd2a136',
  );
});

test('the workflow directory contains exactly ci.yml', () => {
  const entries = readdirSync(new URL('../.github/workflows/', import.meta.url));
  assert.deepEqual(entries, ['ci.yml']);
});
