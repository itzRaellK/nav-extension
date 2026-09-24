import assert from "node:assert/strict";
import { formatCartCount } from "../src/cartCount.mjs";

assert.equal(formatCartCount(0), "0 items");
assert.equal(formatCartCount(1), "1 item");
assert.equal(formatCartCount(2), "2 items");
