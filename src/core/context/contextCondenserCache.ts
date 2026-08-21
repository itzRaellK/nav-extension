import * as crypto from "crypto";
import { ModelProfile } from "../modelRegistry";
import {
  ContextCondenserInput,
  ContextCondenserOptions,
} from "./contextTypes";

export function createContextCondenserFingerprint(
  input: ContextCondenserInput,
  profile: ModelProfile,
  options: ContextCondenserOptions,
): string {
  const payload = {
    messages: input.messages.map(({ role, content, name, toolCallId }) => ({
      role,
      content,
      name,
      toolCallId,
    })),
    repositoryReferences: input.repositoryReferences,
    previousContext: input.previousContext,
    previousContextMessageCount: input.previousContextMessageCount,
    profile: {
      id: profile.id,
      provider: profile.provider,
      endpoint: profile.endpoint,
      maxTokens: profile.maxTokens,
      requestOptions: profile.requestOptions,
    },
    options: {
      recentMessageCount: options.recentMessageCount,
      maxInputChars: options.maxInputChars,
      maxOutputTokens: options.maxOutputTokens,
      temperature: options.temperature,
      keepAlive: options.keepAlive,
    },
  };

  return crypto
    .createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex");
}

