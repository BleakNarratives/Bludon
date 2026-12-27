import { z } from 'zod';

/** What Haiku 5.5 writes in one of five edits: the list breaks off, and the old text stands in it as it is. */
const BROKEN_LIST = /^\s*\[\s*\{\s*"oldText">/u;

const brokenEdit = z.looseObject({ edits: z.string().regex(BROKEN_LIST), newText: z.string() });
const textQuote = z.looseObject({ quote: z.string() });

/**
 * Both texts are there, and only the list around them is broken. The old text must still stand
 * exactly once in the file, so a wrong guess changes nothing.
 */
export function mendEdit(input: unknown): unknown {
  const { data } = brokenEdit.safeParse(input);
  if (data === undefined) {
    return input;
  }
  const { edits, ...rest } = data;
  return { ...rest, oldText: edits.replace(BROKEN_LIST, '') };
}

/** A quote can come as the text of an object. */
export function mendQuote(input: unknown): unknown {
  const { data } = textQuote.safeParse(input);
  if (data === undefined) {
    return input;
  }
  try {
    return { ...data, quote: JSON.parse(data.quote) as unknown };
  } catch {
    return input;
  }
}
