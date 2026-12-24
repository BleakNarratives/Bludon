import { explain, must } from './engines.ts';
import type { Engine } from './engines.ts';

const READY = 'ready';

export interface NewContainer {
  readonly image: string;
  readonly options: readonly string[];
  /** Runs before the container counts as started. */
  readonly script: string;
  /** The container and its files go when this process ends, also after a crash. */
  readonly isTemporary: boolean;
  /** A temporary container ends this much later than the others. */
  readonly lingerSeconds?: number;
}

/** The input of a container closes when nobody holds its program any more. */
const held = new Set<Bun.Subprocess>();

/** Starts a container that does nothing by itself. */
export async function startContainer(engine: Engine, container: NewContainer): Promise<void> {
  const { image, isTemporary, options, script } = container;
  if (isTemporary) {
    await startTemporary(engine, container);
    return;
  }
  await must(engine, [
    'run',
    '--detach',
    ...options,
    '--entrypoint',
    'sh',
    image,
    '-c',
    `${script}; exec tail -f /dev/null`,
  ]);
}

/**
 * The container reads from a pipe of this process. The system closes the pipe when the process
 * ends, for any reason. Then the container ends, and the engine deletes it.
 */
async function startTemporary(
  engine: Engine,
  { image, lingerSeconds = 0, options, script }: NewContainer,
): Promise<void> {
  const wait = `${script}; echo ${READY}; cat > /dev/null; exec sleep ${lingerSeconds}`;
  const child = Bun.spawn(
    [
      engine.program,
      'run',
      '--rm',
      '--interactive',
      ...options,
      '--entrypoint',
      'sh',
      image,
      '-c',
      wait,
    ],
    { stderr: 'pipe', stdin: 'pipe', stdout: 'pipe', windowsHide: true },
  );
  held.add(child);
  const errors = child.stderr.text();
  const decoder = new TextDecoder();
  let output = '';
  for await (const chunk of child.stdout) {
    output += decoder.decode(chunk, { stream: true });
    if (output.includes(READY)) {
      // This process can end without waiting for the container.
      child.unref();
      return;
    }
  }
  held.delete(child);
  throw await explain(engine, await errors);
}
