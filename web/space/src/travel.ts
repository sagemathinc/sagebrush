// TimeTravel of a person's own space on this page (/space/?file=...): the same history and panel as the space has beside a
// chat (web/agents/page/space-view.ts), over the whole view. What keeps and shows it is fetched as it's first needed.
import { ownHistory } from "../../timetravel/own-files.ts";
import { spaceLook } from "../../timetravel/space-look.ts";
import { textHistory } from "../../timetravel/text-history.ts";
import type { Own } from "./files.ts";
import { checkSpace } from "./read.ts";

export function travel(own: Own, o: {
  root: HTMLElement; button: HTMLButtonElement; say(text: string): void;
  /** whether the file can be written in now, or why not */
  may(): true | string;
  /** the file's space shown again */
  load(): Promise<void>;
  /** the panel is over the view, or gone */
  shown(on: boolean): void;
}): { close(): Promise<void> } {
  let panel: HTMLElement | null = null;
  const tt = textHistory({
    module: "/agents/timetravel.js", name: own.path.split("/").pop()!, say: o.say,
    ...ownHistory(() => own.ws, () => own.fid),
    text: () => own.text, may: o.may, space: () => spaceLook(own.path),
    // (changed elsewhere since it was opened here: a version too, and shown)
    settled: async () => { if (o.may() === true && await own.again()) { tt.came(own.text); await o.load(); } },
    async revert(text) {
      checkSpace(JSON.parse(text));
      try { await own.put(text); }
      catch (e) {
        if ((e as { code?: string }).code !== "conflict") throw e;
        const changed = await own.again();
        if (changed === null) throw e;
        // (what was put there meanwhile is a version before this one)
        if (changed) tt.came(own.text);
        await own.put(text);
      }
      await o.load();
    },
    place: (p) => { panel = p; o.root.append(p); p.addEventListener("keydown", (e) => e.stopPropagation()); },
    shown: (on) => { o.shown(on); if (on) removeEventListener("keydown", keys, true), addEventListener("keydown", keys, true); else { removeEventListener("keydown", keys, true); o.button.focus(); } },
  });
  // (the space under the panel moves by no key)
  const keys = (e: KeyboardEvent) => { if (!panel?.contains(e.target as Node)) e.stopImmediatePropagation(); };
  own.wrote = (text) => { tt.typed(text); tt.flush(); };
  tt.opened(own.text);
  o.button.hidden = false;
  o.button.onclick = () => void tt.show(true);
  return { async close() { own.wrote = undefined; o.button.hidden = true; removeEventListener("keydown", keys, true); if (tt.shown) await tt.show(false); await tt.close(); } };
}
