import * as assert from "assert";
import {
  AIProvider,
  providerSupports,
} from "../providers/aiProvider";

suite("Provider capabilities", () => {
  const chat = async () => ({ content: "ok" });

  test("uses normalized capabilities without provider-name checks", () => {
    const provider: AIProvider = {
      capabilities: {
        nativeTools: true,
        streaming: true,
      },
      chat,
    };

    assert.strictEqual(providerSupports(provider, "nativeTools"), true);
    assert.strictEqual(providerSupports(provider, "streaming"), true);
    assert.strictEqual(providerSupports(provider, "warmup"), false);
  });

  test("keeps the legacy native-tools declaration as a fallback", () => {
    const provider: AIProvider = {
      supportsNativeTools: true,
      chat,
    };

    assert.strictEqual(providerSupports(provider, "nativeTools"), true);
  });

  test("prefers an explicit normalized capability", () => {
    const provider: AIProvider = {
      capabilities: {
        nativeTools: false,
      },
      supportsNativeTools: true,
      chat,
    };

    assert.strictEqual(providerSupports(provider, "nativeTools"), false);
  });
});

