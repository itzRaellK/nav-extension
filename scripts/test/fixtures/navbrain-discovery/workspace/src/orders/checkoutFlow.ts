import { isFeatureEnabled } from "../config/featureFlags";
import {
  calculateOrderTotals,
  OrderLine,
} from "./orderTotals";

export interface CheckoutSummary {
  itemCount: number;
  totalCents: number;
  shippingMode: "regional" | "standard";
}

export function buildCheckoutSummary(
  lines: OrderLine[],
  customerBucket: number,
): CheckoutSummary {
  const totals = calculateOrderTotals(lines);
  const regionalShipping = isFeatureEnabled(
    "regionalShipping",
    customerBucket,
  );

  return {
    itemCount: totals.itemCount,
    totalCents: totals.totalCents,
    shippingMode: regionalShipping ? "regional" : "standard",
  };
}
