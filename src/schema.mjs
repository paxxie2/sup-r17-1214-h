export const importRows = (rows) => {
  const ids = [];
  const rejected = [];
  const reserved = new Set();
  let total = 0;

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const isValid =
      row !== null &&
      typeof row === 'object' &&
      typeof row.id === 'string' &&
      row.id.length > 0 &&
      Number.isInteger(row.cents);

    if (!isValid) {
      rejected.push(i);
      continue;
    }

    if (reserved.has(row.id)) {
      rejected.push(i);
      continue;
    }

    reserved.add(row.id);
    ids.push(row.id);
    total += row.cents;
  }

  return { version: 2, ids, total, rejected };
};
