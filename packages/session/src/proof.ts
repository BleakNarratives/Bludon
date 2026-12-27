import type { ProvenCheck, Sandbox } from '@udon/provider-api';
import type { JobRecord, WorkCommit } from '@udon/workspace';
import { z } from 'zod';

import { describe } from './clean-check.ts';
import { runClean } from './clean-run.ts';
import type { CleanEnd, CleanPlace } from './clean-run.ts';
import { openOutputFile } from './output.ts';
import { createSkipCounter } from './skipped-tests.ts';

const MS_PER_SECOND = 1000;

/** What Udon itself saw. The text of a model never gets here. */
const proof = z.strictObject({
  /** The commit of the base branch. */
  base: z.string(),
  command: z.string(),
  /** Null when the command did not start or did not end. */
  exitCode: z.number().nullable(),
  output: z.string(),
  /** The sandbox provider. */
  place: z.string(),
  seconds: z.number(),
  /** So many tests did not run, as far as the output says it. */
  skipped: z.number(),
  /** What failed before the command could start. */
  step: z.string(),
});

type Proof = Readonly<z.infer<typeof proof>>;

export interface ProofWork extends CleanPlace {
  readonly commit: WorkCommit;
  readonly onOutput: (chunk: Buffer) => void;
  /** Says what happens now. */
  readonly onStage: (title: string) => void;
  readonly record: Pick<JobRecord, 'findProof' | 'saveProof'>;
}

/**
 * Runs one check in a fresh sandbox that has only this commit, and keeps what it saw. It does not
 * run a check again that passed for the same commit.
 */
export async function prove(work: ProofWork, { command, name }: ProvenCheck): Promise<boolean> {
  const { commit, onStage, project, record } = work;
  const key = { commit: commit.id, name, project };
  const known = readProof(record.findProof(key));
  if (known?.command === command && isGood(known)) {
    onStage(`✓ ${name} passed before for this commit: ${command}`);
    return true;
  }
  onStage(`Checks ${name} in a new sandbox: ${command}`);
  const made = await run(work, command);
  record.saveProof(key, JSON.stringify(made));
  onStage(describeProof(name, made));
  return isGood(made);
}

async function run(work: ProofWork, command: string): Promise<Proof> {
  const { commit, onOutput, provider } = work;
  const output = await openOutputFile();
  const skips = createSkipCounter();
  const add = (chunk: Buffer): void => {
    output.add(chunk);
    onOutput(chunk);
  };
  let isCommand = false;
  let end: CleanEnd = { exitCode: null, step: '' };
  const start = performance.now();
  try {
    const ended = await runClean(work, {
      findCommand: () => command,
      inspect: async (sandbox) => inspect(sandbox, commit.id),
      // What was installed for another commit is no clean start.
      isSaved: false,
      onOutput: (chunk) => {
        add(chunk);
        if (isCommand) {
          skips.add(chunk);
        }
      },
      onStep: (step) => {
        isCommand = step === '';
        end = { exitCode: null, step };
      },
      signal: undefined,
    });
    end = ended ?? end;
  } catch (error) {
    add(Buffer.from(`\n${describe(error)}\n`));
  }
  return {
    ...end,
    base: commit.base.id,
    command,
    output: await output.finish(),
    place: provider.name,
    seconds: (performance.now() - start) / MS_PER_SECOND,
    skipped: skips.finish(),
  };
}

/** The sandbox does not get each file, for example no private one. Then it tests something else than CI. */
async function inspect(sandbox: Sandbox, commit: string): Promise<void> {
  const chunks: Buffer[] = [];
  await sandbox.run({
    command: 'git rev-parse HEAD && git status --porcelain',
    cwd: sandbox.folder,
    env: {},
    onOutput: (chunk) => {
      chunks.push(chunk);
    },
    onReady: () => {
      // It ends in a moment.
    },
  });
  const [id, ...changes] = Buffer.concat(chunks).toString().trimEnd().split('\n');
  if (id !== commit || changes.length > 0) {
    throw new Error(
      `The sandbox does not have exactly the files of the commit:\n${changes.join('\n')}`,
    );
  }
}

function isGood({ exitCode, skipped }: Proof): boolean {
  return exitCode === 0 && skipped === 0;
}

function describeProof(name: string, made: Proof): string {
  const { exitCode, seconds, skipped, step } = made;
  if (isGood(made)) {
    return `✓ ${name} passed in ${Math.round(seconds)} s`;
  }
  if (exitCode === 0) {
    return `✗ ${name} passed, but ${skipped} tests did not run. This is no proof, so CI runs it.`;
  }
  return `✗ ${name} failed${step === '' ? '' : ` at this step: ${step}`}. CI runs it.`;
}

function readProof(text: string | null): Proof | undefined {
  return text === null ? undefined : proof.safeParse(JSON.parse(text)).data;
}
