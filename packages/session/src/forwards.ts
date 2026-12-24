import type { Forward, Sandbox } from '@udon/provider-api';

import type { OpenPort } from './machine.ts';

/**
 * Opens the servers of a sandbox on the computer of the developer, but only those that they want.
 * The agent chooses its ports. It could take the port of a database that does not run now, and then
 * the programs of the developer would send it their password.
 */
export class Forwards implements AsyncDisposable {
  readonly #sandbox: Sandbox;
  readonly #open = new Map<number, Promise<Forward | undefined>>();
  /** The developer opened these in this session. */
  readonly #clicked = new Set<number>();
  /** The developer closed these. They stay closed, also when the recipe names them. */
  readonly #refused = new Set<number>();
  #isClosed = false;

  public constructor(sandbox: Sandbox) {
    this.#sandbox = sandbox;
  }

  /** Opens what is new and closes what is gone. Says where each server is on this computer. */
  public async follow(
    ports: readonly OpenPort[],
    trusted: readonly number[],
  ): Promise<readonly OpenPort[]> {
    if (this.#sandbox.isOnSharedMachine) {
      return ports.map((one) => ({ ...one, localPort: one.port }));
    }
    const wanted = new Set(ports.map(({ port }) => port));
    const gone = [...this.#open.keys()].filter((port) => !wanted.has(port));
    await Promise.all(gone.map(async (port) => this.#close(port)));
    return Promise.all(
      ports.map(async (one) => {
        const isWanted =
          !this.#refused.has(one.port) &&
          (trusted.includes(one.port) || this.#clicked.has(one.port));
        const localPort = isWanted ? await this.#find(one.port) : undefined;
        return localPort === undefined ? one : { ...one, localPort };
      }),
    );
  }

  /** The developer wants this one. Gives the port on this computer. */
  public async open(port: number): Promise<number | undefined> {
    if (this.#sandbox.isOnSharedMachine) {
      return port;
    }
    this.#refused.delete(port);
    this.#clicked.add(port);
    return this.#find(port);
  }

  /** The server goes on in the sandbox, but nothing on this computer leads to it. */
  public async close(port: number): Promise<void> {
    this.#clicked.delete(port);
    this.#refused.add(port);
    await this.#close(port);
  }

  public async [Symbol.asyncDispose](): Promise<void> {
    this.#isClosed = true;
    await Promise.all([...this.#open.keys()].map(async (port) => this.#close(port)));
  }

  async #find(port: number): Promise<number | undefined> {
    if (this.#isClosed) {
      return undefined;
    }
    const forward = this.#open.get(port) ?? this.#start(port);
    this.#open.set(port, forward);
    const found = await forward;
    if (found === undefined) {
      // The next look tries again.
      this.#open.delete(port);
    }
    return found?.port;
  }

  async #start(port: number): Promise<Forward | undefined> {
    try {
      return await this.#sandbox.forward?.(port);
    } catch {
      // The server still runs in the sandbox. The screen shows it without a way to open it.
      return undefined;
    }
  }

  async #close(port: number): Promise<void> {
    const forward = this.#open.get(port);
    this.#open.delete(port);
    const found = await forward;
    await found?.[Symbol.asyncDispose]();
  }
}
