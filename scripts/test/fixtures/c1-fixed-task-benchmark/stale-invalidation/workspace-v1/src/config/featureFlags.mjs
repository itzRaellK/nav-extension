export const featureFlags = {
  betaCheckout: false,
  receiptPrinter: true,
};

export function isFeatureEnabled(name) {
  return Boolean(featureFlags[name]);
}
