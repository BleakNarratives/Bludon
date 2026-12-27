import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

import type { ComputerProvider, Readiness } from '@udon/provider-api';

const TIMEOUT_MS = 90_000;
const INSTALL_MS = 900_000;
const MAX_CHARS = 24_000;
const INSTALLER = '/bin/bash -c "$(curl -fsSL https://cua.ai/driver/install.sh)"';
const ALLOW = 'cua-driver permissions grant';

/** Only these. The program can do more, for example read the clipboard or end other programs. */
const LOOKS = [
  { about: 'the programs that run. Takes {}', name: 'list_apps' },
  { about: 'windows with their pid and window_id. Takes {"app"}', name: 'list_windows' },
  {
    about:
      'the elements of a window and a picture of it. Takes {"pid","window_id","query"?,"since"?:"latest","include_screenshot"?}. A row [N] is the element_token "<snapshot_id>:N"',
    name: 'get_window_state',
  },
  {
    about: 'a part of a window, larger. Takes {"pid","window_id","x1","y1","x2","y2"}',
    name: 'zoom',
  },
  {
    about:
      'how to use all this. Takes {"topic"}: overview, batching, menus, drag, browser or permissions',
    name: 'get_guide',
  },
] as const;
const ACTIONS = [
  {
    about: 'starts a program in the background. Takes {"name"} or {"bundle_id"}',
    name: 'launch_app',
  },
  {
    about:
      'does steps in one window and stops at the first failure. Takes {"app"} or {"pid","window_id"}, {"steps":[{"click":{"role":"button","name":"Save"}},{"type_text":{…}}],"observe":{}}. The steps are click, double_click, right_click, set_value, type_text, press_key, hotkey, scroll, drag and move_cursor. "observe" shows what changed',
    name: 'run_steps',
  },
  { about: 'chooses from the menu of a program. Read get_guide menus first', name: 'invoke_menu' },
  {
    about: 'moves or sizes a window. Takes {"pid","window_id","x","y","width","height"}',
    name: 'set_window_frame',
  },
] as const;
const KNOWN: ReadonlySet<string> = new Set([...LOOKS, ...ACTIONS].map(({ name }) => name));

/** Uses the programs of the developer in the background, through Cua Driver (MIT). */
export function createCuaDriver(): ComputerProvider {
  return {
    about: 'Clicks and types in your programs. It sees all your windows.',
    actions: ACTIONS,
    check,
    ...(process.platform !== 'win32' && {
      install: {
        command: INSTALLER,
        run: async () => {
          const { isOk, output } = await runProgram(['/bin/bash', '-c', INSTALLER], {
            timeoutMs: INSTALL_MS,
          });
          if (!isOk) {
            throw new Error(`This did not install:\n${output}`);
          }
        },
      },
    }),
    looks: LOOKS,
    name: 'cua-driver',
    run: async (action, input, signal) => {
      if (!KNOWN.has(action)) {
        throw new Error(`There is no "${action}". These are there: ${[...KNOWN].join(', ')}`);
      }
      const program = await findProgram();
      if (program === undefined) {
        throw new Error('Cua Driver is not installed. The developer sets it up with: udon init');
      }
      const folder = await mkdtemp(path.join(tmpdir(), 'udon-computer-'));
      try {
        const picture = Bun.file(path.join(folder, 'screen.png'));
        const { isOk, output } = await runProgram(
          [
            program,
            'call',
            action,
            '--screenshot-out-file',
            picture.name ?? '',
            ...(action === 'get_guide' ? ['--text'] : []),
          ],
          { input: JSON.stringify(input), signal },
        );
        if (!isOk) {
          throw new Error(cut(output));
        }
        const bytes = (await picture.exists()) ? await picture.bytes() : undefined;
        return {
          images: bytes ? [{ data: bytes.toBase64(), mimeType: readType(bytes) }] : [],
          text: cut(output),
        };
      } finally {
        await rm(folder, { force: true, recursive: true });
      }
    },
    title: 'Cua Driver',
  };
}

async function check(): Promise<Readiness> {
  const program = await findProgram();
  if (program === undefined) {
    return { help: 'Get it from https://cua.ai/docs/cua-driver', state: 'missing' };
  }
  if (process.platform !== 'darwin') {
    return { state: 'ready' };
  }
  const { output } = await runProgram([program, 'permissions', 'status', '--json'], {});
  const mayAct = output.includes('"accessibility": true');
  const maySee = output.includes('"screen_recording": true');
  return mayAct && maySee
    ? { state: 'ready' }
    : { help: `macOS does not allow it yet. In a terminal: ${ALLOW}`, state: 'off' };
}

async function findProgram(): Promise<string | undefined> {
  // Its installer puts it there, and the shell knows the folder only after a new start.
  const usual = path.join(homedir(), '.local', 'bin', 'cua-driver');
  return Bun.which('cua-driver') ?? ((await Bun.file(usual).exists()) ? usual : undefined);
}

interface ProgramOptions {
  readonly input?: string;
  readonly signal?: AbortSignal | undefined;
  readonly timeoutMs?: number;
}

async function runProgram(
  command: readonly string[],
  { input = '', signal, timeoutMs = TIMEOUT_MS }: ProgramOptions,
): Promise<{ readonly isOk: boolean; readonly output: string }> {
  signal?.throwIfAborted();
  const child = Bun.spawn([...command], {
    cwd: tmpdir(),
    stderr: 'pipe',
    stdin: new Blob([input]),
    stdout: 'pipe',
    timeout: timeoutMs,
    windowsHide: true,
    ...(signal && { signal }),
  });
  const [said, problem, code] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited,
  ]);
  signal?.throwIfAborted();
  return {
    isOk: code === 0,
    output: [said, problem]
      .map((text) => text.trim())
      .join('\n')
      .trim(),
  };
}

function cut(text: string): string {
  return text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS)}\n[…] Use "query" for less.` : text;
}

/** The first byte of a PNG is 0x89. All other pictures of the program are JPEG. */
function readType(bytes: Uint8Array): string {
  const png = 0x89;
  return bytes[0] === png ? 'image/png' : 'image/jpeg';
}
