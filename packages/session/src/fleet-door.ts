import { defineTool } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

import type { FleetRequest } from './fleet-text.ts';
import type { OpenSessionOptions } from './options.ts';

const { Boolean: boolean, Object: object, Optional: optional, String: string } = Type;

const MAX_CONTEXT_CHARS = 4000;
const STARTS =
  'The fleet starts as soon as you end. Udon then asks you for the plan. Say no more now.';
const BUSY = 'Not started: this work has its agents already. Do your part yourself.';
const NOBODY =
  'Not started: the developer wants to say yes first, and nobody is there. Do the work yourself.';
const OFFER =
  'Not started yet: the developer wants to say yes first. Say in two sentences that this is work for a fleet and into which parts you would split it, ask if you should start one, and end your turn. After a yes, call start_fleet again with isAgreed. After a no, do the work yourself.';

export type FleetMode = NonNullable<OpenSessionOptions['startFleet']>;

export interface FleetDoorOptions {
  /** Says if somebody can answer now. */
  readonly isThere: () => boolean;
  readonly mode: FleetMode;
}

/**
 * Lets the agent of the chat decide that a request is work for a fleet. It only asks for one: the
 * fleet starts after the end of its turn, with the words of the developer and not with its own.
 */
export class FleetDoor {
  /** Empty when only the developer starts a fleet, with `/fleet`. */
  public readonly tools: readonly ReturnType<typeof defineTool>[];
  readonly #options: FleetDoorOptions;
  /** What the developer wrote in the chat, one entry for each turn. */
  #turns: string[] = [];
  /** The turn in which the agent asked the developer. */
  #offeredAt: number | undefined;
  #isOpen = false;
  #request: FleetRequest | undefined;

  public constructor(options: FleetDoorOptions) {
    this.#options = options;
    this.tools = options.mode === 'none' ? [] : [this.#createTool()];
  }

  /** The developer starts a turn in the chat. */
  public open(message: string): void {
    this.#turns.push(message);
    this.#isOpen = true;
    this.#request = undefined;
  }

  /** The developer says something more while the agent works. */
  public hear(message: string): void {
    const last = this.#turns.pop();
    if (last !== undefined) {
      this.#turns.push(`${last}\n\n${message}`);
    }
  }

  /** The turn is over. Gives the request for a fleet when the agent asked for one. */
  public close(): FleetRequest | undefined {
    const request = this.#request;
    this.#isOpen = false;
    this.#request = undefined;
    if (request !== undefined) {
      this.#turns = [];
      this.#offeredAt = undefined;
    }
    return request;
  }

  #ask(context: string, isAgreed: boolean): { readonly starts: boolean; readonly text: string } {
    const { isThere, mode } = this.#options;
    if (!this.#isOpen) {
      return { starts: false, text: BUSY };
    }
    const now = this.#turns.length - 1;
    let from = now;
    if (mode === 'ask') {
      if (!isThere()) {
        return { starts: false, text: NOBODY };
      }
      // A yes can only come in a message after the question.
      if (!isAgreed || this.#offeredAt === undefined || this.#offeredAt === now) {
        this.#offeredAt = now;
        return { starts: false, text: OFFER };
      }
      from = this.#offeredAt;
    }
    const said = this.#turns.slice(from).join('\n\n');
    const more = context.trim();
    this.#request = {
      full:
        more === ''
          ? said
          : `${said}\n\n[The lead adds this from the conversation. The words of the developer above count more.]\n${more}`,
      said,
    };
    return { starts: true, text: STARTS };
  }

  #createTool(): ReturnType<typeof defineTool> {
    return defineTool({
      description: `Starts a fleet for the request of the developer: you plan and decide, many cheap agents write the parts at the same moment, and others check them. Decide this before you write code.
Call it when all of this is true: the work needs about 500 lines or more of new code, it splits into at least four parts with files of their own, and the parts do not have to wait for each other. For example a new application, a feature with several screens and routes, or the same kind of module many times.
Do the work yourself in every other case: a question, a mistake, a change of a few files, a refactoring whose steps build on each other, or a request that is not clear yet. When you are not sure, do it yourself. Call no other tool in the same step.`,
      execute: async (...[, { context = '', isAgreed = false }]) =>
        Promise.try(() => {
          const { starts, text } = this.#ask(context, isAgreed);
          return {
            content: [{ text, type: 'text' as const }],
            details: undefined,
            terminate: starts,
          };
        }),
      executionMode: 'sequential',
      label: 'Start a fleet',
      name: 'start_fleet',
      parameters: object({
        context: optional(
          string({
            description:
              'The writers get the last message of the developer word for word, and nothing else of this conversation. Add only the decisions from before that they need',
            maxLength: MAX_CONTEXT_CHARS,
          }),
        ),
        isAgreed: optional(
          boolean({
            description: 'You asked for a fleet for this request, and the developer said yes',
          }),
        ),
      }),
    });
  }
}
