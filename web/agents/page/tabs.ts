// The next UI's tabs of a place (Home's, or a chat's pane), as VS Code has them (the Agents prototype's page.ts
// openAddress, dropPreview, pinTab and moveTab): a single click in the Files tree opens its file in the preview tab, its
// title in italics, which the next single click replaces; a double click, an edit, a Run, or a double click on its tab
// keeps it, a normal tab. Tabs are dragged into another order, kept with the place.
import { pickTab, tabKey } from "./pane-tab";
import type { Artifact, Thread } from "../../workspace/agent-chat/events";
import type { Released } from "./files";
import { fileOpened } from "./hooks";
import { FILES, fileMode, goHome, paneOf, saveHome } from "./home";
import { goesOn, hostKey, renderArtifacts } from "./pane";
import { save, session } from "./session";
import { delegateUi, hosts, openArtifact, setHeadKey, setOpenArtifact } from "./state";
import { uiNext } from "./ui-flag";

/** How a file is opened: a preview tab (the tree's single click), or kept (`pin`: a double click); `agent`: by the chat's
 *  agent, not the person. */
export type TabHow = { preview?: boolean; pin?: boolean; agent?: boolean; notebookRef?: string };
/** A link names one notebook. Bind the tab actually opened, including a tab restored by path. An editor
 *  already mounted under that name would skip the identity check in mountNotebook, so refuse to reuse it. */
export const notebookLinks = new WeakMap<Artifact, string>();
export function bindNotebookLink(thread: Thread, a: Artifact, ref: string) {
  if (a.kind !== "notebook" || !a.path || a.location || hosts.has(hostKey(thread.id, a.id)))
    throw new Error("This tab can't open the notebook named by the link.");
  notebookLinks.set(a, ref);
}
/** Where a file the person opened goes: the chat (or Home's tabs) it was opened from. */
export type OpenInto = Thread;
const taskShown = () => uiNext() && !fileMode && delegateUi.showing() !== null;
/** The chat (or Home) shown now, for an open that answers later; Home while a task is shown (it has no pane of its own). */
export const openInto = (): OpenInto => (taskShown() ? FILES : paneOf());
/** Whether that chat is still there (not deleted meanwhile). */
export const stillThere = (t: OpenInto) => t === FILES || session.chat(t.id) === t;
/** Where a file the person opened goes now: `into`, else the place shown; a task shown is left for Home first. Null if
 *  it couldn't be left. */
export async function placeFor(into?: OpenInto): Promise<Thread | null> {
  if (taskShown() && (!into || into === FILES)) { await goHome(); return fileMode ? FILES : null; }
  return into ?? paneOf();
}
export type TabArt = Artifact & { preview?: boolean };
const keep = (t: Thread) => (t === FILES ? saveHome() : save());

/** `art` among `thread`'s tabs (already there: that one), shown if `thread` is the place shown. A preview (`how.preview`)
 *  takes the preview tab's place, that tab let go; a preview or a pinned one goes beside the tab shown, else last. */
export function addTab(thread: Thread, art: Artifact, how: TabHow = {}): Promise<void> {
  // (one at a time: the preview tab may take a moment to save and close; of single clicks meanwhile, the last one's file)
  const n = how.preview ? (lastClick.get(thread) ?? 0) + 1 : 0;
  if (n) lastClick.set(thread, n);
  const p = adding.then(async () => { if (!n || lastClick.get(thread) === n) await addTabNow(thread, art, how); });
  adding = p.catch(() => {});
  return p;
}
const lastClick = new WeakMap<Thread, number>();
let adding: Promise<void> = Promise.resolve();
async function addTabNow(thread: Thread, art: Artifact, how: TabHow) {
  let a = thread.artifacts.find((x) => x.id === art.id) as TabArt | undefined;
  // (beside a chat, a tab closed keeps its artifact with the chat (#1792): its file opened again from Files is a tab as a
  //  new one is, a single click's the preview tab, never a kept tab with the next click's added beside it)
  const back = !!a && uiNext() && (how.preview || how.pin) && Array.isArray(thread.closed) && thread.closed.includes(a.id);
  const added = !a || !!back;
  if (!a || back) {
    const was = a;
    a = was ?? ({ ...art } as TabArt);
    // (the tree's: beside the tab shown, or in the preview tab's place, that tab gone)
    let at = how.preview || how.pin ? thread.artifacts.findIndex((x) => x.id === openArtifact) + 1 : 0;
    // (two pages of this chat may each have had a preview tab: this one takes the place of one, any other is kept)
    const [old, ...more] = how.preview ? (thread.artifacts as TabArt[]).filter((x) => x.preview && x.id !== art.id).sort((x, y) => Number(y.id === openArtifact) - Number(x.id === openArtifact)) : [];
    for (const x of more) delete x.preview;
    if (old) {
      const i = thread.artifacts.indexOf(old);
      if (await dropPreview(thread, old)) at = thread.artifacts.includes(old) ? i + 1 : i;
    }
    const now = thread.artifacts.find((x) => x.id === art.id) as TabArt | undefined;
    // (one opened meanwhile, by another way: that one)
    if (now && now !== was) a = now;
    else {
      if (how.preview && uiNext()) a.preview = true; else delete a.preview;
      // (one closed: moved where a new one goes)
      if (now) { const j = thread.artifacts.indexOf(now); thread.artifacts.splice(j, 1); if (j < at) at--; }
      if (at > 0 && at <= thread.artifacts.length) thread.artifacts.splice(at, 0, a);
      else thread.artifacts.push(a);
    }
  } else if (a.preview && !how.preview) delete a.preview;
  if (how.notebookRef) bindNotebookLink(thread, a, how.notebookRef);
  // (in a chat that isn't the one shown: its tab open there again, as renderArtifacts does for the one shown)
  if (paneOf() !== thread && !how.agent && Array.isArray(thread.closed)) thread.closed = thread.closed.filter((x) => x !== a!.id);
  keep(thread);
  // (once it's among the tabs, where what follows the person's opens looks it up)
  if (!how.agent) fileOpened(thread, a.id, added);
  if (paneOf() !== thread) { if (!how.agent && thread !== FILES) pickTab(thread.id, tabKey(a)); return; }
  setOpenArtifact(a.id);
  setHeadKey("");
  renderArtifacts();
  if (uiNext()) document.body.classList.remove("nav-open");
}

/** The preview tab, let go for the next one: its view saved and closed, the tab gone (an agent's artifact stays, as a
 *  closed tab). False if it couldn't be saved: then it's kept, a normal tab. */
async function dropPreview(thread: Thread, old: TabArt): Promise<boolean> {
  const k = hostKey(thread.id, old.id), h = hosts.get(k);
  // (a notebook with an interpreter started isn't ended by a click on another file)
  if (h && goesOn(h)) { delete old.preview; return false; }
  if (h) {
    const r: Released = h.release ? await h.release().catch((e) => ({ ok: false as const, why: String((e as Error)?.message ?? e) })) : { ok: true };
    if (!r.ok) { delete old.preview; return false; }
    if (hosts.get(k) === h) hosts.delete(k);
    h.el.remove();
  }
  delete old.preview;
  if (old.turn_id) { const c = new Set(Array.isArray(thread.closed) ? thread.closed : []); c.add(old.id); thread.closed = [...c]; return true; }
  thread.artifacts = thread.artifacts.filter((x) => x !== old);
  if (Array.isArray(thread.closed)) thread.closed = thread.closed.filter((x) => x !== old.id);
  if (openArtifact === old.id && paneOf() === thread) setOpenArtifact(null);
  return true;
}

/** A preview tab kept (an edit, a Run, a double click on its tab, a double click in the tree): a normal tab. */
export function pinTab(thread: Thread, id: string) {
  const art = thread.artifacts.find((x) => x.id === id) as TabArt | undefined;
  if (!art?.preview) return;
  delete art.preview;
  keep(thread);
  setHeadKey("");
  if (paneOf() === thread) renderArtifacts();
}
/** The thread a host's key names (Home's, or a chat's). */
export const threadOfKey = (key: string): Thread | undefined => { const id = key.split("\u0000")[0]; return id === FILES.id ? FILES : session.chat(id) ?? undefined; };

/** A preview's host kept once the person works in it: an edit (typing anywhere in it), a Run, a cell added. (The
 *  Markdown editor sends no `input`: files.ts and location-file.ts say its changes.) */
export function pinOnUse(key: string, id: string, el: HTMLElement) {
  const pin = () => { const t = threadOfKey(key); if (t) pinTab(t, id); };
  el.addEventListener("input", pin, true);
  el.addEventListener("click", (e) => { if ((e.target as Element | null)?.closest?.(".runb, [data-nb=runall], [data-nb=runstale], [data-nb=add], [data-nb=addtext], [data-a=addcode], [data-a=addmd]")) pin(); }, true);
  el.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) && (e.target as Element | null)?.closest?.(".sbnb")) pin(); }, true);
}

/** A tab dragged before (or after) another: the place's order, kept with it. */
export function moveTab(t: Thread, from: string, to: string, after = false) {
  const i = t.artifacts.findIndex((x) => x.id === from), j = t.artifacts.findIndex((x) => x.id === to);
  if (i < 0 || j < 0) return;
  const [x] = t.artifacts.splice(i, 1);
  t.artifacts.splice(t.artifacts.findIndex((y) => y.id === to) + (after ? 1 : 0), 0, x);
  keep(t);
  setHeadKey("");
  renderArtifacts();
}
