import { percentOf } from "../util/percent.mjs";

export const SERVICE_FEE_RATE = 2.5;

export function serviceFee(subtotalCents) {
  return percentOf(subtotalCents, SERVICE_FEE_RATE);
}
