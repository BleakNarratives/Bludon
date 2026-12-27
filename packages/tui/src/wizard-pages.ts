import type { KnownPlace } from './backend.ts';
import type { Ingredient } from './kitchen.ts';
import type { Span } from './text.ts';
import { inkOf, STRENGTH } from './theme.ts';
import type { Theme } from './theme.ts';
import { cutPath } from './units.ts';
import type { Fact, FilePreview, Levels, WizardBackend } from './wizard-backend.ts';
import type { Page } from './wizard-view.ts';

export type StepName = Ingredient | 'bowl' | 'fire';

/** The id of the first row. Enter alone goes on with it. */
export const GO = 'go';
export const BACK = 'back';
export const LATER = 'later';
export const LEVELS = ['hard', 'normal', 'simple'] as const;
export type Level = (typeof LEVELS)[number];

const NAME_WIDTH = 11;
const FACT_WIDTH = 44;
export const KEYS = {
  first: 'enter goes on   esc sets it up later',
  next: 'enter goes on   ↑↓ choose   esc goes back',
} as const;
export const STATES = {
  missing: 'not installed',
  off: 'does not run now',
  ready: '',
  unconnected: 'needs a key',
} as const;
const PREVIEW_LINES = 5;
/** The id of the folder of the developer. */
const FOLDER = 'none';

/** The steps on one line. What is in the bowl has a tick. */
export function describeSteps(
  theme: Theme,
  steps: readonly StepName[],
  current: number,
): readonly Span[] {
  return steps.map((name, index) => ({
    color: inkOf(
      theme,
      index <= current ? STRENGTH.full : STRENGTH.faint,
      index === current ? 'works' : 'ink',
    ),
    isBold: index === current,
    text: `${markOf(index, current)}${name} `,
  }));
}

function markOf(index: number, current: number): string {
  if (index === current) {
    return '▸';
  }
  return index < current ? '✓' : '';
}

export function createProjectPage(theme: Theme, facts: readonly Fact[]): Page {
  return {
    body: facts.flatMap(({ name, text }) => writeFact(theme, name, text)),
    intro:
      'Hi, this is Udon. A good soup starts with what is there already. I looked at your project:',
    keys: KEYS.first,
    rows: [
      { id: GO, text: 'Pour it in' },
      { id: LATER, text: 'Not now, just open the chat' },
    ],
    title: 'The broth: your project',
  };
}

export function createModelsPage(levels: Levels | undefined, chosen: string | undefined): Page {
  const page = {
    body: [],
    chosen,
    keys: KEYS.next,
    title: 'The noodles: your models',
  };
  if (levels === undefined) {
    return {
      ...page,
      intro:
        'Udon needs a model to think with. Connect a subscription or a key. Udon keeps it on this computer.',
      rows: [
        { id: 'hard', text: 'Connect a model' },
        { id: GO, text: 'Later, with /model' },
      ],
    };
  }
  return {
    ...page,
    intro:
      'A strong model leads and takes the hard work. Cheaper ones can do the rest. These fit together:',
    rows: [
      { id: GO, text: 'Drop them in' },
      ...LEVELS.map((level) => ({
        detail: levels[level],
        group: 'Change one',
        hint: level === 'hard' ? 'leads' : '',
        id: level,
        text: level,
      })),
    ],
  };
}

export function createFleetPage({ choices }: WizardBackend['fleet'], chosen: string): Page {
  return {
    body: [],
    chosen,
    intro:
      'For large work, your strong model can lead a fleet: many cheap agents write the parts at the same moment, and others check them. Who starts it?',
    keys: KEYS.next,
    rows: choices.map(({ about, id, name }) => ({ about, id, text: name })),
    title: 'The fish cake: one agent or a fleet',
  };
}

export function createPlacePage(
  places: readonly KnownPlace[],
  chosen: string | null,
  news: readonly Span[],
): Page {
  return {
    body: news,
    chosen: chosen ?? GO,
    intro:
      'An egg has a shell, and work can have one too. In a sandbox, the commands of the agent cannot touch the rest of your computer.',
    keys: KEYS.next,
    rows: [
      { hint: 'usual', id: GO, text: 'Udon decides' },
      ...places.map((place) => ({
        group: place.isRemote ? 'Another computer, your code goes there' : 'This computer',
        hint: STATES[place.state] || (place.id === FOLDER ? 'no shell' : ''),
        id: place.id,
        text: place.name,
      })),
    ],
    title: 'The egg: where the work happens',
  };
}

export function createFirePage(theme: Theme, files: readonly FilePreview[]): Page {
  const quiet = inkOf(theme, STRENGTH.quiet);
  return {
    body: files.flatMap(({ lines, name, note }, index) => [
      { color: inkOf(theme), isBold: true, text: `${index === 0 ? '' : '\n'}${name}` },
      { color: quiet, text: `  ${note}\n` },
      ...lines.slice(0, PREVIEW_LINES).map((line) => ({ color: quiet, text: `  ${line}\n` })),
      ...(lines.length > PREVIEW_LINES
        ? [{ color: quiet, text: `  … ${lines.length - PREVIEW_LINES} more\n` }]
        : []),
    ]),
    intro:
      files.length === 0
        ? 'All of it is in place already, so no file changes. Only the fire is missing.'
        : 'All is in the bowl. Udon writes this, and then it only needs heat:',
    keys: KEYS.next,
    rows: [
      { id: GO, text: 'Light the fire' },
      { id: BACK, text: 'Go back' },
    ],
    title: 'The fire',
  };
}

/** Something went wrong, for example with a file. Esc tries the step before it again. */
export function createProblemPage(text: string, theme: Theme): Page {
  return {
    body: writeProblem(theme, text),
    intro: 'This did not work, and nothing is lost:',
    keys: KEYS.next,
    rows: [
      { id: BACK, text: 'Go back' },
      { id: LATER, text: 'Set it up later' },
    ],
    title: 'Something is wrong',
  };
}

export function writeProblem(theme: Theme, text: string): readonly Span[] {
  return [{ color: inkOf(theme, STRENGTH.full, 'asks'), isBold: true, text }];
}

function writeFact(theme: Theme, name: string, text: string): readonly Span[] {
  return [
    { color: inkOf(theme, STRENGTH.quiet), text: name.padEnd(NAME_WIDTH) },
    { color: inkOf(theme), text: `${cutPath(text, FACT_WIDTH)}\n` },
  ];
}
