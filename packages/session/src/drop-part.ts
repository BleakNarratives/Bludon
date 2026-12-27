/** Leaves out one notice of Udon, and nothing that stands before it or after it. */
export function dropPart(message: string, start: string, end: string): string {
  const from = message.indexOf(start);
  const to = message.indexOf(end, from);
  return from === -1 || to === -1
    ? message
    : message.slice(0, from) + message.slice(to + end.length).trimStart();
}
