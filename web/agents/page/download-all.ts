// The Agents page: all of this browser's files (My files) as one .zip, from the place's menu in Files. A window around
// the export the classic page's Storage panel has (workspace/export/entry.ts, a chunk of its own, loaded as it's asked
// for): it counts what's there and names what it has to leave out, then Save…. Closed, it's cancelled.
import { LIMITS, type Workspace, WorkspaceError } from "../../workspace/api";
import type { openExport, texNotSaved } from "../../workspace/export/entry";
import { TRASH } from "../../workspace/paths";
import { toast } from "./dom";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const at = (file: string) => new URL(`../${file}`, import.meta.url).href;
const why = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 300);

// (the window before this one's export, till it has stopped: one at a time in a page)
const CHECKING = "Checking…";
let last: Promise<void> = Promise.resolve();
/** `save`: what's open here saved first, the paths of what couldn't be. */
export function downloadAll(ws: Workspace, save: () => Promise<string[]>) {
  if (document.querySelector("dialog.sb-all-dlg")) return;
  const over = new AbortController(), box = el("div", { role: "status" }), unsaved = el("div", { hidden: true });
  const d = el("dialog", { className: "arts-dlg sb-all-dlg" }, el("h3", { textContent: "Download everything" }),
    el("p", { className: "note", textContent: "One .zip of all notebooks, boards, files and folders in this browser, as they are now. Chats, the Trash and earlier versions aren't in it." }), unsaved, box);
  d.addEventListener("close", () => { over.abort(); d.remove(); });
  document.body.append(d);
  d.showModal();
  box.textContent = "Saving what's open…";
  void (async () => {
    try {
      const left = await save();
      if (over.signal.aborted) return;
      if (left.length) {
        const one = left.length === 1;
        unsaved.append(el("p", { className: "warn", textContent: `Not all that was typed in ${one ? left[0] : "these files"} could be saved: the .zip has ${one ? "it" : "them"} as last saved.` }), ...(one ? [] : [el("ul", {}, ...left.map((p) => el("li", { textContent: p })))]));
        unsaved.hidden = false;
      }
      const m = (await import(/* @vite-ignore */ at("sagebrush-export.js"))) as { openExport: typeof openExport; texNotSaved: typeof texNotSaved };
      // (a .tex closed before its last save: its text is kept beside it, and only its opening puts it in)
      const kept = (await m.texNotSaved(ws).catch(() => [])).filter((p) => !left.includes(p));
      if (over.signal.aborted) return;
      if (kept.length) {
        const one = kept.length === 1;
        unsaved.append(el("p", { className: "warn", textContent: `What was last typed in ${one ? kept[0] : "these files"} isn't saved in ${one ? "it" : "them"} yet. Open ${one ? "it" : "each"} once and it is; the .zip has ${one ? "it" : "them"} as last saved.` }), ...(one ? [] : [el("ul", {}, ...kept.map((p) => el("li", { textContent: p })))]));
        unsaved.hidden = false;
      }
      box.textContent = CHECKING;
      await last;
      if (over.signal.aborted) return;
      // (it empties its box once it's cancelled or closed)
      new MutationObserver(() => { if (!box.hasChildNodes()) d.close(); }).observe(box, { childList: true });
      const run = m.openExport(ws, {
        say: (t) => toast(t, 6000), fail: (e) => toast(why(e), 8000), workerUrl: at("sagebrush-export-worker.js"), stamped() {}, site: location.host, app: "sagebrush", closed: over.signal,
        kit: { isMissing: (e) => e instanceof WorkspaceError && e.code === "missing", maxFileBytes: LIMITS.maxFileBytes, trash: TRASH },
      }, box);
      last = run.catch(() => {});
      await run;
      // (refused: another export of this page began meanwhile, an "Export again" say, whose window was closed)
      if (box.textContent === CHECKING) throw new Error("the last one hadn't stopped yet. Close this and try again.");
    } catch (e) {
      if (over.signal.aborted) return;
      box.replaceChildren(el("p", { className: "warn", textContent: `It couldn't be made: ${why(e)}` }), el("button", { type: "button", textContent: "Close", onclick: () => d.close() }));
    }
  })();
}
