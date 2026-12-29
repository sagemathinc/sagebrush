// The Agents page (web/agents/page.ts): the sidebar's Files, the handle between its sections, and its toggle.
import { fileOpened } from "./hooks";
import type { Entry } from "../../workspace/api";
import { FILES_TAB } from "../../workspace/mode-switch";
import { icon as panelIcon } from "../../workspace/files-toggle";
import { entryUrl } from "../../workspace/entry-url";
import { mountBrowser } from "../../workspace/browser";
import { locations, type FileLocation, type LocationEntry } from "../../workspace/locations";
import { browserLocation } from "../../workspace/location-browser";
import { oneTab, openLocationFile } from "./location-file";
import { mountFilesTree } from "./files";
import { lockedWords } from "./locked";
import { SIGNED_IN_EVENT, SIGNED_IN_KEY } from "../../workspace/signed-in";
import { uiNext } from "./ui-flag";
import { $, toast, toastSure } from "./dom";
import { draftsPending, readDrafts } from "./drafts";
import { mayLeaveThread, renderArtifacts } from "./pane";
import { renderAll } from "./render";
import { current, isRunning, save, session, state } from "./session";
import { hasPlaces } from "./may-use";
import { askedNotebook, FILES, fileMode, leaveFiles, paneOf, saveHome, started } from "./home";
import { agentChosen } from "./linux-frame";
import { delegateUi, editor, hostAgents, pageAgent, pairing, setOpenArtifact, workspace } from "./state";
import { addTab, bindNotebookLink, type OpenInto, placeFor, type TabHow } from "./tabs";

// (the LaTeX editor, in builds that have it: web/build.ts's define)
declare const __SB_LATEX__: boolean | undefined;

// (to the files: the notebook page with its file browser shown, in this tab: coming back reconnects the agent by itself
//  while its grant lasts (#1620, agent-pair.ts reloadDecision).  Only while an agent's turn runs here, in a new tab, so
//  the turn's work in this page goes on; that tab is named so its way back to Agents returns here (mode-switch.ts
//  backToAgentsTab) rather than opening a second Agents page the agent would refuse.  Else the thread is left as New
//  chat leaves it (mayLeaveThread): its files' pending edits saved, a running cell stopped only if the person says so;
//  refused, this page stays and nothing is changed.  Admitted, the browser's own choice to show the files is set, then
//  the page left)
let leaving = false;
export async function toFiles() {
  if (pairing && pairing.state !== "closed" && state.threads.some((t) => isRunning(t))) {
    try { localStorage.setItem("sagebrush-files-sidebar", "1"); } catch {}
    // (opened in the click itself, so the browser allows it; refused anyway, this page stays and says so)
    const w = window.open("/", "_blank");
    if (w) { w.name = FILES_TAB; w.opener = null; }
    else toast("Your browser blocked the new tab for Files. Allow pop-ups for this site, or open it in a new tab yourself.", 6000);
    return;
  }
  if (leaving) return;
  leaving = true;
  try {
    if (!(await mayLeaveThread())) return;
    try { localStorage.setItem("sagebrush-files-sidebar", "1"); } catch {}
    location.assign("/");
  } finally {
    leaving = false;
  }
}
// (C1: the handle between Agents and Files: drag, or the arrow keys, set the Agents section's height in pixels, kept
//  in this browser and clamped to what the sidebar can hold)
export function mountSideSplit() {
  const nav = document.querySelector<HTMLElement>("nav.side")!, split = document.querySelector<HTMLElement>("#side-split"), agentsSec = document.querySelector<HTMLElement>("#side-agents");
  const KEY = "sb-side-agents-h";
  const setH = (px: number, keep = true) => {
    const max = Math.max(120, nav.clientHeight - 200);
    const h = Math.round(Math.min(max, Math.max(90, px)));
    nav.style.setProperty("--agents-h", `${h}px`);
    if (keep) try { localStorage.setItem(KEY, String(h)); } catch {}
  };
  try { const v = Number(localStorage.getItem(KEY)); if (v > 0) setH(v, false); } catch {}
  if (split && agentsSec) {
    split.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      split.setPointerCapture(e.pointerId);
      split.classList.add("drag");
      const top = agentsSec.getBoundingClientRect().top;
      const move = (ev: PointerEvent) => setH(ev.clientY - top);
      const up = () => { split.classList.remove("drag"); split.removeEventListener("pointermove", move); split.removeEventListener("pointerup", up); split.removeEventListener("pointercancel", up); };
      split.addEventListener("pointermove", move);
      split.addEventListener("pointerup", up);
      split.addEventListener("pointercancel", up);
    });
    split.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      setH(agentsSec.getBoundingClientRect().height + (e.key === "ArrowDown" ? 24 : -24));
    });
    split.addEventListener("dblclick", () => { nav.style.removeProperty("--agents-h"); try { localStorage.removeItem(KEY); } catch {} });
  }
}
let sideFiles: ReturnType<typeof mountBrowser> | null = null;
/** The sidebar's files drawn again (a file made elsewhere, Home's New), once they're mounted. */
export const refreshSideFiles = () => sideFiles?.refresh() ?? Promise.resolve();
let openAgain = () => {}, hears = false;
/** The files here are an account's, and it isn't signed in (workspace/signed-in.ts): said in their place, with the way back
 *  (`open`: lockedWords'). */
export function showLocked(on: boolean, open: () => void) {
  const box = $("#side-files-body");
  box.classList.toggle("locked", on);
  box.querySelector(".files-locked")?.remove();
  if (!on) return;
  openAgain = open;
  box.append(lockedWords(open));
  // (it stays in the address, for when they are open)
  if (askedNotebook !== null || /[?&](tex|code)=/.test(location.search)) toastSure("The file this link names can't be looked for: the files here are an account's.", 12_000);
  if (hears) return;
  hears = true;
  // (said anew once this page has read who is signed in here, or another tab has)
  const anew = () => box.querySelector(".files-locked")?.replaceWith(lockedWords(openAgain));
  addEventListener(SIGNED_IN_EVENT, anew);
  addEventListener("storage", (e) => { if (e.key === SIGNED_IN_KEY) anew(); });
}
/** Follow a copy after a move, never a replacement that took its name. Leave the ref in the address until the
 *  workspace opens, including over a sign-in. */
async function openCopy(w: NonNullable<typeof workspace>, ref: string) {
  const here = () => workspace === w && new URLSearchParams(location.search).get("nb") === ref;
  await started;
  if (!here()) return;
  try {
    const path = /^[\w-]{1,64}$/.test(ref) ? await w.pathOf("notebook", ref) : undefined;
    const e = path && await w.stat(path);
    if (!here()) return;
    const q = new URLSearchParams(location.search);
    q.delete("nb");
    history.replaceState(history.state, "", location.pathname + (q.size ? "?" + q : "") + location.hash);
    if (!e || e.kind !== "notebook" || e.ref !== ref) return toastSure("The notebook this link names isn't in this browser. It may have been deleted or belong to another account.", 12_000);
    if (e.trashed || e.path.startsWith("/Trash/")) return toastSure("The notebook this link names is in Trash.", 12_000);
    await openFromSide(e, "here", { notebookRef: ref });
  } catch {
    if (workspace === w) toastSure("This notebook couldn't be opened. Try opening it again from the shared page.", 12_000);
  }
}
/** A file named by the address (/?tex=<fid>, /?code=<fid>: workspace/entry-url.ts), opened in Home; the address is Home's then. */
async function openAsked(w: NonNullable<typeof workspace>) {
  const q = new URLSearchParams(location.search), fid = q.get("tex") ?? q.get("code");
  if (fid === null || !uiNext()) return;
  for (const k of ["tex", "code"]) q.delete(k);
  history.replaceState(history.state, "", location.pathname + (q.size ? `?${q}` : "") + location.hash);
  const at = await w.pathOfFile(fid).catch(() => null);
  // (not before the page has begun: it shows then what Home had open)
  await started;
  if (!at?.ok) {
    return toastSure(at?.why === "trashed" ? "The file this link names is in Trash." : at?.why === "ambiguous" ? "More than one file here has this link's address, so none was opened."
      : "The file this link names isn't among the files here: it was deleted, it's in another browser or another account, or you signed out here since the link was made. If you know its name, look in Files.", 12_000);
  }
  if (sideShows(at.entry)) return void (await openFromSide(at.entry, "here"));
  // (any other file, as a click in Files opens it: a place's, its text or what it is)
  const loc = locations().find((l) => l.id === "browser") ?? browserLocation(w, "This browser");
  await openLocationFile(loc, { path: at.path, kind: "file", size: 0, mtime_ms: 0, version: "" });
}
export function mountSideFiles() {
  if (sideFiles || !workspace) return;
  if (askedNotebook !== null) void openCopy(workspace, askedNotebook);
  else void openAsked(workspace);
  // (the next UI: the Files tree, every place's files (page/files.ts mountFilesTree); the classic UI: the file browser)
  if (uiNext()) return mountFilesTree($("#side-files-body"), { openEntry: (e, how, tab, into) => void openFromSide(e, how, tab, into), openLocation: (loc, e, tab, into) => openLocationFile(loc, e, undefined, tab, into), shows: (e) => sideShows(e) });
  sideFiles = mountBrowser($("#side-files-body"), {
    ws: workspace, heading: "This browser",
    open: (e, how) => void openFromSide(e, how),
    // (a file: Markdown and code files in the pane (the rest: the browser's own preview))
    openFile: (e, tab) => { if (!sideOpens(e)) return false; void openFromSide(e, tab ? "tab" : "here"); return true; },
    // (a click opens the file beside the chat, the .tex too (William, Dec 15: "SHOULD open the tex file as an artifact
    //  next to the chat"), before the LaTeX editor's own hook would take it to its page)
    openFileFirst: true,
    // (the next UI: a file of another location (Cloud, a machine) beside the chat too, in a tab of the pane)
    ...(uiNext() ? { openLocation: (loc: FileLocation, e: LocationEntry) => openLocationFile(loc, e) } : {}),
  });
}
const TEXT_KINDS: Record<string, string> = { md: "markdown", markdown: "markdown" };
const sideOpens = (e: Entry) => { const ext = (/\.([A-Za-z0-9]+)$/.exec(e.path)?.[1] ?? "").toLowerCase(); return e.kind === "notebook" || e.kind === "board" || (e.kind === "file" && (!!TEXT_KINDS[ext] || !!entryUrl(e))); };
/** Is it one the pane shows as this browser's own (a notebook, a board, Markdown, code, a .tex)? Else (a picture, a PDF,
 *  any other file) the next UI shows it as a place's file (page/location-file.ts). */
export const sideShows = (e: Entry) => sideOpens(e) && (e.kind !== "file" || !/\.tex$/i.test(e.path) || !!__SB_LATEX__);
/** A file opened from the sidebar: a notebook, Markdown or code file in the pane beside the chat (the chat and its agent
 *  stay as they are); anything else on its own page, in a new tab. `tab`: the next UI's preview or kept tab. `into`: the
 *  chat (or Home) it was opened from, where it goes even if another is shown by now; absent, the one shown. */
export async function openFromSide(e: Entry, how: "here" | "tab", tab: TabHow = {}, into?: OpenInto) {
  const url = entryUrl(e);
  const ext = (/\.([A-Za-z0-9]+)$/.exec(e.path)?.[1] ?? "").toLowerCase();
  // (a .tex: in the pane too, where this site has the LaTeX editor: the pane's tab is that editor, as for a .tex the agent
  //  wrote (mountPlaceTexFrame); elsewhere its own page, as before)
  const texHere = __SB_LATEX__;
  const code = e.kind === "file" && !!url && !TEXT_KINDS[ext] && (texHere || !/\.tex$/i.test(e.path));
  const inPane = how === "here" && workspace && (e.kind === "notebook" || e.kind === "board" || (e.kind === "file" && (TEXT_KINDS[ext] || code)));
  if (!inPane) { if (url) window.open(url, "_blank", "noopener"); return; }
  // (the next UI, A7: in the place shown: Home's tabs, or beside the chat shown, so its agent can be asked about it; a
  //  task's view has no pane of its own: Home)
  const thread = await placeFor(into);
  if (!thread) return;
  // (no copy of the file in the chat's record: the pane reads it from the workspace by its path (mountFile), and a
  //  large file kept in the record would overflow the browser's storage and stop the chat being saved)
  const body = e.kind === "notebook" ? "notebook" : "";
  const title = e.path.split("/").pop()!;
  const art: import("../../workspace/agent-chat/events").Artifact = e.kind === "notebook" ? { id: e.path, kind: "notebook", title, path: e.path, body, turn_id: "" } : e.kind === "board" ? { id: e.path, kind: "board", title, path: e.path, body: "board", turn_id: "" } : TEXT_KINDS[ext] ? { id: e.path, kind: "markdown", title, path: e.path, body, turn_id: "" } : { id: e.path, kind: "code", title, path: e.path, body, turn_id: "", lang: ext };
  // (the next UI: a tab as VS Code has it, a single click in Files a preview: page/tabs.ts)
  // (one tab of it, whichever way it was opened)
  const id = await oneTab(thread, e.path);
  if (uiNext()) return addTab(thread, thread.artifacts.find((a) => a.id === id) ?? art, tab);
  if (thread !== paneOf()) return;
  const old = thread.artifacts.find((a) => a.id === id);
  if (tab.notebookRef) bindNotebookLink(thread, old ?? art, tab.notebookRef);
  if (!old) {
    thread.artifacts.push(art);
    if (thread !== FILES) save();
  }
  if (thread === FILES) saveHome();
  fileOpened(thread, id);
  setOpenArtifact(id);
  renderArtifacts();
}
/** Whether somebody was chosen for this chat: an open model, Claude or Codex in the browser, a host's agent. A new chat
 *  asked for is never this one: its first message would go to them. */
const picked = (id: string) => !!pageAgent?.has(id) || !!agentChosen(id) || !!hostAgents?.has(id);
/** The chat shown, a first visit's own: this browser's only one, and nobody has used it yet: nothing said in it, no file,
 *  no agent, name or places of its own, and nothing in its box. */
export function shownUnused(): boolean {
  const t = state.threads.find((x) => x.id === state.current);
  return !!t && state.threads.length === 1 && !picked(t.id) && !hasPlaces(t.id) && !t.entries.length && !t.artifacts.length && !t.pinned && t.title === "New chat" && !(editor.value.trim() || (draftsPending.get(t.id) ?? readDrafts()[t.id] ?? "").trim());
}
// (a new chat asked for from the Files page's Agents section: the chat shown, if it is still empty (the first visit's
//  own fresh chat, say, with no draft in its composer and nobody chosen for it), rather than a second empty one beside it; `starting`: asked for
//  by the address the page opened with)
export const newFromFiles = (starting = false): void => {
  // (the next UI: Home shown is left for the chat first)
  if (fileMode) { void leaveFiles().then((ok) => { if (ok) newFromFiles(); }); return; }
  const id = current().id, draft = editor.value.trim() || (draftsPending.get(id) ?? readDrafts()[id] ?? "").trim();
  if (delegateUi.showing() === null && current().entries.length === 0 && !draft && !picked(id)) { setOpenArtifact(null); renderAll(); editor.focus(); return; }
  // (the next UI, as the page starts: made at once, with nothing open yet to leave, so the address never names the chat
  //  before it and Back goes to where the person came from)
  if (starting && uiNext()) { session.newThread(); setOpenArtifact(null); return; }
  $("#new").click();
};
// (the chat list's toggle, in its header and, while it is hidden, at the left of the top bar: hidden is remembered, as the
//  files' are on the other pages; where the window is narrow the list is an overlay, opened and closed as before)
export function mountSideToggle() {
  const SIDE_KEY = "sagebrush-agents-side-hidden", mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const hidden = () => document.body.classList.contains("side-hidden");
  const set = (h: boolean) => { document.body.classList.toggle("side-hidden", h); try { localStorage.setItem(SIDE_KEY, h ? "1" : ""); } catch {} };
  const homeSide = uiNext() ? document.querySelector<HTMLButtonElement>("#home-side") : null;
  for (const b of [$("#sidetoggle"), $("#menu"), ...(homeSide ? [homeSide] : [])]) {
    b.replaceChildren(panelIcon());
    b.setAttribute("aria-label", "Chats");
    b.title = `Show or hide the chats (${mac ? "⌘B" : "Ctrl+B"})`;
  }
  // (the next UI: Home's own corner button, for the top bar's, which Home hides: one click shows the chat list, also where
  //  it is the narrow window's overlay)
  const { classList: is } = document.body, nav = $("nav.side"), small = matchMedia("(max-width: 900px)");
  /** the list is an overlay here; and it's on the page */
  const overlay = () => small.matches || is.contains("side-collapsed"), shown = () => !hidden() && (!overlay() || is.contains("nav-open"));
  let from: HTMLElement | null = null; // (where the keyboard was as it opened the overlay)
  const show = (byKey: boolean) => {
    const was = document.activeElement;
    if (hidden()) set(false);
    if (!overlay()) return;
    is.add("nav-open");
    if (byKey) { from = was instanceof HTMLElement && was !== document.body && !nav.contains(was) ? was : null; $("#sidetoggle").focus(); }
  };
  if (homeSide) homeSide.onclick = (e) => show(e.detail === 0);
  try { if (localStorage.getItem(SIDE_KEY) === "1") document.body.classList.add("side-hidden"); } catch {}
  const shut = () => { if (is.contains("nav-open")) is.remove("nav-open"); else set(true); };
  $("#sidetoggle").onclick = shut;
  $("#menu").onclick = (e) => { if (shown()) shut(); else show(e.detail === 0); };
  // (closed, by whatever closes it, a narrower window too, with the keyboard in it: nothing in it takes the keyboard from
  //  then on, and that goes back to where it opened the list from, or to the button that opens it; under a file that
  //  covers the page, to that file's own)
  let had = false, put: Element | null = null, sliding = 0;
  nav.addEventListener("focusin", () => { had = true; });
  nav.addEventListener("focusout", () => { if (shown()) had = false; });
  const inSight = (e: HTMLElement) => {
    const b = e.getBoundingClientRect();
    if (!b.width || !b.height) return false;
    const top = document.elementsFromPoint(b.x + b.width / 2, b.y + b.height / 2).find((x) => !nav.contains(x));
    return !!top && (e.contains(top) || top.contains(e) && top.id !== "artifacts");
  };
  const back = () => {
    if (shown()) { nav.inert = false; put = null; had = nav.contains(document.activeElement); return; }
    const on = document.activeElement;
    if (!(had && (on === document.body || nav.contains(on))) && !(put && on === put && !inSight(put as HTMLElement))) return;
    had = false;
    put = [from, ...document.querySelectorAll<HTMLElement>(".sb-side-toggle, #artifacts :is(button, a[href], textarea, [tabindex='0'])")].find((e) => !!e && e.isConnected && !nav.contains(e) && inSight(e)) ?? null;
    from = null;
    (put as HTMLElement | null)?.focus();
    // (while it slides out; then it's hidden. Not a dialog of its own that's open)
    if (nav.querySelector("dialog[open]")) return;
    nav.inert = true;
    clearTimeout(sliding);
    sliding = window.setTimeout(() => { nav.inert = false; }, 300);
  };
  new MutationObserver(back).observe(document.body, { attributeFilter: ["class"] });
  small.addEventListener("change", back);
  // (open over the page, a press beside it closes it, and does nothing else there)
  const side = document.querySelector<HTMLElement>("nav.side");
  side?.addEventListener("click", (ev) => { if (ev.target === side && ev.clientX >= side.getBoundingClientRect().right) document.body.classList.remove("nav-open"); });
  addEventListener("keydown", (ev) => {
    if (ev.defaultPrevented || ev.altKey || ev.shiftKey || !(ev.ctrlKey || ev.metaKey) || ev.key.toLowerCase() !== "b") return;
    if ((ev.target as HTMLElement | null)?.closest?.("[contenteditable=''],[contenteditable='true']")) return;
    ev.preventDefault();
    if (shown()) shut(); else show(true);
  });
}
