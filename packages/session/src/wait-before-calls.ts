import type { ExtensionFactory } from '@earendil-works/pi-coding-agent';

/** Lets the session wait between two steps, so that no command stops in the middle. */
export function waitBeforeCalls(mayGoOn: (() => Promise<boolean>) | undefined): ExtensionFactory {
  return (pi) => {
    pi.on('tool_call', async () => {
      const goesOn = (await mayGoOn?.()) ?? true;
      return goesOn
        ? {}
        : { block: true, reason: 'Udon did not run this, because the session closes or moves.' };
    });
  };
}
