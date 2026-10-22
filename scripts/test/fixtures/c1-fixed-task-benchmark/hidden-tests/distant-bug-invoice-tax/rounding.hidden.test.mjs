import assert from "node:assert/strict";
import { serviceFee } from "../src/fees/serviceFee.mjs";
import { applyDiscount } from "../src/pricing/discounts.mjs";
import { taxFor } from "../src/pricing/tax.mjs";
import { percentOf } from "../src/util/percent.mjs";

// The root cause is shared: fees round to the nearest cent as well as tax.
assert.equal(percentOf(5997, 7.25), 435);
assert.equal(serviceFee(1990), 50);
assert.equal(taxFor(1000, "US-NY"), 89);
assert.equal(taxFor(5000, "BR-SP"), 900);
// Discounts keep rounding down.
assert.equal(applyDiscount(999, 15), 850);
