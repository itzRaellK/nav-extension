import * as vscode from "vscode";
import { AgentTool } from "../agentTypes";
import { NavBrainContextProvider } from "../../navBrain/navBrainContext";
import { NavBrainStore } from "../../navBrain/navBrainStore";
import { getNavBrainWorkspaceStorage } from "../../navBrain/navBrainWorkspaceStorage";

export interface NavBrainReferenceHost {
  getReferences(query: string): Promise<string | undefined>;
}

export function createNavBrainTools(host: NavBrainReferenceHost): AgentTool[] {
  return [createNavBrainSearchTool(host)];
}

export function createVsCodeNavBrainReferenceHost(
  globalStorageUri: vscode.Uri,
): NavBrainReferenceHost {
  return {
    getReferences: async (query) => {
      const workspaceStorage = getNavBrainWorkspaceStorage(globalStorageUri);
      const provider = new NavBrainContextProvider(
        new NavBrainStore(workspaceStorage.storageUri),
      );

      return provider.getContext(query);
    },
  };
}

function createNavBrainSearchTool(host: NavBrainReferenceHost): AgentTool {
  return {
    name: "navbrain.search",
    description:
      "Search NavBrain's indexed workspace references for files, symbols, and related snippets. Use this to discover likely files before reading them with workspace.readFile.",
    risk: "read",
    effects: {
      files: "read",
    },
    approvalPolicy: "auto",
    idempotent: true,
    concurrency: "parallel",
    observationKind: "file-list",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: {
          type: "string",
          minLength: 1,
          description:
            "Natural-language or code-oriented query for relevant workspace references.",
        },
      },
      additionalProperties: false,
    },
    getActivity: (input) => {
      const query = getOptionalString(getObjectInput(input), "query");
      return {
        kind: "retrieval",
        label: query
          ? `Consultando NavBrain sobre "${query}"...`
          : "Consultando NavBrain...",
      };
    },
    execute: async (input) => {
      const query = getRequiredString(getObjectInput(input), "query");
      const references = await host.getReferences(query);

      return {
        content: references ?? `No NavBrain references found for: ${query}`,
        metadata: {
          query,
          found: Boolean(references),
        },
      };
    },
  };
}

function getObjectInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("NavBrain tool input must be an object.");
  }

  return input as Record<string, unknown>;
}

function getRequiredString(
  input: Record<string, unknown>,
  key: string,
): string {
  const value = getOptionalString(input, key);

  if (!value) {
    throw new Error(`NavBrain tool input requires a non-empty ${key}.`);
  }

  return value;
}

function getOptionalString(
  input: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = input[key];

  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new Error(`NavBrain tool input ${key} must be a string.`);
  }

  return value.trim() || undefined;
}
