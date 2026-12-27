import type { AgentSession } from '@earendil-works/pi-coding-agent';
import { clean } from '@udon/events';

import type { NewDecision } from './decisions.ts';
import { toPlainLine } from './work.ts';

/** One part of what the lead wrote for the others. */
export interface Section {
  readonly kind: 'check' | 'contract' | 'decision' | 'part' | 'to';
  /** The name of a part or a check, or the title of a decision. Empty for the contract. */
  readonly name: string;
  readonly text: string;
}

const HEADING = /^#{1,2}\s/u;
const KNOWN = /^##\s+(?<kind>check|contract|decision|part|to)\b[\s:]*(?<name>.*)$/iu;
const KINDS = ['check', 'contract', 'decision', 'part', 'to'] as const;
const FENCE = /^\s*(?:```|~~~)/u;
const FILES = /^\W*files\W*:(?<list>.*)$/imu;
const PARTS = /^\W*parts\W*:(?<list>.*)$/imu;
const WAY = /^\W*way\W*:(?<value>.*)$/imu;
const OTHER_WAYS = /^\W*instead\W*:(?<value>.*)$/imu;
const REASON = /^\W*why\W*:(?<value>.*)$/imu;
const FINDINGS = /^\W*findings\W*:(?<list>.*)$/imu;

/**
 * Reads the answer of the lead while it grows. A part is ready as soon as the next heading is
 * there, so nobody waits for the end of the plan.
 */
class SectionReader {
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

/** Tells the sections that the lead writes, each as soon as it is ready. Gives the function that stops it. */
export function followSections(
  pi: AgentSession,
  onSections: (sections: readonly Section[]) => void,
): () => void {
  const reader = new SectionReader();
  return pi.subscribe((event) => {
    if (event.type === 'message_update') {
      const update = event.assistantMessageEvent;
      if (update.type === 'text_delta') {
        onSections(reader.add(update.delta));
      } else if (update.type === 'text_end') {
        onSections(reader.end());
      }
    } else if (event.type === 'message_start') {
      reader.reset();
    }
  });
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
    open = known && {
      kind: known,
      lines: [],
      name: known === 'decision' ? name.trim() : toName(name),
    };
  }
  return sections;
}

function readKind(text: string): Section['kind'] | undefined {
  return KINDS.find((kind) => kind === text);
}

/** A model writes a name with other signs around it, and then without them. */
function toName(text: string): string {
  return text
    .trim()
    .replaceAll(/[^\w-]+/gu, '-')
    .replaceAll(/^-+|-+$/gu, '');
}

/** The files that a part may write. A plan can name only files of the project. */
export function readFiles(text: string): readonly string[] {
  return readList(FILES, text).filter(
    (file) => !/^[/~\\]|^[a-z]+:/iu.test(file) && !file.split(/[/\\]/u).includes('..'),
  );
}

/** What a check reads, and what it looks for. No parts are all of them. */
export function readCheck(text: string): {
  readonly lookFor: string;
  readonly parts: readonly string[];
} {
  const parts = readList(PARTS, text).map((part) => toName(part));
  return {
    lookFor: text.replace(PARTS, '').trim(),
    parts: parts.some((part) => part.toLowerCase() === 'all') ? [] : parts,
  };
}

/** An order can name the findings that it is about. */
export function readOrderText(text: string): {
  /** Missing when the order names none. */
  readonly findings: readonly number[] | undefined;
  readonly text: string;
} {
  return {
    findings: FINDINGS.test(text)
      ? readList(FINDINGS, text).map((id) => Math.trunc(Number(id.replace('#', ''))))
      : undefined,
    text: text.replace(FINDINGS, '').trim(),
  };
}

/**
 * A choice that the lead made without the developer. It is always a guess, because nobody showed a
 * line or a result, and an agent that says "the developer wants it" is no proof.
 */
export function readDecision({ name, text }: Pick<Section, 'name' | 'text'>): NewDecision {
  const title = toPlainLine(name);
  const others = readLine(OTHER_WAYS, text).split(';');
  const ways = [readLine(WAY, text) || title, ...others].map((way) => way.trim());
  return {
    basis: 'guess',
    files: [...readFiles(text)],
    proof: '',
    reason: readLine(REASON, text),
    title,
    ways: [...new Set(ways)].filter((way) => way !== ''),
  };
}

function readLine(line: RegExp, text: string): string {
  return toPlainLine(line.exec(text)?.groups?.['value'] ?? '');
}

/** A model wrote it and a screen shows it, so it is clean before anybody looks at a path in it. */
function readList(line: RegExp, text: string): readonly string[] {
  const list = line.exec(text)?.groups?.['list'] ?? '';
  return clean(list)
    .split(',')
    .map((one) => one.replaceAll(/[`*"\s]/gu, ''))
    .filter((one) => one !== '');
}
