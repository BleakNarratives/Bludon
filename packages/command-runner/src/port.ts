import { once } from 'node:events';
import { connect } from 'node:net';

/** `localhost` can mean both. */
const LOCAL = ['127.0.0.1', '::1'] as const;
const LOOK_LIMIT_MS = 500;

/**
 * A server of the developer can listen at all addresses. Then the system still gives us the port
 * at one of them, and the developer would reach the sandbox instead of their own server.
 */
export async function isPortTaken(port: number): Promise<boolean> {
  const answers = await Promise.all(LOCAL.map(async (host) => answersAt(host, port)));
  return answers.includes(true);
}

async function answersAt(host: string, port: number): Promise<boolean> {
  const socket = connect({ host, port });
  try {
    await once(socket, 'connect', { signal: AbortSignal.timeout(LOOK_LIMIT_MS) });
    // Without a server, the system can connect a program to itself.
    return socket.localPort !== socket.remotePort;
  } catch {
    return false;
  } finally {
    socket.destroy();
  }
}
