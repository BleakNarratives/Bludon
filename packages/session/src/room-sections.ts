/** One part of what the lead wrote for the others. */
export interface Section {
  readonly kind: 'contract' | 'part' | 'to';
  /** The name of a part. Empty for the contract. */
  readonly name: string;
  readonly text: string;
}

const HEADING = /^#{1,2}\s/u;
const KNOWN = /^##\s+(?<kind>contract|part|to)\b[\s:]*(?<name>.*)$/iu;
const FENCE = /^\s*(?:```|~~~)/u;
const FILES = /^\W*files\W*:(?<files>.*)$/imu;

/**
 * Reads the answer of the lead while it grows. A part is ready as soon as the next heading is
 * there, so nobody waits for the end of the plan.
 */
export class SectionReader {
  #text = '';
  /** How many the others have already. */
  #given = 0;

  /** Gives the sections that are ready now. */
  public add(delta: string): readonly Section[] {
    this.#text += delta;
    return delta.includes('\n')
      ? this.#take(this.#text.slice(0, this.#text.lastIndexOf('\n')))
      : [];
  }

  /** The text ended, so its last section is ready too. */
  public end(): readonly Section[] {
    const rest = this.#take(`${this.#text}\n## `);
    this.reset();
    return rest;
  }

  /** Another answer starts. */
  public reset(): void {
    this.#text = '';
    this.#given = 0;
  }

  #take(text: string): readonly Section[] {
    const all = readSections(text);
    const news = all.slice(this.#given);
    this.#given = all.length;
    return news;
  }
}

/** Without the last one, because it can still grow. */
function readSections(text: string): readonly Section[] {
  const sections: Section[] = [];
  let open: { readonly kind: Section['kind']; readonly name: string; lines: string[] } | undefined;
  let isCode = false;
  for (const line of text.split('\n')) {
    isCode = FENCE.test(line) ? !isCode : isCode;
    if (isCode || !HEADING.test(line)) {
      open?.lines.push(line);
      continue;
    }
    if (open !== undefined) {
      sections.push({ kind: open.kind, name: open.name, text: open.lines.join('\n').trim() });
    }
    const { kind = '', name = '' } = KNOWN.exec(line)?.groups ?? {};
    const known = readKind(kind.toLowerCase());
    open = known && { kind: known, lines: [], name: toName(name) };
  }
  return sections;
}

function readKind(text: string): Section['kind'] | undefined {
  return text === 'contract' || text === 'part' || text === 'to' ? text : undefined;
}

/** A model writes a name with other signs around it, and then without them. */
function toName(text: string): string {
  return text
    .trim()
    .replaceAll(/[^\w-]+/gu, '-')
    .replaceAll(/^-+|-+$/gu, '');
}

/** The files that a part may write. */
export function readFiles(text: string): readonly string[] {
  const files = FILES.exec(text)?.groups?.['files'] ?? '';
  return files
    .split(',')
    .map((file) => file.replaceAll(/[`*"\s]/gu, ''))
    .filter((file) => file !== '');
}
