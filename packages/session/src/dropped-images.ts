import type { ImageContent } from '@earendil-works/pi-ai';
import { detectSupportedImageMimeTypeFromFile, resizeImage } from '@earendil-works/pi-coding-agent';
import { isImage, listDropped } from '@udon/events';

const MAX_BYTES = 50_000_000;

/**
 * The images that the developer dropped into a message, so the model sees them at once. The process
 * of a session runs in the project, so a path from there needs nothing more.
 */
export async function readImages(message: string): Promise<readonly ImageContent[]> {
  const files = listDropped(message).filter((file) => isImage(file));
  const images = await Promise.all(files.map(async (file) => readImage(file.path)));
  return images.filter((image) => image !== undefined);
}

/** The message still names a file that is gone or broken, so the agent can say so. */
async function readImage(path: string): Promise<ImageContent | undefined> {
  try {
    const mimeType = await detectSupportedImageMimeTypeFromFile(path);
    if (mimeType === null || Bun.file(path).size > MAX_BYTES) {
      return undefined;
    }
    const small = await resizeImage(await Bun.file(path).bytes(), mimeType);
    return small === null
      ? undefined
      : { data: small.data, mimeType: small.mimeType, type: 'image' };
  } catch {
    return undefined;
  }
}
