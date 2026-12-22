import { realpath } from "node:fs/promises";
import path from "node:path";

import { localSandbox } from "@udon/sandbox-local";
import { listSessions, openSession } from "@udon/session";
import type { Backend } from "@udon/tui";
import clipboard from "clipboardy";
import { z } from "zod";

import manifest from "../package.json" with { type: "json" };
import { DEFAULT_MODEL, findHome, PLUGINS } from "./home.ts";
import { createModelBackend } from "./model-backend.ts";

const savedModel = z.object({ model: z.string() });

/** Opens the screen in the current folder, until the developer leaves. */
export async function showScreen(model: string | undefined): Promise<void> {
  const home = findHome();
  const repo = await realpath(process.cwd());
  const settingsFile = Bun.file(path.join(home, "state", "screen.json"));
  const settings = await readSettings(settingsFile);
  const chosen = savedModel.safeParse(settings).data?.model;
  // Only the screen needs its native library, so the other commands do not load it.
  const { openScreen } = await import("@udon/tui");
  await openScreen({
    backend: {
      ...createModelBackend(home),
      ...createSessionBackend(home, repo),
      copy: async (text) => {
        try {
          await clipboard.write(text);
        } catch {
          // The terminal has copied it too.
        }
      },
      folder: shorten(repo),
      readBranch: async () => readBranch(repo),
      saveSettings: async (next) => {
        await settingsFile.write(`${JSON.stringify(next)}\n`);
      },
      settings,
      version: manifest.version,
    },
    model: model ?? Bun.env["UDON_MODEL"] ?? chosen ?? DEFAULT_MODEL,
  });
}

/** A file that is missing or broken is no reason to stay closed. */
async function readSettings(file: Bun.BunFile): Promise<unknown> {
  try {
    return await file.json();
  } catch {
    return {};
  }
}

function createSessionBackend(home: string, repo: string): Pick<Backend, "listSessions" | "open"> {
  return {
    listSessions: async () => listSessions(home, repo),
    open: async ({ model, session }, onEvent) => {
      const opened = await openSession({
        home,
        model,
        onEvent,
        providers: PLUGINS,
        repo,
        resume: session,
        sandbox: localSandbox,
      });
      return {
        ...opened,
        close: async () => {
          await opened[Symbol.asyncDispose]();
        },
      };
    },
  };
}

/** The branch of the repository. Nothing when the folder is no repository. */
async function readBranch(repo: string): Promise<string | undefined> {
  try {
    const git = Bun.spawn(["git", "branch", "--show-current"], {
      cwd: repo,
      stderr: "ignore",
      stdin: "ignore",
      windowsHide: true,
    });
    const output = await git.stdout.text();
    const name = output.trim();
    return name === "" ? undefined : name;
  } catch {
    return undefined;
  }
}

function shorten(folder: string): string {
  const own = Bun.env["HOME"];
  return own !== undefined && folder.startsWith(`${own}${path.sep}`)
    ? `~${folder.slice(own.length)}`
    : folder;
}
