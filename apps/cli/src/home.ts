import path from 'node:path';

import { readConfig } from '@udon/config';
import { claudeSubscription } from '@udon/model-claude-subscription';
import { fakeModel } from '@udon/model-fake';
import type { SandboxProvider } from '@udon/provider-api';
import { createLocalSandboxes } from '@udon/sandbox-local';
import { findUsualPlace, NO_SANDBOX } from '@udon/session';
import { xdgConfig } from 'xdg-basedir';
import { z } from 'zod';

import { createRemoteSandboxes } from './remote-sandboxes.ts';

/** The model providers that Pi does not have. */
export const PLUGINS = [claudeSubscription, fakeModel] as const;

/** `udon screen` sets it for an Udon that only an agent uses. */
export const FOR_AGENT = 'UDON_FOR_AGENT';

const savedModel = z.object({ model: z.string() });

export const DEFAULT_MODEL = 'claude-subscription/claude-opus-5-6';

const RESUME_TOKEN = 'OSC7577_TOKEN';
let resumeToken: string | undefined;

/**
 * With this, a program tells the terminal how to open it again. Whoever has it can name a command
 * that the terminal runs later. So Udon takes it out, and nothing that it starts gets it. Empty
 * when the terminal gave none.
 */
export function takeResumeToken(): string {
  resumeToken ??= Bun.env[RESUME_TOKEN] ?? '';
  Reflect.deleteProperty(Bun.env, RESUME_TOKEN);
  return resumeToken;
}

/** The command that starts this Udon again. */
export function nameUdon(): readonly string[] {
  return [process.execPath, ...(Bun.isStandaloneExecutable ? [] : [Bun.main])];
}

export function findHome(): string {
  const home = Bun.env['UDON_HOME'];
  if (home !== undefined && home !== '') {
    return path.resolve(home);
  }
  if (xdgConfig === undefined) {
    throw new Error('Udon cannot find your home folder. Set UDON_HOME.');
  }
  return path.join(xdgConfig, 'udon');
}

/** The places where a session can work apart from the folder of the developer. */
export function listSandboxes(home: string): readonly SandboxProvider[] {
  return [...createLocalSandboxes(path.join(home, 'sandboxes')), ...createRemoteSandboxes(home)];
}

/** What the developer asked for. Gives nothing when they leave it to Udon. */
export function nameSandbox(option: string | undefined): string | undefined {
  const name = option ?? Bun.env['UDON_SANDBOX'];
  return name === '' ? undefined : name;
}

/**
 * Picks the place of a new session. When no engine runs, `local` fails: Udon never goes to the
 * folder of the developer in silence.
 */
export async function chooseSandbox(
  option: string | undefined,
  repo: string,
): Promise<string | undefined> {
  const named = nameSandbox(option);
  const { place } = named === undefined ? await findUsualPlace(findHome(), repo) : { place: named };
  return place === NO_SANDBOX ? undefined : place;
}

/** The settings of the screen. */
export function findSettings(home: string): Bun.BunFile {
  return Bun.file(path.join(home, 'state', 'screen.json'));
}

/** The screen calls the developer back. Nobody looks at the screen of an agent. */
export async function readNotifies(home: string): Promise<boolean> {
  try {
    const { notifications } = await readConfig(home);
    return notifications && Bun.env[FOR_AGENT] !== '1';
  } catch {
    // The screen opens, and the first message says what is wrong in the file.
    return false;
  }
}

/** A file that is missing or broken is no reason to stay closed. */
export async function readSettings(home: string): Promise<unknown> {
  try {
    return await findSettings(home).json();
  } catch {
    return {};
  }
}

/** The model for a new session: what the developer names now, or what they chose on the screen. */
export async function chooseModel(home: string, option: string | undefined): Promise<string> {
  return (await findChosenModel(home, option)) ?? DEFAULT_MODEL;
}

/** Without a choice, Udon takes its own default. */
export async function hasChosenModel(home: string, option: string | undefined): Promise<boolean> {
  return (await findChosenModel(home, option)) !== undefined;
}

async function findChosenModel(
  home: string,
  option: string | undefined,
): Promise<string | undefined> {
  const named = option ?? Bun.env['UDON_MODEL'];
  return named ?? savedModel.safeParse(await readSettings(home)).data?.model;
}

/** A folder as a person reads it. */
export function shorten(folder: string): string {
  const own = Bun.env['HOME'];
  return own !== undefined && folder.startsWith(`${own}${path.sep}`)
    ? `~${folder.slice(own.length)}`
    : folder;
}
