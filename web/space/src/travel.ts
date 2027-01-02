// TimeTravel of a person's own space on this page (/space/?file=...): the same history and panel as the space has beside a
// chat (web/agents/page/space-view.ts), over the whole view. What keeps and shows it is fetched as it's first needed.
import { lastKept, ownHistory } from "../../timetravel/own-files.ts";
import { spaceLook } from "../../timetravel/space-look.ts";
import { textHistory } from "../../timetravel/text-history.ts";
import type { Own } from "./files.ts";
import { checkShown } from "./read.ts";

export function travel(own: Own, o: {
  root: HTMLElement; button: HTMLButtonElement; say(text: string): void;
  /** whether the file can be written in now, or why not */
  may(): true | string;
  /** the file's space shown again */
  load(): Promise<void>;
  /** the panel is over the view, or gone */
  shown(on: boolean): void;
}): { close(): Promise<void> } {
  let panel: HTMLElement | null = null, timer = 0;
  // (the page's own line for it is under the panel: said in that too, for a while)
  const note = Object.assign(document.createElement("p"), { className: "tt-note tt-said" });
  note.setAttribute("role", "alert");
  const say = (text: string) => {
    o.say(text);
    if (!panel || panel.hidden) return;
    note.textContent = text;
    panel.querySelector(".tt-bar")!.after(note);
    clearTimeout(timer);
    timer = window.setTimeout(() => note.remove(), 10_000);
  };
  const same = async () => {
    const now = await own.ws.stat(own.path);
    if (own.ws.others || !now || now.fid !== own.fid || now.rev !== own.rev) throw new Error("This file has moved or changed. Close TimeTravel and open it again before clearing history.");
  };
  const tt = textHistory({
    module: "/agents/timetravel.js", name: own.path.split("/").pop()!, say,
    ...ownHistory(() => own.ws, () => own.fid),
    text: () => own.text, may: o.may, space: () => spaceLook(own.path),
    // (changed elsewhere since it was opened here: a version too, and shown)
    settled: async () => {
      if (o.may() !== true || !await own.again()) return;
      tt.came(own.text);
      // (one that can't be shown: the space stays as it is there, and isn't saved over that)
      if (o.may() === true) await o.load().catch((e) => o.say(`The file was changed elsewhere and can't be shown: ${String(e?.message ?? e)}`));
    },
    clearCheck: async () => { await same(); return async () => { await same(); return lastKept(own.ws, own.path, own.fid); }; },
    async revert(text) {
      checkShown(JSON.parse(text));
      let was = own.text;
      try { await own.put(text); }
      catch (e) {
        if ((e as { code?: string }).code !== "conflict") throw e;
        const changed = await own.again();
        if (changed === null) throw e;
        // (what was put there meanwhile is a version before this one)
        if (changed) tt.came(was = own.text);
        await own.put(text);
      }
      // (not reverted, then the file isn't either)
      try { await o.load(); } catch (e) { await own.put(was); await o.load().catch(() => {}); throw e; }
    },
    place: (p) => { panel = p; o.root.append(p); p.addEventListener("keydown", (e) => e.stopPropagation()); },
    shown: (on) => { note.remove(); o.shown(on); if (on) removeEventListener("keydown", keys, true), addEventListener("keydown", keys, true); else { removeEventListener("keydown", keys, true); o.button.focus(); } },
  });
  // (the space under the panel moves by no key)
  const keys = (e: KeyboardEvent) => { if (!panel?.contains(e.target as Node)) e.stopImmediatePropagation(); };
  own.wrote = (text) => { tt.typed(text); tt.writing(text)(); };
  tt.opened(own.text);
  o.button.hidden = false;
  o.button.onclick = () => void tt.show(true);
  return { async close() { own.wrote = undefined; o.button.hidden = true; removeEventListener("keydown", keys, true); if (tt.shown) await tt.show(false); await tt.close(); } };
}
