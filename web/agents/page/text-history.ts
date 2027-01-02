// TimeTravel of a text file in the pane (web/timetravel/): Markdown and code, of a place (location-file.ts) or this
// browser's (files.ts); a place's whiteboard, a space; and what the LaTeX editor's frame asks this page for its own (place-views.ts).
import { moreButton, textHistory, type TextHistory, type TextHistoryOptions } from "../../timetravel/text-history";
import { lastKept, ownHistory } from "../../timetravel/own-files";
import type { FileLocation } from "../../workspace/locations";
import { historiesMoved, historyLeft, historyNamed, historyOf } from "../notebook-chrome";
import { toast } from "./dom";
import { previewIn } from "./files";
import { driveHas } from "./host-drive";
import { openVersions } from "./host-versions";
import { earlierVersions } from "./my-files";
import { hostAgents, workspace } from "./state";

type Source = Pick<TextHistoryOptions, "key" | "ready" | "another" | "who" | "earlier" | "had" | "saved" | "mine" | "clearCheck">;
/** Where a file's history is, and who changed it, where that's known. `at`: its path, or what gives it as it is by now (a file
 *  that is moved while it's open). `fid`: this browser's file's identity; `follows`: its view stays with that file under another
 *  name (the LaTeX editor's). */
export function historySource(loc: Pick<FileLocation, "id" | "kind">, at: string | (() => string), fid?: () => string | undefined, follows = false): Source {
  const path = () => (typeof at === "string" ? at : at());
  if (loc.kind === "browser") {
    // (under the name it has by now)
    const versions = async () => { const id = fid?.(), now = id ? await workspace?.pathOfFile(id) : null; return earlierVersions(now?.ok ? now.path : path(), { toast: (t, u) => toast(t, u?.ms ?? 2500, u?.undo ? { label: "Undo", run: u.undo } : undefined), preview: previewIn }); };
    const clearCheck = async () => {
      const ws = workspace, id = fid?.(), its = async () => { const now = follows && id ? await ws?.pathOfFile(id) : null; return now?.ok ? now.path : path(); }, file = await ws?.stat(await its());
      if (!ws || ws.others || !id || file?.fid !== id) throw new Error("This file has moved or changed. Open it again before clearing history.");
      return async () => {
        const name = await its(), now = await ws.stat(name);
        if (workspace !== ws || ws.others || fid?.() !== id || now?.fid !== id || now.rev !== file.rev)
          throw new Error("This file has moved or changed. Open it again before clearing history.");
        return lastKept(ws, name, id);
      };
    };
    return { ...ownHistory(() => workspace, fid ?? (() => undefined), follows), clearCheck, saved: async (open) => { const show = await versions(); if (open) show?.(); return show && "Saved in Cloud: earlier versions…"; } };
  }
  const known = historiesMoved();
  return {
    saved: (open) => { const id = loc.id.startsWith("machine:") ? loc.id.slice("machine:".length) : "", abs = id && driveHas(id, path()); if (abs && open) openVersions(id, abs); return abs ? "In this host's saved folder: earlier versions…" : null; },
    key: (whose) => historyNamed(historyOf(loc.id, path()), whose),
    // Take the pending moves before yielding. A rename that closes this view will itself wait for this write.
    ready: async () => { await Promise.all([known, historiesMoved()]); },
    // (a host tells of its files and of its chats each by itself: the file's change may be heard of first)
    who: async () => {
      if (!loc.id.startsWith("machine:")) return null;
      const by = () => hostAgents?.wrote(loc.id.slice("machine:".length), path()) ?? null;
      let author = by();
      if (!author && hostAgents?.running().length) { await new Promise((r) => setTimeout(r, 1000)); author = by(); }
      return author ? { author, step: "after" } : null;
    },
  };
}
/** The ⋯ of a file whose versions its own page in a frame keeps and shows (a whiteboard of this browser's): `of` gives that
 *  page's TimeTravel, once it is there. */
export function travelMore(of: () => ((on?: boolean) => Promise<boolean>) | undefined): HTMLButtonElement {
  let shown = false;
  const module = new URL("./timetravel.js", import.meta.url).href, say = (t: string) => toast(t, 3000);
  const h = { get shown() { return shown; }, async show(on: boolean) { const f = of(); if (!f) return say("The whiteboard is still opening. Try again in a moment."); shown = await f(on); } };
  const b = moreButton(h, { module, say }, { button: "mode-toggle place-more", menu: "tmenu" });
  // (closed in the board itself, or opened there: as it is by now)
  const open = b.onclick!;
  b.onclick = async (ev) => { shown = (await of()?.()) ?? false; open.call(b, ev); };
  return b;
}
/** …and its ⋯ at the end of `head`, `box` the file's own view. */
export function fileHistory(head: HTMLElement, box: HTMLElement, src: Source, o: Pick<TextHistoryOptions, "name" | "text" | "may" | "revert" | "looks" | "source" | "board" | "space" | "settled" | "sure">): TextHistory & { more: HTMLButtonElement } {
  const module = new URL("./timetravel.js", import.meta.url).href, say = (t: string) => toast(t, 3000);
  let closed = false, panel: HTMLElement | undefined;
  const h = textHistory({
    ...src, ...o, module, say,
    // (after it: the head and the view stay side by side, as the page's styles know them)
    place: (p) => { if (!closed) { panel = p; box.after(p); } },
    shown: (on) => { if (closed) return; box.hidden = on; head.classList.toggle("tt-on", on); },
  });
  const more = moreButton(h, { module, say }, { button: "mode-toggle place-more", menu: "tmenu" });
  more.hidden = true;
  const space = document.createTextNode(" ");
  head.append(space, more);
  const close = h.close;
  return Object.assign(h, { more, close: () => {
    // The pane can be reused for a replacement before this history finishes writing.
    closed = true;
    space.remove(); more.remove(); panel?.remove();
    if (head.classList.contains("tt-on")) { box.hidden = false; head.classList.remove("tt-on"); }
    const p = close(); historyLeft(p); return p;
  } });
}
