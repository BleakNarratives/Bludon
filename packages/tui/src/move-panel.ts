import type { WorkLeftError } from '@udon/events';

import { AskPanel } from './ask-panel.ts';
import type { KnownPlace } from './backend.ts';
import type { CommandHost } from './command-host.ts';
import { ListPanel } from './list-panel.ts';
import { createSections } from './sections.ts';
import type { Section } from './sections.ts';
import { TextPanel } from './text-panel.ts';
import { toLine } from './text.ts';

const USUAL = 'usual';
/** The id of the folder of the developer. */
const FOLDER = 'none';
const HINTS = {
  missing: 'not installed',
  off: 'start it',
  ready: '',
  unconnected: 'add a key',
} as const;
const ORDER = ['ready', 'unconnected', 'off', 'missing'] as const;

/** Lists the places where a session can work. `onLook` shows the one that it has now. */
export async function openPlaces(host: CommandHost, onLook: () => void): Promise<void> {
  const { backend, talk } = host;
  let places: readonly KnownPlace[] = [];
  let isUsual = false;
  const panel = new ListPanel(host.context, host.theme, {
    keys: 'enter chooses   esc closes',
    onChoose: ({ id }) => {
      const here = places.find(({ isHere }) => isHere);
      const place = places.find((one) => one.id === id);
      if (place === undefined) {
        void saveUsual(host, isUsual ? null : (here?.id ?? null));
      } else if (place.isHere) {
        onLook();
      } else {
        void choose(host, place, () => {
          void openPlaces(host, onLook);
        });
      }
    },
    title: 'Sandbox',
  });
  host.open(panel);
  // Before the first message, only the start of Udon knows the place.
  const { sandbox = backend.sandbox } = talk.transcript.facts;
  const [found, usual] = await Promise.all([
    backend.listPlaces(sandbox ?? FOLDER),
    backend.readUsualPlace(),
  ]);
  if (!host.isOpen(panel)) {
    return;
  }
  places = found.toSorted(
    (one, other) => Number(one.isRemote) - Number(other.isRemote) || rank(one) - rank(other),
  );
  const here = places.find(({ isHere }) => isHere);
  isUsual = usual !== null && usual === here?.id;
  const usualRow = {
    hint: isUsual ? 'on' : 'off',
    id: USUAL,
    text: `Always open this project in ${here?.id === FOLDER ? 'your folder' : here?.name}`,
  };
  panel.show(
    [
      ...places.map((place) => ({
        group: place.isRemote ? 'Another computer' : 'This computer',
        hint: describe(place),
        id: place.id,
        text: place.name,
      })),
      ...(here === undefined ? [] : [usualRow]),
    ],
    here?.id,
  );
}

/** On each computer, the place of the session comes first, and then what works at once. */
function rank({ isHere, state }: KnownPlace): number {
  return isHere ? -1 : ORDER.indexOf(state);
}

function describe({ hasWall, isHere, state }: KnownPlace): string {
  if (isHere) {
    return 'in use';
  }
  if (state !== 'ready') {
    return HINTS[state];
  }
  return hasWall ? '' : 'no wall';
}

/** `onBack` shows the list again. */
async function choose(host: CommandHost, place: KnownPlace, onBack: () => void): Promise<void> {
  if (place.state === 'off' || place.state === 'missing') {
    host.view.tell(place.help ?? HINTS[place.state]);
  } else if (host.talk.isWorking) {
    host.view.tell('esc stops Udon first, then it can move');
  } else if (host.talk.opening !== undefined) {
    host.view.tell('it opens a place already, so wait a moment');
  } else if (place.state === 'ready' || (await connect(host, place, onBack))) {
    askToMove(host, place, onBack);
  }
}

/** Asks for the key of the account. Gives false when the developer goes back. */
async function connect(
  host: CommandHost,
  { id, name }: KnownPlace,
  onBack: () => void,
): Promise<boolean> {
  const panel = new AskPanel(host.context, host.theme, { onBack, title: name });
  host.open(panel);
  while (host.isOpen(panel)) {
    try {
      const key = await panel.ask({ isSecret: true, message: `Key of your ${name} account` });
      panel.tell('Looks if it works');
      await host.backend.connectPlace(id, key);
      return host.isOpen(panel);
    } catch (error) {
      // After a wrong key, the developer can give another one.
      if (host.isOpen(panel)) {
        panel.tell(error instanceof Error ? error.message : String(error));
      }
    }
  }
  return false;
}

async function saveUsual(host: CommandHost, place: string | null): Promise<void> {
  await host.backend.saveUsualPlace(place);
  host.close();
  host.view.tell(
    place === null
      ? 'the recipe decides again where new sessions open'
      : 'new sessions open here from now on',
  );
}

function askToMove(host: CommandHost, place: KnownPlace, onBack: () => void): void {
  const after = [
    ...(place.hasWall ? ['The recipe sets up the new sandbox.'] : []),
    ...(host.talk.machine.place?.sandbox === undefined ? [] : ['Udon deletes the old sandbox.']),
  ];
  const sections: readonly Section[] = [
    ...(place.hasWall
      ? []
      : [
          {
            isWarning: true,
            lines: ['The agent can change all that you can,', 'also outside of this project.'],
            title: 'No sandbox there',
          },
        ]),
    { lines: ['the conversation', 'the files of the project'], title: 'Comes along' },
    {
      lines: ['programs that run', 'data in a database', 'packages', 'files that git ignores'],
      title: 'Stays behind',
    },
    ...(after.length === 0 ? [] : [{ lines: after, title: 'After the move' }]),
  ];
  host.open(
    new TextPanel(host.context, host.theme, {
      content: (context, theme) => createSections(context, theme, sections),
      keys: 'enter moves   esc goes back',
      onEnter: () => {
        host.close();
        void move(host, place, false);
      },
      onEsc: onBack,
      title: `Go on in ${place.name}?`,
    }),
  );
}

async function move(host: CommandHost, place: KnownPlace, dropsWork: boolean): Promise<void> {
  const { talk } = host;
  if (talk.isWorking || talk.opening !== undefined) {
    host.view.tell('Udon works again, so it did not move');
    return;
  }
  const name = place.id === FOLDER ? 'your folder' : place.name;
  const left = await talk.move({ ...place, name }, dropsWork);
  if (left !== undefined && host.talk === talk) {
    askToDrop(host, place, left);
  }
}

/** Only the developer can say that this work may go. */
function askToDrop(host: CommandHost, place: KnownPlace, { files }: WorkLeftError): void {
  const lines = files.length > 0 ? files.map((name) => toLine(name)) : ['commits of the agent'];
  const sections = [
    { isWarning: true, lines, title: 'Only in the old sandbox, lost when you move' },
  ];
  host.open(
    new TextPanel(host.context, host.theme, {
      content: (context, theme) => createSections(context, theme, sections),
      isYes: ({ ctrl, name }) => ctrl && name === 'r',
      keys: 'ctrl+r moves and deletes it   esc stays',
      onEnter: () => {
        host.close();
        void move(host, place, true);
      },
      title: 'The old sandbox still has work',
    }),
  );
}
