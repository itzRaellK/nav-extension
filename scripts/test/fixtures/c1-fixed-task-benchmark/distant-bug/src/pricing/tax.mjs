import { TAX_RATES } from "../config/taxRates.mjs";
import { percentOf } from "../util/percent.mjs";

export function taxFor(subtotalCents, region) {
  const rate = TAX_RATES[region];
  if (rate === undefined) {
    throw new Error(`Unknown tax region: ${region}`);
  }
  return percentOf(subtotalCents, rate);
}
