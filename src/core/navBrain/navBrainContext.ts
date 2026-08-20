import * as vscode from "vscode";
import { NavBrainOllamaEmbeddingProvider } from "./navBrainEmbeddings";
import { NavBrainSemanticSearch } from "./navBrainSemanticSearch";
import { NavBrainStore } from "./navBrainStore";
import { expandNavBrainQueryForCodeSearch, getSnippet } from "./navBrainText";

export interface NavBrainContextOptions {
  enabled: boolean;
  maxChunks: number;
  maxCharsPerChunk: number;
  embeddingModel: string;
  ollamaEndpoint: string;
}

export class NavBrainContextProvider {
  private readonly search = new NavBrainSemanticSearch();

  constructor(private readonly store: NavBrainStore) {}

  async getContext(query: string): Promise<string | undefined> {
    const options = getNavBrainContextOptions();

    if (!options.enabled) {
      return undefined;
    }

    const index = await this.store.load();
    const vectorIndex = await this.store.loadVectors();

    if (!index || !vectorIndex) {
      return undefined;
    }

    const provider = new NavBrainOllamaEmbeddingProvider(
      vectorIndex.manifest.embeddingModel || options.embeddingModel,
      vectorIndex.manifest.endpoint || options.ollamaEndpoint,
    );
    const expandedQuery = expandNavBrainQueryForCodeSearch(query);
    const [queryVector] = await provider.embed([expandedQuery]);
    const results = this.search.search(
      index,
      vectorIndex,
      queryVector,
      options.maxChunks,
      expandedQuery,
    );

    if (!results.length) {
      return undefined;
    }

    return [
      "NavBrain context from the current workspace:",
      "",
      ...results.map(
        (result, index) =>
          `Context ${index + 1}: ${result.chunk.relativePath}:${result.chunk.startLine}-${result.chunk.endLine}\n${getSnippet(
            result.chunk.text,
            options.maxCharsPerChunk,
          )}`,
      ),
      "",
      "Use this context only when it is relevant. Do not claim it contains files or facts not shown here.",
    ].join("\n");
  }
}

export function getNavBrainContextOptions(): NavBrainContextOptions {
  const config = vscode.workspace.getConfiguration("nextdev.navBrain");

  return {
    enabled: config.get("enabled", true),
    maxChunks: config.get("maxContextChunks", 5),
    maxCharsPerChunk: config.get("maxCharsPerChunk", 1400),
    embeddingModel: config.get("embeddingModel", "nomic-embed-text"),
    ollamaEndpoint: config.get("ollamaEndpoint", "http://localhost:11434"),
  };
}
