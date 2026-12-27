import { addFleetCheck, findJobsFile, JOBS_FILE, writeFleetRules } from '@udon/config';
import type { NewFleetRules } from '@udon/config';
import { compareTexts, findProject } from '@udon/workspace';
import type { Trust } from '@udon/workspace';

import type { RecipeDialog, RecipeQuestion } from './recipe-gate.ts';
import type { UsefulCheck } from './useful-check.ts';

export interface ProjectFileOptions {
  /** Without it, the answer is no. */
  readonly dialog: RecipeDialog | undefined;
  readonly record: Trust;
}

/** What Udon wants to write into the file. */
interface Change extends Pick<RecipeQuestion, 'check' | 'kind'> {
  readonly before: string;
  readonly text: string;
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
    const file = Bun.file(await findJobsFile(this.#project));
    return (await file.exists()) ? file.text() : '';
  }

  /** Writes the rules for fleets after a yes of the developer. Rejects without it. */
  public async saveFleet(rules: NewFleetRules, signal: AbortSignal): Promise<void> {
    const before = await this.read();
    const text = writeFleetRules(before, rules);
    if (!(await this.#ask({ before, kind: 'fleet-rules', text }, signal))) {
      throw new Error(
        'Nothing is saved, because the developer did not say yes. Ask what they want to change.',
      );
    }
    await this.#write(before, text);
  }

  /**
   * Asks if each fleet of the project gets a check that helped in the last one. After a no, it does
   * not ask about this check again.
   */
  public async offerCheck(check: UsefulCheck, signal: AbortSignal): Promise<void> {
    const { dialog, record } = this.#options;
    if (dialog?.isThere?.() !== true || record.isRefused(this.#project, check.name)) {
      return;
    }
    const before = await this.read();
    const text = addFleetCheck(before, check);
    if (text === undefined) {
      return;
    }
    if (await this.#ask({ before, check, kind: 'fleet-check', text }, signal)) {
      await this.#write(before, text);
    } else if (!signal.aborted && dialog.isThere()) {
      // Without a screen, nobody said no.
      record.refuseCheck(this.#project, check.name);
    }
  }

  async #ask({ before, text, ...question }: Change, signal: AbortSignal): Promise<boolean> {
    const isAllowed = await this.#options.dialog?.allow(
      {
        ...question,
        ...(before !== '' && { changes: compareTexts(before, text) }),
        isFirst: before === '',
        recipe: text,
        secrets: [],
      },
      signal,
    );
    return isAllowed === true;
  }

  async #write(before: string, text: string): Promise<void> {
    const { record } = this.#options;
    if ((await this.read()) !== before) {
      throw new Error(`Nothing is saved, because ${JOBS_FILE} changed in between. Try it again.`);
    }
    await Bun.write(await findJobsFile(this.#project), text);
    // The yes was for the rules, so it does not count for jobs that nobody has allowed yet.
    if (before === '' || record.trustedJobs(this.#project) === before) {
      record.trustJobs(this.#project, text);
    }
  }
}
