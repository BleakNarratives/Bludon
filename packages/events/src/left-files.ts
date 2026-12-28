import { z } from 'zod';

/** Why a file waits for the developer. */
export const fileQuestion = z.strictObject({
  kind: z.enum(['deleted', 'in-the-way', 'link-outside', 'many-deleted', 'old-text', 'same-lines']),
  path: z.string(),
});

export type FileQuestion = Readonly<z.infer<typeof fileQuestion>>;

interface FilesWaiting {
  readonly areCommitsApart: boolean;
  readonly areCommitsUnsafe: boolean;
  readonly questions: readonly FileQuestion[];
}

const REASONS = {
  deleted: 'one side deleted it, and the other changed it',
  'in-the-way': 'the agent made it, and you keep this place private',
  'link-outside': 'the agent made a link that leads out of the project',
  'old-text': 'a save looks as if it started from an old text',
  'same-lines': 'you and the agent changed the same lines',
} as const satisfies Record<Exclude<FileQuestion['kind'], 'many-deleted'>, string>;
const SHOWN = 3;

/** Says in lines for a person what they have to settle. */
export function describeWaiting({
  areCommitsApart,
  areCommitsUnsafe,
  questions,
}: FilesWaiting): readonly string[] {
  return [
    ...questions.flatMap(({ kind, path }) =>
      kind === 'many-deleted' ? [] : [`${path} waits for you: ${REASONS[kind]}.`],
    ),
    ...describeDeleted(questions.filter(({ kind }) => kind === 'many-deleted')),
    ...(areCommitsApart
      ? [
          'You and the agent made commits that do not fit. Merge refs/udon/agent in the folder of the session.',
        ]
      : []),
    ...(areCommitsUnsafe
      ? [
          'The commits of the agent hold a private file or a link out of the project. They wait at refs/udon/agent. Ask the agent to write its commits again without it.',
        ]
      : []),
  ];
}

function describeDeleted(files: readonly FileQuestion[]): readonly string[] {
  if (files.length === 0) {
    return [];
  }
  const names = files.slice(0, SHOWN).map(({ path }) => path);
  const rest = files.length > SHOWN ? ` and ${files.length - SHOWN} more` : '';
  return [
    `The agent deleted ${files.length} files in its sandbox. You still have them, and they wait for you: ${names.join(', ')}${rest}.`,
  ];
}

/** The old place of a session has work that is nowhere else, so the session did not move. */
export class WorkLeftError extends Error {
  public override readonly name = 'WorkLeftError';
  /** Some of the files. Empty when the work is in commits, or when Udon cannot say it. */
  public readonly files: readonly string[];

  public constructor(files: readonly string[]) {
    super('The sandbox has work that is nowhere else, so the session stays there.');
    this.files = files;
  }
}
