import { RpcSession } from 'capnweb';
import type { RpcStub } from 'capnweb';

import type { DeveloperGate } from './developer-gate.ts';
import type { GuestGate } from './guest-gate.ts';
import { readHello, RefusedError } from './hello.ts';
import { askWhenThere } from './hosted-session.ts';
import { createLineWire, LostError, readLines } from './line-wire.ts';
import type { LineWire } from './line-wire.ts';
import type { Entered } from './remote-types.ts';
import { PING_MS } from './serve.ts';

const MAX_LINE = 32_000_000;
const ANSWER_MS = 20_000;
const FIRST_WAIT_MS = 500;
const LONGEST_WAIT_MS = 10_000;
const GROWTH = 2;
const MAX_PROBLEM = 2000;
/** SSH is there, and does not let this person in, or it is not the server of before. */
const NO_ENTRY = /Permission denied|Host key verification failed|Too many authentication failures/u;

/**
 * What a server has for the developer, and for a guest. `enter` says who this is, and the server
 * has no other calls for them.
 */
export type ServerGate<Desk> = DeveloperGate<Desk> &
  Pick<GuestGate, 'listSessions' | 'say' | 'watch'>;

/** One connection to a server. The next one has other stubs. */
export interface Line<Desk> {
  readonly entered: Entered;
  readonly gate: RpcStub<ServerGate<Desk>>;
  readonly wire: LineWire;
}

export interface ServerLinkOptions {
  /** `isAgain` is for a connection that broke. Then nobody can answer a question of the program. */
  readonly nameCommand: (isAgain: boolean) => readonly string[];
}

/** Holds the connection to a server, and connects again after it broke. */
export class ServerLink<Desk> {
  readonly #nameCommand: ServerLinkOptions['nameCommand'];
  readonly #listeners = new Set<() => void>();
  #line: PromiseWithResolvers<Line<Desk>> = Promise.withResolvers();
  #current: Line<Desk> | undefined;
  #isClosed = false;

  public constructor({ nameCommand }: ServerLinkOptions) {
    this.#nameCommand = nameCommand;
  }

  /** The connection broke, and Udon tries again. */
  public get isLost(): boolean {
    return this.#current?.wire.isLost() ?? true;
  }

  /** The connection now, or the next one. Rejects when the server lets nobody in any more. */
  public get line(): Promise<Line<Desk>> {
    return this.#line.promise;
  }

  /** The first connection. SSH can ask for a password in the terminal. */
  public async connect(): Promise<Entered> {
    const line = await startLine<Desk>(this.#nameCommand(false));
    this.#use(line);
    return line.entered;
  }

  /** Runs the call again when the connection breaks before the answer. */
  public async ask<Answer>(work: (line: Line<Desk>) => PromiseLike<Answer>): Promise<Answer> {
    for (;;) {
      const line = await this.line;
      try {
        return await work(line);
      } catch (error) {
        if (!line.wire.isLost() || this.#isClosed) {
          throw error;
        }
      }
    }
  }

  /** For what must not happen twice, when nobody can say if it happened. */
  public async tryOnce<Answer>(work: (line: Line<Desk>) => PromiseLike<Answer>): Promise<Answer> {
    const line = await this.line;
    try {
      return await work(line);
    } catch (error) {
      throw line.wire.isLost() ? new LostError() : error;
    }
  }

  /** Calls it each time when the connection breaks. Gives the end of it. */
  public onLost(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  public close(): void {
    this.#isClosed = true;
    this.#current?.wire.abort?.(new LostError());
  }

  #use(line: Line<Desk>): void {
    this.#current = line;
    this.#line.resolve(line);
    void this.#follow(line);
  }

  async #follow({ wire }: Line<Desk>): Promise<void> {
    await wire.lost;
    this.#line = Promise.withResolvers();
    // Nobody has to wait for it.
    void askWhenThere(this.#line.promise);
    if (this.#isClosed) {
      this.#line.reject(new LostError());
      return;
    }
    for (const listener of this.#listeners) {
      listener();
    }
    await this.#connectAgain();
  }

  async #connectAgain(): Promise<void> {
    let wait = FIRST_WAIT_MS;
    while (!this.#isClosed) {
      await Bun.sleep(wait);
      wait = Math.min(wait * GROWTH, LONGEST_WAIT_MS);
      try {
        const line = await startLine<Desk>(this.#nameCommand(true));
        this.#use(line);
        return;
      } catch (error) {
        if (error instanceof RefusedError) {
          this.#line.reject(error);
          return;
        }
        // The network is not back yet.
      }
    }
    this.#line.reject(new LostError());
  }
}

async function startLine<Desk>(command: readonly string[]): Promise<Line<Desk>> {
  const program = Bun.spawn([...command], {
    stderr: 'pipe',
    stdin: 'pipe',
    stdout: 'pipe',
    windowsHide: true,
  });
  const problem = readEnd(program.stderr);
  const lines = readLines(program.stdout, MAX_LINE);
  try {
    await readHello(lines);
  } catch (error) {
    program.kill();
    const reason = await problem;
    if (error instanceof RefusedError || reason === '') {
      throw error;
    }
    // Each try more looks like an attack to the server, and could lock the developer out.
    throw NO_ENTRY.test(reason) ? new RefusedError(reason) : new Error(reason);
  }
  const wire = createLineWire({
    close: () => {
      program.kill();
    },
    lines,
    write: (text) => {
      void program.stdin.write(text);
      void program.stdin.flush();
    },
  });
  const gate = new RpcSession<ServerGate<Desk>>(wire).getRemoteMain();
  const entered = await enter(async () => gate.enter(), wire);
  void keepAwake(async () => gate.ping(), wire);
  return { entered, gate, wire };
}

async function enter(call: () => PromiseLike<Entered>, wire: LineWire): Promise<Entered> {
  try {
    return await call();
  } catch (error) {
    if (wire.isLost()) {
      throw error;
    }
    wire.abort?.(error);
    throw new RefusedError(error instanceof Error ? error.message : String(error));
  }
}

/** Says that this side is there, and finds out if the other one is. */
async function keepAwake(ping: () => Promise<unknown>, wire: LineWire): Promise<void> {
  while (!wire.isLost()) {
    const isHere = await Promise.race([isAnswered(ping), Bun.sleep(ANSWER_MS)]);
    if (isHere !== true) {
      wire.abort?.(new LostError());
      return;
    }
    await Promise.race([wire.lost, Bun.sleep(PING_MS)]);
  }
}

async function isAnswered(ping: () => Promise<unknown>): Promise<boolean> {
  try {
    await ping();
    return true;
  } catch {
    return false;
  }
}

/** The last lines of what the program says about itself, for example why nobody can sign in. */
async function readEnd(output: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = '';
  try {
    for await (const part of output) {
      text = (text + decoder.decode(part, { stream: true })).slice(-MAX_PROBLEM);
    }
  } catch {
    // The program has gone.
  }
  return text.trim();
}
