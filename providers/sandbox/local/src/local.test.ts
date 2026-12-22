import { expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { CommandRequest } from "@udon/provider-api";

import { localSandbox } from "./index.ts";

interface Finished {
  readonly exitCode: number;
  readonly output: string;
}

async function createFolder(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "udon-sandbox-"));
}

async function run(command: string, options: Partial<CommandRequest> = {}): Promise<Finished> {
  let output = "";
  const exitCode = await localSandbox.run({
    command,
    cwd: tmpdir(),
    env: { PATH: Bun.env["PATH"] },
    onOutput: (chunk) => {
      output += chunk.toString();
    },
    onReady: () => {
      // These tests do not need the handle.
    },
    ...options,
  });
  return { exitCode, output };
}

test("gives the output and the exit code", async () => {
  const { exitCode, output } = await run("echo out; echo err >&2; exit 3");

  expect(exitCode).toBe(3);
  expect(output).toContain("out\n");
  expect(output).toContain("err\n");
});

test("gives all of a large output", async () => {
  const { output } = await run("yes | head -c 5000000");

  expect(output).toHaveLength(5_000_000);
});

test("does not wait for a process that the command leaves in the background", async () => {
  const start = performance.now();

  await run("sleep 20 & echo started");

  expect(performance.now() - start).toBeLessThan(5000);
});

test("lets a process in the background live and write after the command ends", async () => {
  const cwd = await createFolder();

  await run("(sleep 0.5; echo ready; echo listening; touch alive) & echo started", { cwd });

  await Bun.sleep(1000);
  await expect(Bun.file(path.join(cwd, "alive")).exists()).resolves.toBe(true);
});

test("gives the output while the command still runs", async () => {
  const first = Promise.withResolvers<number>();
  const start = performance.now();

  await run("echo now; sleep 1.5", {
    onOutput: () => {
      first.resolve(performance.now() - start);
    },
  });

  await expect(first.promise).resolves.toBeLessThan(1000);
});

test("stops the command and its children at the time limit", async () => {
  const cwd = await createFolder();

  await expect(
    run("(sleep 1.5; touch late) & sleep 20", { cwd, timeoutSeconds: 0.5 }),
  ).rejects.toThrow("timeout:0.5");

  await Bun.sleep(1500);
  await expect(Bun.file(path.join(cwd, "late")).exists()).resolves.toBe(false);
});

test("stops the command when the developer aborts", async () => {
  await expect(run("sleep 20", { signal: AbortSignal.timeout(300) })).rejects.toThrow("aborted");
});

test("never starts a command whose handle cannot be saved", async () => {
  const cwd = await createFolder();

  await expect(
    run("touch started", {
      cwd,
      onReady: () => {
        throw new Error("The disk is full.");
      },
    }),
  ).rejects.toThrow("The disk is full.");

  await Bun.sleep(300);
  await expect(Bun.file(path.join(cwd, "started")).exists()).resolves.toBe(false);
});

test("has nothing to stop when the command already ended", async () => {
  let handle = "";
  await run("true", {
    onReady: (value) => {
      handle = value;
    },
  });

  await expect(localSandbox.stop(handle)).resolves.toBe(false);
});
