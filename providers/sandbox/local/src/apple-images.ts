import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { z } from 'zod';

import { ask, explain } from './engines.ts';
import type { Engine } from './engines.ts';
import { decode, encode, LABEL, NAME, packFiles } from './image-store.ts';
import type { ImageStore, NewImage, Pack, SavedImage } from './image-store.ts';

const TYPE = 'application/vnd.oci.image';
const VARIABLES = ['PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'];

const settings = z.record(z.string(), z.unknown());
const labels = z.record(z.string(), z.string()).optional();
const variant = z.object({ config: z.object({ config: settings.optional() }) });
const about = z.object({ creationDate: z.coerce.date(), name: z.string() });
const images = z.array(z.object({ configuration: about, variants: z.array(variant) }));

/**
 * Apple `container` cannot make an image of a container. But it loads an archive of the open
 * image format (OCI), so this writes one: the files, and three small texts that describe them.
 */
export const APPLE_IMAGES: ImageStore = { add, list };

async function list(engine: Engine): Promise<readonly SavedImage[]> {
  const { errors, exitCode, output } = await ask(engine, ['image', 'list', '--format', 'json']);
  if (exitCode !== 0) {
    throw await explain(engine, errors);
  }
  const all = images.parse(JSON.parse(new TextDecoder().decode(output)));
  return all.flatMap(({ configuration: { creationDate, name }, variants }) => {
    const project = labels.parse(variants[0]?.config.config?.['Labels'])?.[LABEL];
    return project === undefined || !name.startsWith(NAME)
      ? []
      : [{ id: name, project: decode(project), savedAt: creationDate }];
  });
}

async function add(engine: Engine, { image, project, ...from }: NewImage): Promise<string> {
  const folder = await mkdtemp(path.join(tmpdir(), 'udon-image-'));
  try {
    await mkdir(path.join(folder, 'blobs/sha256'), { recursive: true });
    const files = await writeFiles(folder, packFiles(engine, from));
    await describe(folder, files, { image, project });
    await load(engine, folder);
    return image;
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
}

/** One part of an image. Its name is the sum of its content. */
interface Part {
  readonly digest: string;
  readonly mediaType: string;
  readonly size: number;
}

async function writeFiles(folder: string, pack: Pack): Promise<Part> {
  const file = path.join(folder, 'files');
  const hasher = new Bun.CryptoHasher('sha256');
  const writer = Bun.file(file).writer();
  let size = 0;
  for await (const chunk of pack.output) {
    hasher.update(chunk);
    size += chunk.length;
    await writer.write(chunk);
  }
  await writer.end();
  await pack.ended();
  const sum = hasher.digest('hex');
  await rename(file, findPart(folder, sum));
  return { digest: `sha256:${sum}`, mediaType: `${TYPE}.layer.v1.tar`, size };
}

async function describe(
  folder: string,
  files: Part,
  { image, project }: Pick<NewImage, 'image' | 'project'>,
): Promise<void> {
  const platform = { architecture: process.arch === 'x64' ? 'amd64' : process.arch, os: 'linux' };
  const config = await writePart(folder, `${TYPE}.config.v1+json`, {
    ...platform,
    config: Object.fromEntries<unknown>([
      ['Env', VARIABLES],
      ['Labels', { [LABEL]: encode(project) }],
    ]),
    created: new Date().toISOString(),
    rootfs: Object.fromEntries<unknown>([
      ['diff_ids', [files.digest]],
      ['type', 'layers'],
    ]),
  });
  const manifest = await writePart(folder, `${TYPE}.manifest.v1+json`, {
    config,
    layers: [files],
    mediaType: `${TYPE}.manifest.v1+json`,
    schemaVersion: 2,
  });
  const annotations = {
    'io.containerd.image.name': image,
    'org.opencontainers.image.ref.name': image,
  };
  const index = {
    manifests: [{ ...manifest, annotations, platform }],
    mediaType: `${TYPE}.index.v1+json`,
    schemaVersion: 2,
  };
  await Bun.write(path.join(folder, 'index.json'), JSON.stringify(index));
  await Bun.write(path.join(folder, 'oci-layout'), '{"imageLayoutVersion":"1.0.0"}');
}

async function writePart(folder: string, mediaType: string, content: object): Promise<Part> {
  const text = JSON.stringify(content);
  const sum = new Bun.CryptoHasher('sha256').update(text).digest('hex');
  await Bun.write(findPart(folder, sum), text);
  return { digest: `sha256:${sum}`, mediaType, size: Buffer.byteLength(text) };
}

function findPart(folder: string, sum: string): string {
  return path.join(folder, 'blobs/sha256', sum);
}

/** MacOS always has `tar`, and this engine runs only there. */
async function load(engine: Engine, folder: string): Promise<void> {
  const archive = Bun.spawn(
    ['tar', '-cf', '-', '-C', folder, 'oci-layout', 'index.json', 'blobs'],
    {
      stderr: 'ignore',
      stdin: 'ignore',
      stdout: 'pipe',
      windowsHide: true,
    },
  );
  const child = Bun.spawn([engine.program, 'image', 'load'], {
    stderr: 'pipe',
    stdin: archive.stdout,
    stdout: 'ignore',
    windowsHide: true,
  });
  const [errors, exitCode] = await Promise.all([child.stderr.text(), child.exited]);
  if (exitCode !== 0) {
    throw await explain(engine, errors);
  }
}
