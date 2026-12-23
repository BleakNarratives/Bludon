import { rename } from 'node:fs/promises';
import path from 'node:path';

import type { Sandbox } from '@udon/provider-api';
import { z } from 'zod';

import type { Git } from './git.ts';
import { isSameHead } from './head.ts';
import type { Head } from './head.ts';
import { OwnCommits } from './own-commits.ts';
import { openOwnGit } from './record-of-files.ts';
import type { SandboxCommits } from './sandbox-commits.ts';

/** Enough for a look back. The full history of a big repository can take minutes to send. */
const DEPTH = 100;
const OWN = 'refs/udon/commits/own';
const AGENT = 'refs/udon/commits/agent';

const head = z.strictObject({ branch: z.string(), commit: z.string() });
const state = z.strictObject({
  /** The newest commit of the developer. The agent may only add to it, never rewrite it. */
  floor: z.string(),
  /** Where both folders were the last time that they were equal. */
  shared: head,
});

type State = Readonly<z.infer<typeof state>>;

export interface CommitSyncOptions {
  readonly file: string;
  readonly folder: string;
  readonly git: Git;
  readonly own: OwnCommits;
  readonly remote: SandboxCommits;
}

/**
 * Keeps the branch and the commits of both folders equal. When both sides made a commit of their
 * own, each keeps its own, and the commits of the agent wait at `refs/udon/agent`.
 */
export class CommitSync {
  readonly #options: CommitSyncOptions;
  #state: State | undefined;
  #isApart = false;

  public constructor(options: CommitSyncOptions) {
    this.#options = options;
  }

  /** Both sides made commits that do not follow each other. The developer has to merge them. */
  public get isApart(): boolean {
    return this.#isApart;
  }

  public async load(): Promise<this> {
    const file = Bun.file(this.#options.file);
    this.#state = (await file.exists()) ? state.parse(await file.json()) : undefined;
    return this;
  }

  /** `files` is the tree that the sandbox has, so its content does not travel again. */
  public async sync(files: string): Promise<void> {
    const own = await this.#options.own.read();
    if (own === undefined) {
      return;
    }
    if (this.#state === undefined) {
      await this.#send(own, files);
      return;
    }
    const agent = this.#options.remote.head;
    if (agent === undefined || isSameHead(own, agent)) {
      this.#isApart = false;
      await this.#agree(own, isSameHead(own, agent));
      return;
    }
    await this.#compare(own, agent, files);
  }

  async #agree(own: Head, isEqual: boolean): Promise<void> {
    if (isEqual && !isSameHead(own, this.#state?.shared)) {
      await this.#save({ floor: own.commit, shared: own });
    }
  }

  async #compare(own: Head, agent: Head, files: string): Promise<void> {
    const { shared, floor } = this.#state ?? { floor: own.commit, shared: own };
    if (isSameHead(agent, shared)) {
      await this.#send(own, files, agent);
      return;
    }
    await this.#receive(agent, floor);
    const isOwnOld = isSameHead(own, shared);
    if (await this.#isBefore(isOwnOld ? floor : own.commit, agent.commit)) {
      this.#isApart = !(await this.#options.own.move(own, agent));
      if (!this.#isApart) {
        await this.#save({ floor: isOwnOld ? floor : own.commit, shared: agent });
      }
      return;
    }
    await this.#learnOwn(own);
    if (!isOwnOld && (await this.#isBefore(agent.commit, own.commit))) {
      await this.#send(own, files, agent);
      return;
    }
    this.#isApart = true;
  }

  async #learnOwn({ branch }: Head): Promise<void> {
    const { folder, git } = this.#options;
    await git([
      'fetch',
      '--quiet',
      '--no-tags',
      '--no-write-fetch-head',
      '--no-auto-maintenance',
      `--depth=${DEPTH}`,
      folder,
      `+${branch}:${OWN}`,
    ]);
  }

  async #receive(agent: Head, floor: string): Promise<void> {
    const { git, own, remote } = this.#options;
    const { exitCode } = await git(['cat-file', '-e', agent.commit], { answers: [0, 1] });
    if (exitCode !== 0) {
      await remote.receive(agent, floor);
    }
    await git(['update-ref', AGENT, agent.commit]);
    await own.receive(AGENT);
  }

  async #send(own: Head, files: string, from?: Head): Promise<void> {
    const { git, remote } = this.#options;
    await this.#learnOwn(own);
    const hidden = [files, ...(from === undefined ? [] : [from.commit])];
    const { output: pack } = await git(['pack-objects', '--revs', '--stdout', '-q'], {
      input: [own.commit, ...hidden.map((id) => `^${id}`), ''].join('\n'),
    });
    const shallow = Bun.file(path.join(path.dirname(this.#options.file), 'shallow'));
    const isSent = await remote.move({
      from,
      identity: await this.#options.own.readIdentity(),
      pack,
      shallow: (await shallow.exists()) ? await shallow.bytes() : new Uint8Array(),
      to: own,
    });
    if (isSent) {
      this.#isApart = false;
      await this.#save({ floor: own.commit, shared: own });
    }
  }

  async #isBefore(first: string, second: string): Promise<boolean> {
    const { exitCode } = await this.#options.git(['merge-base', '--is-ancestor', first, second], {
      answers: [0, 1],
    });
    return exitCode === 0;
  }

  async #save(next: State): Promise<void> {
    const { file } = this.#options;
    await Bun.write(`${file}.new`, JSON.stringify(next));
    await rename(`${file}.new`, file);
    this.#state = next;
  }
}

export async function openCommits(options: {
  readonly folder: string;
  readonly git: Git;
  readonly remote: SandboxCommits;
  readonly sandbox: Sandbox;
  readonly state: string;
}): Promise<CommitSync> {
  const { folder, git, remote, sandbox, state: place } = options;
  return new CommitSync({
    file: path.join(place, `commits-${sandbox.id}.json`),
    folder,
    git,
    own: new OwnCommits(openOwnGit(folder), place),
    remote,
  }).load();
}
