import * as assert from "assert";
import { createContextCondenserFingerprint } from "../core/context/contextCondenserCache";
import {
  ContextCondenserInput,
  ContextCondenserOptions,
} from "../core/context/contextTypes";
import { ModelProfile } from "../core/modelRegistry";

suite("Context condenser cache", () => {
  const profile: ModelProfile = {
    id: "context-model",
    label: "Context Model",
    provider: "local-provider",
    capabilities: ["context"],
  };
  const options: ContextCondenserOptions = {
    enabled: true,
    recentMessageCount: 6,
    maxInputChars: 30_000,
    maxOutputTokens: 512,
    temperature: 0.2,
    keepAlive: "10m",
  };

  test("is stable for identical provider-agnostic inputs", () => {
    const input: ContextCondenserInput = {
      messages: [{ role: "user", content: "Continue" }],
    };

    assert.strictEqual(
      createContextCondenserFingerprint(input, profile, options),
      createContextCondenserFingerprint(input, profile, options),
    );
  });

  test("changes when conversation or model changes", () => {
    const first = createContextCondenserFingerprint(
      { messages: [{ role: "user", content: "First" }] },
      profile,
      options,
    );
    const changedMessage = createContextCondenserFingerprint(
      { messages: [{ role: "user", content: "Second" }] },
      profile,
      options,
    );
    const changedModel = createContextCondenserFingerprint(
      { messages: [{ role: "user", content: "First" }] },
      { ...profile, id: "another-context-model" },
      options,
    );

    assert.notStrictEqual(first, changedMessage);
    assert.notStrictEqual(first, changedModel);
  });
});
