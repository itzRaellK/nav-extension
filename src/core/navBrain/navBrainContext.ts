import * as vscode from "vscode";
import { NavBrainSemanticSearch } from "./navBrainSemanticSearch";
import { NavBrainSearch } from "./navBrainSearch";
import { NavBrainStore } from "./navBrainStore";
import { isNavBrainVectorIndexCurrent } from "./navBrainVectorState";
import { expandNavBrainQueryForCodeSearch, getSnippet } from "./navBrainText";
import {
  createNavBrainEmbeddingProvider,
  getNavBrainEmbeddingProfileForManifest,
  getNavBrainEmbeddingSelection,
  NavBrainEmbeddingModelSelection,
} from "./navBrainEmbeddingProfiles";
import { getConfiguredModelProfiles } from "../userModelSettings";

export interface NavBrainContextOptions {
  enabled: boolean;
  maxChunks: number;
  maxCharsPerChunk: number;
  embeddingProfile?: NavBrainEmbeddingModelSelection;
}

export class NavBrainContextProvider {
  private readonly semanticSearch = new NavBrainSemanticSearch();
  private readonly lexicalSearch = new NavBrainSearch();

  constructor(private readonly store: NavBrainStore) {}

  async getContext(query: string): Promise<string | undefined> {
    const options = getNavBrainContextOptions();

    if (!options.enabled) {
      return undefined;
    }

    const index = await this.store.load();

    if (!index) {
      return undefined;
    }

    const expandedQuery = expandNavBrainQueryForCodeSearch(query);
    const vectorIndex = await this.store.loadVectors();
    let retrievalMode = "lexical";
    let results = this.lexicalSearch.search(
      index,
      expandedQuery,
      options.maxChunks,
    );

    if (vectorIndex && isNavBrainVectorIndexCurrent(index, vectorIndex)) {
      try {
        const embeddingProfile = getNavBrainEmbeddingProfileForManifest(
          getConfiguredModelProfiles(),
          vectorIndex.manifest,
        );

        if (!embeddingProfile) {
          throw new Error(
            `Embedding profile ${vectorIndex.manifest.embeddingProvider}/${vectorIndex.manifest.embeddingModel} is not configured.`,
          );
        }

        const provider = createNavBrainEmbeddingProvider(embeddingProfile);
        const [queryVector] = await provider.embed(
          [expandedQuery],
          { keepAlive: 0 },
        );
        const semanticResults = this.semanticSearch.search(
          index,
          vectorIndex,
          queryVector,
          options.maxChunks,
          expandedQuery,
        );

        if (semanticResults.length) {
          results = semanticResults;
          retrievalMode = "semantic";
        }
      } catch (error) {
        console.warn(
          `NavBrain semantic retrieval fallback: ${
            error instanceof Error ? error.message : "Unknown error."
          }`,
        );
      }
    }

    if (!results.length) {
      return undefined;
    }

    return [
      `NavBrain ${retrievalMode} references from the current workspace:`,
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
  const config = vscode.workspace.getConfiguration("nav.navBrain");

  return {
    enabled: config.get("enabled", true),
    maxChunks: config.get("maxContextChunks", 5),
    maxCharsPerChunk: config.get("maxCharsPerChunk", 1400),
    embeddingProfile: getNavBrainEmbeddingSelection(),
  };
}
