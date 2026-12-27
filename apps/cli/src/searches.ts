import type { SearchProvider } from '@udon/provider-api';
import { createBraveSearch } from '@udon/search-brave';
import { createExaSearch } from '@udon/search-exa';
import { createFirecrawlSearch } from '@udon/search-firecrawl';
import { createParallelSearch } from '@udon/search-parallel';
import { createPerplexitySearch } from '@udon/search-perplexity';
import { createSerperSearch } from '@udon/search-serper';
import { createTavilySearch } from '@udon/search-tavily';

/** The first one is the usual one. */
export function listSearches(home: string): readonly SearchProvider[] {
  return [
    createExaSearch(home),
    createTavilySearch(home),
    createBraveSearch(home),
    createFirecrawlSearch(home),
    createParallelSearch(home),
    createPerplexitySearch(home),
    createSerperSearch(home),
  ];
}
