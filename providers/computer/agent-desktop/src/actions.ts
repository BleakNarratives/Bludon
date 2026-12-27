import type { ComputerAction } from '@udon/provider-api';

/** One thing that the program does, and all that an agent may give to it. */
interface Known extends ComputerAction {
  readonly fields: readonly string[];
}

const TARGET = ['app', 'window_id'];
/** Not the notifications of the developer, which the program knows as a surface too. */
const SURFACES: readonly unknown[] = ['alert', 'menu', 'menubar', 'popover', 'sheet', 'window'];

/**
 * Only these. The program can do more, for example read the clipboard and the notifications, end
 * other programs, or start one with a port through which others control it.
 */
export const LOOKS: readonly Known[] = [
  { about: 'the programs that run. Takes {}', fields: ['app'], name: 'list_apps' },
  { about: 'windows with their window_id. Takes {"app"?}', fields: ['app'], name: 'list_windows' },
  {
    about:
      'the elements of a window, each with a ref_id such as @s8f3k2p9:e5. Takes {"app"} or {"window_id"}, {"interactive_only"?,"skeleton"?,"compact"?,"root"?:"a ref_id","surface"?:"menu"|"sheet"|"alert"|"popover"|"menubar"}. Of a large window, take a skeleton first and then one "root"',
    fields: [
      ...TARGET,
      'interactive_only',
      'skeleton',
      'compact',
      'root',
      'surface',
      'max_depth',
      'include_bounds',
    ],
    name: 'snapshot',
  },
  {
    about:
      'the elements that fit, with less text than a snapshot. Takes {"app"} or {"window_id"}, {"role"?,"name"?,"text"?,"limit"?}',
    fields: [...TARGET, 'role', 'name', 'text', 'value', 'exact', 'limit', 'root', 'surface'],
    name: 'find',
  },
  {
    about:
      'waits for a text in a program. Takes {"app"} or {"window_id"}, {"text","timeout"?: milliseconds}',
    fields: [...TARGET, 'text', 'timeout'],
    name: 'wait',
  },
  {
    about: 'a picture of a window. Takes {"app"} or {"window_id"}. It costs more than a snapshot',
    fields: TARGET,
    name: 'screenshot',
  },
];
export const ACTIONS: readonly Known[] = [
  { about: 'starts a program. Takes {"app"}', fields: ['app'], name: 'launch' },
  { about: 'Takes {"ref_id"}', fields: ['ref_id'], name: 'click' },
  {
    about: 'opens the menu of an element. Takes {"ref_id"}',
    fields: ['ref_id'],
    name: 'right_click',
  },
  {
    about: 'replaces the text of a field. Takes {"ref_id","value"}',
    fields: ['ref_id', 'value'],
    name: 'set_value',
  },
  {
    about: 'adds text where the cursor of a field is. Takes {"ref_id","text"}',
    fields: ['ref_id', 'text'],
    name: 'type',
  },
  {
    about: 'takes one of a list. Takes {"ref_id","value"}',
    fields: ['ref_id', 'value'],
    name: 'select',
  },
  { about: 'turns a checkbox or a switch on. Takes {"ref_id"}', fields: ['ref_id'], name: 'check' },
  { about: 'turns it off. Takes {"ref_id"}', fields: ['ref_id'], name: 'uncheck' },
  { about: 'opens a part of a tree. Takes {"ref_id"}', fields: ['ref_id'], name: 'expand' },
  {
    about: 'Takes {"ref_id","direction":"down"|"up"|"left"|"right","amount"?}',
    fields: ['ref_id', 'direction', 'amount'],
    name: 'scroll',
  },
  {
    about:
      'presses keys, for example return or cmd+s. Takes {"combo"} and {"app"} or {"window_id"}',
    fields: [...TARGET, 'combo'],
    name: 'press',
  },
  {
    about: 'moves a window. Takes {"app"} or {"window_id"}, {"x","y"}',
    fields: [...TARGET, 'x', 'y'],
    name: 'move_window',
  },
  {
    about: 'sizes a window. Takes {"app"} or {"window_id"}, {"width","height"}',
    fields: [...TARGET, 'width', 'height'],
    name: 'resize_window',
  },
];
const KNOWN = [...LOOKS, ...ACTIONS];

/** Refuses all that is not on the lists above. */
export function checkCall(action: string, input: Readonly<Record<string, unknown>>): void {
  const known = KNOWN.find(({ name }) => name === action);
  if (known === undefined) {
    const names = KNOWN.map(({ name }) => name).join(', ');
    throw new Error(`There is no "${action}". These are there: ${names}`);
  }
  const wrong = Object.keys(input).find((field) => !known.fields.includes(field));
  if (wrong !== undefined) {
    throw new Error(`"${action}" does not take "${wrong}". It takes: ${known.fields.join(', ')}`);
  }
  if ('surface' in input && !SURFACES.includes(input['surface'])) {
    throw new Error(`The "surface" is one of these: ${SURFACES.join(', ')}`);
  }
  // The program reads an empty one as if it was not there, and then it means the whole screen.
  const empty = TARGET.find((field) => field in input && !isGiven(input[field]));
  if (empty !== undefined) {
    throw new Error(`The "${empty}" cannot be empty.`);
  }
  if (action === 'screenshot' && !TARGET.some((field) => field in input)) {
    // Without one, it is a picture of the whole screen.
    throw new Error('A picture is of one window. Give its "app" or its "window_id".');
  }
}

function isGiven(value: unknown): boolean {
  return typeof value === 'number' || (typeof value === 'string' && value.trim() !== '');
}
