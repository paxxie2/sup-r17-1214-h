import { sumCents } from './settlement.mjs';

// v2 batch import wire protocol (in-process ES module contract).
//
// A row is valid when it is a non-null object whose id is a nonempty string
// (exact string identity, no trimming) and whose cents is an integer Number.
// Only accepted rows reserve an id, so invalid rows never reserve ids.
const isValidRow = (row) =>
  row !== null &&
  typeof row === 'object' &&
  typeof row.id === 'string' &&
  row.id.length > 0 &&
  Number.isInteger(row.cents);

// rows is always an array; only element-level validation is applied.
// Returns { version: 2, ids, total, rejected } where ids keeps the order of
// the first valid occurrence of each exact id, total is the Number sum of the
// accepted cents (negative integer cents included, summed exactly by
// sumCents) and rejected holds zero-based row indices in ascending order.
export const importRows = (rows) => {
  const ids = [];
  const acceptedCents = [];
  const rejected = [];
  const seen = new Set();

  rows.forEach((row, index) => {
    if (!isValidRow(row) || seen.has(row.id)) {
      rejected.push(index);
      return;
    }
    seen.add(row.id);
    ids.push(row.id);
    acceptedCents.push(row.cents);
  });

  return { version: 2, ids, total: sumCents(acceptedCents), rejected };
};
