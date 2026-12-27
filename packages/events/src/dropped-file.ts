/** A file that the developer dropped on the message box. */
export interface DroppedFile {
  readonly name: string;
  /** From the root of this computer, or from the project with "./" at the start. */
  readonly path: string;
}

/** The agent reads a link of Markdown, and the screen shows only its name as a label. */
const LINK = /\[(?<name>[^[\]\n]+)\]\(<(?<path>\.?\/[^<>\n]+)>\)/gu;
const IMAGE = /\.(?:gif|jpe?g|png|webp)$/iu;

export function writeDropped({ name, path }: DroppedFile): string {
  return `[${name.replaceAll(/[[\]]/gu, '_')}](<${path}>)`;
}

/** The link can hold every path but these. */
export function canLink(path: string): boolean {
  return !/[<>\n]/u.test(path);
}

export function isImage({ path }: Pick<DroppedFile, 'path'>): boolean {
  return IMAGE.test(path);
}

/** The parts of a message in their order: text, and the files between it. */
export function splitDropped(message: string): readonly (DroppedFile | string)[] {
  const parts: (DroppedFile | string)[] = [];
  let end = 0;
  for (const { 0: link, groups, index } of message.matchAll(LINK)) {
    parts.push(message.slice(end, index), {
      name: groups?.['name'] ?? '',
      path: groups?.['path'] ?? '',
    });
    end = index + link.length;
  }
  return [...parts, message.slice(end)].filter((part) => part !== '');
}

export function listDropped(message: string): readonly DroppedFile[] {
  return splitDropped(message).filter((part) => typeof part !== 'string');
}

/** How a person reads a file in a message. */
export function nameDropped({ name }: Pick<DroppedFile, 'name'>): string {
  return `[${name}]`;
}

/** The message as a person reads it. */
export function showDropped(message: string): string {
  return splitDropped(message)
    .map((part) => (typeof part === 'string' ? part : nameDropped(part)))
    .join('');
}
