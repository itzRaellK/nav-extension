import assert from "node:assert/strict";
import { formatPrice } from "../src/priceFormat.mjs";

assert.equal(formatPrice(-250), "-$2.50");
assert.equal(formatPrice(0), "$0.00");
