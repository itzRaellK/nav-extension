import * as assert from "assert";
import {
  AIChatRequest,
  AIChatResponse,
  AIProvider,
} from "../providers/aiProvider";
import {
  getIntentOrchestratorProfiles,
  IntentOrchestrator,
  parseIntentOrchestrationResult,
} from "../core/intentOrchestrator";
import { ModelProfile } from "../core/modelRegistry";

class FakeIntentProvider implements AIProvider {
  public requests: AIChatRequest[] = [];

  constructor(private readonly content: string) {}

  async chat(request: AIChatRequest): Promise<AIChatResponse> {
    this.requests.push(request);
    return {
      content: this.content,
    };
  }
}

suite("Intent orchestrator", () => {
  test("classifies frontend build requests through the model response", async () => {
    const provider = new FakeIntentProvider(
      '{"intent":"agent","confidence":0.94,"reason":"The user asks Nav to build a landing page project artifact."}',
    );
    const result = await new IntentOrchestrator(provider).classify(
      "Ola, vamos desenvolver uma landing page com html css e js.",
    );

    assert.strictEqual(result.intent, "agent");
    assert.strictEqual(provider.requests.length, 1);
    assert.match(provider.requests[0].messages[0].content, /intent orchestrator/i);
  });

  test("parses strict JSON even when a model wraps it", () => {
    const result = parseIntentOrchestrationResult(
      '```json\n{"intent":"review","confidence":1.2,"reason":"Audit request."}\n```',
    );

    assert.strictEqual(result.intent, "review");
    assert.strictEqual(result.confidence, 1);
    assert.strictEqual(result.reason, "Audit request.");
  });

  test("chooses available orchestration profiles by runtime preference", () => {
    const profiles: ModelProfile[] = [
      {
        id: "cloud-chat",
        label: "Cloud Chat",
        provider: "nvidia",
        capabilities: ["chat"],
      },
      {
        id: "local-context",
        label: "Local Context",
        provider: "ollama",
        capabilities: ["context"],
      },
      {
        id: "local-disabled",
        label: "Local Disabled",
        provider: "ollama",
        capabilities: ["chat"],
        status: "unavailable",
      },
    ];

    assert.deepStrictEqual(
      getIntentOrchestratorProfiles(profiles, "local").map(
        (profile) => profile.id,
      ),
      ["local-context"],
    );
    assert.deepStrictEqual(
      getIntentOrchestratorProfiles(profiles, "cloud").map(
        (profile) => profile.id,
      ),
      ["cloud-chat"],
    );
  });
});
