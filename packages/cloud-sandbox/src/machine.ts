import type { Listener } from '@udon/command-runner';
import type { NewSandbox, StateName } from '@udon/provider-api';

/** The folder of the project in each machine. */
export const FOLDER = '/workspace';

/** A program that runs in a machine. */
export interface Channel {
  /** Can reject when the program is gone. */
  readonly write: (data: Uint8Array | string) => Promise<void>;
  /** Ends its input. Can reject when the program is gone. */
  readonly end: () => Promise<void>;
  /** Forces it to end. */
  readonly kill: () => Promise<void>;
  /** Its exit code, after everything that it said has arrived. Rejects when the connection breaks. */
  readonly ended: Promise<number>;
}

/** A machine of a company. Each call wakes it when it sleeps. */
export interface CloudMachine {
  /** `find` gives the machine for it after a restart. */
  readonly id: string;
  /** Starts a program as root, without a shell around it. */
  readonly start: (command: readonly string[], listener: Listener) => Promise<Channel>;
  /** The path is absolute. Creates the folders above it. */
  readonly writeFile: (path: string, content: Uint8Array) => Promise<void>;
  /** The path is absolute. Gives undefined when there is no such file. */
  readonly readFile: (path: string) => Promise<Uint8Array | undefined>;
  /** Stops the machine and keeps its files. */
  readonly sleep: () => Promise<void>;
  /** Deletes the machine. Does nothing when it is gone already. */
  readonly destroy: () => Promise<void>;
  /** Missing when the company cannot save the files, or cannot forget them by itself. */
  readonly save?: (name: StateName, signal?: AbortSignal) => Promise<void>;
  /**
   * Starts the time until the machine sleeps again. Missing when the company knows by itself that a
   * command runs.
   */
  readonly stayAwake?: () => Promise<void>;
}

/** The machines of one account. */
export interface Cloud {
  readonly create: (wanted: NewSandbox) => Promise<CloudMachine>;
  /** Gives undefined for a machine that is gone, or that Udon did not make. */
  readonly find: (id: string) => Promise<CloudMachine | undefined>;
}

/** A company that rents machines. */
export interface CloudService {
  /** The name in the config. */
  readonly name: string;
  /** The name for people. */
  readonly title: string;
  /** Rejects when the company does not accept the key. */
  readonly connect: (key: string) => Promise<Cloud>;
}
