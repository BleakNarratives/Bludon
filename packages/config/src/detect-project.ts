import path from 'node:path';

import { detect, resolveCommand } from 'package-manager-detector';
import { z } from 'zod';

export interface ProjectFacts {
  /** For example `TypeScript`. Empty when no known file is there. */
  readonly languages: readonly string[];
  /** The package manager of a JavaScript project. */
  readonly packages: string | undefined;
  /** The commands of the project itself. */
  readonly test: string | undefined;
  readonly lint: string | undefined;
  /** The files with rules for agents. */
  readonly rules: readonly string[];
}

/** The file that a project in each language has. The first command is what this language always has. */
const LANGUAGES = [
  { file: 'tsconfig.json', name: 'TypeScript' },
  { file: 'Cargo.toml', name: 'Rust', test: 'cargo test' },
  { file: 'go.mod', name: 'Go', test: 'go test ./...' },
  { file: 'pyproject.toml', name: 'Python' },
  { file: 'requirements.txt', name: 'Python' },
  { file: 'Package.swift', name: 'Swift', test: 'swift test' },
  { file: 'Gemfile', name: 'Ruby' },
  { file: 'composer.json', name: 'PHP' },
  { file: 'mix.exs', name: 'Elixir', test: 'mix test' },
  { file: 'pom.xml', name: 'Java', test: 'mvn test' },
  { file: 'build.gradle', name: 'Java' },
  { file: 'build.gradle.kts', name: 'Kotlin' },
] as const satisfies readonly { file: string; name: string; test?: string }[];
const RULES = ['AGENTS.md', 'CLAUDE.md'] as const;

const manifest = z.object({ scripts: z.record(z.string(), z.string()).default({}) });

/** Looks at the files of a project. It runs nothing. */
export async function detectProject(folder: string): Promise<ProjectFacts> {
  const has = async (file: string): Promise<boolean> => Bun.file(path.join(folder, file)).exists();
  const [found, rules, script] = await Promise.all([
    keep(LANGUAGES, async ({ file }) => has(file)),
    keep(RULES, has),
    detectScripts(folder),
  ]);
  const names = found.map(({ name }) => name);
  const isPlainScript = script !== undefined && !names.includes('TypeScript');
  const usual = found.find((language) => 'test' in language);
  return {
    languages: [...new Set([...(isPlainScript ? ['JavaScript'] : []), ...names])],
    lint: script?.lint,
    packages: script?.packages,
    rules,
    test: script?.test ?? (usual !== undefined && 'test' in usual ? usual.test : undefined),
  };
}

/** What `package.json` says. Gives nothing without one that Udon can read. */
async function detectScripts(
  folder: string,
): Promise<Pick<ProjectFacts, 'lint' | 'packages' | 'test'> | undefined> {
  const file = Bun.file(path.join(folder, 'package.json'));
  if (!(await file.exists())) {
    return undefined;
  }
  const [found, read] = await Promise.all([
    detect({ cwd: folder, stopDir: folder }),
    file.json().catch((): unknown => undefined) as Promise<unknown>,
  ]);
  const { scripts } = manifest.safeParse(read).data ?? { scripts: {} };
  const nameScript = (script: string): string | undefined => {
    const command = resolveCommand(found?.agent ?? 'npm', 'run', [script]);
    return Object.hasOwn(scripts, script) && command !== null
      ? [command.command, ...command.args].join(' ')
      : undefined;
  };
  return { lint: nameScript('lint'), packages: found?.name, test: nameScript('test') };
}

async function keep<T>(all: readonly T[], isThere: (one: T) => Promise<boolean>): Promise<T[]> {
  const found = await Promise.all(all.map(async (one) => isThere(one)));
  return all.filter((...[, index]) => found[index] === true);
}
