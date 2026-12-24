import type { WorkLeftError } from '@udon/events';

import type { KnownPlace } from './backend.ts';
import type { CommandHost } from './command-host.ts';
import { ListPanel } from './list-panel.ts';
import { createLine, TextPanel } from './text-panel.ts';
import { toLine } from './text.ts';

const USUAL = 'usual';
/** The id of the folder of the developer. */
const FOLDER = 'none';

/** Lists the places where the session can go on. */
export async function openPlaces(host: CommandHost): Promise<void> {
  const { backend, talk } = host;
  if (talk.isWorking) {
    host.view.tell('esc stops Udon first, then it can move');
    return;
  }
  // Only an open session knows its place. When it cannot open, the chat says why.
  if (!(await talk.lookAtMachine())) {
    return;
  }
  const { sandbox } = talk.transcript.facts;
  const here = sandbox ?? FOLDER;
  const usual = await backend.readUsualPlace();
  const isUsual = usual === here;
  const panel = new ListPanel(host.context, host.theme, {
    keys: 'enter chooses   esc closes',
    onChoose: ({ id }) => {
      if (id === USUAL) {
        void saveUsual(host, isUsual ? null : here);
        return;
      }
      const place = backend.places.find((one) => one.id === id);
      if (place !== undefined && id !== here) {
        askToMove(host, place);
      }
    },
    title: 'Go on in another place',
  });
  host.open(panel);
  panel.show(
    [
      ...backend.places.map(({ id, name }) => ({
        hint: id === here ? 'here now' : '',
        id,
        text: name,
      })),
      {
        hint: isUsual ? 'yes' : 'no',
        id: USUAL,
        text: 'Start new sessions of this project here too',
      },
    ],
    here,
  );
}

async function saveUsual(host: CommandHost, place: string | null): Promise<void> {
  await host.backend.saveUsualPlace(place);
  host.close();
  host.view.tell(
    place === null ? 'the recipe decides again for new sessions' : 'new sessions start here too',
  );
}

function askToMove(host: CommandHost, place: KnownPlace): void {
  const lines = [
    'The conversation and the files of the project come along.',
    'These do not: programs that run, data in a database, packages, and files that git ignores.',
    'Udon deletes the old sandbox when the new place works.',
    ...(place.isRemote === true
      ? [
          'This is another computer. Udon asks you before the project goes there for the first time.',
        ]
      : []),
    ...(place.hasWall
      ? ['The recipe of the project gets the new sandbox ready.']
      : [
          '',
          'There is no sandbox there. The agent can read and change all that you can, also outside of this project.',
        ]),
  ];
  host.open(
    new TextPanel(host.context, host.theme, {
      content: (context, theme) => lines.map((line) => createLine(context, theme, [line, ''])),
      keys: 'enter moves   esc stays',
      onEnter: () => {
        host.close();
        void move(host, place, false);
      },
      title: `Go on in ${place.name}?`,
    }),
  );
}

async function move(host: CommandHost, place: KnownPlace, dropsWork: boolean): Promise<void> {
  const { talk } = host;
  if (talk.isWorking) {
    host.view.tell('Udon works again, so it did not move');
    return;
  }
  host.view.tell(`goes to ${place.name}`);
  const left = await talk.move({ dropsWork, place: place.id });
  if (left !== undefined && host.talk === talk) {
    askToDrop(host, place, left);
  }
}

/** Only the developer can say that this work may go. */
function askToDrop(host: CommandHost, place: KnownPlace, { files }: WorkLeftError): void {
  const lines = [
    'Udon could not bring this out of the old sandbox. It is lost when you move:',
    '',
    ...(files.length > 0 ? files.map((name) => toLine(name)) : ['commits of the agent']),
  ];
  host.open(
    new TextPanel(host.context, host.theme, {
      content: (context, theme) => lines.map((line) => createLine(context, theme, [line, ''])),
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
