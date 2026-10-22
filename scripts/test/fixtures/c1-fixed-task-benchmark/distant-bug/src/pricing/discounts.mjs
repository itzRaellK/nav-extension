// Discounts round down, so a customer is never promised more than the
// advertised percentage.
export function applyDiscount(cents, percent) {
  const discount = Math.floor((cents * percent) / 100);
  return cents - discount;
}
