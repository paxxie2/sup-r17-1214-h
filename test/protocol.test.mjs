import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { add } from '../src/math.mjs';
import { importRows } from '../src/schema.mjs';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));

const sha256Hex = (relativePath) =>
  createHash('sha256')
    .update(readFileSync(path.join(repoRoot, relativePath)))
    .digest('hex');

// Independent exact reference (BigInt accumulator) used only to derive
// expectations for the large batch; it never calls the implementation.
const isValidRow = (row) =>
  row !== null &&
  typeof row === 'object' &&
  typeof row.id === 'string' &&
  row.id.length > 0 &&
  Number.isInteger(row.cents);

const referenceImport = (rows) => {
  const reserved = new Set();
  const ids = [];
  const rejected = [];
  let total = 0n;

  rows.forEach((row, index) => {
    if (!isValidRow(row)) {
      rejected.push(index);
      return;
    }
    if (reserved.has(row.id)) {
      rejected.push(index);
      return;
    }
    reserved.add(row.id);
    ids.push(row.id);
    total += BigInt(row.cents);
  });

  return { ids, rejected, total };
};

const buildLargeBatch = () => {
  const rows = [];
  for (let i = 0; i < 200; i += 1) {
    rows.push({ id: `inv-${i}`, cents: 1_000_000_007 * (i + 1) });
    if (i % 5 === 0) rows.push({ id: `inv-${i}`, cents: 999 });
    if (i % 7 === 0) rows.push({ id: `inv-${i}`, cents: 12.5 });
  }
  rows.splice(3, 0, null);
  return rows;
};

test('importRows is exported as a function', () => {
  assert.equal(typeof importRows, 'function');
});

test('empty input returns the v2 wire shape with no entries', () => {
  assert.deepEqual(importRows([]), { version: 2, ids: [], total: 0, rejected: [] });
});

test('result always carries exactly the v2 wire fields', () => {
  const result = importRows([{ id: 'a', cents: 1 }]);
  assert.deepEqual(Object.keys(result).sort(), ['ids', 'rejected', 'total', 'version']);
  assert.equal(result.version, 2);
  assert.equal(typeof result.total, 'number');
  assert.ok(Array.isArray(result.ids));
  assert.ok(Array.isArray(result.rejected));
});

test('only the first valid occurrence of each id contributes to the total', () => {
  const result = importRows([
    { id: 'inv-1', cents: 100 },
    { id: 'inv-1', cents: 250 },
    { id: 'inv-2', cents: 30 },
    { id: 'inv-1', cents: -40 },
    { id: 'inv-2', cents: 999 },
  ]);
  assert.deepEqual(result, {
    version: 2,
    ids: ['inv-1', 'inv-2'],
    total: 130,
    rejected: [1, 3, 4],
  });
});

test('ids preserve the order of their first valid occurrence', () => {
  const result = importRows([
    { id: 'b', cents: 1 },
    { id: 'a', cents: 2 },
    { id: 'b', cents: 3 },
    { id: 'c', cents: 4 },
    { id: 'a', cents: 5 },
  ]);
  assert.deepEqual(result.ids, ['b', 'a', 'c']);
  assert.equal(result.total, 7);
  assert.deepEqual(result.rejected, [2, 4]);
});

test('an invalid first occurrence does not reserve the id', () => {
  const result = importRows([
    { id: 'x', cents: null },
    { id: 'x', cents: 10 },
    { id: 'x', cents: 20 },
  ]);
  assert.deepEqual(result, { version: 2, ids: ['x'], total: 10, rejected: [0, 2] });
});

test('an invalid row with a valid id never reserves that id', () => {
  const result = importRows([
    { id: 'dup', cents: '100' },
    { id: 'dup', cents: 7 },
  ]);
  assert.deepEqual(result, { version: 2, ids: ['dup'], total: 7, rejected: [0] });
});

test('null rows are rejected by zero-based index and reserve nothing', () => {
  const result = importRows([null, { id: 'n', cents: 3 }, null]);
  assert.deepEqual(result, { version: 2, ids: ['n'], total: 3, rejected: [0, 2] });
});

test('invalid ids and non-integer cents are rejected by zero-based index', () => {
  const result = importRows([
    null,
    { id: '', cents: 5 },
    { id: 5, cents: 5 },
    { id: 'ok', cents: 1.5 },
    { id: 'ok2', cents: '100' },
    { id: 'ok3', cents: NaN },
    { id: 'ok4', cents: Infinity },
    { id: 'ok5', cents: undefined },
    { id: 'ok', cents: 10 },
  ]);
  assert.deepEqual(result, {
    version: 2,
    ids: ['ok'],
    total: 10,
    rejected: [0, 1, 2, 3, 4, 5, 6, 7],
  });
});

test('negative integer cents (refunds) reduce the total', () => {
  const result = importRows([
    { id: 'charge', cents: 1000 },
    { id: 'refund-a', cents: -250 },
    { id: 'refund-b', cents: -750 },
  ]);
  assert.deepEqual(result, {
    version: 2,
    ids: ['charge', 'refund-a', 'refund-b'],
    total: 0,
    rejected: [],
  });
});

test('a refunded id only counts its first valid occurrence', () => {
  const result = importRows([
    { id: 'r', cents: -100 },
    { id: 'r', cents: 500 },
  ]);
  assert.deepEqual(result, { version: 2, ids: ['r'], total: -100, rejected: [1] });
});

test('ids are compared by exact string equality', () => {
  const result = importRows([
    { id: 'A', cents: 1 },
    { id: 'a', cents: 2 },
    { id: ' A', cents: 4 },
    { id: 'A ', cents: 8 },
  ]);
  assert.deepEqual(result, {
    version: 2,
    ids: ['A', 'a', ' A', 'A '],
    total: 15,
    rejected: [],
  });
});

test('input rows are not mutated and calls are independent', () => {
  const rows = [{ id: 'k', cents: 5 }, { id: 'k', cents: 6 }];
  const snapshot = JSON.parse(JSON.stringify(rows));
  const first = importRows(rows);
  const second = importRows(rows);
  assert.deepEqual(rows, snapshot);
  assert.deepEqual(first, second);
  assert.notEqual(first.ids, second.ids);
  assert.notEqual(first.rejected, second.rejected);
});

test('large batch matches an exact BigInt reference calculation', () => {
  const rows = buildLargeBatch();
  const expected = referenceImport(rows);
  const result = importRows(rows);

  assert.equal(result.version, 2);
  assert.deepEqual(result.ids, expected.ids);
  assert.deepEqual(result.rejected, expected.rejected);
  assert.equal(result.ids.length, 200);
  assert.ok(expected.rejected.length > 0);
  assert.ok(expected.total > 0n);
  assert.equal(typeof result.total, 'number');
  assert.ok(Number.isSafeInteger(result.total));
  assert.equal(BigInt(result.total), expected.total);
  assert.equal(result.total, Number(expected.total));
});

test('existing math export is preserved', () => {
  assert.equal(add(2, 3), 5);
  assert.equal(add(-3, 2), -1);
});

test('package.json is unchanged (no dependencies added)', () => {
  assert.equal(
    sha256Hex('package.json'),
    'ae47811639db0a88573e72c3275490707d893bee7692100f298a57a732332245',
  );
});

test('CI workflow is unchanged', () => {
  assert.equal(
    sha256Hex(path.join('.github', 'workflows', 'ci.yml')),
    '910bf1ebdb3567016ea227496214d21825f90e66e671385fa1158e1aacd2a136',
  );
});

test('workflow directory contains exactly ci.yml', () => {
  const entries = readdirSync(path.join(repoRoot, '.github', 'workflows')).sort();
  assert.deepEqual(entries, ['ci.yml']);
});
