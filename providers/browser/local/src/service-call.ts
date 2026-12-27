import { z } from 'zod';

const TIMEOUT_MS = 60_000;

const problem = z.object({ message: z.string() });

export interface Service {
  readonly address: string;
  /** The header that carries the key. */
  readonly keyHeader: string;
  readonly title: string;
}

/** One call to the service of a hosted browser. The three SDKs do not pay off for so few calls. */
export async function callService(
  { address, keyHeader, title }: Service,
  key: string,
  { body, path }: { readonly path: string; readonly body?: Readonly<Record<string, unknown>> },
): Promise<unknown> {
  const response = await fetch(`${address}${path}`, {
    headers: { 'content-type': 'application/json', [keyHeader]: key },
    // Another address must not get the key.
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...(body !== undefined && { body: JSON.stringify(body), method: 'POST' }),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${title} said ${response.status}: ${readProblem(text).replaceAll(key, '…')}`);
  }
  return JSON.parse(text);
}

function readProblem(text: string): string {
  try {
    return problem.parse(JSON.parse(text)).message;
  } catch {
    return 'no reason';
  }
}
