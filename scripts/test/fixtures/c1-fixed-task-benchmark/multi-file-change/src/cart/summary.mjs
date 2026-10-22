import { formatMoney } from "../format/money.mjs";

export function cartSummary(cart) {
  const total = cart.items.reduce(
    (sum, item) => sum + item.cents * item.quantity,
    0,
  );
  return `${cart.items.length} item(s), total ${formatMoney(total)}`;
}
