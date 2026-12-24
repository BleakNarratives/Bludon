import { mkdir } from 'node:fs/promises';
import path from 'node:path';

/** The system allows about 100 letters for the path of a socket, so the id would be too long. */
const NAME_LENGTH = 12;
const MAX_PATH = 100;
/** Only the developer can talk to their sessions. */
const PRIVATE = 0o700;

export interface Address {
  /** What a screen connects to. */
  readonly socket: string;
  /** What the process of the session says when it breaks. */
  readonly log: string;
}

/** Where the process of a session listens. */
export async function findAddress(home: string, sessionId: string): Promise<Address> {
  const folder = path.join(home, 'run');
  if (process.platform !== 'win32' && Buffer.byteLength(folder) + NAME_LENGTH > MAX_PATH) {
    throw new Error(`The path ${home} is too long for a session. Set UDON_HOME to a shorter one.`);
  }
  await mkdir(folder, { mode: PRIVATE, recursive: true });
  const hash = new Bun.CryptoHasher('sha256').update(`${home}\n${sessionId}`).digest('hex');
  const name = hash.slice(0, NAME_LENGTH);
  return {
    log: path.join(folder, `${name}.log`),
    socket:
      process.platform === 'win32' ? String.raw`\\.\pipe\udon-${hash}` : path.join(folder, name),
  };
}
