import { formatMoney } from "../format/money.mjs";

// Revenue is converted to USD upstream; internal reports are always in USD.
export function revenueLine(day, usdCents) {
  return `${day}: ${formatMoney(usdCents)}`;
}
