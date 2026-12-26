import path from 'node:path';

import { JOBS_FILE, writeRoomRules } from '@udon/config';
import type { NewRoomRules } from '@udon/config';
import { compareTexts, findProject } from '@udon/workspace';
import type { Trust } from '@udon/workspace';

import type { RecipeDialog } from './recipe-gate.ts';

export interface ProjectFileOptions {
  /** Without it, the answer is no. */
  readonly dialog: RecipeDialog | undefined;
  readonly record: Trust;
}

/** The config file in the project of the developer, also when the agent works in a copy. */
export class ProjectFile {
  readonly #options: ProjectFileOptions;
  readonly #project: string;

  private constructor(project: string, options: ProjectFileOptions) {
    this.#options = options;
    this.#project = project;
  }

  /** `folder` can be any folder of the project. */
  public static async open(folder: string, options: ProjectFileOptions): Promise<ProjectFile> {
    return new ProjectFile(await findProject(folder), options);
  }

  /** Empty when there is no file. */
  public async read(): Promise<string> {
    const file = Bun.file(path.join(this.#project, JOBS_FILE));
    return (await file.exists()) ? file.text() : '';
  }

  /** Writes the rules for rooms after a yes of the developer. Rejects without it. */
  public async saveRoom(rules: NewRoomRules, signal: AbortSignal): Promise<void> {
    const { dialog, record } = this.#options;
    const before = await this.read();
    const text = writeRoomRules(before, rules);
    const isAllowed = await dialog?.allow(
      {
        ...(before !== '' && { changes: compareTexts(before, text) }),
        isFirst: before === '',
        kind: 'room-rules',
        recipe: text,
        secrets: [],
      },
      signal,
    );
    if (isAllowed !== true) {
      throw new Error(
        'Nothing is saved, because the developer did not say yes. Ask what they want to change.',
      );
    }
    if ((await this.read()) !== before) {
      throw new Error(`Nothing is saved, because ${JOBS_FILE} changed in between. Try it again.`);
    }
    await Bun.write(path.join(this.#project, JOBS_FILE), text);
    // The yes was for the rules, so it does not count for jobs that nobody has allowed yet.
    if (before === '' || record.trustedJobs(this.#project) === before) {
      record.trustJobs(this.#project, text);
    }
  }
}
