import { clean, OWN_COMMAND } from '@udon/events';
import type { UdonEvent } from '@udon/events';

import { readFailure } from './items.ts';
import type { Action, Item, LiveCall } from './items.ts';

type EventOf<T extends UdonEvent['type']> = Extract<UdonEvent, { type: T }>;
const TYPES = ['tool_ended', 'tool_output', 'tool_started'] as const;

export type CallEvent = EventOf<(typeof TYPES)[number]>;

export function isCall(event: UdonEvent): event is CallEvent {
  return TYPES.some((type) => type === event.type);
}

interface Running {
  readonly index: number;
  readonly target: string;
  readonly tool: string;
}

/** Shows what Udon does: a line for each call, and the output of a command while it grows. */
export class ActionItems {
  readonly #items: Item[];
  /** The place in the list of each call that runs. */
  readonly #running = new Map<string, Running>();

  public constructor(items: Item[]) {
    this.#items = items;
  }

  /** The call of the agent that started last and still runs, or else the command of the developer. */
  public get live(): LiveCall | undefined {
    const calls = [...this.#running.values()];
    const call = calls.findLast(({ tool }) => tool !== OWN_COMMAND) ?? calls.at(-1);
    if (call === undefined) {
      return undefined;
    }
    const { target, tool } = call;
    const item = this.#items[call.index];
    const isShown = tool === OWN_COMMAND && item?.kind === 'action' && item.calls.length > 0;
    return { isShown, target, tool };
  }

  /** `last` is the place of the last thing before the messages that wait. */
  public follow(event: CallEvent, last: number): void {
    if (event.type === 'tool_started') {
      this.#start(event, last);
    } else if (event.type === 'tool_output') {
      this.#showOutput(event);
    } else {
      this.#end(event);
    }
  }

  /** The agent ended its turn. A command of the developer can go on. */
  public endTurn(): void {
    for (const [callId, { tool }] of this.#running) {
      if (tool !== OWN_COMMAND) {
        this.#running.delete(callId);
      }
    }
  }

  #start({ callId, target, tool }: EventOf<'tool_started'>, last: number): void {
    let index = last;
    const before = this.#items[index];
    const canJoin = tool === 'read' && before?.kind === 'action' && before.tool === 'read';
    if (canJoin && before.state !== 'failed') {
      this.#items[index] = { ...before, state: 'runs' };
    } else {
      index += 1;
      this.#items.splice(index, 0, { calls: [], kind: 'action', state: 'runs', tool });
    }
    this.#running.set(callId, { index, target: clean(target), tool });
  }

  /** The command still runs, and these are its last lines. */
  #showOutput({ callId, tail }: EventOf<'tool_output'>): void {
    const found = this.#find(callId);
    if (found !== undefined) {
      const { index, item, target } = found;
      this.#items[index] = { ...item, calls: [{ output: clean(tail), target }] };
    }
  }

  #end({ callId, ok, output }: EventOf<'tool_ended'>): void {
    const found = this.#find(callId);
    this.#running.delete(callId);
    if (found === undefined) {
      return;
    }
    const { index, item, target, tool } = found;
    const isBusy = this.#running.values().some((other) => other.index === index);
    const good = isBusy ? 'runs' : 'ok';
    // The whole output takes the place of the last lines.
    const earlier = tool === OWN_COMMAND ? [] : item.calls;
    this.#items[index] = {
      ...item,
      calls: [...earlier, { output: clean(output), target }],
      state: ok && item.state !== 'failed' ? good : readFailure(output),
    };
  }

  #find(callId: string): (Running & { readonly item: Action }) | undefined {
    const call = this.#running.get(callId);
    const item = this.#items[call?.index ?? -1];
    return call !== undefined && item?.kind === 'action' ? { ...call, item } : undefined;
  }
}
