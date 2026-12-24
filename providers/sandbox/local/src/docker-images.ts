import { z } from 'zod';

import { ask, explain, must } from './engines.ts';
import type { Engine } from './engines.ts';
import { decode, encode, LABEL, NAME, packFiles } from './image-store.ts';
import type { ImageStore, NewImage, SavedImage } from './image-store.ts';

const images = z.array(z.record(z.string(), z.unknown()));
const settings = z.record(z.string(), z.unknown());
const labels = z.record(z.string(), z.string());

/** The images of Docker and Podman. */
export const DOCKER_IMAGES: ImageStore = { add, list };

async function list(engine: Engine): Promise<readonly SavedImage[]> {
  const { errors, exitCode, output } = await ask(engine, [
    'images',
    '--no-trunc',
    '--quiet',
    '--filter',
    `label=${LABEL}`,
  ]);
  if (exitCode !== 0) {
    throw await explain(engine, errors);
  }
  // An image can have several names.
  const ids = new Set(readLines(output));
  if (ids.size === 0) {
    return [];
  }
  // Another Udon can delete one of them now. The engine still tells about the others.
  const { output: found } = await ask(engine, ['image', 'inspect', ...ids]);
  return images.parse(JSON.parse(new TextDecoder().decode(found))).map((image) => {
    const all = labels.parse(settings.parse(image['Config'])['Labels']);
    return {
      id: z.string().parse(image['Id']),
      project: decode(all[LABEL] ?? ''),
      savedAt: z.coerce.date().parse(image['Created']),
    };
  });
}

async function add(engine: Engine, { image, project, ...from }: NewImage): Promise<string> {
  const pack = packFiles(engine, from);
  // Only a whole image gets the real name, so no sandbox starts with a part of it.
  const draft = `${NAME}:${Bun.randomUUIDv7()}`;
  const child = Bun.spawn(
    [engine.program, 'import', '--change', `LABEL ${LABEL}=${encode(project)}`, '-', draft],
    { stderr: 'pipe', stdin: pack.output, stdout: 'pipe', windowsHide: true },
  );
  const [output, errors, exitCode] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited,
  ]);
  if (exitCode !== 0) {
    throw await explain(engine, errors);
  }
  try {
    await pack.ended();
    await must(engine, ['tag', draft, image]);
  } finally {
    // An image with two names would need two deletes.
    await ask(engine, ['image', 'rm', draft]);
  }
  return output.trim();
}

function readLines(output: Uint8Array): readonly string[] {
  return new TextDecoder().decode(output).split('\n').filter(Boolean);
}
