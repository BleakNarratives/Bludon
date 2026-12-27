import { BoxRenderable, MarkdownRenderable, SyntaxStyle, TextRenderable } from '@opentui/core';
import type { Renderable, RenderContext } from '@opentui/core';
import { OWN_COMMAND } from '@udon/events';

import { describeAction, kindOf, readDiff } from './actions.ts';
import { createCommandBlock, createFence, needsBlock } from './command-block.ts';
import { createCard } from './create-card.ts';
import { createNote } from './note-view.ts';
import { toStyledText } from './text.ts';
import type { Span } from './text.ts';
import { inkOf, STRENGTH, tintOf } from './theme.ts';
import type { Theme } from './theme.ts';
import type { Action, Answer, Item, Message } from './transcript.ts';

/** What all parts of one chat share. */
export interface ItemOptions {
  readonly context: RenderContext;
  readonly theme: Theme;
  readonly syntax: SyntaxStyle;
  readonly isOpen: boolean;
  /** Things of one kind that follow each other stand together. This is the first one. */
  readonly isFirst: boolean;
  readonly onToggle: () => void;
}

const TINT = { aside: 0.12, bar: 0.8, changed: 0.16, detail: 0.05, message: 0.08 } as const;
const VERB_WIDTH = 8;
const DETAIL_LINES = 40;
/** A closed command shows its start. */
const COMMAND_LINES = 3;
/** The reason of a failure is usually at the end. */
const FAILURE_LINES = 12;
const INDENT = 2;
/** The card of a talk beside the work. `who` is the width of the names. */
const ASIDE = { left: 4, who: 6 } as const;

export function createItemView(item: Item, options: ItemOptions): Renderable {
  switch (item.kind) {
    case 'message': {
      return createMessage(item, options);
    }
    case 'answer': {
      return createAnswer(item, options);
    }
    case 'action': {
      return createAction(item, options);
    }
    case 'note': {
      return createNote(item, options);
    }
    default: {
      return createCard(item, options);
    }
  }
}

function createMessage(message: Message, options: ItemOptions): Renderable {
  if (message.isAside) {
    return createAside(message, options);
  }
  const { context, theme } = options;
  const box = new BoxRenderable(context, {
    backgroundColor: tintOf(theme, TINT.message),
    flexShrink: 0,
    paddingLeft: INDENT,
    paddingRight: INDENT,
    width: '100%',
  });
  box.add(new TextRenderable(context, { content: message.text, fg: inkOf(theme) }));
  return box;
}

/** A talk beside the work: the message and the quick answer in one card, with a bar of its own. */
function createAside(
  { isWaiting, quickAnswer, text }: Message,
  { context, theme }: ItemOptions,
): Renderable {
  const card = new BoxRenderable(context, {
    flexDirection: 'row',
    flexShrink: 0,
    marginLeft: ASIDE.left,
  });
  const body = new BoxRenderable(context, {
    backgroundColor: tintOf(theme, TINT.aside, 'info'),
    flexGrow: 1,
    flexShrink: 1,
    paddingLeft: INDENT,
    paddingRight: INDENT,
  });
  const faint = inkOf(theme, STRENGTH.faint);
  const state = isWaiting ? '  the work goes on' : '';
  const title = [{ color: inkOf(theme, STRENGTH.quiet), isBold: true, text: 'meanwhile' }];
  body.add(
    new TextRenderable(context, {
      content: toStyledText([...title, { color: faint, text: state }]),
    }),
  );
  const addLine = (who: string, said: string, fg = inkOf(theme)): void => {
    const line = new BoxRenderable(context, { flexDirection: 'row', flexShrink: 0 });
    line.add(
      new TextRenderable(context, { content: who, fg: faint, flexShrink: 0, width: ASIDE.who }),
    );
    line.add(new TextRenderable(context, { content: said, fg, flexGrow: 1, flexShrink: 1 }));
    body.add(line);
  };
  addLine('you', text);
  if (quickAnswer !== undefined) {
    addLine('udon', quickAnswer);
  } else if (isWaiting) {
    addLine('udon', '…', faint);
  }
  card.add(
    new BoxRenderable(context, {
      backgroundColor: tintOf(theme, TINT.bar, 'info'),
      flexShrink: 0,
      width: 1,
    }),
  );
  card.add(body);
  return card;
}

function createAnswer({ isComplete, text }: Answer, options: ItemOptions): Renderable {
  const { context, syntax, theme } = options;
  return new MarkdownRenderable(context, {
    conceal: true,
    content: text,
    fg: inkOf(theme),
    flexShrink: 0,
    renderBlock: (block) => (block.kind === 'code' ? createFence(block, options) : undefined),
    streaming: !isComplete,
    syntaxStyle: syntax,
    width: '100%',
  });
}

function createAction(action: Action, options: ItemOptions): Renderable {
  const { context, isOpen, onToggle, theme } = options;
  const hasFailed = action.state === 'failed';
  const lines = isOpen || hasFailed ? readDetail(action) : [];
  const box = new BoxRenderable(context, { flexShrink: 0, width: '100%' });
  const { more, target, verb } = describeAction(action);
  const command = action.calls.length === 1 ? (action.calls[0]?.target ?? '') : '';
  const hasBlock = needsBlock(action.tool, command);
  const quiet = inkOf(theme, STRENGTH.faint);
  const spans: Span[] = [
    { color: quiet, text: lines.length > 0 ? '▾ ' : '▸ ' },
    { color: quiet, text: hasBlock ? verb : verb.padEnd(VERB_WIDTH) },
    { color: inkOf(theme), text: hasBlock ? '' : target },
    {
      color: hasFailed ? inkOf(theme, STRENGTH.full, 'asks') : quiet,
      isBold: hasFailed,
      text: `  ${more}`,
    },
  ];
  box.add(
    new TextRenderable(context, {
      content: toStyledText(spans),
      height: 1,
      onMouseUp: ({ isDragging = false }) => {
        // The end of a selection is no click.
        if (!isDragging) {
          onToggle();
        }
      },
      truncate: true,
      width: '100%',
      wrapMode: 'none',
    }),
  );
  if (hasBlock) {
    box.add(createCommandBlock(command, isOpen ? DETAIL_LINES : COMMAND_LINES, options));
  }
  if (lines.length > 0) {
    box.add(createDetail(lines, options));
  }
  return box;
}

function readDetail({ calls, state, tool }: Action): readonly string[] {
  if (tool === 'read' && state !== 'failed') {
    return calls.map(({ target }) => target);
  }
  const text = calls.map(({ output }) => readDiff(output)).join('\n');
  const lines = text.trimEnd().split('\n');
  const rest = lines.length - DETAIL_LINES;
  if (rest > 0 && tool === OWN_COMMAND) {
    // The result of a command is usually at the end, and the developer just saw it there.
    return [`${rest} earlier lines`, ...lines.slice(-DETAIL_LINES)];
  }
  if (state === 'failed' && tool !== OWN_COMMAND) {
    return lines.slice(-FAILURE_LINES);
  }
  return rest > 0 ? [...lines.slice(0, DETAIL_LINES), `${rest} more lines`] : lines;
}

/** Added and removed lines have their own ground, because some terminals change the color of text. */
export function createDetail(
  lines: readonly string[],
  { context, theme }: Pick<ItemOptions, 'context' | 'theme'>,
): Renderable {
  const box = new BoxRenderable(context, { flexShrink: 0, width: '100%' });
  const grounds = {
    added: tintOf(theme, TINT.changed, 'ok'),
    other: tintOf(theme, TINT.detail),
    removed: tintOf(theme, TINT.changed, 'asks'),
  };
  for (const line of lines) {
    const kind = kindOf(line);
    const row = new BoxRenderable(context, {
      backgroundColor: grounds[kind],
      paddingLeft: INDENT,
      paddingRight: 1,
    });
    const color = inkOf(theme, kind === 'other' ? STRENGTH.quiet : STRENGTH.full);
    row.add(new TextRenderable(context, { content: line === '' ? ' ' : line, fg: color }));
    box.add(row);
  }
  return box;
}

/** The colors of Markdown and code. */
export function createSyntax(context: RenderContext, theme: Theme): SyntaxStyle {
  const ink = inkOf(theme);
  const [accent, info, ok, works] = (['accent', 'info', 'ok', 'works'] as const).map((role) => ({
    fg: inkOf(theme, STRENGTH.full, role),
  }));
  const quiet = { fg: inkOf(theme, STRENGTH.quiet) };
  return SyntaxStyle.fromStyles(
    {
      comment: { ...quiet, italic: true },
      constant: { ...works },
      default: { fg: ink },
      function: { ...info },
      keyword: { ...accent },
      'markup.heading': { ...accent, bold: true },
      'markup.italic': { fg: ink, italic: true },
      'markup.link': { ...info, underline: true },
      'markup.list': quiet,
      'markup.quote': quiet,
      'markup.raw': { ...ok },
      'markup.strong': { bold: true, fg: ink },
      number: { ...works },
      operator: quiet,
      property: { ...works },
      punctuation: quiet,
      string: { ...ok },
      type: { ...info },
    },
    context.nativeScene,
  );
}
