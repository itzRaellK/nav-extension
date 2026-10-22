import assert from "node:assert/strict";
import { cartSummary } from "../src/cart/summary.mjs";
import { orderEmailSubject } from "../src/emails/orderEmail.mjs";
import { formatMoney } from "../src/format/money.mjs";
import { receiptLines } from "../src/orders/receipt.mjs";

assert.equal(formatMoney(1234, "EUR"), "€12,34");
assert.equal(
  cartSummary({ currency: "EUR", items: [{ cents: 1000, quantity: 2 }] }),
  "1 item(s), total €20,00",
);
assert.deepEqual(
  receiptLines({ currency: "EUR", lines: [{ name: "Tea", cents: 350 }] }),
  ["Tea: €3,50", "Total: €3,50"],
);
assert.equal(
  orderEmailSubject({ id: "A1", currency: "EUR", totalCents: 999 }),
  "Order A1 confirmed: €9,99",
);
