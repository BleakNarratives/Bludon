export interface MemoryChange {
  /** The text that the writer knows. Empty when there was no such memory. */
  readonly before: string;
  /** The new text. An empty one takes the memory away. */
  readonly next: string;
}

/**
 * Keeps the memories of one person or of one project, for example in a folder or in the cloud. A
 * memory is a name and a text in Markdown, so it can move from one store to another as it is.
 */
export interface MemoryStore {
  /** The names, in the order of the alphabet. */
  readonly list: () => Promise<readonly string[]>;
  /** Gives an empty text when there is no such memory. */
  readonly read: (name: string) => Promise<string>;
  /**
   * Gives false, and changes nothing, when the memory is not as `before` says. Another session or
   * another computer was faster then.
   */
  readonly replace: (name: string, change: MemoryChange) => Promise<boolean>;
}

/** One memory of a team, or a change of this person that the others do not have. */
export interface SharedMemory {
  readonly name: string;
  /** Empty for a change that takes the memory away. */
  readonly text: string;
  /** Who wrote this text, for example `Ada <ada@example.com>`. It is what the writer says. */
  readonly author: string;
  /** In milliseconds. */
  readonly writtenAt: number;
  /**
   * `waits` is only on this computer until the store answers. `late` stays here, because somebody
   * changed the same memory first.
   */
  readonly state: 'late' | 'shared' | 'waits';
}

/**
 * Keeps the memories that a team shares. It works on a copy on this computer, so it needs no network
 * for reading. A change without a network waits, and then `list` and `read` show it already.
 */
export interface SharedMemoryStore extends MemoryStore {
  /** The place as a person knows it, for example an address. */
  readonly place: string;
  /** All memories, and the changes that the others do not have. */
  readonly listAll: () => Promise<readonly SharedMemory[]>;
  /**
   * Gets what is new, and sends what waits. Gives the reason when that did not work, else an empty
   * text.
   */
  readonly sync: (signal?: AbortSignal) => Promise<string>;
  /** Takes back a change that `waits` or is `late`. Gives false when it is not as `text` says. */
  readonly takeBack: (name: string, text: string) => Promise<boolean>;
}
