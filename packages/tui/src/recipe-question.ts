import { clean } from '@udon/events';

import { createDetail } from './action-view.ts';
import { AskPanel } from './ask-panel.ts';
import type { RecipeDialog, RecipeQuestion as Question } from './backend.ts';
import type { PanelHost } from './panel.ts';
import type { Care } from './recipe-dialog.ts';
import { createSections } from './sections.ts';
import type { Section } from './sections.ts';
import { createLine } from './text-panel.ts';
import type { Content } from './text-panel.ts';
import type { Question as WaitingChoice, WaitingQuestion } from './waiting-question.ts';

const WHY = {
  lines: [
    'Installs what this project needs.',
    'Runs in the sandbox, not on your computer.',
    'Can use the internet.',
    'Udon asks this once for each project.',
  ],
  title: 'What the recipe does',
} as const;
const WATCH = {
  lines: [
    'They read all that the agent thinks, says and does.',
    'They send it to their model, so they use your quota.',
    'They can tell the agent something, or stop its step.',
    'Jobs without "watch" only work after you write /flow.',
    'Udon asks again when the file changes.',
  ],
  title: 'What .udon/config.yaml asks for',
} as const;
const FLOW = {
  lines: [
    'They do your request one after the other, in the same files.',
    'Each one can run commands, like the agent of this session.',
    'One with "sends-back" can start the work again, at most twice.',
    'They use your quota.',
    'Udon asks again when the file changes.',
  ],
  title: 'What the jobs in .udon/config.yaml do',
} as const;
const FLEET = {
  lines: [
    'They say how the lead splits the work, and what is checked.',
    'Each check is an agent that reads what the writers do.',
    'It uses your quota, and more checks use more.',
    'Without them, the lead decides alone.',
    'Udon asks again when the file changes.',
  ],
  title: 'What the rules in .udon/config.yaml do',
} as const;
const SERVICES = {
  lines: [
    'The agent can use them, and what it sends goes to them.',
    'One with a command runs that on your computer, in this project.',
    'So it can also run files that an agent changed here.',
    'You sign in yourself, with /mcp.',
    'Udon asks again when the file changes.',
  ],
  title: 'What the services in .udon/config.yaml do',
} as const;
const CARE = {
  lines: [
    'Agents read all that the agent and a fleet do, and look for this.',
    'They use your quota, and more points use more.',
    'Change it at any time: /care and what you want.',
  ],
  title: 'What happens with it',
} as const;
const RISK = {
  isWarning: true,
  lines: [
    'Every program in the sandbox can read them',
    'and send them to the internet.',
    'So use test keys.',
    'Udon asks again when the recipe changes.',
  ],
  title: 'Before you give secrets',
} as const;

/** Asks before the recipe of a project runs for the first time, and before it gets secrets. */
export class RecipeQuestion implements RecipeDialog {
  readonly #host: PanelHost;
  readonly #waiting: WaitingQuestion;

  public constructor(host: PanelHost, waiting: WaitingQuestion) {
    this.#host = host;
    this.#waiting = waiting;
  }

  public readonly allow: RecipeDialog['allow'] = async (question, signal) =>
    this.#waiting.ask({ content: createContent(question), ...describeChoice(question) }, signal);

  public readonly askValue: RecipeDialog['askValue'] = async (name, signal) => {
    const panel = new AskPanel(this.#host.context, this.#host.theme, {
      title: 'A secret of this project',
    });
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
}

function describeChoice(question: Question): Omit<WaitingChoice, 'content'> {
  const { check, holds = [], isFirst, kind } = question;
  const alsoWatches = holds.includes('jobs');
  const choices: Readonly<Record<Question['kind'], Omit<WaitingChoice, 'content'>>> = {
    cares: {
      no: 'changes nothing',
      title: 'Watch for this from now on?',
      yes: 'saves it',
    },
    fleet: {
      no: 'lets the lead decide',
      title: nameFleet(isFirst, alsoWatches),
      yes: alsoWatches ? 'allows both' : 'uses them',
    },
    'fleet-check': {
      no: 'never asks again',
      title: `Use the check "${clean(check?.name ?? '')}" in each fleet?`,
      yes: 'keeps it',
    },
    'fleet-rules': {
      no: 'changes nothing',
      title: 'Write these rules into .udon/config.yaml?',
      yes: 'writes them',
    },
    flow: {
      no: 'starts nothing',
      title: nameFlow(isFirst, alsoWatches),
      yes: 'starts them',
    },
    jobs: {
      no: 'goes on without them',
      title: isFirst ? 'Let these agents watch the work?' : 'The watching agents changed. Go on?',
      yes: 'lets them',
    },
    recipe: {
      no: `goes on without ${isFirst ? 'it' : 'them'}`,
      title: isFirst ? 'Run the recipe of this project?' : 'Give the recipe your secrets?',
      yes: isFirst ? 'runs it' : 'gives them',
    },
    services: {
      no: 'goes on without them',
      title: isFirst
        ? 'Connect the services of this project?'
        : 'The services changed. Connect them?',
      yes: 'connects them',
    },
    spending: {
      no: 'stops the work',
      title: 'Your limit is reached. Go on?',
      yes: 'goes on',
    },
  };
  return choices[kind];
}

/** A yes to the whole file also starts the agents that watch, so the title says it. */
function nameFlow(isFirst: boolean, alsoWatches: boolean): string {
  if (alsoWatches) {
    return 'Let these agents do the work, and watch it?';
  }
  return isFirst ? 'Let these agents do the work?' : 'The jobs changed. Start them?';
}

function nameFleet(isFirst: boolean, alsoWatches: boolean): string {
  if (alsoWatches) {
    return 'Use these rules, and let agents watch?';
  }
  return isFirst ? 'Work by the rules of this project?' : 'The rules changed. Use them?';
}

function listCheck({ check }: Question): readonly Section[] {
  return check === undefined
    ? []
    : [
        { lines: [clean(check.lookFor)], title: 'What it looks for' },
        { lines: check.found.map((text) => clean(text)), title: 'What it found in this fleet' },
      ];
}

function listCares({ cares, dropped = [] }: Question): readonly Section[] {
  if (cares === undefined) {
    return [];
  }
  const all = [
    { list: cares.team, title: 'For the team, in .udon/config.yaml' },
    { list: cares.personal, title: 'Only for you, in every project' },
  ];
  return [
    ...all.map(({ list, title }) => ({
      lines: list.length === 0 ? ['nothing'] : list.map((care) => describeCare(care)),
      title,
    })),
    ...(dropped.length > 0
      ? [{ lines: dropped.map((name) => clean(name)), title: 'Goes away, only for you' }]
      : []),
    CARE,
  ];
}

function describeCare({ lookFor, model, name }: Care): string {
  const suffix = model === undefined ? '' : ` (model: ${clean(model)})`;
  return `${clean(name)}${suffix}: ${clean(lookFor)}`;
}

function createContent(question: Question): Content {
  const { changes, holds = [], isFirst, kind, recipe, secrets, used = [] } = question;
  const isWritten = kind === 'cares' || kind === 'fleet-check' || kind === 'fleet-rules';
  const allowed = new Set<string>([kind, ...holds]);
  const wanted = secrets.map(({ name, place }) => `${name}   ${place ?? 'you type it next'}`);
  const sections: readonly Section[] = [
    ...(used.length > 0 ? [{ lines: used, title: 'What it used' }] : []),
    ...listCares(question),
    ...listCheck(question),
    ...(allowed.has('flow') ? [FLOW] : []),
    ...(allowed.has('jobs') ? [WATCH] : []),
    ...(allowed.has('fleet') || allowed.has('fleet-rules') ? [FLEET] : []),
    ...(allowed.has('services') ? [SERVICES] : []),
    ...(kind === 'recipe' && isFirst ? [WHY] : []),
    ...(secrets.length > 0 ? [{ lines: wanted, title: 'Secrets it asks for' }, RISK] : []),
  ];
  const isChanged = changes !== undefined && changes.length > 0;
  return (context, theme) => [
    ...createSections(context, theme, sections),
    ...(isChanged
      ? [
          createLine(context, theme, [
            isWritten ? 'What changes in the file:' : 'What changed since your last yes:',
            '',
          ]),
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
