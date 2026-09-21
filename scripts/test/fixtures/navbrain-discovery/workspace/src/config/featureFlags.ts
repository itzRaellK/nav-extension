export type FeatureFlagName =
  | "regionalShipping"
  | "expressCheckout"
  | "savedAddresses";

interface FeatureFlagRule {
  enabled: boolean;
  rolloutPercentage: number;
}

const rules: Record<FeatureFlagName, FeatureFlagRule> = {
  regionalShipping: {
    enabled: true,
    rolloutPercentage: 100,
  },
  expressCheckout: {
    enabled: false,
    rolloutPercentage: 0,
  },
  savedAddresses: {
    enabled: true,
    rolloutPercentage: 50,
  },
};

export function isFeatureEnabled(
  name: FeatureFlagName,
  customerBucket: number,
): boolean {
  const rule = rules[name];
  return rule.enabled && customerBucket < rule.rolloutPercentage;
}
