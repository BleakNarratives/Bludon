import { chmod, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { FakeStep } from '@udon/model-fake';

import { createDesk } from './desk.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

const SOURCE = path.resolve(import.meta.dir, '../../..');
const BASE = 'oven/bun:1.5.0-debian';
const HOST = 'kitchen';
/** The program of the developer on the server. The model there is the fake one. */
const PROGRAM = `#!/bin/sh
export UDON_MODEL=fake/scripted UDON_FAKE_SCRIPT=/home/dev/answers.json UDON_SETUP=off
exec bun /opt/udon/apps/cli/src/main.ts "$@"
`;

/** A Linux computer with OpenSSH and Udon. It has no open port: SSH comes over `docker exec`. */
export interface Server extends AsyncDisposable {
  /** What the model on the server says from now on. */
  readonly setAnswers: (answers: readonly FakeStep[]) => Promise<void>;
  /** Opens the screen of a person on their own computer. */
  readonly join: (person: Person, args?: readonly string[], folder?: string) => Promise<UdonScreen>;
  /** Runs a command as the developer, in the folder of the project. */
  readonly run: (command: string) => Promise<string>;
  /** Makes a key for a person, and gives the public one. */
  readonly createPerson: (name: string) => Promise<Person>;
  /** Lets the key into the server. */
  readonly allow: (line: string) => Promise<void>;
  /** The network breaks for all. */
  readonly cut: () => Promise<void>;
  /** The network breaks, and nobody gets a word about it, as when a laptop goes to sleep. */
  readonly freeze: () => Promise<void>;
}

export interface Person {
  readonly key: string;
  readonly folder: string;
  /** Runs a command on the server with this key, and gives its output. */
  readonly ssh: (command: string) => Promise<string>;
}

export async function createServer(): Promise<Server> {
  const image = await prepareImage();
  const id = await docker(['run', '--detach', '--network', 'none', image, 'sleep', 'infinity']);
  const asRoot = async (command: string, input?: string): Promise<string> =>
    docker(['exec', '-i', id, 'sh', '-c', command], input);
  const run: Server['run'] = async (command) =>
    docker([
      'exec',
      '-u',
      'dev',
      '-w',
      '/home/dev/shop',
      '-e',
      'HOME=/home/dev',
      id,
      'sh',
      '-c',
      command,
    ]);
  await copySource(id);
  await asRoot('cat > /usr/local/bin/udon && chmod 755 /usr/local/bin/udon', PROGRAM);
  await run('git init -q . && echo "# A shop" > README.md && mkdir -m 700 ~/.ssh');
  return {
    allow: async (line) => {
      await asRoot(
        'cat >> /home/dev/.ssh/authorized_keys && chown -R dev:dev /home/dev/.ssh && chmod 600 /home/dev/.ssh/authorized_keys',
        `${line.trim()}\n`,
      );
    },
    createPerson: async (name) => createPerson(id, name),
    cut: async () => {
      await asRoot('pkill -KILL sshd || true');
    },
    freeze: async () => {
      await asRoot('pkill -STOP sshd || true');
    },
    join: async ({ folder }, args = [], place = `${HOST}:shop`) => {
      const desk = await createDesk(undefined, `${folder}:${Bun.env['PATH'] ?? ''}`);
      return desk.open([], ['join', place, ...args]);
    },
    run,
    setAnswers: async (answers) => {
      await asRoot('cat > /home/dev/answers.json', JSON.stringify(answers));
    },
    [Symbol.asyncDispose]: async () => {
      await docker(['rm', '--force', '--volumes', id]);
    },
  };
}

async function createPerson(container: string, name: string): Promise<Person> {
  const folder = await mkdtemp(path.join(tmpdir(), 'p-'));
  const key = path.join(folder, name);
  await start(['ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-f', key]);
  await Bun.write(
    path.join(folder, 'config'),
    `Host ${HOST}
  User dev
  ProxyCommand docker exec -i ${container} /usr/sbin/sshd -i
  IdentityFile ${key}
  IdentitiesOnly yes
  UserKnownHostsFile ${folder}/known_hosts
  StrictHostKeyChecking accept-new
`,
  );
  const ssh = path.join(folder, 'ssh');
  await Bun.write(ssh, `#!/bin/sh\nexec ${Bun.which('ssh')} -F ${folder}/config "$@"\n`);
  await chmod(ssh, 0o755);
  return {
    folder,
    key: await Bun.file(`${key}.pub`).text(),
    ssh: async (command) => start([ssh, HOST, command]),
  };
}

/** Makes an image once for each set of packages, because the packages need the network. */
async function prepareImage(): Promise<string> {
  const lock = await Bun.file(path.join(SOURCE, 'bun.lock')).text();
  const image = `udon-test-server:${Bun.hash(BASE + lock).toString(36)}`;
  if ((await docker(['images', '--quiet', image])) !== '') {
    return image;
  }
  const id = await docker(['run', '--detach', BASE, 'sleep', 'infinity']);
  try {
    await docker([
      'exec',
      id,
      'sh',
      '-c',
      "apt-get update -qq && apt-get install -y -qq --no-install-recommends git openssh-server procps && ssh-keygen -A && mkdir -p /run/sshd /opt/udon && useradd --create-home --shell /bin/bash dev && usermod -p '*' dev",
    ]);
    await copySource(id);
    await docker([
      'exec',
      '-w',
      '/opt/udon',
      id,
      'sh',
      '-c',
      'bun install --frozen-lockfile --ignore-scripts && su dev -c "mkdir -p ~/shop"',
    ]);
    await docker(['commit', id, image]);
    return image;
  } finally {
    await docker(['rm', '--force', '--volumes', id]);
  }
}

/** Only the files of the repository, and never what else lies in the folder. */
async function copySource(container: string): Promise<void> {
  const listed = await start(['git', 'ls-files', '-co', '--exclude-standard']);
  const files: string[] = [];
  for (const file of listed.split('\n')) {
    if (await Bun.file(path.join(SOURCE, file)).exists()) {
      files.push(file);
    }
  }
  const folder = await mkdtemp(path.join(tmpdir(), 's-'));
  const [list, archive] = [path.join(folder, 'list'), path.join(folder, 'source.tar')];
  await Bun.write(list, files.join('\n'));
  await start(['tar', '--no-xattrs', '-cf', archive, '-T', list]);
  await docker(['exec', '-i', container, 'tar', '-xf', '-', '-C', '/opt/udon'], Bun.file(archive));
}

async function docker(args: readonly string[], input?: Blob | string): Promise<string> {
  return start(['docker', ...args], input);
}

async function start(command: readonly string[], input: Blob | string = ''): Promise<string> {
  const program = Bun.spawn([...command], {
    cwd: SOURCE,
    stderr: 'pipe',
    stdin: new Blob([input]),
    windowsHide: true,
  });
  const [output, problem, exitCode] = await Promise.all([
    program.stdout.text(),
    program.stderr.text(),
    program.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(`${command.slice(0, 2).join(' ')} failed: ${problem}`);
  }
  return output.trim();
}
