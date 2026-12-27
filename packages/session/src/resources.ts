import path from 'node:path';

import { DefaultResourceLoader } from '@earendil-works/pi-coding-agent';
import type { SettingsManager } from '@earendil-works/pi-coding-agent';
import type { ModelExtensions } from '@udon/provider-api';

import type { CallGuard } from './call-guard.ts';
import { watchLimits } from './limits.ts';
import type { StartOptions } from './pi.ts';
import { SYSTEM_PROMPT } from './prompt.ts';

/** What Pi loads: the providers, the guards of Udon, and the texts of the project. */
export async function loadResources(
  { factories, paths }: ModelExtensions,
  settingsManager: SettingsManager,
  {
    folder,
    gateway,
    guard,
    memory = '',
    onEvent,
    piHome,
    repo,
    spending,
  }: StartOptions & { readonly guard: CallGuard; readonly piHome: string },
): Promise<DefaultResourceLoader> {
  const loader = new DefaultResourceLoader({
    additionalExtensionPaths: [...paths],
    // Skills are text, like AGENTS.md, so the agent may read those of the repository.
    additionalSkillPaths: [path.join(repo, '.agents', 'skills')],
    agentDir: piHome,
    ...(memory !== '' && { appendSystemPrompt: [memory] }),
    cwd: repo,
    extensionFactories: [
      ...factories,
      watchLimits(onEvent),
      ...(spending === undefined ? [] : [spending.guard]),
      guard.watch,
      ...(gateway?.extensions ?? []),
    ],
    // The repository must not add code to Udon through its own `.pi` folder.
    noExtensions: true,
    settingsManager,
    // The agent reads a skill by its path, and it knows only its own folder.
    skillsOverride: ({ diagnostics, skills }) => ({
      diagnostics,
      skills: skills.map((skill) => ({
        ...skill,
        filePath: skill.filePath.startsWith(`${repo}${path.sep}`)
          ? path.join(folder, path.relative(repo, skill.filePath))
          : skill.filePath,
      })),
    }),
    systemPrompt: SYSTEM_PROMPT,
  });
  await loader.reload();
  const [problem] = loader.getExtensions().errors;
  if (problem !== undefined) {
    throw new Error(`Could not load a model provider: ${problem.error}`);
  }
  return loader;
}
