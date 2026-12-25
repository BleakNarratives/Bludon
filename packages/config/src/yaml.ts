/** `place` tells the developer which file is wrong. */
export function parseYaml(text: string, place: string): unknown {
  try {
    return Bun.YAML.parse(text) ?? {};
  } catch (error) {
    throw new Error(`${place} is no valid YAML.`, { cause: error });
  }
}
