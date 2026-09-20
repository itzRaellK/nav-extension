import {
  NavBrainIndex,
  NavBrainSearchResult,
  NavBrainVectorIndex,
} from "./navBrainTypes";
import { tokenizeForNavBrain } from "./navBrainText";
import { isNavBrainVectorIndexCurrent } from "./navBrainVectorState";

export class NavBrainSemanticSearch {
  search(
    index: NavBrainIndex,
    vectorIndex: NavBrainVectorIndex,
    queryVector: number[],
    limit = 8,
    query = "",
  ): NavBrainSearchResult[] {
    if (!isNavBrainVectorIndexCurrent(index, vectorIndex)) {
      return [];
    }

    const chunksById = new Map(index.chunks.map((chunk) => [chunk.id, chunk]));
    const results: NavBrainSearchResult[] = [];
    const { dimension, chunkIds } = vectorIndex.manifest;
    const queryTerms = tokenizeForNavBrain(query);
    const preferSource = isImplementationQuery(query);

    if (queryVector.length !== dimension) {
      return [];
    }

    const queryMagnitude = getMagnitude(queryVector, 0, dimension);

    if (!queryMagnitude) {
      return [];
    }

    for (let row = 0; row < chunkIds.length; row += 1) {
      const chunk = chunksById.get(chunkIds[row]);

      if (!chunk) {
        continue;
      }

      let score = 0;
      const offset = row * dimension;
      const vectorMagnitude = getMagnitude(vectorIndex.vectors, offset, dimension);

      if (!vectorMagnitude) {
        continue;
      }

      for (let column = 0; column < dimension; column += 1) {
        score += queryVector[column] * vectorIndex.vectors[offset + column];
      }

      const cosineScore = score / (queryMagnitude * vectorMagnitude);
      const lexicalBonus = getLexicalBonus(chunk.terms, queryTerms);
      const pathWeight = getPathWeight(chunk.relativePath, preferSource);

      results.push({
        chunk,
        score: (cosineScore + lexicalBonus) * pathWeight,
      });
    }

    const rankedResults = preferSource && hasSourceResults(results)
      ? results.filter((result) => isSourcePath(result.chunk.relativePath))
      : results;

    return rankedResults
      .sort((left, right) => right.score - left.score)
      .slice(0, limit);
  }
}

function getMagnitude(
  vector: ArrayLike<number>,
  offset: number,
  dimension: number,
): number {
  let sum = 0;

  for (let index = 0; index < dimension; index += 1) {
    const value = vector[offset + index];
    sum += value * value;
  }

  return Math.sqrt(sum);
}

function getLexicalBonus(
  chunkTerms: Record<string, number>,
  queryTerms: string[],
): number {
  const uniqueTerms = new Set(queryTerms);
  let matches = 0;

  uniqueTerms.forEach((term) => {
    if (chunkTerms[term]) {
      matches += 1;
    }
  });

  return Math.min(matches * 0.025, 0.2);
}

function getPathWeight(relativePath: string, preferSource: boolean): number {
  const normalizedPath = relativePath.replace(/\\/g, "/").toLowerCase();

  if (!preferSource) {
    return 1;
  }

  if (isSourcePath(normalizedPath)) {
    return 1.35;
  }

  if (normalizedPath.startsWith("docs/") || normalizedPath.endsWith(".md")) {
    return 0.55;
  }

  return 1;
}

function hasSourceResults(results: NavBrainSearchResult[]): boolean {
  return results.some((result) => isSourcePath(result.chunk.relativePath));
}

function isSourcePath(relativePath: string): boolean {
  const normalizedPath = relativePath.replace(/\\/g, "/").toLowerCase();

  return (
    normalizedPath.startsWith("src/") ||
    normalizedPath.startsWith("lib/") ||
    normalizedPath.startsWith("app/") ||
    normalizedPath.startsWith("packages/")
  );
}

function isImplementationQuery(query: string): boolean {
  const normalizedQuery = query.toLowerCase();
  const implementationTerms = [
    "onde",
    "where",
    "arquivo",
    "file",
    "codigo",
    "código",
    "code",
    "implementa",
    "implementado",
    "implementation",
    "handled",
    "defined",
    "injeta",
    "injetar",
    "chama",
    "usa",
    "classe",
    "function",
    "função",
  ];

  return implementationTerms.some((term) => normalizedQuery.includes(term));
}
