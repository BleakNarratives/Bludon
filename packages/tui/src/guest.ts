import type { CliRenderer, OptimizedBuffer } from '@opentui/core';
import type { KeyCodes } from '@opentui/core/testing';
import { createMockKeys, createMockMouse } from '@opentui/core/testing';
import type { GuestStep, Picture } from '@udon/events';

import type { Panel } from './panel.ts';

/** A screen that agents of the developer can use. */
export interface OwnScreen {
  /** `name` is what the program calls itself. */
  readonly act: (step: GuestStep, name: string) => Promise<void>;
  readonly read: () => Promise<Picture>;
  readonly onGuests: (count: number) => void;
}

/** What the screen needs from the rest of Udon, to let others use it. */
export interface SharingBackend {
  /** An agent started this Udon for itself, so nobody else looks at the screen. */
  readonly isForAgent: boolean;
  /** Lets programs of the same user use the screen. Gives the end of it. */
  readonly share: (screen: OwnScreen) => Promise<() => void>;
}

export interface GuestOptions {
  readonly renderer: CliRenderer;
  readonly readPanel: () => Panel | undefined;
  readonly isWorking: () => boolean;
  /** The screen belongs to the agent alone, so nothing waits for a developer. */
  readonly isOwner: boolean;
}

const NAMED: ReadonlyMap<string, keyof typeof KeyCodes> = new Map([
  ['backspace', 'BACKSPACE'],
  ['delete', 'DELETE'],
  ['down', 'ARROW_DOWN'],
  ['end', 'END'],
  ['enter', 'RETURN'],
  ['escape', 'ESCAPE'],
  ['home', 'HOME'],
  ['left', 'ARROW_LEFT'],
  ['right', 'ARROW_RIGHT'],
  ['tab', 'TAB'],
  ['up', 'ARROW_UP'],
]);
/** These have no name in the library. */
const PAGES: ReadonlyMap<string, string> = new Map([
  ['pagedown', '\u001B[6~'],
  ['pageup', '\u001B[5~'],
]);
/** They leave, say yes to a flow, stop an agent, or delete a session with its work. */
const NOT_FOR_GUESTS: ReadonlySet<string> = new Set(['c', 'g', 'x']);
const MODIFIERS: ReadonlySet<string> = new Set(['alt', 'ctrl', 'shift']);
/** After this, the terminal reads an escape as a key, and not as the start of another one. */
const ESCAPE_MS = 100;
const APPROVAL = 'This waits for the developer, and only the developer can answer it.';
const CLOSED =
  'What is open here is for the developer, and only the developer can answer it. Escape closes it.';
const SECRET = 'The developer gives a key or a password now. Nobody else sees this or types here.';
const CENTER = 2;

/** The hands and the eyes of an agent that uses this screen as a person does. */
export class Guest {
  readonly #options: GuestOptions;
  readonly #keys: ReturnType<typeof createMockKeys>;
  readonly #mouse: ReturnType<typeof createMockMouse>;
  #isActing = false;
  #name = '';
  #last: Promise<unknown> = Promise.resolve();

  public constructor(options: GuestOptions) {
    this.#options = options;
    this.#keys = createMockKeys(options.renderer);
    this.#mouse = createMockMouse(options.renderer);
  }

  /** The key that the screen handles now comes from the guest, and not from the developer. */
  public get isActing(): boolean {
    return this.#isActing;
  }

  /** Who acts now, or acted last. */
  public get name(): string {
    return this.#name;
  }

  /** What the next picture shows. The screen cannot be read while a picture goes out. */
  public async read(): Promise<Picture> {
    const { renderer } = this.#options;
    const { promise, resolve } = Promise.withResolvers<Picture>();
    const take = (buffer: OptimizedBuffer): void => {
      renderer.removePostProcessFn(take);
      resolve(this.#describe(buffer));
    };
    renderer.addPostProcessFn(take);
    renderer.requestRender();
    return promise;
  }

  /** One step after the other, so that two of them cannot become one key. */
  public async act(step: GuestStep, name: string): Promise<void> {
    const { promise, resolve } = Promise.withResolvers<boolean>();
    const before = this.#last;
    this.#last = promise;
    await before;
    this.#name = name;
    try {
      await this.#act(step);
    } finally {
      resolve(true);
    }
  }

  async #act(step: GuestStep): Promise<void> {
    if ('type' in step) {
      this.#type(step.type);
    } else if ('press' in step) {
      this.#press(step.press.toLowerCase());
      await Bun.sleep(ESCAPE_MS);
    } else {
      await this.#point(step);
    }
  }

  #describe(buffer: OptimizedBuffer): Picture {
    const { isOwner, readPanel, renderer } = this.#options;
    const size = { columns: renderer.width, rows: renderer.height, state: this.#findState() };
    if (!isOwner && readPanel()?.isSecret === true) {
      return { ...size, cursor: undefined, refuses: SECRET, text: '' };
    }
    const text = new TextDecoder()
      .decode(buffer.getRealCharBytes(true))
      .replaceAll('\u00A0', ' ')
      .replaceAll(/ +$/gmu, '');
    const caret = renderer.getCursorState();
    const cursor = caret.visible ? { column: caret.x, row: caret.y } : undefined;
    return { ...size, cursor, refuses: this.#findRefusal(), text };
  }

  #type(text: string): void {
    // A control character is a key, and keys have rules of their own.
    for (const letter of text.replaceAll(/[^\P{C}\n]/gu, '')) {
      this.#send(() => {
        this.#keys.pressKey(letter);
      });
    }
  }

  #press(key: string): void {
    const { isOwner, readPanel, renderer } = this.#options;
    const parts = key.split('+');
    const name = parts.pop() ?? '';
    const isKept =
      (parts.includes('ctrl') && NOT_FOR_GUESTS.has(name)) ||
      (parts.includes('shift') && name === 'tab');
    if (!isOwner && isKept) {
      throw new Error(`Only the developer can press ${key} here.`);
    }
    const code = NAMED.get(name) ?? name;
    const page = PAGES.get(name);
    // A control character is a key with ctrl in one sign.
    const isKnown = page !== undefined || NAMED.has(name) || /^\P{C}$/u.test(name);
    if (!isKnown || parts.some((part) => !MODIFIERS.has(part))) {
      throw new Error(
        `There is no key ${JSON.stringify(key)}. Name it like enter, escape, up, tab or ctrl+n.`,
      );
    }
    // Esc closes a panel that only offers something. It is an answer where the engine asks.
    const isWayOut = key === 'escape' && readPanel()?.isAsking !== true;
    this.#send(() => {
      if (page === undefined) {
        const has = (modifier: string): boolean => parts.includes(modifier);
        this.#keys.pressKey(code, { ctrl: has('ctrl'), meta: has('alt'), shift: has('shift') });
      } else {
        renderer.stdin.emit('data', Buffer.from(page));
      }
    }, isWayOut);
  }

  async #point(step: Extract<GuestStep, { click: unknown } | { scroll: unknown }>): Promise<void> {
    const { height, width } = this.#options.renderer;
    if ('scroll' in step) {
      const column = Math.trunc(width / CENTER);
      await this.#mouse.scroll(column, Math.trunc(height / CENTER), step.scroll);
      return;
    }
    const { column, row } = step.click;
    // Each half goes out at once, so what it does counts as an act of the guest.
    await this.#sendMouse(async () => this.#mouse.pressDown(column, row));
    await this.#sendMouse(async () => this.#mouse.release(column, row));
  }

  async #sendMouse(move: () => Promise<void>): Promise<void> {
    let sent: Promise<void> | undefined;
    this.#send(() => {
      sent = move();
    });
    await sent;
  }

  /** The screen takes a key at once, so nothing of the developer can come between. */
  #send(press: () => void, isWayOut = false): void {
    const refusal = isWayOut ? undefined : this.#findRefusal();
    if (refusal !== undefined) {
      throw new Error(refusal);
    }
    this.#isActing = true;
    try {
      press();
    } finally {
      this.#isActing = false;
    }
  }

  #findState(): Picture['state'] {
    if (this.#options.readPanel()?.isAsking === true) {
      return 'asks';
    }
    return this.#options.isWorking() ? 'works' : 'rests';
  }

  #findRefusal(): string | undefined {
    const panel = this.#options.readPanel();
    if (this.#options.isOwner || panel === undefined) {
      return undefined;
    }
    if (panel.isSecret === true) {
      return SECRET;
    }
    if (panel.isAsking === true) {
      return APPROVAL;
    }
    return panel.isForGuests === true ? undefined : CLOSED;
  }
}
