import type { SandboxProvider, StateName } from '@udon/provider-api';

import { APPLE_IMAGES } from './apple-images.ts';
import { DOCKER_IMAGES } from './docker-images.ts';
import { ask, isReady } from './engines.ts';
import type { Engine } from './engines.ts';
import { NAME } from './image-store.ts';
import type { ImageStore } from './image-store.ts';

export interface StateOfContainer {
  readonly container: string;
  /** The image that the container was made from. */
  readonly base: string;
  readonly name: StateName;
  readonly signal: AbortSignal | undefined;
}

/** Gives the image with the saved state, or nothing. `base` is the image that it was made from. */
export async function findImage(
  engine: Engine,
  base: string,
  name: StateName,
): Promise<string | undefined> {
  const image = nameImage(base, name);
  const { exitCode } = await ask(engine, ['image', 'inspect', image]);
  return exitCode === 0 ? image : undefined;
}

/** Makes an image of a container, and deletes the earlier ones of the same project. */
export async function saveImage(
  engine: Engine,
  { base, container, name, signal }: StateOfContainer,
): Promise<void> {
  const store = findStore(engine);
  const { project } = name;
  const before = await store.list(engine);
  const image = nameImage(base, name);
  const now = await store.add(engine, { container, image, project, signal });
  const old = before.filter((one) => one.project === project && one.id !== now);
  await deleteImages(
    engine,
    old.map(({ id }) => id),
  );
}

export function createClearing(engine: Engine): NonNullable<SandboxProvider['clearSaved']> {
  return async (isOld) => {
    if (!(await isReady(engine))) {
      return;
    }
    const old: string[] = [];
    for (const { id, project, savedAt } of await findStore(engine).list(engine)) {
      if (await isOld({ project, savedAt })) {
        old.push(id);
      }
    }
    await deleteImages(engine, old);
  };
}

function findStore({ images }: Engine): ImageStore {
  return images === 'apple' ? APPLE_IMAGES : DOCKER_IMAGES;
}

/** An engine can keep an image while a container uses it. The next clean-up tries again. */
async function deleteImages(engine: Engine, ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    await ask(engine, ['image', 'rm', id]);
  }
}

function nameImage(base: string, { key, project }: StateName): string {
  const text = JSON.stringify([base, project, key]);
  return `${NAME}:${new Bun.CryptoHasher('sha256').update(text).digest('hex')}`;
}
