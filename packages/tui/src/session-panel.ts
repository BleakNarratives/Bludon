import type { Backend } from "./backend.ts";
import { ListPanel } from "./list-panel.ts";
import type { PanelHost } from "./panel.ts";
import { toLine } from "./text.ts";

/** Opens the list of the earlier sessions. */
export async function openSessions(
  host: PanelHost,
  backend: Backend,
  onResume: (id: string) => Promise<void>,
): Promise<void> {
  const panel = new ListPanel(host.context, host.theme, {
    keys: "enter opens   esc closes",
    onChoose: ({ id }) => {
      host.close();
      void onResume(id);
    },
    title: "Sessions",
  });
  host.open(panel);
  const sessions = await backend.listSessions();
  if (host.isOpen(panel)) {
    const format = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
    panel.show(
      sessions.map(({ id, title, usedAt }) => ({
        hint: format.format(usedAt),
        id,
        text: toLine(title),
      })),
    );
  }
}
