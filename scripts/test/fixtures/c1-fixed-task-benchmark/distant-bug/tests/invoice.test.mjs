import assert from "node:assert/strict";
import { buildInvoice } from "../src/invoice/invoice.mjs";

const saoPaulo = buildInvoice({
  region: "BR-SP",
  items: [{ sku: "mug", unitCents: 2500, quantity: 2 }],
});
assert.equal(saoPaulo.subtotal, 5000);
assert.equal(saoPaulo.tax, 900);
assert.equal(saoPaulo.total, 5900);

// Reported by a customer: the payment provider charged $64.32.
const california = buildInvoice({
  region: "US-CA",
  items: [{ sku: "lamp", unitCents: 1999, quantity: 3 }],
});
assert.equal(california.subtotal, 5997);
assert.equal(california.total, 6432);
