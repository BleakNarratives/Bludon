import type { SavedState } from '@udon/provider-api';

import type { Engine } from './engines.ts';

/** `localhost` is no registry, so an engine never looks for these images on the internet. */
export const NAME = 'localhost/udon-environment';
export const LABEL = 'udon.project';

export interface SavedImage extends SavedState {
  readonly id: string;
}

export interface NewImage {
  readonly container: string;
  readonly image: string;
  readonly project: string;
  readonly signal: AbortSignal | undefined;
}

/** The images of Udon in one engine. */
export interface ImageStore {
  readonly list: (engine: Engine) => Promise<readonly SavedImage[]>;
  /** Makes an image of all files in a container, and gives its id. */
  readonly add: (engine: Engine, image: NewImage) => Promise<string>;
}

/**
 * Packs all files of a container. The `commit` of an engine can lose hard links, and then each
 * package is there twice: in the cache of its package manager and in the project.
 * What the next install downloads again anyway stays out.
 */
const PACK = `
  cd / && exec tar --create --one-file-system --xattrs '--xattrs-include=*' \
    '--exclude=./tmp/*' '--exclude=./var/lib/apt/lists/*' '--exclude=./var/cache/apt/*' \
    "--exclude=.$HOME/.cache/mise" .
`;
/** A file changed meanwhile, for example a log. The archive is whole. */
const CHANGED = 1;

export interface Pack {
  readonly output: ReadableStream<Uint8Array<ArrayBuffer>>;
  /** Rejects when the archive is not whole. */
  readonly ended: () => Promise<void>;
}

export function packFiles(
  { program, title }: Engine,
  { container, signal }: Pick<NewImage, 'container' | 'signal'>,
): Pack {
  const child = Bun.spawn([program, 'exec', container, 'sh', '-c', PACK], {
    ...(signal !== undefined && { signal }),
    stderr: 'pipe',
    stdin: 'ignore',
    stdout: 'pipe',
    windowsHide: true,
  });
  const errors = child.stderr.text();
  return {
    ended: async () => {
      const exitCode = await child.exited;
      if (exitCode > CHANGED || child.signalCode !== null) {
        const reason = await errors;
        throw new Error(`${title} could not read the files: ${reason.trim()}`);
      }
    },
    output: child.stdout,
  };
}

/** A path can hold characters that mean something in a label. */
export function encode(project: string): string {
  return Buffer.from(project).toString('base64url');
}

export function decode(label: string): string {
  return Buffer.from(label, 'base64url').toString();
}
