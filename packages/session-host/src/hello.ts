/**
 * The versions of the protocol that this Udon speaks. A new one comes only when an older program
 * would misunderstand the calls. New calls and new events alone need none.
 */
export const PROTOCOLS: readonly number[] = [1];

const HELLO = /^udon-door(?<versions>(?: \d+)+)$/u;
/** A shell can print its own greeting first. */
const MAX_NOISE = 200;

/** Another try gives the same answer. */
export class RefusedError extends Error {
  public override readonly name = 'RefusedError';
}

/** The first line that a server says. */
export function writeHello(): string {
  return `udon-door ${PROTOCOLS.join(' ')}\n`;
}

/** Waits for the first line of the server, and chooses the newest version that both speak. */
export async function readHello(lines: AsyncIterator<string, undefined>): Promise<number> {
  for (let count = 0; count < MAX_NOISE; count += 1) {
    const { done, value = '' } = await lines.next();
    if (done === true) {
      break;
    }
    const versions = HELLO.exec(value.trim())?.groups?.['versions'];
    if (versions !== undefined) {
      return choose(versions.trim().split(' ').map(Number));
    }
  }
  throw new Error('No Udon answered there.');
}

function choose(theirs: readonly number[]): number {
  const both = PROTOCOLS.filter((version) => theirs.includes(version));
  if (both.length === 0) {
    const isOld = Math.max(...theirs) < Math.max(...PROTOCOLS);
    throw new RefusedError(
      `The Udon there speaks another version. Update the one on ${isOld ? 'the server' : 'this computer'}.`,
    );
  }
  return Math.max(...both);
}
