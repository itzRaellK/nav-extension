import { formatMoney } from "../format/money.mjs";

export function receiptLines(order) {
  const total = order.lines.reduce((sum, line) => sum + line.cents, 0);
  return [
    ...order.lines.map((line) => `${line.name}: ${formatMoney(line.cents)}`),
    `Total: ${formatMoney(total)}`,
  ];
}
