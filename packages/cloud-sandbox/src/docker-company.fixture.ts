import path from 'node:path';

import type { SandboxProvider } from '@udon/provider-api';

import type { Channel, Cloud, CloudMachine } from './machine.ts';
import { createCloudSandboxes } from './provider.ts';

const IMAGE = 'buildpack-deps:trixie-scm';
/** The one key that this company accepts. */
export const KEY = 'a-real-key';

/** A company without a bill: its machines are containers on this computer, reached as a cloud is. */
export function createDockerCompany(home: string): SandboxProvider {
  return createCloudSandboxes({ connect, name: 'docker-company', title: 'Docker Company' }, home);
}

async function connect(key: string): Promise<Cloud> {
  if (key !== KEY) {
    throw new Error('Docker Company does not know this key.');
  }
  await docker('version');
  return {
    create: async () => {
      const args = ['--init', '--label', 'udon-test-company', IMAGE, 'sleep', '3600'];
      const id = await docker('run', '--detach', '--rm', ...args);
      return openMachine(id.trim());
    },
    find: async (id) => {
      const known = await docker('ps', '--all', '--quiet', '--no-trunc', '--filter', `id=${id}`);
      if (known.trim() === '') {
        return;
      }
      return openMachine(id);
    },
  };
}

function openMachine(id: string): CloudMachine {
  const wake = async (): Promise<void> => {
    // It fails for a machine that is awake.
    await Promise.allSettled([docker('unpause', id)]);
  };
  return {
    destroy: async () => {
      await docker('rm', '--force', id);
    },
    id,
    readFile: async (file) => {
      await wake();
      const child = Bun.spawn(['docker', 'exec', id, 'cat', file], {
        stderr: 'ignore',
        windowsHide: true,
      });
      const content = await child.stdout.bytes();
      return (await child.exited) === 0 ? content : undefined;
    },
    sleep: async () => {
      await docker('pause', id);
    },
    start: async (command, { onErrors, onOutput }): Promise<Channel> => {
      await wake();
      const child = Bun.spawn(['docker', 'exec', '--interactive', id, ...command], {
        stderr: 'pipe',
        stdin: 'pipe',
        stdout: 'pipe',
        windowsHide: true,
      });
      const finish = async (): Promise<number> => {
        await Promise.all([read(child.stdout, onOutput), read(child.stderr, onErrors)]);
        return child.exited;
      };
      return {
        end: async () => {
          await child.stdin.end();
        },
        ended: finish(),
        kill: async () => {
          child.kill('SIGKILL');
          await child.exited;
        },
        write: async (data) => {
          await child.stdin.write(data);
          await child.stdin.flush();
        },
      };
    },
    stayAwake: async () => {
      await docker('inspect', id);
    },
    writeFile: async (file, content) => {
      const script = 'mkdir -p "$1" && cat > "$2"';
      const args = ['sh', '-c', script, 'sh', path.posix.dirname(file), file];
      const child = Bun.spawn(['docker', 'exec', '--interactive', id, ...args], {
        stdin: Buffer.from(content),
        stdout: 'ignore',
        windowsHide: true,
      });
      if ((await child.exited) !== 0) {
        throw new Error(`Docker did not write ${file}.`);
      }
    },
  };
}

async function read(
  stream: ReadableStream<Uint8Array>,
  onChunk: (chunk: Buffer) => void,
): Promise<void> {
  for await (const chunk of stream) {
    onChunk(Buffer.from(chunk));
  }
}

async function docker(...args: readonly string[]): Promise<string> {
  const child = Bun.spawn(['docker', ...args], { stderr: 'pipe', windowsHide: true });
  const [output, errors, code] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited,
  ]);
  if (code !== 0) {
    throw new Error(errors);
  }
  return output;
}
