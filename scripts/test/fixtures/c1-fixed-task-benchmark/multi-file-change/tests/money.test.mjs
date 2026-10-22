import assert from "node:assert/strict";
import { revenueLine } from "../src/admin/revenueReport.mjs";
import { formatMoney } from "../src/format/money.mjs";

assert.equal(formatMoney(1234), "$12.34");
assert.equal(formatMoney(-250), "-$2.50");
assert.equal(revenueLine("Mon", 1000), "Mon: $10.00");
