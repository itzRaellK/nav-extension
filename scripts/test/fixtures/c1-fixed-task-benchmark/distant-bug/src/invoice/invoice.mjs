import { serviceFee } from "../fees/serviceFee.mjs";
import { taxFor } from "../pricing/tax.mjs";
import { buildLineItems } from "./lineItems.mjs";

export function buildInvoice(cart) {
  const lines = buildLineItems(cart);
  const subtotal = lines.reduce((sum, line) => sum + line.cents, 0);
  const tax = taxFor(subtotal, cart.region);
  const fee = cart.includeServiceFee ? serviceFee(subtotal) : 0;
  return { lines, subtotal, tax, fee, total: subtotal + tax + fee };
}
