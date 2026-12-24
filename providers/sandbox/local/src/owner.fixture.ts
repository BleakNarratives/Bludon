import { createLocalSandboxes } from './local.ts';

const LIFE_MS = 60_000;

/** Another process with a temporary sandbox. The test kills it. */
export async function ownSandbox(name: string): Promise<void> {
  const provider = createLocalSandboxes('').find((one) => one.name === name);
  const sandbox = await provider?.create({ isTemporary: true });
  process.stdout.write(sandbox?.id ?? '');
  await Bun.sleep(LIFE_MS);
}
