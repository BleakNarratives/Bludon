import { defineTool } from '@earendil-works/pi-coding-agent';
import type { SearchProvider, SearchRequest, WebPage } from '@udon/provider-api';
import { Type } from 'typebox';

import { answerFromOutside } from './ability-answer.ts';

const { Array: array, Object: object, Optional: optional, String: string } = Type;

const MAX = { questions: 4, urls: 5 } as const;
const DAY = { description: 'Only newer pages, for example 2026-12-01', format: 'date' };
const SITE = { description: 'Only these, for example bun.sh' };
const QUESTION = object({
  query: string({ description: 'A whole question finds more than a few words' }),
  since: optional(string(DAY)),
  sites: optional(array(string(SITE))),
});

const QUESTIONS = array(QUESTION, { maxItems: MAX.questions });
const URLS = array(string({ description: 'https://…' }), { maxItems: MAX.urls });
const USES =
  'Use it for what can be newer than your knowledge or is not in the project: versions, docs, errors, prices.';
const RULES =
  'The words go to another company, so never put code, names or secrets of the project into them. Name the address of each page that your answer uses.';

/** Lets the agent search the web, and read pages when the service can do that. */
export function createWebTool({ read, search }: SearchProvider): ReturnType<typeof defineTool> {
  const ask = async (
    questions: readonly SearchRequest[],
    signal?: AbortSignal,
  ): Promise<readonly string[]> =>
    Promise.all(
      questions.map(async (request) => {
        const pages = await search(request, signal);
        return `# ${request.query}\n\n${writePages(pages)}`;
      }),
    );
  if (read === undefined) {
    return defineTool({
      description: `Searches the web, with several questions at the same moment. ${USES} It gives the parts of the pages that fit. It cannot read a whole page. ${RULES}`,
      execute: async (...call) => {
        const [, { search: questions }, signal] = call;
        return answer(await ask(questions, signal));
      },
      label: 'Web',
      name: 'web',
      parameters: object({ search: QUESTIONS }),
    });
  }
  return defineTool({
    description: `Searches the web and reads pages, several at the same moment. ${USES} "search" gives the parts of the pages that fit, and that is often enough. "read" gives the text of a page. ${RULES}`,
    execute: async (...call) => {
      const [, { read: urls = [], search: questions = [] }, signal] = call;
      const [found, pages] = await Promise.all([
        ask(questions, signal),
        urls.length > 0 ? read(urls, signal).then(writePages) : undefined,
      ]);
      return answer([...found, ...(pages === undefined ? [] : [pages])]);
    },
    label: 'Web',
    name: 'web',
    parameters: object({ read: optional(URLS), search: optional(QUESTIONS) }),
  });
}

function answer(parts: readonly string[]): ReturnType<typeof answerFromOutside> {
  return answerFromOutside({ images: [], text: parts.join('\n\n') });
}

function writePages(pages: readonly WebPage[]): string {
  return pages.length === 0
    ? 'Nothing found.'
    : pages
        .map(({ publishedAt, text, title, url }) =>
          [`## ${title}`, url, ...(publishedAt === undefined ? [] : [publishedAt]), '', text].join(
            '\n',
          ),
        )
        .join('\n\n');
}
