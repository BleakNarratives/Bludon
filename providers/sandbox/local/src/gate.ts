import type { FileSink } from 'bun';

/**
 * Sends the last input to a process that waits for it. A stop can end the process first, and then
 * nobody reads. That is no error here, because the end of the process tells what happened.
 */
export async function openGate(input: FileSink, text: string): Promise<void> {
  try {
    await input.write(text);
    await input.end();
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EPIPE')) {
      throw error;
    }
  }
}
