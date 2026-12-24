// The Agents page's next UI (?ui=next, ui-flag.ts): Home and the places, the prototype's "one mode" (its page.ts
// Places, A1/A2/A7/A9/B0). Home (the brand, Sagebrush) is the files on their own, at full width, with tabs of its own,
// and where to start when none is open; each chat is its agent with the files opened beside it. A file clicked in the
// sidebar opens in the place shown: Home's tabs, or the chat's pane (so its agent can be asked about it). Each place
// keeps its tabs, in their order, across reloads (Home's in this browser's storage, a chat's in its record), and the
// address says which place and which file: ?home[&file=<id>] or ?chat=<id>, Back and Forward going between them.
// In the classic UI none of this runs: fileMode is never on, and the address is the page's as before.
import type { Artifact, Thread } from "../../workspace/agent-chat/events";
import { openGallery } from "../../examples/open";
import { freePath } from "../../workspace/paths";
import { mergeList3 } from "../../workspace/agent-chat/thread-merge";
import { $, toast } from "./dom";
import { hooks } from "./hooks";
import { artifactBrowser, lastOpen, leaveHosts, mayClosePane, mayLeaveThread, renderArtifacts } from "./pane";
import { renderAll } from "./render";
import { current, save, state } from "./session";
import { open3d, space3dHere } from "./files";
import { openFromSide, refreshSideFiles } from "./side";
import { delegateUi, openArtifact, setFullscreen, setOpenArtifact, workspace } from "./state";
import { uiNext } from "./ui-flag";
import { over } from "./left";

// (B0: Home is where the app opens: a chat only when the address names one (?chat, the current one if empty), asks for
//  a new one (?new), or pairs (a pair link: pair-link.ts has taken it out of the address already, and keeps it on its
//  symbol). index.html's first script draws Home's layout from the same rule, so nothing shows the chat first (C1))
const startQ = new URLSearchParams(location.search);
const paired = (globalThis as any)[Symbol.for("sagebrush.pairLink")] != null;
/** Where the address opens: Home ("", or the id of Home's tab to show), or null for a chat (always null in the classic UI). */
export const startHome: string | null = !uiNext() ? null : startQ.has("home") ? startQ.get("file") ?? "" : startQ.has("chat") || startQ.has("new") || paired ? null : "";
/** Home shown: its files at full width, the chat (and its header and composer) hidden. */
export let fileMode = startHome !== null;
/** Home's files: a thread of their own for the pane, never a chat (not in the chats' store). */
export const FILES = { id: "\u0001files", title: "Files", entries: [], artifacts: [], applied_seq: 0, closed: [] } as unknown as Thread;
/** What the pane shows: Home's files, or the chat shown's. */
export const paneOf = (): Thread => (fileMode ? FILES : current());
const HOME_KEY = "sb-home-tabs-v1";
let homeOpen: string | null = null; // (Home's tab shown, kept while a chat is shown)
let placePushed = ""; // (the place the address last said: a different one is a new history entry)
let placeReady = false; // (the address is the page's own once the start has read it: startPlace)

type HomeTab = Pick<Artifact, "id" | "kind" | "title" | "path" | "lang" | "location"> & { preview?: boolean };
const tabOf = ({ id, kind, title, path, lang, location, preview }: HomeTab): HomeTab => ({ id, kind, title, path, lang, location, ...(preview ? { preview } : {}) });
let homeWas: HomeTab[] = []; // (Home's tabs as this page last read or wrote them)

export function saveHome() {
  if (over) return; // (a later page's tabs are the newer ones)
  const open = fileMode && FILES.artifacts.some((a) => a.id === openArtifact) ? openArtifact : homeOpen;
  // (what this tab of the browser opened or closed since it last read or wrote them, on what another wrote meanwhile)
  const mine = FILES.artifacts.map(tabOf);
  let theirs: HomeTab[] = [];
  try { const v = JSON.parse(localStorage.getItem(HOME_KEY) ?? "null"); if (Array.isArray(v?.tabs)) theirs = v.tabs.filter((x: any) => typeof x?.id === "string"); } catch {}
  const tabs = mergeList3(homeWas, mine, theirs, (x) => x.id), shown = mine.find((x) => x.id === open);
  // (the one shown here stays, though another closed it)
  if (shown && !tabs.some((x) => x.id === open)) tabs.push(shown);
  try { localStorage.setItem(HOME_KEY, JSON.stringify({ tabs, open })); homeWas = mine; } catch {}
}
if (uiNext()) {
  try {
    const v = JSON.parse(localStorage.getItem(HOME_KEY) ?? "null");
    if (v && Array.isArray(v.tabs)) {
      // (a file of another place (a Cloud volume, a machine: location-file.ts) keeps its place's id)
      FILES.artifacts = v.tabs.filter((x: any) => x && typeof x.id === "string" && typeof x.path === "string" && ["notebook", "board", "markdown", "code"].includes(x.kind))
        .map((x: any): Artifact => ({ id: x.id, kind: x.kind, title: String(x.title ?? x.path.split("/").pop()), path: x.path, body: x.kind === "notebook" ? "notebook" : x.kind === "board" ? "board" : "", turn_id: "", ...(typeof x.lang === "string" ? { lang: x.lang } : {}), ...(typeof x.location === "string" ? { location: x.location } : {}), ...(x.preview === true ? { preview: true } : {}) }));
      homeWas = FILES.artifacts.map(tabOf);
      // (null: Home was left with no file shown, and opens so)
      homeOpen = v.open === null ? null : FILES.artifacts.some((a) => a.id === v.open) ? v.open : FILES.artifacts[0]?.id ?? null;
    }
  } catch {}
}

/** The files view left for a chat: its files saved first (a running cell stopped only if the person says so); kept as
 *  tabs, so a file clicked again opens among them. Resolves to whether it was left. */
export async function leaveFiles(): Promise<boolean> {
  if (!fileMode) return true;
  if (!(await mayClosePane(FILES.id)) || !fileMode) return false;
  if (!(await leaveHosts(FILES.id))) return false;
  homeOpen = openArtifact;
  fileMode = false; setFullscreen(false);
  document.body.classList.remove("file-main", "home-empty");
  saveHome();
  setOpenArtifact(lastOpen(current()));
  return true;
}
/** Home's tab `id`, if Home still has it, else none. */
const homeTab = (id: string | null) => (id && FILES.artifacts.some((a) => a.id === id) ? id : null);
/** Home (the brand, A1/A7): the files on their own, as Home was left (its tab, or none); the chat shown is left as
 *  another chat's click leaves it. `file`: this tab (or null: none) instead. */
export async function goHome(push = true, file?: string | null) {
  if (!fileMode) {
    if (delegateUi.showing() !== null) delegateUi.close();
    if (!(await mayLeaveThread())) return;
    fileMode = true; setFullscreen(false);
    setOpenArtifact(homeTab(homeOpen));
  }
  if (file !== undefined) setOpenArtifact(file);
  if (!push) placePushed = placeKey();
  renderAll();
  document.body.classList.remove("nav-open");
}
/** A file of this browser's beside a chat, opened in Home (A9): at full width, among Home's tabs. Another place's file
 *  keeps full screen beside the chat (⤢), as the prototype's place files do; in Home, the Files tree opens it there. */
export const toHomeable = (a: Artifact) => !!(a.path && workspace && (!a.location || a.location === "browser") && (a.kind === "notebook" || a.kind === "board" || a.kind === "markdown" || a.kind === "code"));
export async function openInHome(a: Artifact) {
  // (Home's tab for it: a place's file by its own id (its place and path), this browser's by its path)
  const id = a.location ? a.id : a.path!;
  if (!FILES.artifacts.some((x) => x.id === id)) FILES.artifacts.push({ id, kind: a.kind, title: a.path!.split("/").pop()!, path: a.path!, body: a.kind === "notebook" && !a.location ? "notebook" : a.kind === "board" ? "board" : "", turn_id: "", ...(a.lang ? { lang: a.lang } : {}), ...(a.location ? { location: a.location } : {}) });
  homeOpen = id;
  saveHome();
  await goHome();
  if (fileMode) { setOpenArtifact(id); renderArtifacts(); }
}

// (A2: the address says the place, and Home's file: ?home[&file=<id>] or ?chat=<id>; other parameters (a test's) kept.
//  A new place is a new history entry, so Back goes to the place before; a file within Home replaces it)
const placeKey = () => (fileMode ? "home" : `chat:${state.current}`);
function syncPlaceUrl() {
  // (a document that is over loads afresh where the address says: it no longer moves it)
  if (!placeReady || over) return;
  const q = new URLSearchParams(location.search);
  for (const k of ["home", "chat", "file", "new"]) q.delete(k);
  const extra = q.toString();
  const ours = fileMode ? "home" + (openArtifact ? "&file=" + encodeURIComponent(openArtifact) : "") : "chat=" + encodeURIComponent(state.current);
  const url = location.pathname + "?" + ours + (extra ? "&" + extra : "") + location.hash;
  if (url === location.pathname + location.search + location.hash) { placePushed = placeKey(); return; }
  const key = placeKey();
  if (placePushed && placePushed !== key) history.pushState(history.state, "", url);
  else history.replaceState(history.state, "", url);
  placePushed = key;
}
function onPopState() {
  if (over) return;
  const q = new URLSearchParams(location.search);
  if (q.has("home")) {
    // (the entry's own file; none in it: Home with no file open. A tab closed since: Home as it was left)
    const f = q.get("file");
    void goHome(false, f ? homeTab(f) ?? undefined : null);
    return;
  }
  const id = q.get("chat");
  // (a chat deleted since: the place shown stays, and the address says that one)
  if (!id || !state.threads.some((t) => t.id === id)) { placePushed = placeKey(); syncPlaceUrl(); return; }
  placePushed = `chat:${id}`;
  const row = [...document.querySelectorAll<HTMLButtonElement>("#threads .thread")].find((b) => b.dataset.thread === id);
  if (row) row.click();
  else void leaveFiles().then(async (ok) => { if (!ok) return; if (id !== state.current) { if (!(await mayLeaveThread())) return; state.current = id; setOpenArtifact(lastOpen(current())); save(); } renderAll(); });
}

/** renderArtifacts' part for the places (the next UI only): the body's classes for Home, Home's tab kept, the address. */
export function placeRender(a: Artifact | undefined) {
  if (!uiNext()) return;
  // (Home with no file open: where to start (#home))
  document.body.classList.toggle("file-main", fileMode);
  document.body.classList.toggle("home-empty", fileMode && !a);
  // (Home's tab as it is now, none if its pane was closed; not before startPlace has chosen the first)
  if (fileMode && placeReady) { homeOpen = a?.id ?? null; saveHome(); }
  // (the chat's files changed with the pane, not only as the chat is drawn: its "☰ Artifacts (n)" follows them)
  artsTop(current());
  syncPlaceUrl();
}

// (a new document from Home: in this browser's files, at their top, under the next free name, opened at once in Home)
const NEW_TEX = "\\documentclass{article}\n\\begin{document}\n\n\\end{document}\n";
// (a new whitespace: a board in 3D, the prototype's files-tree.ts NEW_SPACE)
const NEW_SPACE = JSON.stringify({
  format: "sagebrush-space", version: 1, title: "A new whitespace",
  nodes: [{ id: "start", kind: "note", title: "Start here", group: "notes",
    text: "# A new whitespace\n\nA board in 3D. Press **I** (or **Edit**) to add notes and code, link them and move them around; notes are Markdown with math, such as $e^{i\\pi} + 1 = 0$.\n\n**Save** writes it back to this file." }],
  edges: [], selected: null,
}, null, 1) + "\n";
const NEW_KINDS: Record<string, [base: string, ext: string, content?: string]> = {
  notebook: ["Untitled", ".ipynb"], latex: ["Untitled", ".tex", NEW_TEX], board: ["Untitled board", ".board.json"], space: ["Untitled", ".space.json", NEW_SPACE],
};
/** This browser's files, once open (a click just after the page loaded waits for them, 15 s at most). */
async function filesOpen() {
  for (let i = 0; i < 150 && !workspace; i++) await new Promise((r) => setTimeout(r, 100));
  return workspace;
}
async function newHere(base: string, ext: string, content?: string) {
  const ws = await filesOpen();
  if (!ws) { toast("Your files aren't open yet in this browser.", 4000); return; }
  try {
    const taken = new Set((await ws.list("/")).map((e) => e.path));
    const p = freePath("/", base, ext, (x) => taken.has(x));
    if (!p) { toast("No free name for a new file here.", 4000); return; }
    const e = await ws.createByPerson(p, content === undefined ? {} : { content });
    await refreshSideFiles();
    await openFromSide(e, "here");
  } catch (err) { toast(`Couldn't make it: ${String((err as Error)?.message ?? err)}`, 6000); }
}
/** Home's New: a notebook, a LaTeX document, a whiteboard, a whitespace (3D), an agent, or the examples gallery; and
 *  Explore in 3D, this browser's files as a space. */
async function homeNew(k: string | undefined) {
  if (k === "chat") { $("#new").click(); return; }
  // (B7: the examples gallery: the one chosen is copied into this browser's files and opened in Home)
  if (k === "examples") { void openGallery(await filesOpen(), (e) => void openFromSide(e, "here")).then((shown) => { if (!shown) toast("The examples aren't available here.", 4000); }); return; }
  if (k === "explore3d") {
    if (!(await filesOpen())) { toast("Your files aren't open yet in this browser.", 4000); return; }
    await open3d("/", "folder");
    return;
  }
  const n = k ? NEW_KINDS[k] : undefined;
  if (n) await newHere(...n);
}

/** The header's "☰ Artifacts (n)" for the chat shown: drawn with the chat, and again whenever the pane is (a file opened
 *  from the Files tree, a tab closed), so its count follows the chat's files at once. */
function artsTop(t: Thread) {
  const b = $("#arts-top"), n = t.artifacts.length, text = `☰ Artifacts (${n})`;
  if (b.hidden !== !n) b.hidden = !n;
  if (b.textContent !== text) b.textContent = text;
  $("#all-arts-chat").hidden = true;
}

/** The next UI's Home and places, wired once as the page starts: the brand and the chat's ✕ go Home, Home's buttons,
 *  Back and Forward, and the header's "☰ Artifacts (n)". */
export function mountHome() {
  if (!uiNext()) return;
  $("#brand").onclick = () => void goHome();
  // (the chat's own ✕, shown while no pane is open beside the chat: back to Home, as the brand)
  $("#chat-close").onclick = () => void goHome();
  // (A10: what this chat has made or opened, always a click away once it has any, open in its pane or not: in the
  //  header, where it folds onto a second row beside an open pane, in place of the chat's own ☰ row and the pane's ☰)
  $("#arts-top").onclick = () => artifactBrowser();
  hooks.threadRender.push((t) => artsTop(t));
  // (the whitespace and Explore in 3D only where the 3D view is)
  for (const b of document.querySelectorAll<HTMLButtonElement>("#home [data-home]")) {
    if (b.dataset.home === "space" || b.dataset.home === "explore3d") b.hidden = !space3dHere();
    b.onclick = () => void homeNew(b.dataset.home);
  }
  addEventListener("popstate", onPopState);
}

/** The place the address names, as the page's first full draw shows it (after the chat it names is made current):
 *  Home and its tab, or the chat; from now on the address follows the place. */
export function startPlace() {
  if (!uiNext()) return;
  if (startHome !== null) {
    fileMode = true;
    setOpenArtifact(homeTab(startHome) ?? homeTab(homeOpen));
  }
  placeReady = true;
}
