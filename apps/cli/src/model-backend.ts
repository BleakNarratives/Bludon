import { readModelNames } from '@udon/config';
import { clean } from '@udon/events';
import { openModelAccess } from '@udon/session';
import type { ModelAccess, SignInDialog } from '@udon/session';
import type { Backend, Dialog, ModelSource } from '@udon/tui';
import { findProject } from '@udon/workspace';

import { openBrowser } from './browser.ts';
import { PLUGINS } from './home.ts';

type Question = Parameters<SignInDialog['prompt']>[0];
type News = Parameters<SignInDialog['notify']>[0];

/** The models and the sign-ins for the screen. */
export function createModelBackend(
  home: string,
  repo: string,
): Pick<Backend, 'connect' | 'listModels' | 'listSources' | 'signIn'> {
  // A new address exists only for an access that opens after it.
  const open = async (): Promise<ModelAccess> => openModelAccess(home, PLUGINS);
  return {
    connect: async (endpoint, key) => {
      const access = await open();
      await access.connect({ ...endpoint, models: [] }, key);
    },
    listModels: async () => {
      const access = await open();
      const [names, models] = await Promise.all([readOwnNames(home, repo), access.models()]);
      const own = Object.entries(names).map(([name, list]) => ({
        id: name,
        name: `${name} (${list.join(', then ')})`,
        source: 'your names',
      }));
      return [...own, ...models];
    },
    listSources: async () => {
      const access = await open();
      return [...(await listPlugins(home)), ...access.sources()];
    },
    signIn: async (id, way, dialog) => {
      const plugin = PLUGINS.find(({ name }) => name === id);
      if (plugin !== undefined) {
        // It explains in an error what is missing.
        await plugin.load(home);
        return;
      }
      const access = await open();
      await access.signIn(id, way, toSignInDialog(dialog));
    },
  };
}

/** A plugin that cannot load is not installed yet. */
async function listPlugins(home: string): Promise<readonly ModelSource[]> {
  const plugins = PLUGINS.filter(({ name }) => name !== 'fake');
  return Promise.all(
    plugins.map(async ({ load, name, title }) => {
      const isConnected = await canLoad(load, home);
      return { id: name, isConnected, name: title, ways: ['oauth'] };
    }),
  );
}

/** A file with a mistake gives no names. The session says what is wrong with it. */
async function readOwnNames(home: string, repo: string): ReturnType<typeof readModelNames> {
  try {
    return await readModelNames(home, await findProject(repo));
  } catch {
    return {};
  }
}

/** Says what a model still needs, so that the developer hears it before the first message. */
export async function findModelProblem(home: string, model: string): Promise<string | undefined> {
  try {
    await PLUGINS.find(({ name }) => model.startsWith(`${name}/`))?.load(home);
    return undefined;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return `${reason}\n\nOr choose another model with /model.`;
  }
}

async function canLoad(load: (home: string) => Promise<unknown>, home: string): Promise<boolean> {
  try {
    await load(home);
    return true;
  } catch {
    return false;
  }
}

function toSignInDialog({ ask, tell }: Dialog): SignInDialog {
  return {
    notify: (news) => {
      tell(clean(describeNews(news)));
      if (news.type === 'auth_url') {
        void openBrowser(news.url);
      }
    },
    prompt: async (question) => ask(toQuestion(question)),
  };
}

function toQuestion(question: Question): Parameters<Dialog['ask']>[0] {
  const base = {
    message: clean(question.message),
    ...(question.signal !== undefined && { signal: question.signal }),
  };
  switch (question.type) {
    case 'select': {
      const choices = question.options.map(({ description = '', id, label }) => ({
        hint: description,
        id,
        label,
      }));
      return { ...base, choices };
    }
    case 'secret': {
      return { ...base, isSecret: true };
    }
    default: {
      return { ...base, placeholder: question.placeholder ?? '' };
    }
  }
}

function describeNews(news: News): string {
  switch (news.type) {
    case 'auth_url': {
      return `Sign in in your browser. If it does not open, use this address:\n\n${news.url}`;
    }
    case 'device_code': {
      return `Open ${news.verificationUri} and enter this code: ${news.userCode}`;
    }
    case 'info': {
      return [news.message, ...(news.links ?? []).map(({ url }) => url)].join('\n');
    }
    default: {
      return news.message;
    }
  }
}
