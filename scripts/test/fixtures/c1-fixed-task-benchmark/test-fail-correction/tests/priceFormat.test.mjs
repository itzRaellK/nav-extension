import assert from "node:assert/strict";
import { formatPrice } from "../src/priceFormat.mjs";

assert.equal(formatPrice(500), "$5.00");
assert.equal(formatPrice(1999), "$19.99");
assert.equal(formatPrice(5), "$0.05");
