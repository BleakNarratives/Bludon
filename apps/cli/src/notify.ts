import { NOTICES } from '@udon/events';
import type { NoticeState } from '@udon/events';
import { readSessionName } from '@udon/session';

import { readNotifies } from './home.ts';

const MAX_NAME = 60;
/** The process of the session waits for the program, and it must not wait forever. */
const LIMIT_MS = 10_000;
/** The texts are arguments, so nothing in a name can be a part of the script. */
const SCRIPT = [
  'on run {theText, theName}',
  'display notification theText with title theName',
  'end run',
];

/**
 * Calls the developer back with a message of the computer, because a session without a screen has
 * no terminal. The packages for this carry files next to their code, and the executable has no
 * such folder. So this starts the program of the system. A system without one stays quiet.
 */
export async function notify(
  home: string,
  sessionId: string,
  { state, title }: { readonly state: NoticeState; readonly title: string },
): Promise<void> {
  if (!(await readNotifies(home))) {
    return;
  }
  const name = (await readSessionName(home, sessionId)) || title;
  const line = name.replaceAll(/[\s\p{C}]+/gu, ' ').trim() || 'Udon';
  const command = findCommand(line.slice(0, MAX_NAME), NOTICES[state]);
  if (command === undefined) {
    return;
  }
  try {
    const program = Bun.spawn(command, {
      stderr: 'ignore',
      stdin: 'ignore',
      stdout: 'ignore',
      timeout: LIMIT_MS,
      windowsHide: true,
    });
    await program.exited;
  } catch {
    // The program is missing, and the list of the agents says the same.
  }
}

function findCommand(name: string, text: string): string[] | undefined {
  if (process.platform === 'darwin') {
    return ['osascript', ...SCRIPT.flatMap((line) => ['-e', line]), text, name];
  }
  // A server without a desktop has no such program.
  return process.platform === 'linux'
    ? ['notify-send', '--app-name=Udon', '--', name, text]
    : undefined;
}
