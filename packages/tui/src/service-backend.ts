import type { Dialog } from './dialog.ts';

/** A service that the agent can use over MCP. */
export interface ConnectedService {
  readonly id: string;
  /** What the developer has to know, for example that it needs a sign-in. */
  readonly note: string;
  /** What the developer can do with it here. */
  readonly changes: readonly ServiceChange[];
}

export type ServiceChange = 'remove' | 'sign in' | 'sign out';

/** One that the developer can connect with one choice. */
export interface KnownService {
  readonly id: string;
  readonly name: string;
  readonly about: string;
}

export interface ServiceBackend {
  readonly listServices: () => Promise<{
    readonly connected: readonly ConnectedService[];
    readonly known: readonly KnownService[];
  }>;
  /** Asks what is missing, for example the address of the company, and signs in. */
  readonly connectService: (id: string, dialog: Dialog) => Promise<void>;
  /** Asks for the address or the command of a service that Udon does not know. */
  readonly addService: (dialog: Dialog) => Promise<void>;
  readonly changeService: (id: string, change: ServiceChange, dialog: Dialog) => Promise<void>;
}
