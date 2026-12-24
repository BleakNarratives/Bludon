import { realpath } from 'node:fs/promises';

import { encodeEvent } from '@udon/events';
import type { Outcome } from '@udon/events';
import { localRunner } from '@udon/sandbox-local';
import { openSession } from '@udon/session';
import type { UdonSession } from '@udon/session';

import { chooseSandbox, DEFAULT_MODEL, findHome, listSandboxes, PLUGINS } from './home.ts';
import { showScreen } from './interactive.ts';
import { createRemoteDialog } from './remote-dialog.ts';
import { createPlainScreen } from './screen.ts';

/** 130 is what a shell gives for a program that the developer stopped. */
const EXIT_CODES = { aborted: 130, done: 0, failed: 1 } as const satisfies Record<Outcome, number>;

export interface RunOptions {
  readonly json: boolean;
  /** Empty when the developer gave none. */
  readonly message: string;
  readonly model: string | undefined;
  /** The id of an earlier session, or `latest`. */
  readonly resume?: string;
  /** The sandbox provider for a new session. */
  readonly sandbox?: string | undefined;
}

/** Runs one session in the current folder and gives the exit code. */
export async function runSession(options: RunOptions): Promise<number> {
  const { json, message, resume } = options;
  const interactive = resume === undefined && message === '';
  if (interactive && (json || !process.stdin.isTTY)) {
    throw new Error('Give a message: udon run "what to do"');
  }
  if (interactive) {
    await showScreen(options.model, options.sandbox);
    return 0;
  }
  await using resources = new AsyncDisposableStack();
  const home = findHome();
  const repo = await realpath(process.cwd());
  const session = resources.use(
    await openSession({
      home,
      model:
        options.model ??
        Bun.env['UDON_MODEL'] ??
        (resume === undefined ? DEFAULT_MODEL : undefined),
      onEvent: json
        ? (event) => {
            print(encodeEvent(event));
          }
        : createPlainScreen(print),
      onRemote: json ? undefined : createRemoteDialog(),
      providers: PLUGINS,
      repo,
      resume,
      runner: localRunner,
      sandbox: await chooseSandbox(options.sandbox, repo),
      sandboxes: listSandboxes(home),
    }),
  );
  resources.use(abortOnSignals(session));
  return EXIT_CODES[await (message === '' ? session.resume() : session.send(message))];
}

function print(line: string): void {
  process.stdout.write(line);
}

function abortOnSignals(session: UdonSession): Disposable {
  const stop = (): void => {
    void session.abort();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  return {
    [Symbol.dispose]: () => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
    },
  };
}
