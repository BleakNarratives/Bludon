import { z } from 'zod';

const PARTS = /^---\r?\n(?<head>[^]*?)\r?\n---(?:\r?\n|$)(?<details>[^]*)$/u;

const head = z.object({ fact: z.string().trim().min(1) });

export interface MemoryText {
  /** One sentence. An agent sees it in every session. */
  readonly fact: string;
  /** Markdown that an agent reads only when it needs it. Empty when the fact says all. */
  readonly details: string;
}

/** The text of a memory file. */
export function writeMemory({ details, fact }: MemoryText): string {
  const start = `---\nfact: ${JSON.stringify(fact)}\n---\n`;
  return details === '' ? start : `${start}\n${details.trim()}\n`;
}

/** A person can write such a file too. Without a head, its first line is the fact. */
export function readMemory(text: string): MemoryText {
  const parts = PARTS.exec(text)?.groups;
  const fact = parts === undefined ? undefined : readFact(parts['head'] ?? '');
  if (parts !== undefined && fact !== undefined) {
    return { details: (parts['details'] ?? '').trim(), fact };
  }
  const [first = '', ...others] = text.trim().split('\n');
  return { details: others.join('\n').trim(), fact: first.replace(/^#+\s*/u, '').trim() };
}

function readFact(yaml: string): string | undefined {
  try {
    return head.safeParse(Bun.YAML.parse(yaml)).data?.fact;
  } catch {
    return undefined;
  }
}
