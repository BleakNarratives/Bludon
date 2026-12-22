import { expect, setDefaultTimeout, test } from "bun:test";

import { createDesk } from "./desk.fixture.ts";
import type { UdonScreen } from "./terminal.fixture.ts";

// Each test runs the real command in a terminal, also on a busy computer.
setDefaultTimeout(30_000);

const ENTER = "\r";
const ESCAPE = "\u001B";
const BACKSPACE = "\u007F";
const CONTROL_C = "\u0003";
const SLOW = { args: { command: "sleep 2" }, tool: "bash" } as const;

test("works on a task in the chat, and opens the details of a failure", async () => {
  const desk = await createDesk();
  await desk.file("add.ts").write("export const add = (a, b) => a - b;\n");
  await using screen = await desk.open([
    { args: { edits: [{ newText: "a + b", oldText: "a - b" }], path: "add.ts" }, tool: "edit" },
    { args: { command: "echo the reason; exit 3" }, tool: "bash" },
    { text: "The **sum** is right now." },
  ]);
  await screen.waitFor("What should we make?");

  await screen.press("fix the sum");
  await screen.press(ENTER);
  const shown = await screen.waitFor("The sum is right now.");
  await screen.press(CONTROL_C);

  expect(shown).toMatch(/changed add\.ts\s+\+1 -1/u);
  expect(shown).toMatch(/exit code 3\s+the reason/u);
  await expect(desk.file("add.ts").text()).resolves.toContain("a + b");
  await expect(screen.exited).resolves.toBe(0);
});

test("gives a message to the agent while it works", async () => {
  const desk = await createDesk();
  await using screen = await desk.open([SLOW, { repeat: "messages" }]);
  await screen.waitFor("What should we make?");

  await screen.press(`start${ENTER}`);
  await screen.waitFor("runs sleep 2");
  await screen.press(`and one more thing${ENTER}`);
  await screen.waitFor("Udon reads this after the step that runs now");
  await screen.waitUntilGone("esc stops");
  const shown = await screen.waitFor("What is next?");

  // Once as the message, and once in the answer that repeats what the agent got.
  expect(shown.split("and one more thing")).toHaveLength(3);
});

test("suggests the next message, and sends it only when the developer does", async () => {
  const desk = await createDesk();
  await using screen = await desk.open([
    { text: "The parser is ready." },
    { suggest: "<next>now write the tests</next>" },
    { repeat: "messages" },
  ]);
  await screen.waitFor("What should we make?");
  await screen.press(`write a parser${ENTER}`);
  await screen.waitFor("now write the tests");
  await screen.press("x");
  await screen.waitUntilGone("now write the tests");
  await screen.press(BACKSPACE);
  await screen.waitFor("tab writes it");

  await screen.press("\t");
  await screen.waitFor("enter sends");
  await screen.press(` too${ENTER}`);
  await screen.waitUntilGone("enter sends");
  const shown = await screen.waitFor("What is next?");

  // Once as the message, and once in the answer that repeats what the agent got.
  expect(shown.split("now write the tests too")).toHaveLength(3);
});

test("stops with Esc, and goes on in the same session after a restart", async () => {
  const desk = await createDesk();
  {
    await using screen = await desk.open([{ args: { command: "sleep 20" }, tool: "bash" }]);
    await screen.waitFor("What should we make?");
    await screen.press(`the word is noodle${ENTER}`);
    await screen.waitFor("runs sleep 20");
    await screen.press(ESCAPE);
    await screen.waitFor("Stopped. Write to go on.");
  }

  await using screen = await desk.open([{ repeat: "messages" }]);
  await screen.waitFor("What should we make?");
  await screen.press(`/sessions${ENTER}`);
  await screen.waitFor("Sessions");
  await screen.waitFor("the word is noodle");
  await screen.press(ENTER);
  await screen.waitFor("sleep 20  stopped");
  await screen.press(`what is the word?${ENTER}`);

  const shown = await screen.waitFor("What is next?");
  expect(shown).toContain("the word is noodle");
});

test("shows a theme at once, and brings the old one back after Esc", async () => {
  const desk = await createDesk();
  await using screen = await desk.open([]);
  await screen.waitFor("What should we make?");
  const before = screen.readGround();

  await searchTheme(screen, "rose pine dawn");
  const tried = screen.readGround();
  await screen.press(ESCAPE);
  await screen.waitUntilGone("Themes");

  expect(tried).not.toBe(before);
  expect(screen.readGround()).toBe(before);
});

test("keeps a theme for the next start after Enter", async () => {
  const desk = await createDesk();
  let kept: string;
  {
    await using screen = await desk.open([]);
    await screen.waitFor("What should we make?");
    await searchTheme(screen, "rose pine dawn");
    kept = screen.readGround();
    await screen.press(ENTER);
    await screen.waitUntilGone("Themes");
  }

  await using screen = await desk.open([]);
  await screen.waitFor("What should we make?");

  expect(screen.readGround()).toBe(kept);
});

async function searchTheme(screen: UdonScreen, name: string): Promise<void> {
  await screen.press(`/theme${ENTER}`);
  await screen.waitFor("Kanagawa Wave");
  await screen.press(name);
  await screen.waitUntilGone("Kanagawa Wave");
}

test("connects a provider with a key that never appears", async () => {
  const desk = await createDesk();
  await using screen = await desk.open([]);
  await screen.waitFor("What should we make?");

  await screen.press(`/model${ENTER}`);
  await screen.waitFor("in use");
  await screen.press("deepseek");
  await screen.waitUntilGone("Groq");
  await screen.press(ENTER);
  await screen.waitFor("API key");
  await screen.press("my-secret-key");
  await screen.waitFor("•••••••••••••");
  await screen.press(ENTER);
  const shown = await screen.waitFor("DeepSeek V");

  expect(shown).toContain("Models");
  expect(screen.readOutput()).not.toContain("my-secret-key");
});
