import type { Clone } from './clone.ts';
import type { Viewer, Waiting } from './view.ts';

/** Each failed try means that a teammate was faster, so this is enough for many at once. */
const MAX_TRIES = 30;
/** The server can say no for a moment, while it still takes the commit of somebody else. */
const MAX_REFUSALS = 4;
const PAUSE_MS = 150;

export interface Sent {
  /**
   * `late`: a teammate changed the same memory first. `refused`: the server says no. `waits`: it
   * does not answer.
   */
  readonly kind: 'late' | 'refused' | 'sent' | 'waits';
  /** What the server says. */
  readonly reason: string;
}

export interface Sender {
  readonly clone: Clone;
  readonly viewer: Viewer;
  readonly signal?: AbortSignal | undefined;
}

/** Puts a change on the newest commit of the team until the server takes it. */
export async function send(sender: Sender, name: string): Promise<Sent> {
  const { clone, signal, viewer } = sender;
  let refusals = 0;
  for (let tries = 0; tries < MAX_TRIES; tries += 1) {
    const { team, waiting } = await viewer.look();
    const own = waiting.get(name);
    if (own === undefined || own.isLate) {
      // Without a change, another session of this person has sent it.
      return { kind: own === undefined ? 'sent' : 'late', reason: '' };
    }
    const reason = await push(sender, name, { own, team });
    if (reason === '') {
      return { kind: 'sent', reason };
    }
    const problem = await clone.fetch(signal);
    if (problem !== '') {
      return { kind: 'waits', reason: problem };
    }
    const newest = await clone.readRefs();
    refusals = newest.team === team ? refusals + 1 : 0;
    if (refusals === MAX_REFUSALS) {
      return { kind: 'refused', reason };
    }
    await Bun.sleep(Math.random() * PAUSE_MS);
  }
  return { kind: 'waits', reason: 'Too many others write at this moment.' };
}

/** Gives the reason when the server does not take it. */
async function push(
  { clone, signal }: Sender,
  name: string,
  { own, team }: { readonly own: Waiting; readonly team: string },
): Promise<string> {
  const { commit, mine, parent } = own;
  const next =
    parent === team
      ? commit
      : await clone.commit({ blob: mine?.hash ?? '', like: commit, name, parent: team });
  const reason = await clone.push(next, signal);
  if (reason === '') {
    await clone.setWaiting(name, '', commit);
  }
  return reason;
}
