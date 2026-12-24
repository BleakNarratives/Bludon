import type { SandboxProvider } from '@udon/provider-api';
import type { ProjectPlaces } from '@udon/workspace';

/** Asks if the files of the project may go to another computer. */
export type AskRemote = (title: string) => Promise<boolean>;

interface Wanted {
  readonly name: string;
  readonly sandboxes: readonly SandboxProvider[];
  readonly project: string;
  readonly ask: AskRemote | undefined;
  readonly record: ProjectPlaces;
}

/**
 * Gives the provider with this name. The developer says yes once for each project and provider,
 * before the first file leaves this computer. Without a way to ask, the answer is no.
 */
export async function findProvider({
  ask,
  name,
  project,
  record,
  sandboxes,
}: Wanted): Promise<SandboxProvider> {
  const known = sandboxes.find((one) => one.name === name);
  if (known === undefined) {
    const names = sandboxes.map((one) => one.name).join(', ');
    throw new Error(`Udon does not know the sandbox "${name}". It knows: ${names}.`);
  }
  const provider = (await known.choose?.()) ?? known;
  if (provider.isRemote === true && !record.mayGoTo(project, provider.name)) {
    const title = provider.title ?? provider.name;
    if (ask === undefined || !(await ask(title))) {
      throw new Error(
        `The files of this project stay on this computer, because you did not allow that they go to ${title}. Udon asks for it in a terminal.`,
      );
    }
    record.noteMayGoTo(project, provider.name);
  }
  return provider;
}
