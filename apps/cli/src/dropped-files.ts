import { constants, copyFile, mkdir, realpath, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { canLink } from '@udon/events';
import type { DroppedFile } from '@udon/events';

const PRIVATE = 0o700;
/** A path as a terminal writes it: with quotes, or with a backslash before each special letter. */
const WORD = /(?:\\.|'[^']*'|"[^"]*"|[^\s\\'"]|[  ])+/gu;
const QUOTED = /\\(?<letter>.)|'(?<single>[^']*)'|"(?<double>[^"]*)"/gu;

/**
 * A terminal pastes the paths of the files that somebody drops on it. Gives these files, and
 * nothing when the text is something else.
 */
export function createDropReader(
  home: string,
  repo: string,
): (pasted: string) => Promise<readonly DroppedFile[]> {
  return async (pasted) => {
    const text = pasted.trim();
    const whole = await find(text);
    const found =
      whole === undefined
        ? await Promise.all((text.match(WORD) ?? []).map(async (word) => find(unquote(word))))
        : [whole];
    // One word that is no file makes it a normal text.
    return found.every((file) => file !== undefined)
      ? Promise.all(found.map(async (file) => describe(file, home, repo)))
      : [];
  };
}

interface Found {
  readonly isFolder: boolean;
  readonly real: string;
}

async function find(file: string): Promise<Found | undefined> {
  if (!path.isAbsolute(file) || !canLink(file)) {
    return undefined;
  }
  try {
    const real = await realpath(file);
    const info = await stat(real);
    return { isFolder: info.isDirectory(), real };
  } catch {
    return undefined;
  }
}

async function describe(
  { isFolder, real }: Found,
  home: string,
  repo: string,
): Promise<DroppedFile> {
  const name = `${path.basename(real)}${isFolder ? '/' : ''}`;
  if (real.startsWith(`${repo}${path.sep}`)) {
    // In a sandbox, the project stands at another place.
    return { name, path: `./${path.relative(repo, real)}` };
  }
  const temporary = await realpath(tmpdir());
  const isTemporary = !isFolder && real.startsWith(`${temporary}${path.sep}`);
  return { name, path: isTemporary ? await keep(home, real) : real };
}

/** MacOS deletes the picture of a new screenshot soon after somebody dropped it. */
async function keep(home: string, file: string): Promise<string> {
  const folder = path.join(home, 'dropped', Bun.randomUUIDv7());
  await mkdir(folder, { mode: PRIVATE, recursive: true });
  const copy = path.join(folder, path.basename(file));
  await copyFile(file, copy, constants.COPYFILE_FICLONE);
  return copy;
}

function unquote(word: string): string {
  if (URL.canParse(word) && word.startsWith('file://')) {
    return Bun.fileURLToPath(word);
  }
  let plain = '';
  let end = 0;
  for (const { 0: quoted, groups, index } of word.matchAll(QUOTED)) {
    plain += word.slice(end, index);
    plain += groups?.['letter'] ?? groups?.['single'] ?? groups?.['double'] ?? '';
    end = index + quoted.length;
  }
  return plain + word.slice(end);
}
