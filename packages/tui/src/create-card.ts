import type { Renderable, RenderContext } from '@opentui/core';

import { createCheckCard } from './check-card.ts';
import { createDecisionCard } from './decision-card.ts';
import { createFleetCard } from './fleet-card.ts';
import { createFlowCard, createJobLine } from './flow-card.ts';
import type { Item } from './items.ts';
import type { Theme } from './theme.ts';
import { createWatchCard } from './watch-card.ts';

/** What neither the developer nor the agent of the chat said. */
export type Card = Exclude<Item, { kind: 'action' | 'answer' | 'message' | 'note' }>;

export function createCard(
  card: Card,
  look: { readonly context: RenderContext; readonly theme: Theme },
): Renderable {
  switch (card.kind) {
    case 'check': {
      return createCheckCard(card.check, look);
    }
    case 'decisions': {
      return createDecisionCard(card.decisions, look);
    }
    case 'flow': {
      return createFlowCard(card, look);
    }
    case 'job': {
      return createJobLine(card, look);
    }
    case 'fleet': {
      return createFleetCard(card, look);
    }
    case 'watch': {
      return createWatchCard(card, look);
    }
  }
}
