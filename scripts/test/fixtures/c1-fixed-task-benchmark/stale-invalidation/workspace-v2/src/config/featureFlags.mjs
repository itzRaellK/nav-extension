export const featureFlags = {
  betaCheckout: true,
  receiptPrinter: true,
};

export function isFeatureEnabled(name) {
  return Boolean(featureFlags[name]);
}
