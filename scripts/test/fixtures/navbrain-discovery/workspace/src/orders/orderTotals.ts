export interface OrderLine {
  sku: string;
  unitPriceCents: number;
  quantity: number;
}

export interface OrderTotals {
  itemCount: number;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
}

export function calculateOrderTotals(
  lines: OrderLine[],
  discountCents = 0,
): OrderTotals {
  const itemCount = lines.reduce(
    (total, line) => total + line.quantity,
    0,
  );
  const subtotalCents = lines.reduce(
    (total, line) => total + line.unitPriceCents * line.quantity,
    0,
  );
  const boundedDiscount = Math.min(
    subtotalCents,
    Math.max(0, discountCents),
  );

  return {
    itemCount,
    subtotalCents,
    discountCents: boundedDiscount,
    totalCents: subtotalCents - boundedDiscount,
  };
}
