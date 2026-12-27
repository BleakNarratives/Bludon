import path from 'node:path';

import type { AbilityImage, BrowserProvider, BrowserStep } from '@udon/provider-api';
import type { Browser, BrowserContext, chromium, Locator, Page } from 'playwright-core';

import { MAX_CHARS } from './calls.ts';
import { readKey, readRef, readUrl, SCROLL } from './steps.ts';
import { createTools } from './tools.ts';
import { pickVariables } from './variables.ts';

const NAME = 'playwright-core';
const VERSION = '1.66.1';
const BROWSER = ['install', '--only-shell', '--no-remove', 'chromium'];
/** Playwright says this for each way in which the sandbox fails. */
const NO_SANDBOX = 'Chromium sandboxing failed';
const SANDBOX_HELP =
  'https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md';
const STEP_MS = 25_000;

interface Library {
  readonly chromium: typeof chromium;
}

interface Opened {
  readonly browser: Browser;
  readonly context: BrowserContext;
}

interface Work {
  readonly page: Page;
  readonly signal: AbortSignal | undefined;
  readonly images: AbilityImage[];
}

/**
 * The Chromium of Playwright, without a login of the developer. Udon calls the package itself, so
 * no text of an agent is ever a word of a command.
 */
export function createPlaywright(home: string): BrowserProvider {
  const tools = createTools(home);
  const file = tools.locate(NAME, 'index.mjs');
  const open = new Map<string, Promise<Opened>>();
  const find = async (session: string): Promise<Opened> => {
    const known = open.get(session);
    const found = known && (await known);
    if (found?.browser.isConnected() === true) {
      return found;
    }
    const opened = launch(file);
    open.set(session, opened);
    try {
      return await opened;
    } catch (error) {
      open.delete(session);
      throw error;
    }
  };
  return {
    about: 'The clean Chromium of Playwright, without your logins. It works out of sight.',
    check: async () => ({ state: (await Bun.file(file).exists()) ? 'ready' : 'missing' }),
    close: async (session) => {
      const opened = await open.get(session);
      open.delete(session);
      await opened?.browser.close();
    },
    install: {
      command: `${tools.describe(`${NAME}@${VERSION}`)}\n${NAME} ${BROWSER.join(' ')}`,
      run: async () => {
        await tools.add(`${NAME}@${VERSION}`);
        try {
          await tools.runScript([tools.locate(NAME, 'cli.js'), ...BROWSER]);
        } catch (error) {
          // Without its browser it is not ready, and the developer can try again.
          await tools.remove(NAME);
          throw error;
        }
      },
    },
    name: 'playwright',
    run: async (session, steps, signal) => {
      signal?.throwIfAborted();
      const { context } = await find(session);
      const images: AbilityImage[] = [];
      const said: string[] = [];
      for (const step of steps) {
        // A link can open a page of its own, and then the agent goes on there.
        const page = context.pages().at(-1) ?? (await context.newPage());
        said.push(await tryStep(step, { images, page, signal }));
      }
      return { images, text: said.filter((one) => one !== '').join('\n\n') };
    },
    title: 'Playwright',
  };
}

async function launch(file: string): Promise<Opened> {
  if (!(await Bun.file(file).exists())) {
    throw new Error('Playwright is not installed. The developer sets it up with: udon init');
  }
  const loaded: unknown = await import(Bun.pathToFileURL(file).href);
  if (!isPlaywright(loaded)) {
    throw new Error(`${path.dirname(file)} is not Playwright.`);
  }
  const browser = await start(loaded);
  const context = await browser.newContext({ acceptDownloads: false });
  context.setDefaultTimeout(STEP_MS);
  return { browser, context };
}

/** Never without the sandbox of Chromium: it keeps a bad page away from the computer. */
async function start({ chromium: program }: Library): Promise<Browser> {
  try {
    return await program.launch({
      // Playwright leaves the sandbox out when nobody asks for it.
      chromiumSandbox: true,
      env: pickVariables(),
      // Udon ends by itself, and then the browser ends too.
      handleSIGHUP: false,
      handleSIGINT: false,
      handleSIGTERM: false,
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes(NO_SANDBOX)) {
      throw new Error(
        `The sandbox of Chromium cannot start here, and Udon opens no page without it. Run Udon as a normal user and not as root. On Linux, let Chromium use user namespaces: ${SANDBOX_HELP}`,
        { cause: error },
      );
    }
    throw error;
  }
}

function isPlaywright(loaded: unknown): loaded is Library {
  return typeof loaded === 'object' && loaded !== null && 'chromium' in loaded;
}

async function tryStep(step: BrowserStep, work: Work): Promise<string> {
  try {
    return await doStep(step, work);
  } catch (error) {
    work.signal?.throwIfAborted();
    const reason = error instanceof Error ? Bun.stripANSI(error.message) : 'no reason';
    throw new Error(`The step "${step.do}" failed. ${reason}`, { cause: error });
  }
}

/** The steps that use no element. */
type PageStep = Exclude<
  BrowserStep,
  { readonly do: 'click' | 'fill' | 'press' | 'scroll' | 'select' }
>;

/** Gives what the agent reads. Most steps only do something. */
async function doStep(step: BrowserStep, work: Work): Promise<string> {
  const { page, signal } = work;
  const options = signal === undefined ? {} : { signal };
  switch (step.do) {
    case 'click': {
      const element = await findElement(page, step.on);
      await element.click(options);
      return '';
    }
    case 'fill': {
      const element = await findElement(page, step.on);
      await element.fill(step.text, options);
      return '';
    }
    case 'press': {
      await page.keyboard.press(readKey(step.key));
      return '';
    }
    case 'scroll': {
      await page.mouse.wheel(0, step.to === 'down' ? SCROLL : -SCROLL);
      return '';
    }
    case 'select': {
      const element = await findElement(page, step.on);
      await element.selectOption(step.text, options);
      return '';
    }
    default: {
      return doPageStep(step, work);
    }
  }
}

/** An element that went away does not come back under its old name, so there is nothing to wait for. */
async function findElement(page: Page, on: string): Promise<Locator> {
  const ref = readRef(on);
  const found = page.locator(`aria-ref=${ref}`);
  if ((await found.count()) === 0) {
    throw new Error(`There is no element ${ref} now. Look at the page again.`);
  }
  return found;
}

async function doPageStep(step: PageStep, { images, page, signal }: Work): Promise<string> {
  const options = signal === undefined ? {} : { signal };
  switch (step.do) {
    case 'back': {
      await page.goBack(options);
      return page.url();
    }
    case 'look': {
      return cut(await page.ariaSnapshot({ ...options, mode: 'ai' }));
    }
    case 'open': {
      await page.goto(readUrl(step.url), options);
      return `${await page.title()}\n${page.url()}`;
    }
    case 'read': {
      // Without the names of the elements it is the text of the page, with its structure.
      return cut(await page.ariaSnapshot(options));
    }
    case 'screenshot': {
      const picture = await page.screenshot(options);
      images.push({ data: picture.toString('base64'), mimeType: 'image/png' });
      return '';
    }
    case 'wait': {
      await page.getByText(step.text).first().waitFor(options);
      return '';
    }
    default: {
      return step satisfies never;
    }
  }
}

function cut(text: string): string {
  return text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS)}\n[…] The page has more.` : text;
}
