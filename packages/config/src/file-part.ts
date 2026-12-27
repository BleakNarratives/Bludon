import { isMap, isNode, parseDocument, stringify } from 'yaml';

export const LINE_WIDTH = 100;

export interface FilePart {
  readonly after: string;
  readonly before: string;
  /** The part with its key. Empty when the file does not have it. */
  readonly text: string;
}

/**
 * Cuts one key of the file out, so that a change of it does not touch the rest. Bun reads YAML too,
 * but it does not say where something stands.
 */
export function cutPart(text: string, name: string): FilePart {
  const { contents, errors } = parseDocument(text);
  if (errors.length > 0 || (contents !== null && (!isMap(contents) || contents.flow === true))) {
    throw new Error('Udon cannot change the config file, because it is no list of keys in YAML.');
  }
  const part = contents?.items.find(({ key }) => isNode(key) && String(key) === name);
  const start = isNode(part?.key) ? part.key.range[0] : text.length;
  const last = isNode(part?.value) ? part.value.range[1] : text.length;
  const end = text.charAt(last) === '\n' ? last + 1 : last;
  const before = text.slice(0, start);
  return {
    after: text.slice(end),
    before: before === '' || before.endsWith('\n') ? before : `${before}\n`,
    text: text.slice(start, end),
  };
}

/** Writes one key new. It goes away without a value. */
export function writePart(text: string, name: string, value: object | undefined): string {
  const { after, before } = cutPart(text, name);
  const part = value === undefined ? '' : stringify({ [name]: value }, { lineWidth: LINE_WIDTH });
  return `${before}${part}${after}`;
}
