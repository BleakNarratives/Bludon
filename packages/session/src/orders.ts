/** A message of the developer that is for more than the agent of the chat. */
export interface Order {
  /** `flow` is for the jobs of the project, and `room` for many agents at the same moment. */
  readonly kind: 'flow' | 'room';
  readonly request: string;
}

const ORDER = /^\/(?<kind>flow|room)\s+(?<request>\S.*)$/su;

/** Gives nothing for any other message. */
export function readOrder(message: string): Order | undefined {
  const { kind, request = '' } = ORDER.exec(message)?.groups ?? {};
  return kind === 'flow' || kind === 'room' ? { kind, request: request.trim() } : undefined;
}
