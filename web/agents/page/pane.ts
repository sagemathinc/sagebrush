// The Agents page (web/agents/page.ts): the artifact pane, its tabs and its hosts' lives.
import { notebookPage } from "../../notebook-page";
import { goingToTrash, openedPane, paneShut, paneTab, shutPane, tabKey } from "./pane-tab";
import type { Thread } from "../../workspace/agent-chat/events";
import { artifactIcon, artifactIconName, artifactLabel } from "../../workspace/agent-chat/view";
import type { NotebookHost, NotebookUi } from "../notebook-artifact";
import type { DownloadFile } from "../notebook-whole";
import { applyPaneClasses, relayout } from "../layout";
import { entryUrl } from "../../workspace/entry-url";
import { locations } from "../../workspace/locations";
import { icon as panelIcon } from "../../workspace/files-toggle";
import { fileMark } from "./bookmark-files";
import { $, esc, toast } from "./dom";
import type { Released } from "./files";
import type { Leaving } from "../../workspace/my-files";
import { paneHeld } from "./first-paint";
import { hooks } from "./hooks";
import { closedHere, mountHost } from "./pane-hosts";
import { newestFirst } from "./art-times";
import { when } from "../../workspace/agent-chat/reader";
import { textWaits } from "./location-file";
import { FILES, fileBehind, fileMode, leaveFiles, openInHome, paneOf, placeRender, saveHome, shownFile, takeFront, toBack, toFront, toHomeable } from "./home";
import { fileOpened } from "./hooks";
import { HOSTS_FORGOTTEN, isHostChat, isNewHostChat } from "../../workspace/hostlink/sign-out";
import { atHost, oldForm } from "./location-file";
import { uiNext } from "./ui-flag";
import { current, save, session } from "./session";
import { moveTab, pinOnUse, pinTab, type TabArt } from "./tabs";
import { noteStale } from "./page-version";
import { sidebarPressed } from "./sidebar";
import { icon } from "../../workspace/icons";
import { fullscreen, headKey, hostAgents, hosts, openArtifact, setArtifactsPending, setFullscreen, setHeadKey, setOpenArtifact, workspace } from "./state";

// The pane: a head (tabs and buttons, redrawn when what it shows changes) and one host per artifact, kept while
// its thread is shown. A host is mounted once: full screen, a new artifact or another tab only hide or show it,
// so a notebook keeps its kernel, a running cell and its pending saves (the artifacts plan, BAP-1).
type Bar = Parameters<NotebookUi["bar"]>[0];
export type Host = {
  key: string;
  el: HTMLElement;
  body: string; // (a static host's content key: redrawn only when the artifact's body changes)
  copy: () => string;
  nb?: NotebookHost;
  /** A whiteboard's code: whether it runs, or has ("": it hasn't), and a Stop; `tab`: the frame's own answer to other
   *  tabs is by this (web/shell/presence.ts). */
  code?: () => { state: "" | "running" | "idle"; stop: () => void; tab?: string } | null;
  running: boolean;
  /** Changed by the agent while another tab was shown: its tab says so until it is shown. */
  changed?: boolean;
  flush?: () => Promise<void>;
  /** The page is about to load afresh: what is typed here saved first; whether nothing here would be lost. (Without
   *  it, flush says: rejected, something isn't saved.) */
  leave?: () => Promise<boolean>;
  /** Its last edit written, nobody asked and nothing closed: whether its file has all that's typed here (without it, `leave`
   *  says). */
  saved?: () => Promise<boolean>;
  /** Whether text here isn't in its file, now. */
  unsaved?: () => boolean;
  /** Closing: saved, or kept as a copy, or (false) neither, and then it stays (ART-C2/C4 r3). */
  release?: () => Promise<Released>;
  /** Its view ended. Text the person hasn't answered for stays kept, for the file's next view, unless `unkept`: they said
   *  to close without keeping it, or it's a sign-out. */
  dispose?: (unkept?: boolean) => Promise<void>;
  /** Its file is about to be renamed or moved (`to`: its path then, in the same place): everything typed written first,
   *  and no write of it left on its way; rejects, saying why, where something of it would be lost. */
  settle?: (to?: string) => Promise<void>;
  /** …and it wasn't, after all: written in again. */
  stay?: () => void;
  /** Its file is about to be moved, not by the person, who may be typing in it: it goes on there (`moved`), as it is.
   *  Answers once no write of it is on its way; false: one still is after a while, so it isn't to be moved now. */
  along?: () => void | Promise<boolean>;
  /** Whether the person is typing in it, or something typed isn't in its file yet. */
  typing?: () => boolean;
  /** The path of the file that what is typed here goes to, if that isn't its tab's: the copy it went on in. */
  beside?: () => string | null;
  /** Its file was moved in another tab: whether it can go on there as it is, what is typed in it too (`moved` is next). */
  goesAlong?: () => boolean;
  /** Its file is at `path` of the same place now: it stays, as it is, and says so (a notebook with a kernel started: its
   *  variables and the cells that run); false: it doesn't, and is opened anew there. */
  moved?: (path: string) => boolean;
  /** (an editor that has its file by its id) Its tab says where that file is now; false: it's gone, and another file has its
   *  name. */
  follow?: () => Promise<boolean>;
  /** Its file is at `path` of the place `place` now: let go, what isn't written yet handed to the view opened there. */
  handOver?: (place: string, path: string) => Promise<void>;
  /** After a failed close: what it kept frozen, as a file to download. */
  download?: () => DownloadFile | null;
  /** Its own bar (a warning, a refusal, with its actions): shown whenever it is the host shown, and only then (ART-C5). */
  bar: Bar;
  /** What's said there while it has none of its own. */
  notice?: Bar;
};
let paneThread: string | null = null;

export const hostKey = (threadId: string, artifactId: string) => `${threadId}\u0000${artifactId}`;

export function paneShell(pane: HTMLElement) {
  if (!pane.querySelector(":scope > .pane-head")) pane.innerHTML = `<div class="pane-head"></div><div class="pane-bar" hidden></div><div class="pane-body"></div>`;
  // (what a connected agent may do, for a file on its own with no side panel beside it: index.html's .bar-pane)
  if (!pane.querySelector(":scope > .bar-pane")) {
    const row = Object.assign(document.createElement("div"), { className: "bar-pane" });
    row.dataset.sbagSlot = "-1";
    pane.append(row);
  }
  return { head: $(".pane-head", pane), body: $(".pane-body", pane), bar: $(".pane-bar", pane) };
}

/** The bar of a host that could neither save nor keep a copy as its thread (or Home) was closed. */
const notClosed = (threadId: string, h: Host, why: string): Bar => ({
  kind: "refused",
  text: why,
  actions: [
    { label: "Try again", run: () => void closePaneOf(threadId) },
    // (the one rescue that needs no storage: the frozen content, downloaded)
    ...(h.download?.() ? [{ label: "Download a copy", run: () => saveDownload(h.download!()) }] : []),
    {
      label: "Close without keeping",
      run: () =>
        void (async () => {
          await h.dispose?.(true);
          if (hosts.get(h.key) === h) hosts.delete(h.key);
          h.el.remove();
          await closePaneOf(threadId);
        })(),
    },
  ],
});
/** A host that wouldn't go with its thread, as it is, to tab `id` of another (Home): its text stays the person's. */
export function moveHost(h: Host, to: string, id: string) {
  hosts.delete(h.key);
  h.key = hostKey(to, id);
  hosts.set(h.key, h);
  if (h.bar?.kind === "refused") h.bar = notClosed(to, h, h.bar.text);
}

// ---- notebooks that go on when their chat (or Home) is left (the next UI): one with an interpreter started stays as it
// is, hidden, its cells running on, and is there again with its variables when its place is shown. Only its own tab
// closed, its kernel stopped (Activity), or its chat deleted ends it. One without an interpreter is closed as any file.
export const goesOn = (h: Host) => { try { return uiNext() && !going.has(h) && !!h.nb?.kernel?.(); } catch { return false; } };
/** those being closed behind the chat shown, their last changes on the way to the file */
const going = new WeakSet<Host>();
/** when each was left, and how many of those not running a cell stay (each holds an interpreter's memory) */
const leftAt = new WeakMap<Host, number>();
// (a host runs four at once for one page: the one shown, and three behind, those that run a cell among them)
const MAX_IDLE = 4, MAX_ON_HOST = 3;
let again = 0;
/** files whose text is asked of their host (`why` empty), or didn't come: by the number of the event that has it */
const noText = new Map<string, { at: number; why: string }>();
const ownerOf = (k: string) => k.slice(0, k.indexOf("\u0000"));
// (a chat made on its host since has another id there)
const threadOf = (id: string): Thread | undefined => (id === FILES.id ? FILES : session.chat(id) ?? session.chat(hostAgents?.nowId(id) ?? id) ?? undefined);
/** A chat was made on its host, and has another id there: the notebooks that go on beside it are that one's. */
export function chatMade(was: string, now: string) { for (const [k, h] of [...hosts]) if (ownerOf(k) === was && goesOn(h)) moveHost(h, now, k.slice(was.length + 1)); }
/** The file a host is of, as its chat has it now (a file renamed since has its new name). */
export function fileOf(k: string): { place: string; path: string } | null {
  const a = threadOf(ownerOf(k))?.artifacts.find((x) => x.id === k.slice(k.indexOf("\u0000") + 1));
  return a?.path ? { place: a.location ?? "browser", path: a.path } : null;
}
const sameFile = (a: ReturnType<typeof fileOf>, b: ReturnType<typeof fileOf>) => !!a && !!b && a.place === b.place && a.path === b.path;
/** The notebook of the file `key` is of, that goes on in another place. */
function elsewhere(key: string): Host | undefined {
  const f = uiNext() && !hosts.has(key) ? fileOf(key) : null;
  if (f) for (const [k, h] of hosts) if (h.nb && ownerOf(k) !== ownerOf(key) && goesOn(h) && sameFile(fileOf(k), f)) return h;
}
/** …taken here: one notebook, whichever chat shows it. (Its tab a kept one: the next file clicked doesn't close it.) */
export function takeOver(key: string): Host | undefined {
  const h = elsewhere(key);
  if (!h) return;
  const to = ownerOf(key), id = key.slice(to.length + 1), t = threadOf(to), a = t?.artifacts.find((x) => x.id === id) as TabArt | undefined;
  moveHost(h, to, id);
  if (t && a?.preview) { delete a.preview; if (t === FILES) saveHome(); else save(); }
  return h;
}
/** Whether a cell runs in the notebook of a tab: here, or where it goes on. */
const runsIn = (key: string) => (hosts.get(key) ?? elsewhere(key))?.running ?? false;
/** The notebooks with an interpreter started, shown or not: what Activity lists. */
export function runningNotebooks(): { key: string; thread: string; id: string; title: string; path: string; location?: string; running: boolean; host?: string; kernel?: string; h: Host }[] {
  return [...hosts].flatMap(([key, h]) => {
    const n = goesOn(h) ? h.nb!.kernel() : null, id = key.slice(key.indexOf("\u0000") + 1), a = threadOf(ownerOf(key))?.artifacts.find((x) => x.id === id);
    return n && a ? [{ key, thread: ownerOf(key), id, title: a.title, path: a.path ?? "", ...(a.location ? { location: a.location } : {}), running: n.running, ...(n.host ? { host: n.host, kernel: n.id } : {}), h }] : [];
  });
}
/** A cell of a host's notebook started, or the last one stopped. */
export function ranOrStopped(h: Host, on: boolean) {
  h.running = on;
  setHeadKey("");
  // (behind another chat it's from now on that it only waits)
  if (h.key.startsWith(`${paneOf().id}\u0000`)) renderArtifacts(); else { if (!on) leftAt.set(h, Date.now()); trim(); }
  for (const f of hooks.notebooks) f();
}
/** Its interpreter started or ended, whoever did it. */
export function kernelChanged() { trim(); for (const f of hooks.notebooks) f(); }
async function letGo(h: Host) {
  if (going.has(h)) return;
  going.add(h);
  const r: Released = h.release ? await h.release().catch((e) => ({ ok: false as const, why: String((e as Error)?.message ?? e) })) : { ok: true };
  going.delete(h);
  if (hosts.get(h.key) !== h) return;
  const here = ownerOf(h.key) === paneOf().id;
  // (it could neither save nor keep a copy: it stays, its bar says so where it's shown)
  if (r.ok) { hosts.delete(h.key); h.el.remove(); } else h.bar = notClosed(ownerOf(h.key), h, r.why);
  // (its chat shown again meanwhile: the notebook opened anew there)
  if (here) { setHeadKey(""); renderArtifacts(); }
  for (const f of hooks.notebooks) f();
}
/** Those whose chat is gone, or whose interpreter has ended, are closed, as any file behind another chat is; of those that
 *  only wait, the ones left longest ago once there are many, never one that runs a cell. (Not in the midst of a chat being left: its own are closed
 *  or go on by releaseHosts.) */
function trim() {
  if (!uiNext()) return;
  const here = paneOf().id, behind = [...hosts].filter(([k, h]) => h.nb && ownerOf(k) !== here);
  const idle = behind.filter(([k, h]) => threadOf(ownerOf(k)) && goesOn(h) && !h.nb!.isRunning()).sort((a, b) => (leftAt.get(b[1]) ?? 0) - (leftAt.get(a[1]) ?? 0));
  const n = new Map<string, number>(), on = (h: Host) => h.nb!.kernel()?.host ?? "", more = (w: string) => { n.set(w, (n.get(w) ?? 0) + 1); return n.get(w)!; };
  for (const [, h] of behind) if (on(h) && h.nb!.isRunning()) more(on(h));
  const many = idle.filter(([, h]) => more(on(h)) > (on(h) ? MAX_ON_HOST : MAX_IDLE));
  const close = [...behind.filter(([k, h]) => threadOf(ownerOf(k)) && !goesOn(h) && leftAt.has(h)), ...many];
  for (const [k, h] of behind) if (!threadOf(ownerOf(k))) void letGo(h);
  for (const [, h] of close) if (!h.unsaved?.()) void letGo(h);
  // (what its last cell wrote is still being saved: looked at again when it may be)
  clearTimeout(again);
  if (close.some(([, h]) => h.unsaved?.())) again = window.setTimeout(trim, 1000);
}
/** Signed out: nothing of the hosts' stays, a notebook of one whose chat isn't found any more included (one left as its
 *  chat was being made there is still under the chat's first id). This browser's own files are closed as ever. */
if (typeof window !== "undefined") window.addEventListener(HOSTS_FORGOTTEN, () => {
  for (const [k, h] of [...hosts]) if (h.nb && (isHostChat(ownerOf(k)) || isNewHostChat(ownerOf(k)))) {
    if (!k.slice(k.indexOf("\u0000") + 1).startsWith("machine:")) { void letGo(h); continue; }
    void h.dispose?.(true);
    hosts.delete(k);
    h.el.remove();
  }
});
/** A chat is about to be deleted: its notebooks' running cells stopped if the person says so, and all of them closed. */
export async function mayEndThread(threadId: string): Promise<boolean> {
  if (!(await mayStopRunning([...hosts].filter(([k, h]) => ownerOf(k) === threadId && h.nb?.isRunning())))) return false;
  if (await releaseHosts(threadId)) return true;
  // (shown, its bar says so)
  if (paneOf().id !== threadId) toast("The chat wasn't deleted: a notebook beside it has changes that couldn't be saved. Open the chat to see to them.", 8000);
  return false;
}

/** Close every host of a thread: each saves, or keeps what it couldn't save as a copy, then goes (notebooks stopped,
 * editors destroyed). One that could do neither stays, shown, with its own bar: Try again, or Close without keeping.
 * True when all have gone. `left`: the thread is only left: its notebooks go on (goesOn). */
export async function releaseHosts(threadId: string | null, left = false): Promise<boolean> {
  if (!threadId) return true;
  const all = [...hosts].filter(([k]) => k.startsWith(threadId + "\u0000")), stay = left ? all.filter(([, h]) => goesOn(h)) : [], mine = all.filter((x) => !stay.includes(x));
  for (const [, h] of stay) { leftAt.set(h, Date.now()); h.nb!.hidden(true); h.el.hidden = true; h.flush?.().catch(() => {}); }
  let kept: [string, Host] | null = null;
  await Promise.all(
    mine.map(async ([k, h]) => {
      const r: Released = h.release ? await h.release().catch((e) => ({ ok: false as const, why: String((e as Error)?.message ?? e) })) : { ok: true };
      if (r.ok) {
        if (hosts.get(k) === h) hosts.delete(k);
        h.el.remove();
        return;
      }
      kept = [k, h];
      h.bar = notClosed(threadId, h, r.why);
    }),
  );
  if (!kept) return true;
  const [k] = kept as [string, Host];
  if (paneOf().id === threadId) {
    setOpenArtifact(k.slice(threadId.length + 1)); toFront(threadId);
    renderArtifacts();
  }
  return false;
}

const openHere = () => [...hosts.values()].flatMap((h) => { const f = fileOf(h.key); return f?.place === "browser" ? [{ h, path: f.path }] : []; });
/** The paths of this browser's files that this page has open, in any chat. */
export const openFiles = (): string[] => openHere().map((x) => x.path);
/** This browser's copies are about to be deleted (web/workspace/my-files.ts): every file of this browser's open here, in
 *  whichever chat, let go of: saved, or kept in a copy; its text stays to be read until `over`, and then the pane is drawn
 *  anew. `files`: their paths; `left`: those that couldn't be. */
export function letFilesGo(over: Promise<void>): Leaving {
  const open = openHere();
  const gone: Host[] = [];
  const left = Promise.all(open.map(async ({ h, path }) => {
    going.add(h);
    const r: Released = h.release ? await h.release().catch((e) => ({ ok: false as const, why: String((e as Error)?.message ?? e) })) : { ok: true };
    going.delete(h);
    if ("why" in r) h.bar = notClosed(ownerOf(h.key), h, r.why); else gone.push(h);
    return r.ok ? [] : [path];
  })).then((l) => l.flat());
  void Promise.all([over, left]).then(() => {
    for (const h of gone) if (hosts.get(h.key) === h) { hosts.delete(h.key); h.el.remove(); }
    setHeadKey("");
    renderArtifacts();
    for (const f of hooks.notebooks) f();
  });
  return { files: open.map((x) => x.path), left };
}

/** A file whose view had nothing to show, drawn anew. */
export function mountAnew(h: Host) {
  h.dispose?.();
  hosts.delete(h.key);
  h.el.remove();
  setHeadKey("");
  renderArtifacts();
}

/** A file downloaded from text (a Blob and an <a download>): works where the workspace can't store anything. */
export async function saveDownload(f: DownloadFile | null) {
  if (!f) return;
  let text: string, but = "";
  if (typeof f.text === "string") text = f.text;
  else {
    try { ({ text, but } = await f.text()); } catch (e) { return toast(`Not downloaded: ${String((e as Error)?.message ?? e).slice(0, 200)}`, 5000); }
  }
  const url = URL.createObjectURL(new Blob([text], { type: f.type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: f.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  if (but) toast(`Downloaded${but}`, 8000);
}

/** The pane of a thread closed, once each of its hosts has saved or kept its content. */
async function closePaneOf(threadId: string) {
  if (paneOf().id !== threadId) return;
  if (!(await releaseHosts(threadId, true)) || paneOf().id !== threadId) return;
  if (threadId !== FILES.id) shutPane(threadId);
  setOpenArtifact(null);
  setFullscreen(false);
  renderArtifacts();
}

/** The pane put away where it lies over the chat (a narrow window, or a file in full screen), for something in the chat that
 *  the person asked to see. Nothing is closed: its files stay among the tabs, with what was typed in them. The caller draws. */
export function uncoverChat(): boolean {
  if (fileMode) return false;
  // (nothing was over it: only what was on its way there is given up, full screen too, before its files are read)
  const h = shownHost(), was = toBack();
  if (openArtifact === null) { setFullscreen(false); return false; }
  const narrow = !uiNext() && matchMedia("(max-width: 900px)").matches;
  if (!was && !narrow && !fullscreen) return false;
  // (what was just typed is written now: a phone may put the page to sleep at any moment)
  void h?.flush?.().catch(() => {});
  if (narrow) setOpenArtifact(null);
  setFullscreen(false);
  return true;
}

/** The bar of the host shown: its own state, its actions only while it is still that host (ART-C5). */
export function renderBar(h: Host | undefined) {
  const bar = $("#artifacts .pane-bar");
  if (!bar) return;
  const b = h?.bar ?? h?.notice;
  // (it may name the file)
  bar.toggleAttribute("data-at-host", !!h?.el.hasAttribute("data-at-host"));
  if (!h || !b) {
    bar.hidden = true;
    bar.innerHTML = "";
    bar.className = "pane-bar"; // (no kind, no alert role, left from another host's bar: BAC-7)
    bar.removeAttribute("role");
    return;
  }
  bar.hidden = false;
  bar.className = `pane-bar ${b.kind}`;
  bar.setAttribute("role", "alert");
  bar.innerHTML = `<span>${esc(b.text)}</span>` + (b.actions ?? []).map((x, i) => `<button data-act="${i}">${esc(x.label)}</button>`).join("");
  for (const btn of bar.querySelectorAll<HTMLButtonElement>("[data-act]"))
    btn.onclick = () => {
      if (hosts.get(h.key) !== h || (h.bar ?? h.notice) !== b || shownHost() !== h) return;
      b.actions![Number(btn.dataset.act)].run();
    };
}
export const shownHost = () => hosts.get(hostKey(paneOf().id, shownFile() ?? ""));

/** Leave the thread shown (another thread, New chat): a running cell is stopped only if the person says so. Resolves
 * to whether it may be left, still the same thread then (ART-C6). */
export async function mayLeaveThread(): Promise<boolean> {
  leaving++;
  try { return await mayLeave(); } finally { leaving--; }
}
/** Not 0: the thread is being left, or the person asked whether it may be: where that goes isn't known yet. */
export let leaving = 0;
async function mayLeave(): Promise<boolean> {
  // (the next UI: Home shown is left first, its files saved, as a chat's are: page/home.ts)
  if (!(await leaveFiles())) return false;
  const from = current().id;
  if (!(await mayClosePane(from)) || current().id !== from) return false;
  // (its hosts close first: one that can't keep its content keeps the thread; meanwhile the thread is being left, so
  //  an agent's run its pane let go knows it was a switch, not a close (paneRun's `left`))
  return (await leaveHosts(from)) && current().id === from;
}
/** The thread (or Home, its files as one) being left while its hosts are let go (leaveHosts), else null. */
export let leavingThread: string | null = null;
/** A thread's or Home's hosts let go as it's left, its tabs kept: whether it may be left. `end`: the thread itself is gone. */
export async function leaveHosts(id: string, end = false): Promise<boolean> {
  leavingThread = id;
  try { return await releaseHosts(id, !end); } finally { leavingThread = null; }
}

/** Before a pane or thread closes: a running cell is stopped only if the person says so. */
export async function mayClosePane(threadId: string | null): Promise<boolean> {
  if (!threadId) return true;
  return mayStopRunning([...hosts].filter(([k, h]) => k.startsWith(threadId + "\u0000") && h.nb?.isRunning() && !goesOn(h)));
}
/** These hosts' running cells stopped, if the person says so (one tab closing, a pane or a thread). */
async function mayStopRunning(busy: [string, Host][]): Promise<boolean> {
  if (!busy.length) return true;
  // (the notebook's popups close first: a modal dialog is above them, in the top layer)
  for (const p of document.querySelectorAll<HTMLElement>(".sbnb-pop:not(dialog)")) p.hidden = true;
  const dlg = $<HTMLDialogElement>("#close-running");
  dlg.returnValue = "";
  dlg.showModal();
  const answer = await new Promise<string>((resolve) => dlg.addEventListener("close", () => resolve(dlg.returnValue), { once: true }));
  if (answer !== "stop") return false;
  for (const [, h] of busy) h.nb?.interrupt();
  return true;
}

// #1792: an artifact's tab closed (its ×, or a middle click), its host saved or kept first as when the pane closes: the
// next tab is shown, or the pane closes with the last. The artifact stays in the chat: its card there, the pane's All
// artifacts, or the agent's writing it again bring the tab back.
/** A chat's files closed in another tab of this browser: closed here as their ✕ would (saved first, or asked about); one
 *  running here stays, and is open again there. */
export function closedElsewhere(threadId: string) {
  if (fileMode) return;
  const t = current(), shut = t.closed ?? [];
  // (a preview tab the other took for its next file: one shown or worked in here stays, a kept tab from now on)
  for (const [k, a] of previewed) {
    if (!k.startsWith(`${threadId}\n`) || t.artifacts.some((x) => x.id === a.id)) continue;
    previewed.delete(k);
    if (a.id !== openArtifact && (a.preview || !hosts.has(hostKey(threadId, a.id)))) continue;
    const { preview: _, ...kept } = a;
    t.artifacts = [...t.artifacts, kept];
    save();
  }
  // (asked once for each close there: a tab that couldn't be closed stays, with its bar, and isn't asked again as the
  //  chat goes on)
  for (const k of tried) if (k.startsWith(`${threadId}\n`) && !shut.includes(k.slice(threadId.length + 1))) tried.delete(k);
  const here = shut.filter((id) => (id === openArtifact || hosts.has(hostKey(threadId, id))) && !tried.has(`${threadId}\n${id}`));
  const runs = here.filter((id) => hosts.get(hostKey(threadId, id))?.nb?.isRunning());
  if (runs.length) { t.closed = shut.filter((id) => !runs.includes(id)); save(); }
  for (const id of here) if (!runs.includes(id)) {
    const k = `${threadId}\n${id}`;
    tried.add(k);
    // (closed: opened again and closed there once more, it closes here again)
    void closeTab(threadId, id).then(() => { if (!hosts.has(hostKey(threadId, id))) tried.delete(k); });
  }
}
const tried = new Set<string>();
/** the tabs shown here that were previews when they were, by chat and artifact, as they are now */
const previewed = new Map<string, TabArt>();

/** Return to the file last shown in this chat. If it is gone or closed, take the last open tab.
 *  Null: none, or the person closed the panel there. */
export function lastOpen(t: Thread): string | null {
  if (paneShut(t.id)) return null;
  const closed = closedOf(t), id = paneTab(t.id);
  const available = (a: Thread["artifacts"][number]) => !closed.has(a.id) && !goingToTrash(a);
  const selected = id === undefined ? undefined : t.artifacts.find((a) => available(a) && tabKey(a) === id);
  if (selected) return selected.id;
  return t.artifacts.findLast(available)?.id ?? null;
}
export const closedOf = (t: Thread) => new Set((Array.isArray(t.closed) ? t.closed : []).filter((x): x is string => typeof x === "string"));
function reopenTab(t: Thread, id: string) {
  const c = closedOf(t);
  if (!c.delete(id)) return;
  t.closed = [...c];
  save();
}
// (a second click while one close asks or saves changes nothing: the host's release is shared, each step checks the
//  host is still this one, and a tab closed twice is closed once)
const STOP_WAIT_MS = 5000;
const TAB_COPY = { stillRunning: "A cell is still running in this notebook, so its tab stays open." } as const;
export async function closeTab(threadId: string, id: string) {
  if (paneOf().id !== threadId) return;
  const k = hostKey(threadId, id);
  // (text of the person's waits for a view of this tab's (its file moved while another was shown): shown first, so its
  //  close saves it, or asks)
  if (!hosts.has(k)) { const w = paneOf().artifacts.find((x) => x.id === id); if (w && textWaits(w)) { setOpenArtifact(id); toFront(threadId); renderArtifacts(); } }
  {
    const h = hosts.get(k);
    if (h?.nb?.isRunning()) {
      if (!(await mayStopRunning([[k, h]]))) return;
      // (Stop and close: the interrupt lands, at most a few seconds; a cell still running after that (one started after
      //  the person's answer, say an agent's, or one slow to stop) keeps the tab open, said: nothing is closed under it)
      for (const t = Date.now(); h.nb?.isRunning() && Date.now() - t < STOP_WAIT_MS; ) await new Promise((r) => setTimeout(r, 50));
      // (and a moment more: the notebook counts a cell queued or running as it is drawn, a beat after, so a run asked
      //  for just after the stop is counted before it is judged)
      await new Promise((r) => setTimeout(r, 150));
      if (paneOf().id !== threadId || hosts.get(k) !== h) return;
      if (h.nb?.isRunning()) { toast(TAB_COPY.stillRunning, 6000); return; }
    }
    if (paneOf().id !== threadId || hosts.get(k) !== h) return;
    if (h) {
      // (release freezes a notebook and ends its runs before it awaits anything: no cell starts while it saves)
      const r: Released = h.release ? await h.release().catch((e) => ({ ok: false as const, why: String((e as Error)?.message ?? e) })) : { ok: true };
      if (!r.ok) {
        if (hosts.get(k) !== h) return; // (replaced or gone meanwhile: its refusal has nothing to show on)
        // (it could neither save nor keep a copy: it stays, shown, with its bar, as on the pane's close)
        h.bar = {
          kind: "refused",
          text: r.why,
          actions: [
            { label: "Try again", run: () => void closeTab(threadId, id) },
            ...(h.download?.() ? [{ label: "Download a copy", run: () => saveDownload(h.download!()) }] : []),
            { label: "Close without keeping", run: () => void (async () => { await h.dispose?.(true); if (hosts.get(k) === h) hosts.delete(k); h.el.remove(); await closeTab(threadId, id); })() },
          ],
        };
        if (paneOf().id === threadId) { setOpenArtifact(id); toFront(threadId); renderArtifacts(); }
        return;
      }
      // (another host in its place meanwhile (the artifact opened again): that one stays, and so does its tab)
      if (hosts.has(k) && hosts.get(k) !== h) return;
    }
    // (the keyboard's place, as it is now that the saving is done and before anything is taken away: on the tab shown
    //  next, or the chat's All artifacts once the pane closes, if it was in the pane; elsewhere, it stays put)
    const hadFocus = document.activeElement instanceof HTMLElement && $("#artifacts").contains(document.activeElement);
    if (h) {
      if (hosts.get(k) === h) hosts.delete(k);
      h.el.remove();
    }
    if (paneOf().id !== threadId) return;
    const t = paneOf(), closed = closedOf(t);
    closed.add(id);
    t.closed = [...closed];
    // (a Home tab closed is gone from Home: its file stays in the files, a click there opens it again)
    if (t === FILES) { const i = FILES.artifacts.findIndex((x) => x.id === id); FILES.artifacts = FILES.artifacts.filter((x) => x.id !== id); FILES.closed = []; if (openArtifact === id) setOpenArtifact((FILES.artifacts[i] ?? FILES.artifacts[i - 1])?.id ?? null); saveHome(); renderArtifacts(); return; }
    save();
    if (openArtifact === id) {
      const i = t.artifacts.findIndex((x) => x.id === id);
      const next = t.artifacts.slice(i + 1).find((x) => !closed.has(x.id)) ?? t.artifacts.slice(0, Math.max(i, 0)).reverse().find((x) => !closed.has(x.id));
      setOpenArtifact(next?.id ?? null);
      if (!next) setFullscreen(false);
    }
    renderArtifacts();
    if (hadFocus) {
      const tab = openArtifact ? document.querySelector<HTMLElement>(`#artifacts [data-tab="${CSS.escape(openArtifact)}"]`) : null;
      const all = $(uiNext() ? "#arts-top" : "#all-arts-chat");
      (tab ?? (all.hidden ? null : all))?.focus();
    }
  }
}
/** #1792: everything this chat has produced, closed tabs included: a click opens it (its tab back). */
export function artifactBrowser() {
  const t = current(), closed = closedOf(t), shown = fileBehind() ? null : openArtifact;
  const dlg = Object.assign(document.createElement("dialog"), { className: "arts-dlg" });
  dlg.setAttribute("aria-labelledby", "arts-dlg-t");
  const h = Object.assign(document.createElement("h3"), { id: "arts-dlg-t", textContent: "Artifacts in this chat" });
  const list = Object.assign(document.createElement("div"), { className: "arts-list" });
  // (this browser's file, in the form its tab had before: its one tab is the other's)
  for (const { a: x, at } of newestFirst(t, t.artifacts.filter((a) => !(oldForm(a) && t.artifacts.some((b) => b.id === a.path))))) {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "arts-item" + (x.id === shown ? " on" : "") });
    b.dataset.art = x.id;
    b.toggleAttribute("data-at-host", atHost(x));
    const ai = Object.assign(document.createElement("span"), { className: "ai" });
    ai.append(icon(artifactIconName(x)));
    b.append(
      ai,
      Object.assign(document.createElement("span"), { className: "t", textContent: x.title }),
      Object.assign(document.createElement("small"), { textContent: [artifactLabel(x).replace(/&[a-z]+;|&#\d+;/g, ""), closed.has(x.id) ? "closed" : x.id === shown ? "shown" : "", when(at)].filter(Boolean).join(" · ") }),
    );
    b.onclick = () => { dlg.close(); if (current().id !== t.id) return; setOpenArtifact(x.id); fileOpened(t, x.id); renderArtifacts(); };
    list.append(b);
  }
  if (!t.artifacts.length) list.append(Object.assign(document.createElement("p"), { textContent: "Nothing yet: what the agent makes, and the files it opens, show here." }));
  const close = Object.assign(document.createElement("button"), { type: "button", textContent: "Close" });
  close.onclick = () => dlg.close();
  const menu = document.createElement("menu");
  menu.append(close);
  dlg.append(h, list, menu);
  // (the hosts forgotten while it's open: their files with them)
  const forgotten = () => { for (const b of list.querySelectorAll("[data-at-host]")) b.remove(); };
  window.addEventListener(HOSTS_FORGOTTEN, forgotten);
  dlg.addEventListener("close", () => { window.removeEventListener(HOSTS_FORGOTTEN, forgotten); dlg.remove(); }, { once: true });
  document.body.append(dlg);
  dlg.showModal();
  // (the first: the list opens at its top)
  list.querySelector<HTMLElement>(".arts-item")?.focus();
  list.scrollTop = 0;
}

export function renderArtifacts(liveOnly = false) {
  // (a press in the chat list holds the pane too: an artifact opening mid-press narrows the list (or collapses it), so the
  //  release would land elsewhere and the press make no click; it opens on the release, #18052)
  if (sidebarPressed) { setArtifactsPending(liveOnly ? "received" : true); return; }
  takeFront();
  const thread = paneOf();
  const pane = $("#artifacts");
  // (in a narrow window the chat may be in front of its file: page/home.ts)
  const a = fileBehind() ? undefined : thread.artifacts.find((x) => x.id === openArtifact);
  // (the next UI: Home's classes, its tab kept, the address following the place: page/home.ts)
  placeRender(a);
  for (const f of hooks.paneShown) f(a ?? null, liveOnly);
  if (!paneHeld(!!a)) applyPaneClasses(a, fullscreen);
  relayout(); // (the columns re-clamped for the pane now shown or gone: an agent's own open too)
  if (paneThread !== thread.id) {
    void releaseHosts(paneThread, true);
    paneThread = thread.id;
  }
  const { head, body } = paneShell(pane);
  if (!a) {
    trim();
    for (const h of hosts.values()) { if (h.nb) h.nb.hidden(true); else h.el.hidden = true; if (fileBehind()) h.flush?.().catch(() => {}); }
    setHeadKey("");
    renderBar(undefined);
    return;
  }
  if ((a as TabArt).preview || previewed.has(`${thread.id}\n${a.id}`)) previewed.set(`${thread.id}\n${a.id}`, a);
  if (thread !== FILES) openedPane(thread.id, tabKey(a));
  // (shown again: its tab is back, #1792)
  reopenTab(thread, a.id);
  const closed = closedOf(thread);
  // (the tab shown is seen: its "changed" mark goes. A notebook that goes on in another chat is taken here first, so its
  //  tab says that it runs)
  const seenHost = hosts.get(hostKey(thread.id, a.id)) ?? takeOver(hostKey(thread.id, a.id));
  if (seenHost) seenHost.changed = false;
  trim(); // (after that: the one opened here isn't among those left behind)
  // the head: tabs (a dot on its icon for a running notebook, and for one the agent changed behind another: neither changes
  // the tab's size), copy, full screen, close
  const hk = JSON.stringify([thread.id, thread.artifacts.map((x) => [x.id, x.title, x.path, x.location, runsIn(hostKey(thread.id, x.id)), hosts.get(hostKey(thread.id, x.id))?.changed ?? false, closed.has(x.id), !!(x as TabArt).preview]), a.id, fullscreen]);
  if (hk !== headKey) {
    setHeadKey(hk);
    // (a tab and its ×, #1792: closed ones aren't shown, the one shown always is)
    const visible = thread.artifacts.filter((x) => x.id === a.id || !closed.has(x.id));
    const seen = new Set<string>(), twice = new Set<string>();
    for (const x of visible) { if (seen.has(x.title)) twice.add(x.title); seen.add(x.title); }
    const tabs = visible
      .map((x) => {
        const run = runsIn(hostKey(thread.id, x.id));
        const changed = hosts.get(hostKey(thread.id, x.id))?.changed;
        const on = x.id === a.id ? " on" : "";
        // (the next UI: a preview tab (a single click in Files), its title in italics, the next single click there
        //  replaces it; every tab dragged into another order)
        const pv = uiNext() && (x as TabArt).preview ? " preview" : "";
        const drag = uiNext() ? ` draggable="true" data-drag="${esc(x.id)}"` : "";
        // (two tabs of one name: where each file lies, on hover and to a screen reader, its close button's too)
        const at = x.location ?? "browser", where = twice.has(x.title) && x.path ? `${locations().find((l) => l.id === at)?.label ?? at} · ${x.path}` : "";
        const label = where ? `${x.title} · ${where}` : x.title;
        const hint = [where, pv && "Preview: the next file you click in Files opens here instead. Double-click to keep it open."].filter(Boolean).join("\n");
        const name = where ? ` aria-label="${esc(label)}${run ? " · running" : ""}${changed ? " · changed" : ""}"` : "";
        return `<span class="tab-wrap${on}${pv}"${drag}${atHost(x) ? " data-at-host" : ""}><button class="tab${on}${pv}" data-tab="${esc(x.id)}"${name}${hint ? ` title="${esc(hint)}"` : ""}><span class="tab-ic${run ? " runs" : changed ? " new" : ""}"${run || changed ? ` title="${run ? "Running" : "Changed"}"` : ""}>${artifactIcon(x)}</span> ${esc(x.title)}${run ? `<span class="tab-running vh"> · running</span>` : ""}${changed ? `<span class="tab-changed vh"> · changed</span>` : ""}</button><button class="tab-x" type="button" data-close="${esc(x.id)}" title="${where ? `Close ${esc(where)}` : "Close"}" aria-label="Close ${esc(label)}">×</button></span>`;
      })
      .join("");
    // (the control that had the focus has it again after the head is redrawn: a tab, copy, full screen or close, BAC-6)
    const had = document.activeElement instanceof HTMLElement && head.contains(document.activeElement) ? document.activeElement : null;
    const refocus = had ? (had.dataset.tab !== undefined ? `[data-tab="${CSS.escape(had.dataset.tab)}"]` : had.dataset.close !== undefined ? `[data-close="${CSS.escape(had.dataset.close)}"]` : had.id ? `#${had.id}` : null) : null;
    // (the next UI: Home's own corner button for the sidebar, where it is hidden; this chat's ☰ is the header's "☰
    //  Artifacts (n)"; Home has no full screen (hiding the sidebar is that), and beside a chat a file of this browser's
    //  opens in Home at full width (⇱), anything else keeps full screen: the prototype's A9)
    const full = `<button class="icon" id="full" title="${fullscreen ? "Exit full screen" : "Full screen"}">${fullscreen ? "⤡" : "⤢"}</button>`;
    // (the next UI, as the prototype's pane head: the tabs, then ⇱ (this browser's file, to Home at full width) or ⤢,
    //  and ✕; each file's own head under it has Copy address, and its view its own File menu)
    // (more tabs than fit: the bar stays as it was scrolled, and a tab newly shown is all in sight, its ✕ too)
    const along = head.querySelector(".tabs")?.scrollLeft ?? 0, shownWas = head.querySelector<HTMLElement>(".tab.on")?.dataset.tab;
    // Reserve Open's width before scrolling the selected tab into view, while stat is pending.
    const localNotebook = a.kind === "notebook" && a.path && !a.location;
    const openLink = `<a class="open-full${localNotebook ? " notebook-link" : ""}" id="open-main" target="_blank" rel="noopener" hidden title="Open in Sagebrush, in a new tab">Open ↗</a>`;
    head.innerHTML = uiNext()
      ? (fileMode ? `<button class="sb-side-toggle" id="pane-side" title="Show the sidebar" aria-label="Show the sidebar"></button>` : "") +
        `<div class="tabs">${tabs}</div><span id="mark-file"></span>` +
        (localNotebook ? openLink : "") +
        (fileMode ? "" : toHomeable(a) ? `<button class="icon" id="to-home" title="Open in Home, on its own at full width">⇱</button>` : full) +
        // (also over the chat it was opened from, on a phone: index.html)
        ($("#new-top").outerHTML.replace('id="new-top"', 'id="pane-new"')) +
        `<button class="icon" id="close" title="Close">✕</button>`
      : `<div class="tabs">${tabs}</div>` +
        `<button class="icon" id="all-arts" title="All artifacts in this chat">☰</button>` +
        openLink +
        `<button class="icon" id="copy" title="Copy">⧉</button>` +
        full +
        `<button class="icon" id="close" title="Close">✕</button>`;
    const mark = head.querySelector("#mark-file"), markB = mark && fileMark(a);
    if (markB) mark.replaceWith(markB); else mark?.remove();
    const bar = head.querySelector<HTMLElement>(".tabs"), shown = bar?.querySelector<HTMLElement>(".tab-wrap.on");
    if (bar && shown && bar.scrollWidth > bar.clientWidth) {
      const from = shown.offsetLeft - bar.offsetLeft;
      bar.scrollLeft = shownWas === a.id ? along : Math.max(Math.min(along, from), from + shown.offsetWidth - bar.clientWidth);
    }
    for (const t of head.querySelectorAll<HTMLButtonElement>("[data-tab]")) {
      t.onclick = () => (setOpenArtifact(t.dataset.tab!), fileOpened(thread, t.dataset.tab!), renderArtifacts());
      // (a double click on a preview's tab keeps it)
      if (uiNext()) t.ondblclick = () => pinTab(thread, t.dataset.tab!);
      // (a middle click closes it, as a browser's tab; its mousedown doesn't start the page's autoscroll)
      t.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };
      t.onauxclick = (e) => { if (e.button === 1) { e.preventDefault(); void closeTab(thread.id, t.dataset.tab!); } };
    }
    for (const x of head.querySelectorAll<HTMLButtonElement>("[data-close]")) x.onclick = () => void closeTab(thread.id, x.dataset.close!);
    head.querySelector<HTMLButtonElement>("#all-arts")?.addEventListener("click", () => artifactBrowser());
    if (fileMode) { const b = $("#pane-side", head); b.replaceChildren(panelIcon()); noteStale(b); b.onclick = () => $("#menu").click(); }
    head.querySelector<HTMLButtonElement>("#to-home")?.addEventListener("click", () => void openInHome(a));
    // (tabs dragged into another order, kept with the place: the left half of a tab is before it, the right half after
    //  it, so a tab can go last too)
    for (const w of head.querySelectorAll<HTMLElement>("[data-drag]")) {
      w.addEventListener("dragstart", (e) => { e.dataTransfer?.setData("application/x-sb-tab", w.dataset.drag!); e.dataTransfer!.effectAllowed = "move"; w.classList.add("dragging");
        // (…or onto an agent in the chat list: its file open beside that one, page/drop-file.ts)
        const its = thread.artifacts.find((x) => x.id === w.dataset.drag);
        hooks.fileDrag?.carry(its?.path ? [{ place: its.location ?? "browser", path: its.path }] : null);
      });
      w.addEventListener("dragend", () => { w.classList.remove("dragging"); hooks.fileDrag?.carry(null); });
      const after = (e: DragEvent) => { const r = w.getBoundingClientRect(); return e.clientX > r.left + r.width / 2; };
      w.addEventListener("dragover", (e) => {
        if (!e.dataTransfer?.types.includes("application/x-sb-tab")) return;
        e.preventDefault();
        const a2 = after(e);
        w.classList.toggle("drop-after", a2); w.classList.toggle("drop-before", !a2);
      });
      w.addEventListener("dragleave", () => w.classList.remove("drop-before", "drop-after"));
      w.addEventListener("drop", (e) => {
        w.classList.remove("drop-before", "drop-after");
        const from = e.dataTransfer?.getData("application/x-sb-tab");
        if (!from || from === w.dataset.drag) return;
        e.preventDefault();
        moveTab(thread, from, w.dataset.drag!, after(e));
      });
    }
    // (Open: the artifact's file on its own page in Sagebrush, as the File menu opens it (web/workspace/entry-url.ts), in a
    //  new tab, so this page and its agent stay; found by the file's id when the head is drawn, and none for a file
    //  with no page of its own, #1614)
    const open = head.querySelector<HTMLAnchorElement>("#open-main");
    // (a file of another place (a.location) has no page of its own here: no Open, never the workspace file at that path)
    if (open && a.path && !a.location && workspace) {
      const ws = workspace;
      void ws.stat(a.path).then((e) => {
        const url = e && entryUrl(e);
        if (!e || !url || !open.isConnected || workspace !== ws) return;
        // On the site / is now Home, which opens ?nb in this same pane. The notebook
        // page lives at /notebook there and at / on builds with /agents/ separate.
        const local = a.kind === "notebook";
        if (local && (e.kind !== "notebook" || !e.ref)) return;
        const href = local ? notebookPage(e.ref!) : url;
        Object.assign(open, { href, hidden: false });
        open.setAttribute("aria-label", `Open ${a.title} in Sagebrush (a new tab)`);
        if (local) {
          const go = async (event: MouseEvent) => {
            if (event.type === "auxclick" && event.button !== 1) return;
            event.preventDefault();
            const nb = shownHost()?.nb;
            if (!nb || nb.reference() !== e.ref) return toast("This notebook isn't ready to open. Check that it's still in your files.");
            // Reserve the tab in the click. Send nothing through its address but the usual
            // reference, and only after this notebook's own editor has saved what is shown.
            const tab = window.open("about:blank", "_blank");
            if (!tab) return toast("Allow pop-ups for this site to open the notebook in a new tab.");
            tab.opener = null;
            if (!(await nb.saved().catch(() => false)) || nb.reference() !== e.ref || workspace !== ws || ws.closed || ws.others) {
              tab.close();
              return toast("The notebook couldn't be opened with your latest changes. Check that it's saved.");
            }
            if (!tab.closed) tab.location.replace(new URL(href, location.href).href);
          };
          open.onclick = go;
          open.onauxclick = go;
        }
      }, () => {});
    }
    head.querySelector<HTMLButtonElement>("#full")?.addEventListener("click", () => ((setFullscreen(!fullscreen)), renderArtifacts()));
    $("#close", head).onclick = async () => {
      if (!(await mayClosePane(thread.id)) || paneOf().id !== thread.id) return;
      await closePaneOf(thread.id);
    };
    const copy = head.querySelector<HTMLButtonElement>("#copy");
    if (copy) copy.onclick = () => {
      const h = hosts.get(hostKey(thread.id, openArtifact ?? ""));
      navigator.clipboard?.writeText(h?.copy() ?? "").then(() => toast("Copied"), () => toast("Couldn't copy"));
    };
    if (refocus) head.querySelector<HTMLElement>(refocus)?.focus();
  }
  // this artifact's host: mounted once; the others of this thread hidden (kept)
  const key = hostKey(thread.id, a.id);
  let h = hosts.get(key);
  // (its text isn't here: its host has it)
  const away = !!a.left && !a.path, not = away ? noText.get(`${thread.id}/${a.left}`) : undefined, words = not?.why ? `This file's text couldn't be loaded: ${not.why}` : "Loading…";
  if (away && !(not && (!not.why || Date.now() - not.at < 3000))) {
    const seq = a.left!, id = thread.id, k = `${id}/${seq}`;
    noText.set(k, { at: Date.now(), why: "" });
    void (hostAgents?.fill(id, seq) ?? Promise.resolve("that chat is no longer here")).then((why) => { if (why === null) noText.delete(k); else noText.set(k, { at: Date.now(), why }); if (current().id === id) renderArtifacts(); });
  }
  const staticBody = closedHere(a) ? "closed here" : a.path && workspace ? "" : away ? words : a.body;
  if (h && !h.nb && !h.dispose && h.body !== staticBody) {
    h.el.remove();
    hosts.delete(key);
    h = undefined;
  }
  if (!h) {
    const el = document.createElement("div");
    el.className = "pane-host";
    body.append(el);
    h = { key, el, body: staticBody, copy: () => a.body, running: false, bar: null };
    hosts.set(key, h);
    // (the next UI: a preview tab is kept once the person works in it)
    if (uiNext()) pinOnUse(key, a.id, el);
    mountHost(thread.id, away ? { ...a, kind: "markdown", body: words } : a, h);
  }
  for (const x of hosts.values()) {
    const show = x === h;
    if (x.nb) x.nb.hidden(!show);
    x.el.hidden = !show;
    if (!show) x.flush?.().catch(() => {});
  }
  renderBar(h);
}

