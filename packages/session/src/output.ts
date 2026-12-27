import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

// The rules for the output come from Oppi (Apache-2.0), https://github.com/huggingface/oppi.

/** The most that the agent sees of one output. */
export const MAX_OUTPUT_CHARS = 12_000;
/** The first error is often at the start and the last one at the end, so the agent sees both. */
const HEAD_CHARS = 4000;
const TAIL_CHARS = 8000;
/** A longer line has no good place to cut. */
const MAX_LINE_CHARS = 2000;
/** Udon reads this much from each end of a larger output, so that it never fills the memory. */
const MAX_READ_BYTES = 1_000_000;

export interface OutputFile {
  readonly add: (chunk: Buffer) => void;
  /** Closes the file and gives the text for the agent. The file stays only when the text is cut. */
  readonly finish: () => Promise<string>;
}

/**
 * `save` puts a long output where the agent can read it, and gives the path there.
 * Without it, the agent reads the file on this computer.
 */
export async function openOutputFile(
  save?: (content: Uint8Array) => Promise<string>,
): Promise<OutputFile> {
  // The temporary folder can be shared. Only the developer can open a folder from mkdtemp.
  const folder = await mkdtemp(path.join(tmpdir(), 'udon-output-'));
  const name = path.join(folder, 'output.log');
  const file = Bun.file(name);
  const writer = file.writer();
  return {
    add: (chunk) => {
      void writer.write(chunk);
    },
    finish: async () => {
      await writer.end();
      const text = await readEnds(file);
      if (text.length <= MAX_OUTPUT_CHARS) {
        await rm(folder, { force: true, recursive: true });
        return text.trimEnd();
      }
      if (save === undefined) {
        return cutMiddle(text, name);
      }
      const place = await save(await file.bytes());
      await rm(folder, { force: true, recursive: true });
      return cutMiddle(text, place);
    },
  };
}

async function readEnds(file: Bun.BunFile): Promise<string> {
  const { size } = file;
  if (size <= MAX_READ_BYTES + MAX_READ_BYTES) {
    return collapseProgress(await file.text());
  }
  const ends = [file.slice(0, MAX_READ_BYTES), file.slice(size - MAX_READ_BYTES)];
  const [head, tail] = await Promise.all(ends.map(async (end) => end.text()));
  return collapseProgress(`${head}\n${tail}`);
}

/** Keeps what a terminal shows of a progress bar: the last state of the line. */
export function collapseProgress(text: string): string {
  // No regular expression: a search for "\r" takes too long in a line of a million characters.
  return text
    .replaceAll('\r\n', '\n')
    .split('\n')
    .map((line) => line.slice(line.lastIndexOf('\r') + 1))
    .join('\n');
}

function cutMiddle(text: string, file: string): string {
  const head = text.slice(0, text.lastIndexOf('\n', HEAD_CHARS) + 1 || HEAD_CHARS);
  const start = text.length - TAIL_CHARS;
  const nextLine = text.indexOf('\n', start) + 1;
  const tail = text.slice(nextLine > 0 && nextLine < start + MAX_LINE_CHARS ? nextLine : start);
  return `${head.trimEnd()}\n[The middle is left out. All of it is in ${file}. Search it with grep -n, or print lines with sed -n 'START,ENDp'.]\n${tail.trimEnd()}`;
}
