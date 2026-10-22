import { applyDiscount } from "../pricing/discounts.mjs";

export function buildLineItems(cart) {
  return cart.items.map((item) => {
    const gross = item.unitCents * item.quantity;
    const net = item.discountPercent
      ? applyDiscount(gross, item.discountPercent)
      : gross;
    return { sku: item.sku, quantity: item.quantity, cents: net };
  });
}
