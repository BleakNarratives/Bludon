import { clean } from '@udon/events';

import type { Backend } from './backend.ts';
import type { CommandHost } from './command-host.ts';
import { cut, toLine } from './text.ts';

const MAX_LENGTH = 80;

/** The name that the developer gave to a session. Without one, its first message stands for it. */
export class SessionName {
  readonly #backend: Pick<Backend, 'readSessionName' | 'renameSession'>;
  readonly #findId: () => Promise<string | undefined>;
  #text = '';
  #isSaved = true;

  /** `findId` gives nothing while nobody has said anything, because the session has no id then. */
  public constructor(
    backend: Pick<Backend, 'readSessionName' | 'renameSession'>,
    findId: () => Promise<string | undefined>,
  ) {
    this.#backend = backend;
    this.#findId = findId;
  }

  /** Empty when the session has no name. */
  public get text(): string {
    return this.#text;
  }

  public async load(sessionId: string): Promise<void> {
    try {
      const text = await this.#backend.readSessionName(sessionId);
      // The developer can be faster.
      if (this.#isSaved) {
        this.#text = text;
      }
    } catch {
      // The session opens without its name.
    }
  }

  /** An empty text takes the name away. */
  public async change(text: string): Promise<void> {
    this.#text = cut(toLine(clean(text)).trim(), MAX_LENGTH);
    this.#isSaved = false;
    await this.#save();
  }

  /** A new session gets its id with the first message, and only then the record can have the name. */
  public async saveLater(): Promise<void> {
    try {
      await this.#save();
    } catch {
      // The session did not open, and the chat says why. The next message tries again.
    }
  }

  async #save(): Promise<void> {
    if (this.#isSaved) {
      return;
    }
    const id = await this.#findId();
    if (id !== undefined) {
      await this.#backend.renameSession(id, this.#text);
      this.#isSaved = true;
    }
  }
}

/** `/rename` alone puts the name into the message box, to change it there. */
export async function rename(host: CommandHost, text: string | undefined): Promise<void> {
  const { talk, view } = host;
  if (text === undefined) {
    view.composer.text = `/rename ${talk.name.text}`;
    return;
  }
  try {
    await talk.name.change(text);
    view.tell(talk.name.text === '' ? 'this session has no name now' : 'renamed');
  } catch (error) {
    view.tell(error instanceof Error ? error.message : String(error));
  }
}
