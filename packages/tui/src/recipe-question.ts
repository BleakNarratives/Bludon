import { clean } from '@udon/events';

import { AskPanel } from './ask-panel.ts';
import type { RecipeDialog, RecipeQuestion as Question } from './backend.ts';
import { createDetail } from './item-view.ts';
import type { PanelHost } from './panel.ts';
import { createLine, TextPanel } from './text-panel.ts';
import type { Content } from './text-panel.ts';

const WHY = [
  'This project says what a sandbox needs. Udon runs these commands in the container, not on',
  'your computer. They can use the internet. Udon asks this once for each project.',
] as const;
const WHY_SECRETS = [
  'The recipe asks for secrets. Every program in the container can read them and send them to',
  'the internet, so use test keys. Udon asks again when the recipe changes.',
] as const;

interface Waiting {
  readonly question: Question;
  readonly answer: PromiseWithResolvers<boolean>;
}

/** Asks before the recipe of a project runs for the first time, and before it gets secrets. */
export class RecipeQuestion implements RecipeDialog {
  readonly #host: PanelHost;
  #waiting: Waiting | undefined;

  public constructor(host: PanelHost) {
    this.#host = host;
  }

  public readonly allow: RecipeDialog['allow'] = async (question, signal) => {
    const waiting = { answer: Promise.withResolvers<boolean>(), question };
    signal.addEventListener('abort', () => {
      this.#answer(waiting, false);
    });
    this.#waiting = waiting;
    this.show();
    return waiting.answer.promise;
  };

  public readonly askValue: RecipeDialog['askValue'] = async (name, signal) => {
    const panel = new AskPanel(this.#host.context, this.#host.theme, 'A secret of this project');
    this.#host.open(panel);
    try {
      return await panel.ask({
        isSecret: true,
        message: `${name} (Udon keeps it in the keychain of this computer)`,
        signal,
      });
    } catch {
      // The developer closed the panel.
      return '';
    } finally {
      if (this.#host.isOpen(panel)) {
        this.#host.close();
      }
    }
  };

  /** Shows the question that still waits, for example after another panel took its place. */
  public show(): void {
    const waiting = this.#waiting;
    if (waiting === undefined) {
      return;
    }
    const { isFirst } = waiting.question;
    this.#host.open(
      new TextPanel(this.#host.context, this.#host.theme, {
        content: createContent(waiting.question),
        // This opens while the developer writes, and an enter for the message must not count.
        isYes: ({ ctrl, name }) => ctrl && name === 'r',
        keys: `ctrl+r ${isFirst ? 'runs it' : 'gives them'}   ↑ ↓ scroll   esc goes on without ${isFirst ? 'it' : 'them'}`,
        onEnter: () => {
          this.#answer(waiting, true);
        },
        onEsc: () => {
          this.#answer(waiting, false);
        },
        title: isFirst ? 'Run the recipe of this project?' : 'Give the recipe your secrets?',
      }),
    );
  }

  #answer(waiting: Waiting, isAllowed: boolean): void {
    if (this.#waiting === waiting) {
      this.#waiting = undefined;
      this.#host.close();
    }
    waiting.answer.resolve(isAllowed);
  }
}

function createContent({ changes, isFirst, recipe, secrets }: Question): Content {
  const lines = [
    ...(isFirst ? [...WHY, ''] : []),
    ...(secrets.length > 0 ? [...WHY_SECRETS, ''] : []),
    ...secrets.map(({ name, place }) => `${name}   ${place ?? 'you type it next'}`),
    ...(secrets.length > 0 ? [''] : []),
  ];
  const isChanged = changes !== undefined && changes.length > 0;
  return (context, theme) => [
    ...lines.map((line) => createLine(context, theme, [line, ''])),
    ...(isChanged
      ? [
          createLine(context, theme, ['What changed since your last yes:', '']),
          createDetail(
            changes.map((line) => clean(line)),
            { context, theme },
          ),
          createLine(context, theme, [' ', '']),
          createLine(context, theme, ['All of it:', '']),
        ]
      : []),
    ...clean(recipe)
      .trimEnd()
      .split('\n')
      .map((line) => createLine(context, theme, [line, ''])),
  ];
}
