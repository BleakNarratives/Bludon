import { Command } from "@commander-js/extra-typings";

import manifest from "../package.json" with { type: "json" };
import { DEFAULT_MODEL, runSession } from "./run.ts";

const program = new Command("udon")
  .description("A coding agent that one config file controls.")
  .version(manifest.version)
  .addHelpText(
    "after",
    "\nUDON_MODEL sets the model. UDON_HOME sets the folder of Udon's own files (default: ~/.config/udon).",
  );

program
  .command("run", { isDefault: true })
  .description("start a session in this folder")
  .argument("[message...]", "what to do; Udon asks for it when it is missing")
  .option("--model <provider/model>", `the model to use (default: ${DEFAULT_MODEL})`)
  .option("--json", "print one event per line, for programs", false)
  .action(async (words, { json, model }) => {
    process.exitCode = await runSession({ json, message: words.join(" "), model });
  });

program
  .command("resume")
  .description("go on with the last session of this folder")
  .argument("[message...]", "what to do next; the agent just goes on when it is missing")
  .option("--session <id>", "another session than the last one", "latest")
  .option("--model <provider/model>", "use another model from now on")
  .option("--json", "print one event per line, for programs", false)
  .action(async (words, { json, model, session }) => {
    process.exitCode = await runSession({
      json,
      message: words.join(" "),
      model,
      resume: session,
    });
  });

try {
  await program.parseAsync();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
