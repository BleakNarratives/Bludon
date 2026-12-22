import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openRecord } from "./index.ts";

const session = { id: "s1", model: "fake/scripted", repo: "/repo", transcript: "/t.jsonl" };

async function createHome(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "udon-record-"));
}

test("knows after a restart which commands never finished", async () => {
  const home = await createHome();
  {
    using record = await openRecord(home);
    record.addSession(session);
    record.endCommand(record.startCommand("s1", "bun test", "handle-1"), 0);
    record.startCommand("s1", "bun run dev", "handle-2");
  }

  using record = await openRecord(home);

  expect(record.unfinishedCommands("s1")).toMatchObject([
    { command: "bun run dev", handle: "handle-2" },
  ]);
});

test("gives the session that was used last in a repository", async () => {
  using record = await openRecord(await createHome());
  record.addSession(session);
  record.addSession({ ...session, id: "s2" });
  record.addSession({ ...session, id: "elsewhere", repo: "/other" });
  await Bun.sleep(2);
  record.noteUse("s1");

  expect(record.latestSession("/repo")?.id).toBe("s1");
});

test("refuses a record that a newer Udon wrote", async () => {
  const home = await createHome();
  const first = await openRecord(home);
  first[Symbol.dispose]();
  using database = new Database(path.join(home, "state", "record.db"));
  database.run("PRAGMA user_version = 999");

  await expect(openRecord(home)).rejects.toThrow("format 999");
});
