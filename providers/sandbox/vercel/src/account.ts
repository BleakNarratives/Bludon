import { devNull } from 'node:os';

import type { APIError, Sandbox } from '@vercel/sandbox';

/** What a call to Vercel needs. */
export interface Account {
  readonly boxes: typeof Sandbox;
  readonly failure: typeof APIError;
  /** All machines of Udon are in one project of the developer. */
  readonly options: {
    readonly projectId: string;
    readonly teamId: string;
    readonly token: string;
  };
}

/** Rejects when Vercel does not accept the token. */
export async function openAccount(key: string): Promise<Account> {
  const { teamId, token } = readKey(key);
  // They take a moment to load, and most sessions never need them.
  const [sdk, auth] = await Promise.all([
    import('@vercel/sandbox'),
    import('@vercel/sandbox/dist/auth/index.js'),
  ]);
  // Vercel looks for a project in this folder first. The project of the developer is not for Udon.
  const wanted = teamId === undefined ? {} : { teamId };
  const scope = await auth.inferScope({ ...wanted, cwd: devNull, token });
  return {
    boxes: sdk.Sandbox,
    failure: sdk.APIError,
    options: { projectId: scope.projectId, teamId: scope.teamId, token },
  };
}

/** A token reaches all teams of the developer, so the line can also name the team that pays. */
function readKey(key: string): { readonly teamId: string | undefined; readonly token: string } {
  const parts = key.split(/\s+/u);
  const teamId = parts.find((part) => part.startsWith('team_'));
  const [token, ...others] = parts.filter((part) => part !== teamId);
  if (token === undefined || others.length > 0) {
    throw new Error('Give a token of Vercel, and after it the id of a team if you want: team_...');
  }
  return { teamId, token };
}
