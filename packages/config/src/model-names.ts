import { z } from 'zod';

const model = z.string().regex(/^[^\s/]+\/\S+$/u, 'Write a model as <provider>/<model>.');

/** `best: [claude-subscription/claude-opus-5-6, openai-codex/gpt-6]`. One model needs no list. */
export const modelNames = z.record(
  z.string().regex(/^[^\s/]+$/u, 'The name of a model has no "/" and no space.'),
  z.union([model.transform((one) => [one]), z.array(model).nonempty()]),
);
