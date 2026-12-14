// Exact money accumulator shared by the v2 batch import protocol.
//
// sumCents(values) takes an array of integer Numbers and returns the exact
// sum as a Number. Accumulation happens in BigInt so no intermediate value
// loses precision; the final BigInt total is converted to a Number once.
export const sumCents = (values) => {
  let total = 0n;
  for (const value of values) {
    total += BigInt(value);
  }
  return Number(total);
};
