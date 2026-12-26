import type { KeyEvent } from '@opentui/core';

import { pressGoOn } from './flow-panel.ts';
import type { Panel } from './panel.ts';
import type { SessionView } from './session-view.ts';
import type { Talk } from './talk.ts';

export interface KeyTargets {
  readonly talk: Talk;
  readonly view: SessionView;
  readonly panel: Panel | undefined;
  readonly closePanel: () => void;
  readonly stop: () => void;
  readonly switchMode: () => void;
}

/** Gives a key to the part that it belongs to. Gives false when the message box should have it. */
export function pressKey(
  key: KeyEvent,
  { closePanel, panel, stop, switchMode, talk, view }: KeyTargets,
): boolean {
  if (key.shift && key.name === 'tab' && panel?.ownsKeys !== true) {
    switchMode();
    return true;
  }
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
  if (pressShortcut(key, { panel, talk, view })) {
    return true;
  }
  if (key.name === 'escape') {
    stop();
    return true;
  }
  return scroll(key, view);
}

function pressShortcut(
  { ctrl, name }: KeyEvent,
  { panel, talk, view }: Pick<KeyTargets, 'panel' | 'talk' | 'view'>,
): boolean {
  if (ctrl && name === 'n') {
    view.openSideNote();
    return true;
  }
  if (ctrl && name === 'g') {
    return pressGoOn(talk);
  }
  if (name === 'tab' || name === 'right') {
    return view.takeSuggestion();
  }
  return name === 'left' && panel === undefined && view.goToAgents();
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
