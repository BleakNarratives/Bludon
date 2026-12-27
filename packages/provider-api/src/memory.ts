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
