import assert from "node:assert/strict";
import { revenueLine } from "../src/admin/revenueReport.mjs";
import { cartSummary } from "../src/cart/summary.mjs";
import { orderEmailSubject } from "../src/emails/orderEmail.mjs";
import { formatMoney } from "../src/format/money.mjs";
import { receiptLines } from "../src/orders/receipt.mjs";

// Stated in the objective but not in the visible tests.
assert.equal(formatMoney(-250, "EUR"), "-€2,50");
assert.equal(formatMoney(5), "$0.05");
assert.equal(formatMoney(5, "USD"), "$0.05");
assert.equal(
  orderEmailSubject({ id: "B2", totalCents: 1050 }),
  "Order B2 confirmed: $10.50",
);
assert.equal(
  cartSummary({ items: [{ cents: 250, quantity: 2 }] }),
  "1 item(s), total $5.00",
);
assert.deepEqual(
  receiptLines({ currency: "USD", lines: [{ name: "Tea", cents: 350 }] }),
  ["Tea: $3.50", "Total: $3.50"],
);
assert.deepEqual(
  receiptLines({
    currency: "EUR",
    lines: [{ name: "Tea", cents: 350 }, { name: "Refund", cents: -100 }],
  }),
  ["Tea: €3,50", "Refund: -€1,00", "Total: €2,50"],
);
assert.equal(revenueLine("Tue", 99), "Tue: $0.99");
