import type { CommandRequest, Sandbox } from "@udon/provider-api";

import { groupMembers, identify, isStillRunning, parseIdentity, signalGroup } from "./processes.ts";

/** The shell waits for one line, so the caller can save the handle before the command starts. */
const GATE = 'IFS= read -r go || exit 125; exec "$1" -c "$2" </dev/null';
/** Time for the last output after the shell ends. A background process can hold the pipe open for ever. */
const LAST_OUTPUT_MS = 200;
const MS_PER_SECOND = 1000;
const STOP_POLL_MS = 50;
const STOP_POLLS = 40;

/** Runs commands on this computer, with the rights of the developer. */
export const localSandbox: Sandbox = { name: "local", run, stop };

async function run(request: CommandRequest): Promise<number> {
  if (request.signal?.aborted === true) {
    throw new Error("aborted");
  }
  const child = spawnBehindGate(request);
  try {
    request.onReady(JSON.stringify(await identify(child.pid)));
  } catch (error) {
    signalGroup(child.pid, "SIGKILL");
    throw error;
  }

  using stopper = createStopper(request);
  const readers = [child.stdout.getReader(), child.stderr.getReader()];
  const output = Promise.all(readers.map(async (reader) => forward(reader, request.onOutput)));
  await child.stdin.write("go\n");
  await child.stdin.end();

  const result = await Promise.race([child.exited, stopper.stopped]);
  if (result instanceof Error) {
    await stopGroup(child.pid);
  }
  await Promise.race([output, Bun.sleep(LAST_OUTPUT_MS)]);
  await Promise.all(readers.map(async (reader) => reader.cancel()));
  if (result instanceof Error) {
    throw result;
  }
  return result;
}

function spawnBehindGate(request: CommandRequest): Bun.Subprocess<"pipe", "pipe", "pipe"> {
  const shell = Bun.which("bash") ?? "/bin/sh";
  return Bun.spawn(["/bin/sh", "-c", GATE, "udon", shell, request.command], {
    cwd: request.cwd,
    // The command gets its own process group. One signal then reaches all its children.
    detached: true,
    env: request.env,
    stderr: "pipe",
    stdin: "pipe",
    stdout: "pipe",
    windowsHide: true,
  });
}

/** Gives the reason when the command must stop before its end. */
function createStopper({
  signal,
  timeoutSeconds,
}: CommandRequest): Disposable & { readonly stopped: Promise<Error> } {
  const { promise, resolve } = Promise.withResolvers<Error>();
  const onAbort = (): void => {
    resolve(new Error("aborted"));
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  if (signal?.aborted === true) {
    onAbort();
  }
  const timer =
    timeoutSeconds === undefined
      ? undefined
      : setTimeout(() => {
          resolve(new Error(`timeout:${timeoutSeconds}`));
        }, timeoutSeconds * MS_PER_SECOND);
  return {
    [Symbol.dispose]: () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    },
    stopped: promise,
  };
}

interface ChunkReader {
  readonly read: () => Promise<{ done: boolean; value?: Uint8Array | undefined }>;
}

async function forward(reader: ChunkReader, onOutput: (chunk: Buffer) => void): Promise<void> {
  for (;;) {
    const { done, value } = await reader.read();
    if (done || value === undefined) {
      return;
    }
    onOutput(Buffer.from(value));
  }
}

async function stop(handle: string): Promise<boolean> {
  const identity = parseIdentity(handle);
  if (await isStillRunning(identity)) {
    return stopGroup(identity.pid);
  }
  return false;
}

/** Asks the group to end, then forces it. Gives false when the group was already empty. */
async function stopGroup(group: number): Promise<boolean> {
  if (!signalGroup(group, "SIGTERM")) {
    return false;
  }
  for (let poll = 0; poll < STOP_POLLS; poll += 1) {
    const members = await groupMembers(group);
    if (members.length === 0) {
      return true;
    }
    await Bun.sleep(STOP_POLL_MS);
  }
  signalGroup(group, "SIGKILL");
  return true;
}
