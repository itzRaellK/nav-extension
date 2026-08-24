const DEFAULT_OLLAMA_ENDPOINT = "http://localhost:11434";
const DEFAULT_EMBEDDING_TIMEOUT_MS = 180_000;

interface OllamaEmbedResponse {
  embedding?: number[];
  embeddings?: number[][];
  error?: string;
}

export interface NavBrainEmbeddingRequestOptions {
  keepAlive?: string | number;
}

export class NavBrainOllamaEmbeddingProvider {
  constructor(
    private readonly model: string,
    private readonly endpoint = DEFAULT_OLLAMA_ENDPOINT,
  ) {}

  async embed(
    texts: string[],
    options: NavBrainEmbeddingRequestOptions = {},
  ): Promise<number[][]> {
    if (!texts.length) {
      return [];
    }

    const response = await this.postEmbed(texts, options);

    if (response.embeddings?.length) {
      return response.embeddings.map(normalizeVector);
    }

    if (response.embedding?.length) {
      return [normalizeVector(response.embedding)];
    }

    if (response.error) {
      throw new Error(response.error);
    }

    throw new Error(`${this.model} returned no embeddings.`);
  }

  private async postEmbed(
    texts: string[],
    options: NavBrainEmbeddingRequestOptions,
  ): Promise<OllamaEmbedResponse> {
    const abortController = new AbortController();
    const timeout = setTimeout(
      () => abortController.abort(),
      DEFAULT_EMBEDDING_TIMEOUT_MS,
    );

    try {
      const response = await fetch(`${this.endpoint.replace(/\/$/, "")}/api/embed`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: this.model,
          input: texts.length === 1 ? texts[0] : texts,
          keep_alive: options.keepAlive,
        }),
        signal: abortController.signal,
      });

      const payload = (await response.json()) as OllamaEmbedResponse;

      if (response.status === 404) {
        return await this.postLegacyEmbeddings(
          texts,
          abortController.signal,
          options,
        );
      }

      if (!response.ok) {
        throw new Error(
          payload.error || `Ollama returned HTTP ${response.status}.`,
        );
      }

      return payload;
    } catch (error) {
      if (error instanceof Error) {
        if (/abort|cancel/i.test(error.name) || /abort|cancel/i.test(error.message)) {
          throw new Error(
            `${this.model} embedding timed out after ${Math.round(
              DEFAULT_EMBEDDING_TIMEOUT_MS / 1000,
            )}s.`,
          );
        }

        if (/fetch failed|ECONNREFUSED|ENOTFOUND/i.test(error.message)) {
          throw new Error(
            `Ollama is not reachable at ${this.endpoint}. Start Ollama and try again.`,
          );
        }

        throw error;
      }

      throw new Error(`${this.model} embedding request failed.`);
    } finally {
      clearTimeout(timeout);
    }
  }

  private async postLegacyEmbeddings(
    texts: string[],
    signal: AbortSignal,
    options: NavBrainEmbeddingRequestOptions,
  ): Promise<OllamaEmbedResponse> {
    const embeddings: number[][] = [];

    for (const text of texts) {
      const response = await fetch(
        `${this.endpoint.replace(/\/$/, "")}/api/embeddings`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: this.model,
            prompt: text,
            keep_alive: options.keepAlive,
          }),
          signal,
        },
      );
      const payload = (await response.json()) as OllamaEmbedResponse;

      if (!response.ok) {
        throw new Error(
          payload.error || `Ollama returned HTTP ${response.status}.`,
        );
      }

      if (!payload.embedding?.length) {
        throw new Error(`${this.model} returned no legacy embedding.`);
      }

      embeddings.push(payload.embedding);
    }

    return {
      embeddings,
    };
  }
}

export function normalizeVector(vector: number[]): number[] {
  const norm = Math.sqrt(
    vector.reduce((sum, value) => sum + value * value, 0),
  );

  if (!norm) {
    return vector;
  }

  return vector.map((value) => value / norm);
}
