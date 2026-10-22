import { formatMoney } from "../format/money.mjs";

export function orderEmailSubject(order) {
  return `Order ${order.id} confirmed: ${formatMoney(order.totalCents)}`;
}
