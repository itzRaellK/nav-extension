export type ModelCapability =
  | "chat"
  | "context"
  | "coder"
  | "shadow"
  | "agent"
  | "review"
  | "reasoning"
  | "tool-use"
  | "vision"
  | "embedding";

export type ModelStatus = "available" | "deprecated" | "unavailable";
export type ModelProvider = "nvidia" | "ollama" | (string & {});

export interface ModelAgentSubtaskBudget {
  contextWindow?: number;
  maxOutputTokens?: number;
  maxSteps?: number;
  maxArtifactsPerTask?: number;
}

export interface ModelProfile {
  id: string;
  label: string;
  provider: ModelProvider;
  capabilities: ModelCapability[];
  contextWindow?: number;
  maxTokens?: number;
  timeoutMs?: number;
  status?: ModelStatus;
  notes?: string;
  requestOptions?: Record<string, unknown>;
  agentSubtaskBudget?: ModelAgentSubtaskBudget;
  endpoint?: string;
  apiKeySecretKey?: string;
}

export const SUGGESTED_MODEL_PROFILES: ModelProfile[] = [
  {
    id: "poolside/laguna-xs-2.1",
    label: "Laguna XS 2.1",
    provider: "nvidia",
    capabilities: ["chat", "coder", "agent", "reasoning", "tool-use"],
    contextWindow: 262_144,
    maxTokens: 8_192,
    timeoutMs: 60_000,
    status: "available",
    notes:
      "Primary coding model for software engineering, terminal-style tasks, and tool-oriented agent work.",
    requestOptions: {
      temperature: 1,
      top_p: 0.95,
    },
  },
  {
    id: "nvidia/nemotron-3-ultra-550b-a55b",
    label: "Nemotron 3 Ultra",
    provider: "nvidia",
    capabilities: ["chat", "agent", "review", "reasoning", "tool-use"],
    contextWindow: 1_048_576,
    maxTokens: 16_384,
    timeoutMs: 60_000,
    status: "available",
    notes:
      "Free NVIDIA endpoint candidate for analysis, planning, review, long-context reasoning, and heavier agent work.",
    requestOptions: {
      temperature: 1,
      top_p: 1,
    },
  },
  {
    id: "nvidia/nemotron-3-super-120b-a12b",
    label: "Nemotron 3 Super",
    provider: "nvidia",
    capabilities: ["chat", "agent", "review", "reasoning", "tool-use"],
    contextWindow: 1_048_576,
    maxTokens: 16_384,
    timeoutMs: 60_000,
    status: "available",
    notes:
      "Existing fallback for planning, long-context reasoning, and general assistant behavior.",
    requestOptions: {
      temperature: 1,
      top_p: 1,
    },
  },
  {
    id: "minimaxai/minimax-m3",
    label: "MiniMax M3",
    provider: "nvidia",
    capabilities: ["chat", "coder", "agent", "review", "reasoning", "tool-use"],
    contextWindow: 1_048_576,
    maxTokens: 16_384,
    timeoutMs: 60_000,
    status: "available",
    notes:
      "Free endpoint candidate for coding, reasoning, tool-calling, and large-context agent work.",
    requestOptions: {
      temperature: 0.7,
      top_p: 0.95,
    },
  },
  {
    id: "moonshotai/kimi-k2.6",
    label: "Kimi K2.6",
    provider: "nvidia",
    capabilities: ["chat", "coder", "agent", "review", "reasoning", "tool-use"],
    maxTokens: 16_384,
    timeoutMs: 60_000,
    status: "available",
    notes:
      "Free endpoint candidate for long-horizon coding, agentic tool use, and general reasoning.",
    requestOptions: {
      temperature: 0.6,
      top_p: 0.95,
    },
  },
  {
    id: "gemma4:e2b",
    label: "Gemma 4 E2B Context",
    provider: "ollama",
    capabilities: ["context"],
    contextWindow: 4_096,
    maxTokens: 512,
    timeoutMs: 180_000,
    status: "available",
    notes:
      "Compact local context-condenser preset with a modest context window so it can coexist with a small coder model on 6 GB VRAM. Requires gemma4:e2b to be installed in Ollama.",
    endpoint: "http://localhost:11434",
    requestOptions: {
      temperature: 0.2,
      think: false,
      num_ctx: 4096,
      keep_alive: "0",
    },
  },
  {
    id: "nomic-embed-text",
    label: "Nomic Embed Text",
    provider: "ollama",
    capabilities: ["embedding"],
    timeoutMs: 180_000,
    status: "available",
    notes:
      "Local Ollama embedding model for NavBrain semantic search. Requires nomic-embed-text to be installed in Ollama.",
    endpoint: "http://localhost:11434",
  },
  {
    id: "qwen3.5:4b",
    label: "Qwen 3.5 4B Shadow Tutor",
    provider: "ollama",
    capabilities: ["chat", "coder", "shadow", "reasoning"],
    contextWindow: 8_192,
    maxTokens: 2_048,
    timeoutMs: 180_000,
    status: "available",
    notes:
      "Compact local shadow-mode tutor for guided code drafts, components, hooks, and repository-aware explanations. Not approved for strict agent subtasks. Requires ollama pull qwen3.5:4b.",
    endpoint: "http://localhost:11434",
    requestOptions: {
      temperature: 0.25,
      top_p: 0.9,
      think: false,
      num_ctx: 8192,
      keep_alive: "10m",
    },
  },
  {
    id: "qwen3.5:2b",
    label: "Qwen 3.5 2B Shadow Tutor",
    provider: "ollama",
    capabilities: ["chat", "coder", "shadow", "reasoning"],
    contextWindow: 4_096,
    maxTokens: 1_536,
    timeoutMs: 180_000,
    status: "available",
    notes:
      "Ultra-light local Shadow tutor candidate for fast guided drafts and quick code explanations. Not approved for strict agent subtasks. Requires ollama pull qwen3.5:2b.",
    endpoint: "http://localhost:11434",
    requestOptions: {
      temperature: 0.25,
      top_p: 0.9,
      think: false,
      num_ctx: 4096,
      keep_alive: "10m",
    },
  },
  {
    id: "phi4-mini:3.8b-q4_K_M",
    label: "Phi-4 Mini 3.8B Shadow Tutor",
    provider: "ollama",
    capabilities: ["chat", "coder", "shadow", "review", "reasoning"],
    contextWindow: 8_192,
    maxTokens: 2_048,
    timeoutMs: 180_000,
    status: "available",
    notes:
      "Compact local Shadow tutor candidate for production-oriented code drafts, explanation, review, and general instruction following. Not approved for strict agent subtasks. Requires ollama pull phi4-mini:3.8b-q4_K_M.",
    endpoint: "http://localhost:11434",
    requestOptions: {
      temperature: 0.25,
      top_p: 0.9,
      think: false,
      num_ctx: 8192,
      keep_alive: "10m",
    },
  },
  {
    id: "hf.co/Hob-forge/smeagle-4b:Q4_K_M",
    label: "Smeagle 4B Shadow Tutor",
    provider: "ollama",
    capabilities: ["chat", "coder", "shadow", "review", "reasoning"],
    contextWindow: 8_192,
    maxTokens: 2_048,
    timeoutMs: 180_000,
    status: "available",
    notes:
      "Local Shadow tutor candidate based on Qwen 3.5 4B with SWE/agentic fine-tuning. Good candidate for guided code drafts and anti-loop behavior, but not approved for strict agent subtasks. Requires ollama pull hf.co/Hob-forge/smeagle-4b:Q4_K_M.",
    endpoint: "http://localhost:11434",
    requestOptions: {
      temperature: 0.25,
      top_p: 0.9,
      think: false,
      num_ctx: 8192,
      keep_alive: "10m",
    },
  },
  {
    id: "granite4:3b",
    label: "Granite 4 3B Shadow Tutor",
    provider: "ollama",
    capabilities: ["chat", "coder", "shadow", "review", "reasoning"],
    contextWindow: 8_192,
    maxTokens: 2_048,
    timeoutMs: 180_000,
    status: "available",
    notes:
      "Compact local Shadow tutor candidate for instruction following, code explanation, and general coding drafts. Not approved for strict agent subtasks. Requires ollama pull granite4:3b.",
    endpoint: "http://localhost:11434",
    requestOptions: {
      temperature: 0.25,
      top_p: 0.9,
      think: false,
      num_ctx: 8192,
      keep_alive: "10m",
    },
  },
  {
    id: "ministral-3:3b",
    label: "Ministral 3 3B Shadow Tutor",
    provider: "ollama",
    capabilities: ["chat", "coder", "shadow", "review", "reasoning"],
    contextWindow: 8_192,
    maxTokens: 2_048,
    timeoutMs: 180_000,
    status: "available",
    notes:
      "Compact local Shadow tutor candidate for general coding, structured instruction following, and educational drafts. Not approved for strict agent subtasks. Requires ollama pull ministral-3:3b.",
    endpoint: "http://localhost:11434",
    requestOptions: {
      temperature: 0.25,
      top_p: 0.9,
      think: false,
      num_ctx: 8192,
      keep_alive: "10m",
    },
  },
  {
    id: "hf.co/RefinedNeuro/RefinedToolCallV5-3b:Q6_K",
    label: "RefinedToolCall V5 3B Shadow Tutor",
    provider: "ollama",
    capabilities: ["chat", "coder", "shadow", "reasoning"],
    contextWindow: 8_192,
    maxTokens: 2_048,
    timeoutMs: 180_000,
    status: "available",
    notes:
      "Local Shadow tutor candidate specialized around tool discipline and multi-turn recovery. Kept out of strict agent routing until Nav E2Es approve it. Requires ollama pull hf.co/RefinedNeuro/RefinedToolCallV5-3b:Q6_K.",
    endpoint: "http://localhost:11434",
    requestOptions: {
      temperature: 0.25,
      top_p: 0.9,
      think: false,
      num_ctx: 8192,
      keep_alive: "10m",
    },
  },
  {
    id: "qwen2.5-coder:3b",
    label: "Qwen 2.5 Coder 3B",
    provider: "ollama",
    capabilities: ["chat", "coder"],
    contextWindow: 8_192,
    maxTokens: 2_048,
    timeoutMs: 180_000,
    status: "available",
    notes:
      "Compact local Ollama coding model for low-budget code suggestions, tuned to coexist with Gemma E2B on 6 GB VRAM. Live agent E2E showed unreliable tool-use, so do not mark it as agent by default. Requires ollama pull qwen2.5-coder:3b.",
    endpoint: "http://localhost:11434",
    requestOptions: {
      temperature: 0.2,
      top_p: 0.9,
      think: false,
      num_ctx: 8192,
      keep_alive: "5m",
    },
  },
  {
    id: "qwen3:4b-instruct",
    label: "Qwen3 4B Instruct",
    provider: "ollama",
    capabilities: [
      "chat",
      "agent",
      "review",
      "reasoning",
      "tool-use",
      "context",
    ],
    contextWindow: 8_192,
    maxTokens: 2_048,
    timeoutMs: 240_000,
    status: "available",
    notes:
      "Compact local planner, reviewer, and experimental lightweight agent model. Passed a simple live edit E2E but was slow and failed larger agent scenarios. Requires ollama pull qwen3:4b-instruct.",
    endpoint: "http://localhost:11434",
    requestOptions: {
      temperature: 0.3,
      top_p: 0.9,
      think: false,
      num_ctx: 8192,
      keep_alive: "5m",
    },
  },
  {
    id: "qwen2.5-coder:7b",
    label: "Qwen 2.5 Coder 7B",
    provider: "ollama",
    capabilities: ["chat", "coder", "agent", "review", "reasoning", "tool-use"],
    contextWindow: 8_192,
    maxTokens: 2_048,
    timeoutMs: 180_000,
    status: "available",
    notes:
      "Local Ollama coder/agent preset for 6 GB VRAM machines. Requires the model to be installed locally with ollama pull qwen2.5-coder:7b.",
    endpoint: "http://localhost:11434",
    requestOptions: {
      temperature: 0.3,
      top_p: 0.9,
      think: false,
      num_ctx: 8192,
      keep_alive: "1m",
    },
  },
];

export function getSuggestedModelProfile(
  modelId: string,
): ModelProfile | undefined {
  return SUGGESTED_MODEL_PROFILES.find((profile) => profile.id === modelId);
}
