import type { KeyEvent } from '@opentui/core';

import type { Panel } from './panel.ts';
import type { SessionView } from './session-view.ts';

export interface KeyTargets {
  readonly view: SessionView;
  readonly panel: Panel | undefined;
  readonly closePanel: () => void;
  readonly stop: () => void;
}

/** Gives a key to the part that it belongs to. Gives false when the message box should have it. */
export function pressKey(key: KeyEvent, { closePanel, panel, stop, view }: KeyTargets): boolean {
  if (panel !== undefined && (panel.ownsKeys || !view.isMenuOpen)) {
    if (panel.press?.(key) === true) {
      return true;
    }
    if (key.name === 'escape') {
      closePanel();
      return true;
    }
    if (panel.ownsKeys) {
      return false;
    }
  }
  if (view.pressMenu(key.name)) {
    return true;
  }
  if ((key.name === 'tab' || key.name === 'right') && view.takeSuggestion()) {
    return true;
  }
  if (key.name === 'left' && panel === undefined && view.goToAgents()) {
    return true;
  }
  if (key.name === 'escape') {
    stop();
    return true;
  }
  return scroll(key, view);
}

function scroll({ name }: KeyEvent, { chat, composer }: SessionView): boolean {
  if (name === 'pageup' || name === 'pagedown') {
    chat.scrollPage(name === 'pageup' ? -1 : 1);
    return true;
  }
  // In a longer message, these keys move the cursor.
  if ((name === 'up' || name === 'down') && composer.text === '') {
    chat.scroll(name === 'up' ? -1 : 1);
    return true;
  }
  return false;
}
