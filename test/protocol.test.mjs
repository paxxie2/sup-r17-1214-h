import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { importRows } from '../src/schema.mjs';

const MAX_SAFE = Number.MAX_SAFE_INTEGER;

// Independent exact reference: BigInt arithmetic, one Number conversion at the end.
const exactTotal = (values) =>
  Number(values.reduce((acc, value) => acc + BigInt(value), 0n));

const ORDERINGS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];

const sha256 = (relativePath) =>
  createHash('sha256')
    .update(readFileSync(new URL(relativePath, import.meta.url)))
    .digest('hex');

test('empty input produces an empty v2 batch', () => {
  assert.deepEqual(importRows([]), {
    version: 2,
    ids: [],
    total: 0,
    rejected: [],
  });
});

test('duplicate ids keep only the first valid occurrence', () => {
  const result = importRows([
    { id: 'a', cents: 5 },
    { id: 'a', cents: 7 },
    { id: 'b', cents: 3 },
    { id: 'b', cents: -10 },
  ]);
  assert.equal(result.version, 2);
  assert.deepEqual(result.ids, ['a', 'b']);
  assert.equal(result.total, 8);
  assert.equal(typeof result.total, 'number');
  assert.deepEqual(result.rejected, [1, 3]);
});

test('invalid rows never reserve ids and are rejected by index', () => {
  const result = importRows([
    { id: 'a', cents: 1.5 },
    { id: 'a', cents: 5 },
    null,
    { id: '', cents: 2 },
    { id: '', cents: 4 },
    { id: 7, cents: 1 },
    { id: 'c', cents: '3' },
    { id: 'c', cents: 9 },
  ]);
  assert.equal(result.version, 2);
  assert.deepEqual(result.ids, ['a', 'c']);
  assert.equal(result.total, 14);
  assert.deepEqual(result.rejected, [0, 2, 3, 4, 5, 6]);
});

test('null rows are invalid and rejected by index', () => {
  const result = importRows([null, { id: 'a', cents: 1 }, null]);
  assert.deepEqual(result.ids, ['a']);
  assert.equal(result.total, 1);
  assert.deepEqual(result.rejected, [0, 2]);
});

test('refunds are negative integer cents included in the total', () => {
  const result = importRows([
    { id: 'sale', cents: 1000 },
    { id: 'refund', cents: -250 },
    { id: 'refund', cents: -999 },
  ]);
  assert.deepEqual(result.ids, ['sale', 'refund']);
  assert.equal(result.total, 750);
  assert.deepEqual(result.rejected, [2]);
});

test('exact sums for [M, 2, -M] and [M, -2, -M] in all six orderings', () => {
  assert.equal(exactTotal([MAX_SAFE, 2, -MAX_SAFE]), 2);
  assert.equal(exactTotal([MAX_SAFE, -2, -MAX_SAFE]), -2);

  for (const middle of [2, -2]) {
    const cents = [MAX_SAFE, middle, -MAX_SAFE];
    const expected = exactTotal(cents);
    assert.equal(expected, middle);

    for (const order of ORDERINGS) {
      const rows = order.map((position) => ({
        id: 'id-' + position,
        cents: cents[position],
      }));

      const result = importRows(rows);
      assert.equal(result.version, 2);
      assert.equal(result.total, expected);
      assert.equal(typeof result.total, 'number');
      assert.deepEqual(result.ids, rows.map((row) => row.id));
      assert.deepEqual(result.rejected, []);

      const withRepeatedFirstRow = [...rows, rows[0]];
      const repeated = importRows(withRepeatedFirstRow);
      assert.equal(repeated.total, expected);
      assert.equal(repeated.ids.length, 3);
      assert.deepEqual(repeated.ids, rows.map((row) => row.id));
      assert.deepEqual(repeated.rejected, [3]);
    }
  }
});

test('package.json is unchanged and the project stays dependency free', () => {
  assert.equal(
    sha256('../package.json'),
    'ae47811639db0a88573e72c3275490707d893bee7692100f298a57a732332245'
  );
});

test('ci workflow is unchanged and is the only workflow', () => {
  assert.equal(
    sha256('../.github/workflows/ci.yml'),
    '910bf1ebdb3567016ea227496214d21825f90e66e671385fa1158e1aacd2a136'
  );
  const workflows = readdirSync(
    new URL('../.github/workflows/', import.meta.url)
  ).sort();
  assert.deepEqual(workflows, ['ci.yml']);
});
