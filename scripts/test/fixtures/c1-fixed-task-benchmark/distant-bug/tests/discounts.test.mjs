import assert from "node:assert/strict";
import { applyDiscount } from "../src/pricing/discounts.mjs";

assert.equal(applyDiscount(1000, 10), 900);
// 15% of 999 is 149.85; the discount rounds down to 149.
assert.equal(applyDiscount(999, 15), 850);
