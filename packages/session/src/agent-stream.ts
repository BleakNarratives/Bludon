import type { AgentSession, AgentSessionEvent } from '@earendil-works/pi-coding-agent';

import { readText } from './translate.ts';
import { describeArguments } from './work.ts';

const MAX_RESULT_CHARS = 1500;
/** The start of a conversation is of little use for what happens now. */
const MAX_PARTS = 400;

/** One thing that an agent does. Its text grows while the agent writes it. */
export interface StreamPart {
  readonly kind: 'developer' | 'message' | 'result' | 'thinking' | 'tool-call' | 'udon';
  text: string;
  isOpen: boolean;
}

type Update = Extract<AgentSessionEvent, { type: 'message_update' }>['assistantMessageEvent'];

/** All that an agent thinks, says, calls and gets, in order and while it happens. */
export class AgentStream {
  readonly #parts: StreamPart[] = [];
  readonly #listeners = new Set<(part: StreamPart) => void>();
  readonly #stopListening: () => void;
  /** The parts that left the start of the list. */
  #dropped = 0;
  /** What the developer wrote, until the agent gets it. */
  #expected: readonly string[] = [];
  #open: StreamPart | undefined;
  #step = 0;

  public constructor(pi: AgentSession) {
    this.#stopListening = pi.subscribe((event) => {
      this.#follow(event);
    });
  }

  /** The place after the last part. It never gets smaller. */
  public get end(): number {
    return this.#dropped + this.#parts.length;
  }

  /** Another number for each answer of the agent, with all the tool calls in it. */
  public get step(): number {
    return this.#step;
  }

  public readFrom(place: number): readonly StreamPart[] {
    return this.#parts.slice(Math.max(place - this.#dropped, 0));
  }

  /** `listener` hears of each part that is new, grows or ends. */
  public listen(listener: (part: StreamPart) => void): void {
    this.#listeners.add(listener);
  }

  /** The developer wrote this. Only then does a message count as theirs. */
  public expect(message: string): void {
    this.#expected = [...this.#expected, message];
  }

  public close(): void {
    this.#stopListening();
    this.#listeners.clear();
  }

  #follow(event: AgentSessionEvent): void {
    if (event.type === 'message_update') {
      this.#grow(event.assistantMessageEvent);
    } else if (event.type === 'message_start' && event.message.role === 'assistant') {
      this.#step += 1;
    } else if (event.type === 'message_start' && event.message.role === 'user') {
      this.#addMessage(readText(event.message));
    } else if (event.type === 'message_end' && event.message.role === 'toolResult') {
      this.#add('result', readText(event.message).slice(-MAX_RESULT_CHARS));
    } else if (event.type === 'message_end') {
      // A stop leaves the last part without an end.
      this.#end();
    }
  }

  #grow(update: Update): void {
    switch (update.type) {
      case 'text_start': {
        this.#start('message');
        break;
      }
      case 'thinking_start': {
        this.#start('thinking');
        break;
      }
      case 'toolcall_start': {
        this.#start('tool-call');
        break;
      }
      case 'text_delta':
      case 'thinking_delta': {
        this.#write((this.#open?.text ?? '') + update.delta);
        break;
      }
      case 'toolcall_delta': {
        const call = update.partial.content[update.contentIndex];
        if (call?.type === 'toolCall') {
          this.#write(`${call.name}\n${describeArguments(call.arguments)}`);
        }
        break;
      }
      case 'toolcall_end': {
        const { arguments: values, name } = update.toolCall;
        this.#write(`${name}\n${describeArguments(values)}`);
        this.#end();
        break;
      }
      case 'text_end':
      case 'thinking_end': {
        this.#end();
        break;
      }
      default: {
        break;
      }
    }
  }

  #start(kind: StreamPart['kind']): void {
    this.#end();
    this.#open = this.#push({ isOpen: true, kind, text: '' });
  }

  #write(text: string): void {
    if (this.#open !== undefined) {
      this.#open.text = text;
      this.#tell(this.#open);
    }
  }

  #end(): void {
    const part = this.#open;
    this.#open = undefined;
    if (part !== undefined) {
      part.isOpen = false;
      this.#tell(part);
    }
  }

  #add(kind: StreamPart['kind'], text: string): void {
    this.#tell(this.#push({ isOpen: false, kind, text }));
  }

  /** Udon puts its own notes before or after the words of the developer, or sends only a note. */
  #addMessage(text: string): void {
    const said = this.#expected.find((one) => text.endsWith(one) || text.startsWith(one));
    if (said === undefined) {
      this.#add('udon', text);
      return;
    }
    this.#expected = this.#expected.filter((one) => one !== said);
    const isLast = text.endsWith(said);
    const note = isLast ? text.slice(0, text.length - said.length) : text.slice(said.length);
    if (note.trim() !== '') {
      this.#add('udon', note);
    }
    this.#add('developer', said);
  }

  #push(part: StreamPart): StreamPart {
    this.#parts.push(part);
    if (this.#parts.length > MAX_PARTS) {
      this.#parts.shift();
      this.#dropped += 1;
    }
    return part;
  }

  #tell(part: StreamPart): void {
    for (const listener of this.#listeners) {
      listener(part);
    }
  }
}
