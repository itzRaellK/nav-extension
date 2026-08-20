import { tokenizeForNavBrain } from "./navBrainText";
import { NavBrainIndex, NavBrainSearchResult } from "./navBrainTypes";

export class NavBrainSearch {
  search(index: NavBrainIndex, query: string, limit = 8): NavBrainSearchResult[] {
    const queryTerms = tokenizeForNavBrain(query);

    if (!queryTerms.length) {
      return [];
    }

    return index.chunks
      .map((chunk) => {
        const score = queryTerms.reduce(
          (currentScore, term) => currentScore + (chunk.terms[term] ?? 0),
          0,
        );

        return {
          chunk,
          score,
        };
      })
      .filter((result) => result.score > 0)
      .sort((left, right) => right.score - left.score)
      .slice(0, limit);
  }
}
