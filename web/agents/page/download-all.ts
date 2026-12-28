// The Agents page: all of this browser's files (My files) as one .zip, from the place's menu in Files. A window around
// the export the classic page's Storage panel has (workspace/export/entry.ts, a chunk of its own, loaded as it's asked
// for): it counts what's there and names what it has to leave out, then Save…. Closed, it's cancelled.
import { LIMITS, type Workspace, WorkspaceError } from "../../workspace/api";
import type { NotSaved, openExport, texNotSaved } from "../../workspace/export/entry";
import { TRASH } from "../../workspace/paths";
import { sha256Hex } from "../../workspace/sha256-hex";
import { signedInHere } from "../../workspace/signed-in";
import { toast } from "./dom";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const at = (file: string) => new URL(`../${file}`, import.meta.url).href;
const why = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 300);

/** The id a file of this browser had in the LaTeX editor while it was known there by its name only (place-views.ts hello's
 *  `doc`): what was typed and not saved then is still kept under it. */
const older = async (path: string) => (await sha256Hex(new TextEncoder().encode(`${signedInHere() ?? ""}\0browser\0${path}`))).slice(0, 16);
/** What opening a .tex does with the text that isn't in it (export/kept.ts). */
const HOW: Record<NotSaved["how"], string> = {
  open: "Open it once and it is",
  ask: "Open it and choose which text to keep",
  several: "There's more than one text: open it and each is kept as a version in TimeTravel, to choose from there",
};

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
  const warn = (words: string, list: string[] = []) => { unsaved.append(el("p", { className: "warn", textContent: words }), ...(list.length ? [el("ul", {}, ...list.map((p) => el("li", { textContent: p })))] : [])); unsaved.hidden = false; };
  // (it empties its box once it's cancelled or closed)
  let running = false;
  new MutationObserver(() => { if (running && !box.hasChildNodes()) d.close(); }).observe(box, { childList: true });
  const start = async () => {
    try {
      running = false;
      unsaved.replaceChildren();
      unsaved.hidden = true;
      box.textContent = "Saving what's open…";
      const left = await save();
      if (over.signal.aborted) return;
      if (left.length) {
        const one = left.length === 1;
        warn(`Not all that was typed in ${one ? left[0] : "these files"} could be saved: the .zip has ${one ? "it" : "them"} as last saved.`, one ? [] : left);
      }
      box.textContent = CHECKING;
      const m = (await import(/* @vite-ignore */ at("sagebrush-export.js"))) as { openExport: typeof openExport; texNotSaved: typeof texNotSaved };
      // (a .tex closed before its last save: its text is kept beside it, and only its opening puts it in)
      const { files, whole } = await m.texNotSaved(ws, older).catch(() => ({ files: [], whole: false })), kept = files.filter((f) => !left.includes(f.path));
      if (over.signal.aborted) return;
      if (kept.length === 1) warn(`What was last typed in ${kept[0].path} isn't saved in it yet. ${HOW[kept[0].how]}; the .zip has it as last saved.`);
      else if (kept.length) warn("What was last typed in these files isn't saved in them yet; the .zip has them as last saved.", kept.map((f) => `${f.path}: ${HOW[f.how][0].toLowerCase()}${HOW[f.how].slice(1)}`));
      if (!whole) warn("Not everything could be checked: a .tex closed before its last save may have text that isn't in the .zip. Opening it shows that text.");
      await last;
      if (over.signal.aborted) return;
      running = true;
      const run = m.openExport(ws, {
        say: (t) => toast(t, 6000), fail: (e) => toast(why(e), 8000), workerUrl: at("sagebrush-export-worker.js"), stamped() {}, site: location.host, app: "sagebrush", closed: over.signal,
        kit: { isMissing: (e) => e instanceof WorkspaceError && e.code === "missing", maxFileBytes: LIMITS.maxFileBytes, trash: TRASH },
        // (all of it anew: what's open saved, and looked at again)
        again: () => void start(),
      }, box);
      last = run.catch(() => {});
      await run;
      // (refused: an export of this page that isn't this window's)
      if (box.textContent === CHECKING && running) throw new Error("the last one hadn't stopped yet. Close this and try again.");
    } catch (e) {
      if (over.signal.aborted) return;
      box.replaceChildren(el("p", { className: "warn", textContent: `It couldn't be made: ${why(e)}` }), el("button", { type: "button", textContent: "Close", onclick: () => d.close() }));
    }
  };
  void start();
}
