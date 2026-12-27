/**
 * Collects the licenses of all packages that can be inside of the program. Most of them ask for
 * this, so each release has the file next to the program.
 */
import path from 'node:path';

import { z } from 'zod';

const LICENSE_FILES = new Bun.Glob('{authors,copying,ffmpeg-source,licen[cs]e,notice,patents}*');

const report = z.record(
  z.string(),
  z.array(
    z.object({ name: z.string(), paths: z.array(z.string()), versions: z.array(z.string()) }),
  ),
);

async function readTexts(folder: string): Promise<string> {
  const files = await Array.fromAsync(new Bun.Glob('*').scan({ cwd: folder }));
  const texts = files
    .filter((file) => LICENSE_FILES.match(file.toLowerCase()))
    .toSorted()
    .map(async (file) => {
      const text = await Bun.file(path.join(folder, file)).text();
      return text.trim();
    });
  const all = await Promise.all(texts);
  return all.join('\n\n');
}

export async function writeLicenses(target: string): Promise<void> {
  const root = Bun.fileURLToPath(new URL('..', import.meta.url));
  const list: unknown = await Bun.$`bun pm licenses --prod --json`.cwd(root).json();
  const packages = Object.entries(report.parse(list)).flatMap(([license, found]) =>
    found.map((one) => ({ ...one, license })),
  );
  const parts = packages
    .toSorted((one, other) => one.name.localeCompare(other.name))
    .map(async ({ license, name, paths, versions }) => {
      const [folder] = paths;
      const text = folder === undefined ? '' : await readTexts(folder);
      return `## ${name} ${versions.join(', ')} (${license})\n\n${text}`;
    });
  // The themes are copies in our own code, so no package manager knows them.
  const themes = await Bun.file(path.join(root, 'packages/tui/THEMES-LICENSE')).text();
  const all = [...(await Promise.all(parts)), `## Themes\n\n${themes.trim()}`];
  await Bun.write(target, `${all.join('\n\n')}\n`);
}
