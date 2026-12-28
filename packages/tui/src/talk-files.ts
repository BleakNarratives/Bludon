import type { Delivery } from './backend.ts';
import { describeBrought, describeNothingToBring } from './describe-brought.ts';
import type { Talk } from './talk.ts';

/** Brings the files of a session into the project of the developer. The chat says how it went. */
export class TalkFiles {
  readonly #talk: Pick<Talk, 'ask' | 'transcript'>;
  readonly #onChange: () => void;

  public constructor(talk: Pick<Talk, 'ask' | 'transcript'>, onChange: () => void) {
    this.#talk = talk;
    this.#onChange = onChange;
  }

  /** Gives a file that waits the text of one side. Several names are files that the agent deleted at once. */
  public async settle(names: readonly string[], choice: 'agent' | 'developer'): Promise<void> {
    const isDeleted = this.#talk.transcript.questions.some(
      ({ kind, path }) => kind === 'many-deleted' && names.includes(path),
    );
    await this.#talk.ask(async (conversation) => {
      await conversation.settleFiles(names, choice);
      this.#talk.transcript.note(
        isDeleted ? describeDeleted(names.length, choice) : describeText(names.join(', '), choice),
      );
    });
    this.#onChange();
  }

  /** Finds what the project does not have yet. Gives nothing when there is nothing to bring. */
  public async prepareDelivery(): Promise<Delivery | undefined> {
    return this.#talk.ask(async (conversation) => {
      const delivery = await conversation.prepareDelivery();
      const reason = describeNothingToBring(delivery);
      if (reason !== undefined) {
        this.#talk.transcript.note(reason);
        this.#onChange();
      }
      return reason === undefined ? delivery : undefined;
    });
  }

  public async bring(delivery: Delivery): Promise<void> {
    try {
      const left = await delivery.bring();
      this.#talk.transcript.note(describeBrought(delivery, left));
    } catch (error) {
      this.#talk.transcript.fail(error);
    }
    this.#onChange();
  }
}

function describeText(file: string, choice: 'agent' | 'developer'): string {
  return `${file} has ${choice === 'agent' ? "the agent's" : 'your'} text now.`;
}

function describeDeleted(count: number, choice: 'agent' | 'developer'): string {
  return choice === 'agent'
    ? `The ${count} files are deleted here too.`
    : `You keep the ${count} files, and the agent has them again.`;
}
