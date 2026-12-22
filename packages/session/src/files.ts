import {
  createEditToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
  defineTool,
} from "@earendil-works/pi-coding-agent";

// What the results say comes from Oppi (Apache-2.0), https://github.com/huggingface/oppi.

const MAX_DIFF_CHARS = 3000;

/** The file tools of Pi, with results that save the agent a second look. */
export function createFileTools(repo: string): readonly ReturnType<typeof defineTool>[] {
  return [createReadTool(repo), createEditTool(repo), createWriteTool(repo)];
}

function createReadTool(repo: string): ReturnType<typeof defineTool> {
  const base = createReadToolDefinition(repo);
  return defineTool({
    ...base,
    execute: async (id, input, ...rest) => {
      const result = await base.execute(id, input, ...rest);
      // Without the name, the agent mixes up two images.
      const content = result.content.map((part) =>
        part.type === "text"
          ? { ...part, text: part.text.replace(/^Read image file/u, `Image ${input.path}`) }
          : part,
      );
      return { ...result, content };
    },
  });
}

function createEditTool(repo: string): ReturnType<typeof defineTool> {
  const base = createEditToolDefinition(repo);
  return defineTool({
    ...base,
    execute: async (id, input, ...rest) => {
      const result = await base.execute(id, input, ...rest);
      const diff = result.details?.diff ?? "";
      const shown =
        diff.length > MAX_DIFF_CHARS
          ? `${diff.slice(0, MAX_DIFF_CHARS)}\n[The rest is left out. Read the file to see it.]`
          : diff;
      return {
        ...result,
        content: [{ text: `Edited ${input.path}. Changed lines:\n${shown}`, type: "text" }],
      };
    },
  });
}

function createWriteTool(repo: string): ReturnType<typeof defineTool> {
  const base = createWriteToolDefinition(repo);
  return defineTool({
    ...base,
    execute: async (id, input, ...rest) => {
      const result = await base.execute(id, input, ...rest);
      const size = Buffer.byteLength(input.content);
      return {
        ...result,
        content: [{ text: `Wrote ${input.path} (${size} bytes).`, type: "text" }],
      };
    },
  });
}
