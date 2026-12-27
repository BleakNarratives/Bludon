import { BoxRenderable, MarkdownRenderable, SyntaxStyle, TextRenderable } from '@opentui/core';
import type { Renderable, RenderContext } from '@opentui/core';
import { OWN_COMMAND } from '@udon/events';

import { describeAction, kindOf, readDiff } from './actions.ts';
import { createCommandBlock, createFence, needsBlock } from './command-block.ts';
import { createCard } from './create-card.ts';
import { addUdonName, createMessage, startsReply } from './message-view.ts';
import { createNote } from './note-view.ts';
import { toStyledText } from './text.ts';
import type { Span } from './text.ts';
import { inkOf, STRENGTH, tintOf } from './theme.ts';
import type { Theme } from './theme.ts';
import type { Action, Answer, Item } from './transcript.ts';

/** What all parts of one chat share. */
export interface ItemOptions {
  readonly context: RenderContext;
  readonly theme: Theme;
  readonly syntax: SyntaxStyle;
  readonly isOpen: boolean;
  /** Things of one kind that follow each other stand together. This is the first one. */
  readonly isFirst: boolean;
  /** Somebody else wrote before it, so the name of Udon stands above. */
  readonly isReply: boolean;
  readonly onToggle: () => void;
}

const TINT = { changed: 0.16, detail: 0.05 } as const;
const VERB_WIDTH = 8;
const MARK_WIDTH = 2;
const DETAIL_LINES = 40;
/** A closed command shows its start. */
const COMMAND_LINES = 3;
/** The reason of a failure is usually at the end. */
const FAILURE_LINES = 12;
const INDENT = 2;

/** What stands before a thing decides how it starts. */
export function placeItem(
  items: readonly Item[],
  index: number,
): Pick<ItemOptions, 'isFirst' | 'isReply'> {
  const kind = items[index]?.kind;
  const isJoined = (kind === 'action' || kind === 'note') && items[index - 1]?.kind === kind;
  const isReply = startsReply(items, index);
  // The name of Udon needs air above it.
  return { isFirst: !isJoined || isReply, isReply };
}

export function createItemView(item: Item, options: ItemOptions): Renderable {
  const view = createView(item, options);
  return options.isReply ? addUdonName(view, options) : view;
}

function createView(item: Item, options: ItemOptions): Renderable {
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

/** What Udon did on the left, and what it did that to in one column next to it. */
function createAction(action: Action, options: ItemOptions): Renderable {
  const { context, isOpen, onToggle, theme } = options;
  const lines = isOpen || action.state === 'failed' ? readDetail(action) : [];
  const box = new BoxRenderable(context, { flexShrink: 0, width: '100%' });
  const row = new BoxRenderable(context, {
    flexDirection: 'row',
    flexShrink: 0,
    onMouseUp: ({ isDragging = false }) => {
      // The end of a selection is no click.
      if (!isDragging) {
        onToggle();
      }
    },
    width: '100%',
  });
  const text = `${lines.length > 0 ? '▾' : '▸'} ${describeAction(action).verb.padEnd(VERB_WIDTH)}`;
  row.add(createSpans([{ color: inkOf(theme, STRENGTH.faint), text }], options));
  row.add(createTarget(action, options));
  box.add(row);
  if (lines.length > 0) {
    const detail = createDetail(lines, options);
    detail.marginLeft = MARK_WIDTH + VERB_WIDTH - INDENT;
    detail.width = 'auto';
    box.add(detail);
  }
  return box;
}

/** The files, or the command with its colors, and how it ended. */
function createTarget(action: Action, options: ItemOptions): Renderable {
  const { context, isOpen, theme } = options;
  const { more, target } = describeAction(action);
  const hasFailed = action.state === 'failed';
  const result: Span = {
    color: hasFailed ? inkOf(theme, STRENGTH.full, 'asks') : inkOf(theme, STRENGTH.faint),
    isBold: hasFailed,
    text: more,
  };
  const body = new BoxRenderable(context, { flexGrow: 1, flexShrink: 1 });
  const command = action.calls.length === 1 ? (action.calls[0]?.target ?? '') : '';
  if (!needsBlock(action.tool, command)) {
    const ink = inkOf(theme);
    body.add(
      createSpans([{ color: ink, text: target }, { color: ink, text: '  ' }, result], options),
    );
    return body;
  }
  body.add(createCommandBlock(command, isOpen ? DETAIL_LINES : COMMAND_LINES, options));
  if (more !== '') {
    body.add(createSpans([result], options));
  }
  return body;
}

/** One line that never wraps. */
function createSpans(
  spans: readonly Span[],
  { context }: Pick<ItemOptions, 'context'>,
): TextRenderable {
  return new TextRenderable(context, {
    content: toStyledText(spans),
    height: 1,
    truncate: true,
    wrapMode: 'none',
  });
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
