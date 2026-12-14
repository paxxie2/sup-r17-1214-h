export const importRows = (rows) => {
  const ids = [];
  const rejected = [];
  const reserved = new Set();
  let sum = 0n;

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const isValid =
      row !== null &&
      typeof row === 'object' &&
      typeof row.id === 'string' &&
      row.id.length > 0 &&
      Number.isInteger(row.cents);

    if (!isValid || reserved.has(row.id)) {
      rejected.push(index);
      continue;
    }

    reserved.add(row.id);
    ids.push(row.id);
    sum += BigInt(row.cents);
  }

  return { version: 2, ids, total: Number(sum), rejected };
};
