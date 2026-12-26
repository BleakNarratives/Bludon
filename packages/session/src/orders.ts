/** A message of the developer that is for more than the agent of the chat. */
export interface Order {
  /**
   * `flow` is for the jobs of the project, and `room` for many agents at the same moment. `setup`
   * is a talk about the rules of the rooms.
   */
  readonly kind: 'flow' | 'room' | 'setup';
  readonly request: string;
}

const ORDER = /^\/(?<kind>flow|room)\s+(?<request>\S.*)$/su;

/** Gives nothing for any other message. */
export function readOrder(message: string): Order | undefined {
  if (message.trim() === '/room setup') {
    return { kind: 'setup', request: '' };
  }
  const { kind, request = '' } = ORDER.exec(message)?.groups ?? {};
  return kind === 'flow' || kind === 'room' ? { kind, request: request.trim() } : undefined;
}
