// Returns `rate` percent of an amount in cents, as whole cents.
export function percentOf(cents, rate) {
  return Math.trunc((cents * rate) / 100);
}
