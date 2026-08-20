import * as vscode from "vscode";
import { ModelCapability, ModelProfile } from "./modelRegistry";

const CONFIG_SECTION = "nextdev";
const MODELS_CONFIG_KEY = "models";

export interface UserModelProfile extends ModelProfile {
  capabilities: ModelCapability[];
}

export function getConfiguredModelProfiles(): UserModelProfile[] {
  const profiles = vscode.workspace
    .getConfiguration(CONFIG_SECTION)
    .get<UserModelProfile[]>(MODELS_CONFIG_KEY, []);

  return profiles
    .filter(isUsableModelProfile)
    .map((profile) => ({
      ...profile,
      status: profile.status ?? "available",
      label: profile.label || profile.id,
    }));
}

export async function saveConfiguredModelProfiles(
  profiles: UserModelProfile[],
): Promise<void> {
  await vscode.workspace
    .getConfiguration(CONFIG_SECTION)
    .update(MODELS_CONFIG_KEY, profiles, vscode.ConfigurationTarget.Global);
}

export async function addConfiguredModelProfile(
  profile: UserModelProfile,
): Promise<void> {
  const profiles = getConfiguredModelProfiles();
  const nextProfiles = [
    profile,
    ...profiles.filter(
      (candidate) =>
        candidate.provider !== profile.provider || candidate.id !== profile.id,
    ),
  ];

  await saveConfiguredModelProfiles(nextProfiles);
}

export async function removeConfiguredModelProfile(
  profile: Pick<UserModelProfile, "id" | "provider">,
): Promise<void> {
  const profiles = getConfiguredModelProfiles();

  await saveConfiguredModelProfiles(
    profiles.filter(
      (candidate) =>
        candidate.provider !== profile.provider || candidate.id !== profile.id,
    ),
  );
}

function isUsableModelProfile(value: unknown): value is UserModelProfile {
  if (!value || typeof value !== "object") {
    return false;
  }

  const profile = value as Partial<UserModelProfile>;

  return (
    typeof profile.id === "string" &&
    profile.id.trim().length > 0 &&
    typeof profile.provider === "string" &&
    profile.provider.trim().length > 0 &&
    Array.isArray(profile.capabilities) &&
    profile.capabilities.length > 0
  );
}
