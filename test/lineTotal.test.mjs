import assert from 'node:assert/strict';
import test from 'node:test';
import { lineTotal } from '../src/math.mjs';

test('lineTotal multiplies units by price', () => {
  assert.equal(lineTotal(3, 12), 36);
});

test('lineTotal returns zero for zero units or zero price', () => {
  assert.equal(lineTotal(0, 12), 0);
  assert.equal(lineTotal(12, 0), 0);
  assert.equal(lineTotal(0, 0), 0);
});

test('lineTotal is exact for larger safe-integer products', () => {
  const units = 1234567;
  const price = 7654321;
  // Independent exact reference, not derived from the implementation.
  const expected = Number(BigInt(units) * BigInt(price));
  assert.ok(Number.isSafeInteger(expected));
  assert.equal(lineTotal(units, price), expected);
});
