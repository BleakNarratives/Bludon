import { BoxRenderable, ImageRenderable, TextRenderable } from '@opentui/core';
import type { RenderContext } from '@opentui/core';
import { isImage } from '@udon/events';
import type { DroppedFile } from '@udon/events';

import { inkOf, STRENGTH } from './theme.ts';
import type { Theme } from './theme.ts';

const HEIGHT = 6;
const MAX_WIDTH = 28;
const GAP = 2;

/** Small pictures of the images of a message, next to each other with their names. */
export function createPictures(
  context: RenderContext,
  theme: Theme,
  files: readonly DroppedFile[],
): BoxRenderable {
  const row = new BoxRenderable(context, {
    columnGap: GAP,
    flexDirection: 'row',
    flexShrink: 0,
    flexWrap: 'wrap',
    width: '100%',
  });
  for (const file of files.filter((one) => isImage(one))) {
    row.add(createPicture(context, theme, file));
  }
  row.visible = row.getChildrenCount() > 0;
  return row;
}

function createPicture(context: RenderContext, theme: Theme, file: DroppedFile): BoxRenderable {
  const card = new BoxRenderable(context, { flexShrink: 0, marginBottom: 1, width: MAX_WIDTH });
  const image = new ImageRenderable(context, {
    height: HEIGHT,
    onError: () => {
      // The file is gone, and its name in the text is enough.
      card.visible = false;
    },
    onLoad: () => {
      const { width } = image.getFittedSize(MAX_WIDTH, HEIGHT);
      image.width = width;
      card.width = width;
    },
    source: file.path,
    width: MAX_WIDTH,
  });
  card.add(image);
  card.add(
    new TextRenderable(context, {
      content: file.name,
      fg: inkOf(theme, STRENGTH.faint),
      height: 1,
      truncate: true,
      width: '100%',
      wrapMode: 'none',
    }),
  );
  return card;
}
