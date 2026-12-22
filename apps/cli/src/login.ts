import { createInterface } from "node:readline";

import { autocomplete, log, password, select, text } from "@clack/prompts";
import { openModelAccess } from "@udon/session";
import type { Endpoint, ModelAccess, ModelSource, SignInDialog, SignInWay } from "@udon/session";
import open from "open";

import { findHome, PLUGINS } from "./home.ts";
import { clean } from "./screen.ts";

type Question = Parameters<SignInDialog["prompt"]>[0];
type News = Parameters<SignInDialog["notify"]>[0];

export async function signIn(id: string | undefined): Promise<void> {
  const access = await openModelAccess(findHome(), PLUGINS);
  const chosen = id ?? (await pickSource(access));
  const plugin = PLUGINS.find(({ name }) => name === chosen);
  if (plugin !== undefined) {
    // It explains in an error what is missing.
    await plugin.load(findHome());
    print(`${chosen} is installed. It uses the login of its own program.`);
    return;
  }
  const source = access.sources().find((candidate) => candidate.id === chosen);
  await access.signIn(chosen, await pickWay(source), createDialog());
  print(`Connected ${chosen}. See its models: udon models ${chosen}`);
}

export async function signOut(id: string): Promise<void> {
  const access = await openModelAccess(findHome(), PLUGINS);
  await access.signOut(id);
  print(`Removed ${id} from this computer.`);
}

export async function connect(endpoint: Endpoint): Promise<void> {
  const access = await openModelAccess(findHome(), PLUGINS);
  const key = await createDialog().prompt({
    message: "Key (leave it empty when the server needs none)",
    type: "secret",
  });
  const models = await access.connect(endpoint, key.trim());
  print(`Connected ${endpoint.id}. Its models:\n${models.join("\n")}`);
}

export async function showModels(id: string | undefined): Promise<void> {
  const access = await openModelAccess(findHome(), PLUGINS);
  const models = await access.models();
  const wanted = models.filter((model) => id === undefined || model.startsWith(`${id}/`));
  print(wanted.length === 0 ? "No models yet. Connect a provider: udon login" : wanted.join("\n"));
}

async function pickSource(access: ModelAccess): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error("Name a provider: udon login <provider>");
  }
  const plugins = PLUGINS.filter(({ name }) => name !== "fake");
  return answered(
    await autocomplete({
      maxItems: 12,
      message: "Which provider?",
      options: [
        ...plugins.map(({ name }) => ({ label: name, value: name })),
        ...access.sources().map(({ id, isConnected, name }) => ({
          hint: isConnected ? `${id}, connected` : id,
          label: name,
          value: id,
        })),
      ],
    }),
  );
}

/** A program can only give a key, because an account needs a person. */
async function pickWay(source: ModelSource | undefined): Promise<SignInWay> {
  const ways = source?.ways ?? [];
  if (!process.stdin.isTTY) {
    return "api_key";
  }
  const [first = "api_key"] = ways;
  if (ways.length <= 1) {
    return first;
  }
  return answered<SignInWay>(
    await select<SignInWay>({
      message: "How do you want to sign in?",
      options: ways.map((way) => ({
        label: way === "oauth" ? "With an account or a subscription" : "With a key",
        value: way,
      })),
    }),
  );
}

function createDialog(): SignInDialog {
  return { notify: tell, prompt: process.stdin.isTTY ? ask : createLineReader() };
}

async function ask(question: Question): Promise<string> {
  const { message } = question;
  const signal = question.signal ?? new AbortController().signal;
  switch (question.type) {
    case "secret": {
      return answered(await password({ message, signal }));
    }
    case "select": {
      const options = question.options.map(({ description = "", id, label }) => ({
        hint: description,
        label,
        value: id,
      }));
      const initialValue = question.default ?? question.options[0]?.id ?? "";
      return answered(await select({ initialValue, message, options, signal }));
    }
    default: {
      return answered(await text({ message, placeholder: question.placeholder ?? "", signal }));
    }
  }
}

/** Gives one line of the input to each question. */
function createLineReader(): SignInDialog["prompt"] {
  const input = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
  return async () => {
    const line = await input.next();
    return line.done === true ? "" : line.value;
  };
}

function tell(news: News): void {
  switch (news.type) {
    case "auth_url": {
      log.info(
        clean(`Sign in in your browser. If it does not open, use this address:\n${news.url}`),
      );
      void openBrowser(news.url);
      return;
    }
    case "device_code": {
      log.info(clean(`Open ${news.verificationUri} and enter this code: ${news.userCode}`));
      return;
    }
    case "info": {
      log.info(clean([news.message, ...(news.links ?? []).map(({ url }) => url)].join("\n")));
      return;
    }
    default: {
      log.step(clean(news.message));
    }
  }
}

/** The address is on the screen too, so a computer without a browser is no problem. */
async function openBrowser(url: string): Promise<void> {
  try {
    const browser = await open(url);
    browser.on("error", () => {
      // The same: the address is on the screen.
    });
  } catch {
    // The same: the address is on the screen.
  }
}

function answered<T extends string>(answer: T | symbol): T {
  if (typeof answer === "symbol") {
    throw new TypeError("Stopped. Nothing changed.");
  }
  return answer;
}

function print(line: string): void {
  process.stdout.write(`${clean(line)}\n`);
}
