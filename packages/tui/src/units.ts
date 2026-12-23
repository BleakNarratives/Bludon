const GIGABYTE = 1_073_741_824;
/** From here on, a part of a gigabyte says nothing. */
const LARGE = 100;
const HALF = 0.5;

export function toGigabytes(bytes: number): string {
  const size = bytes / GIGABYTE;
  return size >= LARGE ? String(Math.round(size)) : size.toFixed(1);
}

/** The start and the end of a path say more than its middle. */
export function cutPath(folder: string, room: number): string {
  const home = Bun.env['HOME'];
  const isOurs = home !== undefined && folder.startsWith(`${home}/`);
  const text = isOurs ? `~${folder.slice(home.length)}` : folder;
  if (text.length <= room) {
    return text;
  }
  const start = Math.floor(room * HALF);
  return `${text.slice(0, start)}…${text.slice(start + 1 - room)}`;
}
