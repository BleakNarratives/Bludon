import type { Ability } from './ability.ts';

export interface SearchRequest {
  readonly query: string;
  /** Only pages of these sites, for example `bun.sh`. */
  readonly sites?: readonly string[] | undefined;
  /** Only pages that are newer than this day, as `2026-12-27`. */
  readonly since?: string | undefined;
}

export interface WebPage {
  readonly url: string;
  readonly title: string;
  /** Missing when nobody knows it. */
  readonly publishedAt?: string | undefined;
  /** The parts that fit the question, or the text of the page. */
  readonly text: string;
}

/** Searches the web. The words of the agent go to another company. */
export interface SearchProvider extends Ability {
  readonly search: (request: SearchRequest, signal?: AbortSignal) => Promise<readonly WebPage[]>;
  /**
   * Gives the text of these pages. One that nobody can read is left out. Missing when the service
   * cannot read a page: the tool of the agent then only searches.
   */
  readonly read?: (urls: readonly string[], signal?: AbortSignal) => Promise<readonly WebPage[]>;
}
