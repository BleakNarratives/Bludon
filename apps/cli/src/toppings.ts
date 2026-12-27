import { NONE, readConfig, READY_NAMES } from '@udon/config';
import type { Config, PersonalChoices, ReadyName } from '@udon/config';
import type { Ability } from '@udon/provider-api';
import type { Choice, Topping, WizardBackend, WizardChoices } from '@udon/tui';

import { listAbilities } from './abilities.ts';
import type { KnownAbilities } from './abilities.ts';
import { createSpending, readSpending } from './spending.ts';

type Kind = keyof KnownAbilities;
type Answers = Readonly<Record<string, string>>;

const ON = 'on';
const REACH = 'What the agent can reach';
const WORK = 'How it works';
const FLOW = 'For the team, with /flow and a fleet';
const MODES = [
  { about: 'Every step runs without a question.', id: 'free', name: 'free', state: 'ready' },
  {
    about: 'A small model stops what is dangerous. It uses your quota.',
    id: 'auto',
    name: 'auto',
    state: 'ready',
  },
  {
    about: 'You say yes to each command and each change.',
    id: 'manual',
    name: 'manual',
    state: 'ready',
  },
] as const;
const FLEETS = [
  {
    about: 'The agent starts one by itself when the work is large enough.',
    id: 'auto',
    name: 'The agent decides',
    state: 'ready',
  },
  {
    about: 'The agent says when the work is large enough, and waits for your yes.',
    id: 'ask',
    name: 'The agent asks me first',
    state: 'ready',
  },
  {
    about: 'One agent does the work, until you write /fleet before a request.',
    id: NONE,
    name: 'Only me, with /fleet',
    state: 'ready',
  },
] as const;
const MEMORY = [
  {
    about: 'Keeps a sentence that you wrote at once, and asks before all else.',
    id: 'auto',
    name: 'auto',
    state: 'ready',
  },
  { about: 'You say yes to each memory.', id: 'ask', name: 'asks first', state: 'ready' },
  {
    about: 'Sessions read and keep nothing. What is there already stays on this computer.',
    id: NONE,
    name: 'off',
    state: 'ready',
  },
] as const;
const KINDS = [
  { id: 'search', name: 'Web search', none: 'The agent knows only what its model knows.' },
  { id: 'browser', name: 'Browser', none: 'The agent cannot open a page.' },
  {
    id: 'computer',
    name: 'Computer',
    none: 'The agent stays out of your programs. In a sandbox, this is always so.',
  },
] as const satisfies readonly { id: Kind; name: string; none: string }[];
const CHECKS = {
  'code-review': 'Code review',
  'security-audit': 'Security',
} as const satisfies Record<ReadyName, string>;

export interface ToppingsOptions {
  readonly config: Config;
  /** The checks that the file of the project has already. */
  readonly checks: readonly ReadyName[];
  /** Says if the commands run without a sandbox there. */
  readonly isOpen: (place: string | null) => boolean;
  /** What agents may do without the developer now. */
  readonly mode: string;
}

/** The small questions of the wizard, and what their answers mean for the files. */
export function createToppings(
  home: string,
  { checks, config, isOpen, mode }: ToppingsOptions,
): Pick<WizardBackend, 'connectChoice' | 'fleet' | 'installChoice' | 'listToppings'> {
  const known = listAbilities(home);
  const find = (topping: string, choice: string): Ability | undefined => {
    const kind = KINDS.find(({ id }) => id === topping)?.id;
    return kind && known[kind].find(({ name }) => name === choice);
  };
  return {
    connectChoice: async (topping, choice, key) => {
      await find(topping, choice)?.account?.connect(key);
    },
    fleet: { choices: FLEETS, chosen: config['start-fleet'] },
    installChoice: async (topping, choice) => {
      await find(topping, choice)?.install?.run();
    },
    listToppings: async (place) => [
      ...(await Promise.all(KINDS.map(async (kind) => createReach(kind, known[kind.id], config)))),
      await createServices(home),
      ...(isOpen(place) ? [createModes(mode)] : []),
      { choices: MEMORY, chosen: config.memory, group: WORK, id: 'memory', name: 'Memory' },
      createSwitch({
        about: 'tests your work after each turn',
        group: WORK,
        id: 'check-after-turn',
        isOn: config['check-after-turn'],
        name: 'Own check',
      }),
      createSpending(config.spending, WORK),
      createSwitch({
        about: 'when you look elsewhere and the work ends or needs you',
        group: WORK,
        id: 'notifications',
        isOn: config.notifications,
        name: 'Notify me',
      }),
      createSwitch({
        about: 'a second look. It uses your quota',
        group: WORK,
        id: 'side-notes',
        isOn: config['side-notes'],
        name: 'Side notes',
      }),
      ...READY_NAMES.map((id) => (checks.includes(id) ? createOwnCheck(id) : createCheck(id))),
    ],
  };
}

/** What the answers change in the personal file. What nobody answered stays as it is. */
export function readPersonalAnswers(
  answers: Answers,
  whoStarts: WizardChoices['fleet'],
): PersonalChoices {
  const { browser, computer, search } = answers;
  const check = answers['check-after-turn'];
  const memory = MEMORY.find(({ id }) => id === answers['memory'])?.id;
  const notes = answers['side-notes'];
  const { notifications } = answers;
  const spending = readSpending(answers['spending']);
  const fleet = FLEETS.find(({ id }) => id === whoStarts)?.id;
  return {
    ...(browser !== undefined && { browser }),
    ...(check !== undefined && { 'check-after-turn': check === ON }),
    ...(computer !== undefined && { computer }),
    ...(memory !== undefined && { memory }),
    ...(notifications !== undefined && { notifications: notifications === ON }),
    ...(search !== undefined && { search }),
    ...(notes !== undefined && { 'side-notes': notes === ON }),
    ...(spending !== undefined && { spending }),
    ...(fleet !== undefined && { 'start-fleet': fleet }),
  };
}

/** The checks that the file of the project gets. */
export function readChecks(answers: Answers): readonly ReadyName[] {
  return READY_NAMES.filter((name) => answers[name] === ON);
}

/**
 * Enter alone gives what is ready and shows nothing private: the first search with a key, and the
 * clean browser. The own browser and the computer of the developer need a choice.
 */
function suggest(kind: Kind, choices: readonly Choice[]): string {
  const harmless = { browser: choices.slice(0, 1), computer: [], search: choices }[kind];
  return harmless.find(({ state }) => state === 'ready')?.id ?? NONE;
}

/** One kind of thing outside of the project, with the answer of the developer or a good one. */
async function createReach(
  { id, name, none }: (typeof KINDS)[number],
  known: readonly Ability[],
  config: Config,
): Promise<Topping> {
  const choices = await Promise.all(known.map(async (one) => describe(one)));
  return {
    choices: [{ about: none, id: NONE, name: 'none', state: 'ready' }, ...choices],
    chosen: config[id] ?? suggest(id, choices),
    group: REACH,
    id,
    name,
  };
}

/** The wizard connects services at once, as it does with models. */
async function createServices(home: string): Promise<Topping> {
  const { services } = await readConfig(home);
  const name = Object.keys(services).join(', ') || 'none yet';
  const about = 'Linear, Notion, Slack and all others that speak MCP.';
  return {
    choices: [{ about, id: ON, name, state: 'ready' }],
    chosen: ON,
    group: REACH,
    id: 'services',
    isServices: true,
    name: 'Services',
  };
}

function createCheck(id: ReadyName): Topping {
  return createSwitch({
    about: 'checks the work of each flow and fleet',
    group: FLOW,
    id,
    isOn: false,
    name: CHECKS[id],
  });
}

/** Only a person takes a check out of the file, because other jobs can need it. */
function createOwnCheck(id: ReadyName): Topping {
  const about = 'It is in .udon/config.yaml already. To turn it off, take it out of that file.';
  return {
    choices: [{ about, id: ON, name: 'on: already in the file', state: 'ready' }],
    chosen: ON,
    group: FLOW,
    id,
    name: CHECKS[id],
  };
}

async function describe({ about, check, install, name, title }: Ability): Promise<Choice> {
  const { help, state } = await check();
  return {
    about,
    command: install?.command,
    id: name,
    name: title,
    state,
    ...(help !== undefined && { help }),
  };
}

function createModes(mode: string): Topping {
  return {
    choices: MODES,
    chosen: mode,
    group: WORK,
    id: 'mode',
    name: 'Mode',
  };
}

interface Switch extends Pick<Topping, 'group' | 'id' | 'name'> {
  readonly about: string;
  readonly isOn: boolean;
}

function createSwitch({ about, group, id, isOn, name }: Switch): Topping {
  return {
    choices: [
      { about, id: ON, name: `on: ${about}`, state: 'ready' },
      { about, id: NONE, name: 'off', state: 'ready' },
    ],
    chosen: isOn ? ON : NONE,
    group,
    id,
    isSwitch: true,
    name,
  };
}
