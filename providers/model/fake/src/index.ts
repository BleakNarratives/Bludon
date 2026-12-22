import type { AssistantMessage, Message } from "@earendil-works/pi-ai";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import type { ModelProvider } from "@udon/provider-api";
import { z } from "zod";

/** The answers of the model, in order. Text ends the turn, a tool call does not. */
const script = z.array(
  z.union([
    z.strictObject({ text: z.string() }),
    /** Answers with every message or every tool result so far, so a test sees what reached the model. */
    z.strictObject({ repeat: z.enum(["messages", "results"]) }),
    /** The next message that the small model suggests. It is not a part of the conversation. */
    z.strictObject({ suggest: z.string() }),
    z.strictObject({ args: z.record(z.string(), z.json()), tool: z.string() }),
  ]),
);

export type FakeStep = z.infer<typeof script>[number];

/** Gives answers that are written in advance, so a test needs no login, no network and no money. */
export const fakeModel: ModelProvider = {
  load: async () => {
    const file = Bun.env["UDON_FAKE_SCRIPT"];
    if (file === undefined) {
      throw new Error(
        "The fake model needs UDON_FAKE_SCRIPT, the path of a JSON file with its answers.",
      );
    }
    const steps = script.parse(await Bun.file(file).json());
    const faux = fauxProvider({ models: [{ id: "scripted" }], provider: "fake" });
    const small = fauxProvider({ models: [{ id: "scripted-mini" }], provider: "fake" });
    faux.setResponses(
      steps.flatMap((step) =>
        "suggest" in step ? [] : [(context) => answer(step, context.messages)],
      ),
    );
    small.setResponses(
      steps
        .filter((step) => "suggest" in step)
        .map(({ suggest }) => fauxAssistantMessage(fauxText(suggest))),
    );
    return {
      factories: [
        (pi) => {
          pi.registerProvider({
            ...faux.provider,
            getModels: () => [...faux.models, ...small.models],
            streamSimple: (model, ...rest) =>
              (model.id === "scripted" ? faux : small).provider.streamSimple(model, ...rest),
          });
        },
      ],
      paths: [],
    };
  },
  name: "fake",
  piName: "fake",
  title: "Fake",
};

type Answer = Exclude<FakeStep, { readonly suggest: string }>;

function answer(step: Answer, messages: readonly Message[]): AssistantMessage {
  if ("tool" in step) {
    return fauxAssistantMessage(fauxToolCall(step.tool, step.args), { stopReason: "toolUse" });
  }
  return fauxAssistantMessage(fauxText("text" in step ? step.text : repeat(messages, step.repeat)));
}

function repeat(messages: readonly Message[], what: "messages" | "results"): string {
  const role = what === "messages" ? "user" : "toolResult";
  return messages
    .filter((message) => message.role === "user" || message.role === "toolResult")
    .filter((message) => message.role === role)
    .flatMap(({ content }) =>
      typeof content === "string"
        ? [content]
        : content.filter((part) => part.type === "text").map((part) => part.text),
    )
    .join("\n");
}
