import type { Recipe } from './recipe.ts';

/** One version for all, two weeks old when we chose it. The sums come from its release page. */
const MISE = {
  arm64: 'a6233fc2a0bec749f10c578c565c1c5a6418b34e905724b671288f69ab3dd21d',
  version: 'v2026.12.3',
  x64: '6bf81f3b5697e84af967aa94ebce9cc848ef5f1975216f19c1f211c6f476a172',
} as const;
const MISE_PROGRAM = '"$HOME/.local/bin/mise"';

export interface Step {
  readonly name: 'install' | 'system' | 'tools';
  /** What it installs, for a person. */
  readonly title: string;
  readonly script: string;
  /** Another key means that the step has to run again. */
  readonly key: string;
}

/** The id of the content of each file in the project. */
export type FileIds = ReadonlyMap<string, string>;

/** The steps of a recipe in their order. When one runs again, all after it do too. */
export function listSteps(recipe: Recipe, files: FileIds): readonly Step[] {
  const { install, system, tools } = recipe;
  const wanted = Object.entries(tools);
  const drafts: (Omit<Step, 'key'> & { readonly ids: readonly string[] })[] = [];
  if (system.length > 0) {
    drafts.push({
      ids: [],
      name: 'system',
      script: installPackages(system),
      title: system.join(', '),
    });
  }
  if (wanted.length > 0) {
    const title = wanted.map((tool) => tool.join(' ')).join(', ');
    drafts.push({ ids: [], name: 'tools', script: installTools(wanted), title });
  }
  if (install !== undefined) {
    const ids = findIds(install['when-changed'], files);
    drafts.push({ ids, name: 'install', script: install.run, title: install.run });
  }
  let before = '';
  return drafts.map(({ ids, name, script, title }) => {
    const text = JSON.stringify([before, script, ids]);
    before = new Bun.CryptoHasher('sha256').update(text).digest('hex');
    return { key: before, name, script, title };
  });
}

/**
 * Names what a saved state must have to be a good start: the packages and the tools. The install
 * command is not in it, because it runs again on top of the old result when its files changed.
 */
export function findStartKey(recipe: Recipe): string {
  const steps = listSteps(recipe, new Map()).filter(({ name }) => name !== 'install');
  return steps.at(-1)?.key ?? '';
}

function findIds(patterns: readonly string[], files: FileIds): readonly string[] {
  const globs = patterns.map((pattern) => new Bun.Glob(pattern));
  return [...files]
    .filter(([name]) => globs.some((glob) => glob.match(name)))
    .map((file) => file.join(' '))
    .toSorted();
}

function installPackages(names: readonly string[]): string {
  return `
    command -v apt-get > /dev/null || { echo 'Only Debian and Ubuntu have these packages.'; exit 1; }
    root=; [ "$(id -u)" = 0 ] || root=sudo
    export DEBIAN_FRONTEND=noninteractive
    $root apt-get update -qq && $root apt-get install -y -qq --no-install-recommends ${names.join(' ')}
  `;
}

/** The names and versions passed the check of the recipe, so they need no quotes. */
function installTools(tools: readonly (readonly [string, number | string])[]): string {
  return `
    set -e
    # A setting of the project itself must not change what the recipe says.
    cd /
    if [ "$(${MISE_PROGRAM} --version 2> /dev/null | cut -d ' ' -f 1)" != '${MISE.version.slice(1)}' ]; then
      case "$(uname -m)" in
        aarch64 | arm64) kind=arm64 sum=${MISE.arm64} ;;
        x86_64) kind=x64 sum=${MISE.x64} ;;
        *) echo "There are no tools for $(uname -m)."; exit 1 ;;
      esac
      place=$(mktemp -d)
      curl -fsSL --retry 3 -o "$place/mise.tar.gz" \
        "https://github.com/jdx/mise/releases/download/${MISE.version}/mise-${MISE.version}-linux-$kind.tar.gz"
      echo "$sum  $place/mise.tar.gz" | sha256sum --check --quiet || {
        echo 'The download of mise has the wrong checksum.'
        rm -r "$place"
        exit 1
      }
      tar -xzf "$place/mise.tar.gz" -C "$place"
      mkdir -p "$HOME/.local/bin"
      mv "$place/mise/bin/mise" ${MISE_PROGRAM}
      rm -r "$place"
    fi
    rm -f "$HOME/.config/mise/config.toml"
    ${MISE_PROGRAM} use --global --yes ${tools.map((tool) => tool.join('@')).join(' ')}
  `;
}

/** Prints the variables that a command needs to find the tools, as JSON. */
export const TOOL_VARIABLES = `cd / && ${MISE_PROGRAM} env --json`;
