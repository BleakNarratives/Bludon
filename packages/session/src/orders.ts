/** A message of the developer that is for more than the agent of the chat. */
export interface Order {
  /**
   * `flow` is for the jobs of the project, and `fleet` for many agents at the same moment. `setup`
   * is a talk about the rules of the fleets.
   */
  readonly kind: 'fleet' | 'flow' | 'setup';
  readonly request: string;
}

const ORDER = /^\/(?<kind>flow|fleet)\s+(?<request>\S.*)$/su;

/** Gives nothing for any other message. */
export function readOrder(message: string): Order | undefined {
  if (message.trim() === '/fleet setup') {
    return { kind: 'setup', request: '' };
  }
  const { kind, request = '' } = ORDER.exec(message)?.groups ?? {};
  return kind === 'flow' || kind === 'fleet' ? { kind, request: request.trim() } : undefined;
}
