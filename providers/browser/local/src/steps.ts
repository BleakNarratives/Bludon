import type { BrowserStep } from '@udon/provider-api';

const REF = /^@?(?<ref>(?:f\d+)?e\d+)$/u;
const KEY = /^[\w+]+$/u;
const SCROLL = '600';

export interface StepWords {
  /** Where the picture of this step goes. */
  readonly picture: string;
  /** Stands before a text of the agent, so that it can never be an option of the program. */
  readonly mark: readonly string[];
}

/** One step, as a line for the program. An agent chooses the words, so nothing else gets through. */
export function writeStep(step: BrowserStep, { mark, picture }: StepWords): readonly string[] {
  switch (step.do) {
    case 'back': {
      return ['back'];
    }
    case 'click': {
      return ['click', readRef(step.on)];
    }
    case 'fill':
    case 'select': {
      return [step.do, readRef(step.on), ...mark, step.text];
    }
    case 'look': {
      return ['snapshot', '-i'];
    }
    case 'open': {
      return ['open', readUrl(step.url)];
    }
    case 'press': {
      if (!KEY.test(step.key)) {
        throw new Error(`"${step.key}" is no key. For example: Enter, Tab or Control+a`);
      }
      return ['press', step.key];
    }
    case 'read': {
      return ['read'];
    }
    case 'screenshot': {
      return ['screenshot', picture];
    }
    case 'scroll': {
      return ['scroll', step.to, SCROLL];
    }
    case 'wait': {
      return ['wait', '--text', step.text];
    }
    default: {
      return step satisfies never;
    }
  }
}

function readRef(text: string): string {
  const ref = REF.exec(text)?.groups?.['ref'];
  if (ref === undefined) {
    throw new Error(`"${text}" is no element. Take one from the last look, for example e5.`);
  }
  return `@${ref}`;
}

function readUrl(text: string): string {
  const url = URL.parse(text);
  if (url === null || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
    throw new Error(`"${text}" is no address of a web page. It starts with http:// or https://`);
  }
  return url.href;
}
