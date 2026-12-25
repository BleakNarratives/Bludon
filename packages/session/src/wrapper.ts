/** Puts texts apart. Nobody can guess the names, so the output of a command cannot end its own part. */
export function createWrapper(): (name: string, text: string) => string {
  const id = Bun.randomUUIDv7();
  return (name, text) => `<${name}-${id}>\n${text}\n</${name}-${id}>`;
}
