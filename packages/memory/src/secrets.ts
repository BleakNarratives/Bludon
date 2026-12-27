import { lintSource } from '@secretlint/core';
import { presetRecommend } from '@secretlint/core/builtin';

/** Finds keys and tokens of known forms. A password without a known form stays unseen. */
export async function hasSecret(text: string): Promise<boolean> {
  const { messages } = await lintSource({
    options: {
      config: { rules: [{ id: presetRecommend.meta.id, rule: presetRecommend }] },
      noPhysicFilePath: true,
    },
    source: { content: text, contentType: 'text', ext: '.md', filePath: 'memory.md' },
  });
  return messages.length > 0;
}
