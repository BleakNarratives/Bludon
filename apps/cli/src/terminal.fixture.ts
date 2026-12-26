import { Terminal } from '@xterm/headless';

const WAIT_MS = 30_000;
const SIZE = { cols: 130, rows: 40 } as const;

/** A real terminal with Udon in it. */
export interface UdonScreen extends AsyncDisposable {
  readonly exited: Promise<number>;
  /** Types text, or sends the bytes of a key. */
  readonly press: (keys: string) => Promise<void>;
  /** Waits until the terminal shows the text, and gives all that it shows. */
  readonly waitFor: (text: string, times?: number) => Promise<string>;
  /** Waits until the text is gone. */
  readonly waitUntilGone: (text: string) => Promise<string>;
  /** The background color of the first cell. */
  readonly readGround: () => string;
  /** All bytes that Udon sent to the terminal. */
  readonly readOutput: () => string;
  /** Makes the window as high as this, as a person does with the mouse. */
  readonly resize: (rows: number) => void;
}

export function openTerminal(
  command: readonly string[],
  options: { readonly cwd: string; readonly env: Record<string, string | undefined> },
): UdonScreen {
  const emulator = new Terminal({ ...SIZE, allowProposedApi: true });
  let output = '';
  const decoder = new TextDecoder();
  const udon = Bun.spawn([...command], {
    ...options,
    env: { ...options.env, COLORTERM: 'truecolor', TERM: 'xterm-256color' },
    terminal: {
      ...SIZE,
      data: (...[, data]) => {
        output += decoder.decode(data, { stream: true });
        emulator.write(data);
      },
    },
    windowsHide: true,
  });
  // The answers of the terminal, for example what it supports.
  emulator.onData((answer) => {
    udon.terminal?.write(answer);
  });
  const read = (): string =>
    [...Array.from({ length: emulator.rows }).keys()]
      .map((row) => emulator.buffer.active.getLine(row)?.translateToString(true))
      .join('\n')
      // A label on an edge uses hard spaces.
      .replaceAll('\u00A0', ' ');
  const waitUntil = async (isReady: (shown: string) => boolean, what: string): Promise<string> => {
    const deadline = performance.now() + WAIT_MS;
    // Udon says where a picture starts and ends, and a half one shows what no person sees.
    while (emulator.modes.synchronizedOutputMode || !isReady(read())) {
      if (performance.now() > deadline) {
        throw new Error(`The screen did not show ${what} in time. It shows:\n${read()}`);
      }
      await Bun.sleep(20);
    }
    return read();
  };
  return {
    exited: udon.exited,
    press: async (keys) => {
      udon.terminal?.write(keys);
      // A person never presses two keys at once, and Esc is also the start of other keys.
      await Bun.sleep(100);
    },
    readGround: () =>
      String(emulator.buffer.active.getLine(0)?.getCell(0)?.getBgColor().toString(16)),
    readOutput: () => output,
    resize: (rows) => {
      emulator.resize(SIZE.cols, rows);
      udon.terminal?.resize(SIZE.cols, rows);
    },
    waitFor: async (text, times = 1) =>
      waitUntil((shown) => shown.split(text).length > times, `"${text}"`),
    waitUntilGone: async (text) =>
      waitUntil((shown) => !shown.includes(text), `the end of "${text}"`),
    [Symbol.asyncDispose]: async () => {
      udon.kill();
      await udon.exited;
      emulator.dispose();
    },
  };
}

/** Says if the process with this number still runs. */
export function isRunning(id: number): boolean {
  try {
    return process.kill(id, 0);
  } catch {
    return false;
  }
}
