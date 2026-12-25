import type { KeyEvent, Renderable } from '@opentui/core';

import type { OpenPort } from './backend.ts';
import type { CommandHost } from './command-host.ts';
import { followMachine } from './follow-machine.ts';
import { namePort } from './labels.ts';
import { List } from './list.ts';
import type { MachineState } from './machine-view.ts';
import { Frame } from './panel.ts';
import type { Panel } from './panel.ts';
import { toLine } from './text.ts';
import type { Theme } from './theme.ts';

const PAGE = 10;
const STEPS = new Map([
  ['down', 1],
  ['pagedown', PAGE],
  ['pageup', -PAGE],
  ['up', -1],
]);

type Shown = Omit<OpenPort, 'localPort'> & { readonly localPort?: number | undefined };

/** All servers of the sandbox. Those on this computer come first. */
class PortsPanel implements Panel {
  public readonly root: Renderable;
  public readonly ownsKeys = true;
  readonly #host: CommandHost;
  readonly #frame: Frame;
  readonly #list: List;
  /** Whether a server gave a page for a browser. Udon asks each one once. */
  readonly #pages = new Map<number, boolean>();
  #ports: readonly Shown[] = [];

  public constructor(host: CommandHost) {
    this.#host = host;
    this.#frame = new Frame(host.context, host.theme, {
      keys: 'enter opens   c copies the address   x closes   esc leaves',
      title: 'Ports',
    });
    this.#list = new List(host.context, host.theme, {
      onChoose: () => {
        void this.#open();
      },
    });
    this.#list.empty = 'looks for servers …';
    this.#frame.body.add(this.#list);
    this.root = this.#frame.root;
  }

  get #chosen(): Shown | undefined {
    return this.#ports.find(({ port }) => String(port) === this.#list.chosen?.id);
  }

  public show({ place }: MachineState): void {
    if (place === undefined) {
      return;
    }
    this.#list.empty =
      place.sandbox === undefined
        ? 'Udon works in your folder, so its servers are on your computer.'
        : 'No server runs in the sandbox.';
    const ports = place.sandbox?.machine.ports ?? [];
    this.#ports = [
      ...ports.filter(({ localPort }) => localPort !== undefined),
      ...ports.filter(({ localPort }) => localPort === undefined),
    ];
    this.#draw();
    void this.#findPages();
  }

  public press({ name }: KeyEvent): boolean {
    const steps = STEPS.get(name);
    if (steps !== undefined) {
      this.#list.move(steps);
    } else if (name === 'return') {
      this.#list.accept();
    } else if (name === 'c') {
      void this.#copy();
    } else if (name === 'x') {
      void this.#close();
    } else {
      return false;
    }
    return true;
  }

  public repaint(theme: Theme): void {
    this.#frame.repaint(theme);
    this.#list.repaint(theme);
  }

  public close(): void {
    this.root.destroyRecursively();
  }

  #draw(): void {
    const rows = this.#ports.map((one) => ({
      detail: toLine(one.program ?? ''),
      group: one.localPort === undefined ? 'Only in the sandbox' : 'On your computer',
      hint: this.#describe(one),
      id: String(one.port),
      text: namePort(one),
    }));
    this.#list.show(rows, this.#list.chosen?.id);
  }

  #describe({ localPort }: Shown): string {
    if (localPort === undefined) {
      return '';
    }
    return this.#pages.get(localPort) === true ? 'web page' : `localhost:${localPort}`;
  }

  async #findPages(): Promise<void> {
    const unknown = this.#ports.flatMap(({ localPort }) =>
      localPort === undefined || this.#pages.has(localPort) ? [] : [localPort],
    );
    await Promise.all(
      unknown.map(async (port) => {
        this.#pages.set(port, false);
        await this.#isPage(port);
      }),
    );
    if (unknown.length > 0 && this.#host.isOpen(this)) {
      this.#draw();
    }
  }

  /** A server can still start at the first look, so a choice asks again. */
  async #isPage(port: number): Promise<boolean> {
    const isPage = await this.#host.backend.isWebPage(`http://localhost:${port}`);
    this.#pages.set(port, isPage);
    return isPage;
  }

  /** A web page goes to the browser. Of all others, a program needs the address. */
  async #open(): Promise<void> {
    const { backend, copy, talk, view } = this.#host;
    const chosen = this.#chosen;
    if (chosen === undefined) {
      return;
    }
    if (chosen.localPort === undefined) {
      view.tell(`opens :${chosen.port} …`);
    }
    const port =
      chosen.localPort ??
      (await talk.ask(async (conversation) => conversation.openPort(chosen.port)));
    if (port === undefined) {
      view.tell(`could not open :${chosen.port}`);
      return;
    }
    if (await this.#isPage(port)) {
      view.tell(`localhost:${port} opens in your browser`);
      await backend.openUrl(`http://localhost:${port}`);
    } else {
      view.tell(`copied localhost:${port}`);
      await copy(`localhost:${port}`);
    }
    await this.#look();
  }

  async #copy(): Promise<void> {
    const { copy, view } = this.#host;
    const { localPort } = this.#chosen ?? {};
    if (localPort === undefined) {
      view.tell('enter opens it first');
      return;
    }
    await copy(`localhost:${localPort}`);
    view.tell(`copied localhost:${localPort}`);
  }

  async #close(): Promise<void> {
    const { talk, view } = this.#host;
    const { localPort, port } = this.#chosen ?? {};
    if (port === undefined || localPort === undefined) {
      return;
    }
    if (talk.machine.place?.sandbox?.isOnSharedMachine === true) {
      view.tell('it runs on your computer, so there is nothing to close');
      return;
    }
    await talk.ask(async (conversation) => conversation.closePort(port));
    this.#pages.delete(localPort);
    view.tell(`closed :${port}, the server goes on`);
    // The next look at a machine far away can take seconds.
    this.#ports = this.#ports.map((one) =>
      one.port === port ? { ...one, localPort: undefined } : one,
    );
    if (this.#host.isOpen(this)) {
      this.#draw();
    }
    await this.#look();
  }

  async #look(): Promise<void> {
    const { talk } = this.#host;
    if ((await talk.lookAtMachine()) && this.#host.isOpen(this)) {
      this.show(talk.machine);
    }
  }
}

export async function openPorts(host: CommandHost): Promise<void> {
  await followMachine(host, host.talk, new PortsPanel(host));
}
