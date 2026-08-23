import * as assert from "assert";
import {
  getNavBrainEmbeddingProfile,
  getNavBrainEmbeddingProfileForManifest,
  isAvailableEmbeddingProfile,
} from "../core/navBrain/navBrainEmbeddingProfiles";
import {
  getSuggestedModelProfile,
  ModelProfile,
} from "../core/modelRegistry";

suite("NavBrain embedding profiles", () => {
  test("provides Nomic as a suggested embedding-capable model", () => {
    const profile = getSuggestedModelProfile("nomic-embed-text");

    assert.ok(profile);
    assert.strictEqual(profile.provider, "ollama");
    assert.deepStrictEqual(profile.capabilities, ["embedding"]);
  });

  test("selects the first available embedding profile automatically", () => {
    const selected = getNavBrainEmbeddingProfile([
      profile("chat-model", ["chat"]),
      profile("embed-a", ["embedding"]),
      profile("embed-b", ["embedding"]),
    ]);

    assert.strictEqual(selected?.id, "embed-a");
  });

  test("respects an explicit embedding profile selection", () => {
    const selected = getNavBrainEmbeddingProfile(
      [
        profile("embed-a", ["embedding"]),
        profile("embed-b", ["embedding"]),
      ],
      {
        id: "embed-b",
        provider: "ollama",
      },
    );

    assert.strictEqual(selected?.id, "embed-b");
  });

  test("requires embedding capability and available status", () => {
    assert.strictEqual(
      isAvailableEmbeddingProfile(profile("chat-model", ["chat"])),
      false,
    );
    assert.strictEqual(
      isAvailableEmbeddingProfile({
        ...profile("embed-disabled", ["embedding"]),
        status: "unavailable",
      }),
      false,
    );
  });

  test("matches vector manifests back to configured embedding profiles", () => {
    const selected = getNavBrainEmbeddingProfileForManifest(
      [profile("nomic-embed-text", ["embedding"])],
      {
        embeddingProvider: "ollama",
        embeddingModel: "nomic-embed-text",
      },
    );

    assert.strictEqual(selected?.id, "nomic-embed-text");
  });
});

function profile(
  id: string,
  capabilities: ModelProfile["capabilities"],
): ModelProfile {
  return {
    id,
    label: id,
    provider: "ollama",
    capabilities,
    status: "available",
    endpoint: "http://localhost:11434",
  };
}
