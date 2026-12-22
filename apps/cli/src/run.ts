import { realpath } from "node:fs/promises";
import path from "node:path";

import { isCancel, text } from "@clack/prompts";
import { encodeEvent } from "@udon/events";
import type { Outcome } from "@udon/events";
import { claudeSubscription } from "@udon/model-claude-subscription";
import { fakeModel } from "@udon/model-fake";
import { localSandbox } from "@udon/sandbox-local";
import { openSession } from "@udon/session";
import type { UdonSession } from "@udon/session";
import { xdgConfig } from "xdg-basedir";

import { createPlainScreen } from "./screen.ts";

export const DEFAULT_MODEL = "claude-subscription/claude-opus-5-5";

/** 130 is what a shell gives for a program that the developer stopped. */
const EXIT_CODES = { aborted: 130, done: 0, failed: 1 } as const satisfies Record<Outcome, number>;

export interface RunOptions {
  readonly json: boolean;
  /** Empty when the developer gave none. */
  readonly message: string;
  readonly model: string | undefined;
  /** The id of an earlier session, or `latest`. */
  readonly resume?: string;
}

/** Runs one session in the current folder and gives the exit code. */
export async function runSession(options: RunOptions): Promise<number> {
  const { json, message, resume } = options;
  const interactive = resume === undefined && message === "";
  if (interactive && (json || !process.stdin.isTTY)) {
    throw new Error('Give a message: udon run "what to do"');
  }
  await using resources = new AsyncDisposableStack();
  const session = resources.use(
    await openSession({
      home: findHome(),
      model:
        options.model ??
        Bun.env["UDON_MODEL"] ??
        (resume === undefined ? DEFAULT_MODEL : undefined),
      onEvent: json
        ? (event) => {
            print(encodeEvent(event));
          }
        : createPlainScreen(print),
      providers: [claudeSubscription, fakeModel],
      repo: await realpath(process.cwd()),
      resume,
      sandbox: localSandbox,
    }),
  );
  resources.use(abortOnSignals(session));
  if (interactive) {
    return EXIT_CODES[await talk(session)];
  }
  return EXIT_CODES[await (message === "" ? session.resume() : session.send(message))];
}

function print(line: string): void {
  process.stdout.write(line);
}

function findHome(): string {
  const home = Bun.env["UDON_HOME"];
  if (home !== undefined && home !== "") {
    return path.resolve(home);
  }
  if (xdgConfig === undefined) {
    throw new Error("Udon cannot find your home folder. Set UDON_HOME.");
  }
  return path.join(xdgConfig, "udon");
}

/** Asks for one message after the other, until the developer leaves the prompt. */
async function talk(session: UdonSession): Promise<Outcome> {
  let outcome: Outcome = "done";
  for (;;) {
    const message = await text({ message: "What should Udon do?", placeholder: "Ctrl+C to leave" });
    if (isCancel(message)) {
      return outcome;
    }
    if (message.trim() !== "") {
      outcome = await session.send(message);
    }
  }
}

function abortOnSignals(session: UdonSession): Disposable {
  const stop = (): void => {
    void session.abort();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  return {
    [Symbol.dispose]: () => {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
    },
  };
}
