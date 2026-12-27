import { readCareMessage } from './care-text.ts';
import { readFleetMessage } from './fleet-text.ts';
import { readSetupMessage, SETUP_ORDER } from './setup.ts';

/** A message of the developer that is for more than the agent of the chat. */
export interface Order {
  /**
   * `flow` is for the jobs of the project, and `fleet` for many agents at the same moment. `setup`
   * is a talk about the rules of the fleets, and `care` about what the watchers look for. `recipe`
   * asks for the recipe of the project.
   */
  readonly kind: 'care' | 'fleet' | 'flow' | 'recipe' | 'setup';
  readonly request: string;
}

const ORDER = /^\/(?<kind>care|flow|fleet)\s+(?<request>\S.*)$/su;

/** Gives nothing for any other message. */
export function readOrder(message: string): Order | undefined {
  if (message.trim() === '/fleet setup') {
    return { kind: 'setup', request: '' };
  }
  if (message.trim() === '/setup') {
    return { kind: 'recipe', request: SETUP_ORDER };
  }
  const { kind, request = '' } = ORDER.exec(message)?.groups ?? {};
  return kind === 'care' || kind === 'flow' || kind === 'fleet'
    ? { kind, request: request.trim() }
    : undefined;
}

/** What the developer wrote in an order that the agent got. Nothing for any other message. */
export function readOrderMessage(message: string): string | undefined {
  return readFleetMessage(message) ?? readCareMessage(message) ?? readSetupMessage(message);
}
