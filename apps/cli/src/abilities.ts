import { createBrowsers } from '@udon/browser-local';
import { createAgentDesktop } from '@udon/computer-agent-desktop';
import { createCuaDriver } from '@udon/computer-cua-driver';
import { NONE } from '@udon/config';
import type { Config } from '@udon/config';
import type {
  Ability,
  BrowserProvider,
  ComputerProvider,
  SearchProvider,
} from '@udon/provider-api';
import { createExaSearch } from '@udon/search-exa';
import type { Abilities } from '@udon/session';

/** All that Udon knows, by their kind. The first one of a kind is the usual one. */
export interface KnownAbilities {
  readonly browser: readonly BrowserProvider[];
  readonly computer: readonly ComputerProvider[];
  readonly search: readonly SearchProvider[];
}

export function listAbilities(home: string): KnownAbilities {
  return {
    browser: createBrowsers(home),
    computer: [createCuaDriver(), createAgentDesktop(home)],
    search: [createExaSearch(home)],
  };
}

/** What the developer chose. Only their own file can say it, never the one of a project. */
export function findAbilities(
  home: string,
  { browser, computer, search }: Pick<Config, keyof KnownAbilities>,
): Abilities {
  const known = listAbilities(home);
  return {
    browser: find('browser', browser, known.browser),
    computer: find('computer', computer, known.computer),
    search: find('search', search, known.search),
  };
}

function find<One extends Ability>(
  kind: keyof KnownAbilities,
  wanted: string | undefined,
  known: readonly One[],
): One | undefined {
  const found = known.find(({ name }) => name === wanted);
  if (found === undefined && wanted !== undefined && wanted !== NONE) {
    const names = [...known.map(({ name }) => name), NONE].join(', ');
    throw new Error(`Your config says "${kind}: ${wanted}". Udon knows only: ${names}`);
  }
  return found;
}
