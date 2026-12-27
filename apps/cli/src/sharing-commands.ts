import type { Command } from '@commander-js/extra-typings';

import { host, serveScreens } from './host.ts';
import { join } from './join.ts';
import { invite, openDoor, showGuests, uninvite } from './server.ts';

/** The commands for a session that more than one screen can see. */
export function addSharing(program: Command): void {
  program
    .command('screen')
    .description(
      'give an agent the screen of Udon, as an MCP server; it uses its own Udon, or one that you share with /share',
    )
    .action(serveScreens);

  program
    .command('host', { hidden: true })
    .description('run one session for the screens that connect to it; Udon starts this itself')
    .argument('<id>')
    .action(host);

  program
    .command('join')
    .description(
      'open a session on another computer over SSH, for example udon join me@server:shop',
    )
    .argument('<server>', 'as ssh knows it, with a folder of the server behind a colon')
    .option(
      '-r, --resume [id]',
      'go on with this session; Udon shows a list when the id is missing',
    )
    .action(join);

  program
    .command('invite')
    .description('let another person watch a session of this computer over SSH')
    .argument('<name>', 'your name for them')
    .argument('[session]', 'the id of the session (default: the last one of this folder)')
    .option('--key <file>', 'the public key of a new guest')
    .option('--write', 'they can also write to the agent in this session', false)
    .action(invite);

  program
    .command('guests')
    .description('show who is invited, and to which sessions')
    .action(showGuests);

  program
    .command('uninvite')
    .description('take all rights of a guest back, and close their screens')
    .argument('<name>')
    .action(uninvite);

  program
    .command('door', { hidden: true })
    .description('serve one connection over the input and the output; SSH starts this')
    .argument('[guest]')
    .action(openDoor);
}
