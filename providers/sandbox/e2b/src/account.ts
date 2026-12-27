import type {
  CommandExitError,
  ConnectionOpts,
  FileNotFoundError,
  GuestUnresponsiveError,
  Sandbox,
  SandboxNotFoundError,
  TemplateBase,
  TemplateClass,
  TemplateNotFoundError,
} from 'e2b';

/** What a call to E2B needs. */
export interface Account {
  readonly boxes: typeof Sandbox;
  readonly templates: typeof TemplateBase;
  /** Debian with git, Python, Node and a compiler. */
  readonly image: TemplateClass;
  readonly options: Pick<ConnectionOpts, 'apiKey'>;
  readonly errors: {
    /** A program ended with a code that is not zero. */
    readonly exit: typeof CommandExitError;
    readonly gone: typeof SandboxNotFoundError;
    /** The machine hung when it went to sleep, so its memory is of no use. */
    readonly hung: typeof GuestUnresponsiveError;
    readonly noFile: typeof FileNotFoundError;
    readonly noTemplate: typeof TemplateNotFoundError;
  };
}

/** Rejects when E2B does not accept the key. */
export async function openAccount(apiKey: string): Promise<Account> {
  // It takes a moment to load, and most sessions never need it.
  const sdk = await import('e2b');
  // E2B has no call that only looks at the key.
  await sdk.Sandbox.list({ apiKey, limit: 1 }).nextItems();
  return {
    boxes: sdk.Sandbox,
    errors: {
      exit: sdk.CommandExitError,
      gone: sdk.SandboxNotFoundError,
      hung: sdk.GuestUnresponsiveError,
      noFile: sdk.FileNotFoundError,
      noTemplate: sdk.TemplateNotFoundError,
    },
    image: new sdk.TemplateBase().fromBaseImage(),
    options: { apiKey },
    templates: sdk.TemplateBase,
  };
}
