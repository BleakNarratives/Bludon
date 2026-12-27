import type { MouseEvent } from '@opentui/core';

interface ClickListeners {
  readonly onMouseDown: (event: MouseEvent) => void;
  readonly onMouseUp: (event: MouseEvent) => void;
}

/**
 * A press on text always starts a selection in OpenTUI, also when the mouse does not move. So a
 * click is a press and a release at the same place.
 */
export function onClick(act: () => void): ClickListeners {
  let pressed: MouseEvent | undefined;
  return {
    onMouseDown: (event) => {
      pressed = event;
    },
    onMouseUp: (event) => {
      const isClick = pressed?.x === event.x && pressed.y === event.y;
      pressed = undefined;
      if (isClick) {
        act();
      }
    },
  };
}
