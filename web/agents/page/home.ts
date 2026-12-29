// The Agents page's next UI (?ui=next, ui-flag.ts): Home and the places, the prototype's "one mode" (its page.ts
// Places, A1/A2/A7/A9/B0). Home (the brand, Sagebrush) is the files on their own, at full width, with tabs of its own,
// and where to start when none is open; each chat is its agent with the files opened beside it. A file clicked in the
// sidebar opens in the place shown: Home's tabs, or the chat's pane (so its agent can be asked about it). Each place
// keeps its tabs, in their order, across reloads (Home's in this browser's storage, a chat's in its record), and the
// address says which place and which file: ?home[&file=<id>] or ?chat=<id>[&file=<id>], Back and Forward going between them.
// In the classic UI none of this runs: fileMode is never on, and the address is the page's as before.
import type { Artifact, Thread } from "../../workspace/agent-chat/events";
import { openGallery } from "../../examples/open";
import { freePath } from "../../workspace/paths";
import { mergeList3 } from "../../workspace/agent-chat/thread-merge";
import { $, toast } from "./dom";
import { hostRecords } from "../../workspace/hostlink/hosts";
import { hooks } from "./hooks";
import { artsHeld, notebookWords, typedFirst } from "./first-paint";
import { artifactBrowser, hostKey, lastOpen, leaveHosts, leaving, mayClosePane, mayLeaveThread, moveHost, renderArtifacts, shownHost } from "./pane";
import { keepPlace, toPlace } from "./read-place";
import { renderAll } from "./render";
import { current, save, session, state } from "./session";
import { open3d, space3dHere } from "./files";
import { openFromSide, refreshSideFiles } from "./side";
import { isHostChat } from "../../workspace/hostlink/sign-out";
import { delegateTasks, delegateUi, hostAgents, hosts, openArtifact, setFullscreen, setOpenArtifact, workspace } from "./state";
import { uiNext } from "./ui-flag";
import { over } from "./left";
import { atHost, hasUnsaved, locationArtifactId } from "./location-file";

// (B0: Home is where the app opens: a chat only when the address names one (?chat, the current one if empty), asks for
//  a new one (?new), or pairs (a pair link: pair-link.ts has taken it out of the address already, and keeps it on its
//  symbol). index.html's first script draws Home's layout from the same rule, so nothing shows the chat first (C1))
const startQ = new URLSearchParams(location.search);
const paired = (globalThis as any)[Symbol.for("sagebrush.pairLink")] != null;
/** Where the address opens: Home ("", or the id of Home's tab to show), or null for a chat (always null in the classic UI). */
export const startHome: string | null = !uiNext() ? null : startQ.has("home") ? startQ.get("file") ?? "" : startQ.has("chat") || startQ.has("new") || paired ? null : "";
/** The file the address names (/?tex=<fid>, /?code=<fid>: side.ts opens it), or null. Home opens with that one or, if it can't
 *  be shown, with none: never another. */
export const askedFile: string | null = !uiNext() ? null : startQ.get("tex") ?? startQ.get("code");
/** Home shown: its files at full width, the chat (and its header and composer) hidden. */
export let fileMode = startHome !== null;
/** Home's files: a thread of their own for the pane, never a chat (not in the chats' store). */
export const FILES = { id: "\u0001files", title: "Files", entries: [], artifacts: [], applied_seq: 0, closed: [] } as unknown as Thread;
/** What the pane shows: Home's files, or the chat shown's. */
export const paneOf = (): Thread => (fileMode ? FILES : current());
const HOME_KEY = "sb-home-tabs-v1";
let homeOpen: string | null = null; // (Home's tab shown, kept while a chat is shown)
/** Its file was renamed: the same tab, by its new id. */
export const homeRenamed = (was: string, id: string) => { if (homeOpen === was) homeOpen = id; };
let placePushed = ""; // (the place the address last said: a different one is a new history entry)
let placeReady = false; // (the address is the page's own once the start has read it: startPlace)

type HomeTab = Pick<Artifact, "id" | "kind" | "title" | "path" | "lang" | "location"> & { preview?: boolean };
const tabOf = ({ id, kind, title, path, lang, location, preview }: HomeTab): HomeTab => ({ id, kind, title, path, lang, location, ...(preview ? { preview } : {}) });
/** The tab Home would have opened with, had the address not named a file: still the one it opens with next, until a file is
 *  shown, so a link that leads nowhere doesn't put a person's tabs out of sight. */
let notAsked: string | null = null;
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
  if (open !== null) notAsked = null;
  try { localStorage.setItem(HOME_KEY, JSON.stringify({ tabs, open: open ?? notAsked })); homeWas = mine; } catch {}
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
      const open = v.open === null ? null : FILES.artifacts.some((a) => a.id === v.open) ? v.open : FILES.artifacts[0]?.id ?? null;
      if (askedFile === null) homeOpen = open; else notAsked = open;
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
/** Home's tabs of a place's files let go (`of`: which places): its host was forgotten. One with text typed and not saved
 *  stays, its text only here, unless `all`: a sign-out, after which nothing of the hosts is left in this browser. */
export function dropTabsOf(of: (place: string) => boolean, all: boolean) {
  const gone = FILES.artifacts.filter((a) => a.location && of(a.location) && (all || !hasUnsaved(a.location, a.path ?? "")));
  if (!gone.length) return;
  for (const a of gone) dropHost(hostKey(FILES.id, a.id));
  FILES.artifacts = FILES.artifacts.filter((a) => !gone.includes(a));
  if (gone.some((a) => a.id === homeOpen)) homeOpen = null;
  if (fileMode && gone.some((a) => a.id === openArtifact)) setOpenArtifact(FILES.artifacts.at(-1)?.id ?? null);
  saveHome();
  if (fileMode) renderAll();
}
/** The same for the files open beside this browser's own chats, at a sign-out: their tabs, and the text in them. */
export function dropFilesBeside(of: (place: string) => boolean) {
  let any = false;
  for (const t of state.threads) {
    const gone = t.artifacts.filter((a) => a.location && of(a.location));
    if (!gone.length) continue;
    any = true;
    for (const a of gone) dropHost(hostKey(t.id, a.id));
    t.artifacts = t.artifacts.filter((a) => !gone.includes(a));
    if (!fileMode && t === current() && gone.some((a) => a.id === openArtifact)) setOpenArtifact(lastOpen(t));
  }
  if (!any) return;
  save();
  if (!fileMode) renderAll();
}
/** (a sign-out's, or with nothing unsaved in it) */
function dropHost(k: string) { const h = hosts.get(k); if (!h) return; void h.dispose?.(true); hosts.delete(k); h.el.remove(); }
/** A chat is gone (its host forgotten): what was typed and not saved in the files open beside it becomes tabs of Home,
 *  where it is still theirs to copy or save; its other files are let go. `shown`: the one that was shown there, opened in
 *  Home. `out`: a sign-out: nothing of the hosts' files stays, this browser's own do. */
export async function toHomeUnsaved(threadId: string, files: Artifact[], shown?: string, out = false) {
  const keyOf = (a: Artifact) => hostKey(threadId, a.id), left: { a: Artifact; id: string }[] = [];
  if (out) { for (const a of files) if (a.location?.startsWith("machine:")) dropHost(keyOf(a)); files = files.filter((a) => !a.location?.startsWith("machine:")); }
  await leaveHosts(threadId, true);
  for (const a of files) {
    if (!a.path) continue;
    // (still here: it could neither save nor be kept, so its tab goes to Home as it is; one of another place may have
    //  gone, its text kept for the place's return)
    const h = hosts.get(keyOf(a)), own = a.location ? locationArtifactId(a.location, a.path) : a.path;
    if (!h && !(a.location && hasUnsaved(a.location, a.path))) continue;
    let id = own;
    for (let n = 2; h && hosts.has(hostKey(FILES.id, id)); n++) id = `${own} (${n})`;
    if (h) moveHost(h, FILES.id, id);
    if (!FILES.artifacts.some((x) => x.id === id)) FILES.artifacts.push({ id, kind: a.kind, title: a.title, path: a.path, ...(a.location ? { location: a.location } : {}), body: a.location ? "" : a.kind === "notebook" ? "notebook" : a.kind === "board" ? "board" : "", turn_id: "", ...(a.lang ? { lang: a.lang } : {}) });
    left.push({ a, id });
  }
  if (!left.length) return;
  const open = left.find((x) => x.a.id === shown);
  if (!fileMode) homeOpen = (open ?? left[0]).id;
  saveHome();
  toast(`${left.map((x) => x.a.title).join(", ")}: your last changes aren't saved. ${left.length > 1 ? "They're" : "It's"} open in Home.`, 8000);
  if (open || fileMode) await goHome(true, fileMode ? undefined : open!.id);
}
/** Home's tab `id`, if Home still has it, else none. */
const homeTab = (id: string | null) => (id && FILES.artifacts.some((a) => a.id === id) ? id : null);
let begun = () => {};
/** The start has said which place is shown (startPlace). */
export const started = new Promise<void>((r) => { begun = r; });
/** Home (the brand, A1/A7): the files on their own, as Home was left (its tab, or none); the chat shown is left as
 *  another chat's click leaves it. `file`: this tab (or null: none, where to start) instead, a new history entry when
 *  Home was shown already, so Back shows what was open. */
export async function goHome(push = true, file?: string | null) {
  if (push && fileMode && file !== undefined && file !== openArtifact) placePushed = "home:before";
  if (!fileMode) {
    if (delegateUi.showing() !== null) delegateUi.close();
    if (!(await mayLeaveThread())) return;
    keepPlace();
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

// (A2: the address says the place, and Home's file: ?home[&file=<id>] or ?chat=<id>, with &task=<id> while a task's view
//  is over that chat; other parameters (a test's) kept. A new place is a new history entry, so Back goes to the place
//  before; a file within Home replaces it)
/** A place that lies over the others, the message board (board.ts) or the bookmarks (bookmarks.ts), one at a time. `key`:
 *  its word in the address; whether it's shown; `pop`: Back or Forward went to another entry (true: it was this one's);
 *  `moved`: the place under it was drawn; `hide`: it goes, and the address with it, unless `say` is false. */
export type OverPlace = { readonly key: string; readonly title: string; on: boolean; pop: (q: URLSearchParams) => boolean; moved: () => void; hide: (say?: boolean) => void };
const place = (key: string, title: string, on: boolean): OverPlace => ({ key, title, on: on && uiNext(), pop: () => false, moved: () => {}, hide: () => {} });
export const boardPlace = place("board", "Board", startQ.has("board")), marksPlace = place("bookmarks", "Bookmarks", startQ.has("bookmarks") && !startQ.has("board"));
const PLACES = [boardPlace, marksPlace];
/** The one that's shown. */
export const overPlace = () => PLACES.find((p) => p.on);
/** Any other than this one goes, as this one is shown in its place. */
export const onlyPlace = (p: OverPlace) => { for (const x of PLACES) if (x !== p && x.on) x.hide(false); };
/** (a chat opened from elsewhere than the sidebar; `same`: the one behind such a place, which nothing else draws: the
 *  address says it again; not with a task's view over it, which goes then, and the address with it: the task is no step
 *  of its own on the way) */
export const leavePlaces = (same = false) => overPlace()?.hide(same && delegateUi.showing() === null);
/** The task the address names over the chat shown, while the agent hasn't listed its tasks (a page just loaded, Tasks
 *  turned off, the agent away): shown once it's listed (taskListed), unless the person goes on in the chat meanwhile. */
let awaited: { chat: string; task: string } | null = null;
// (a narrow window has room for the chat or a file, not both: the chat is in front, whatever its agent wrote, until the
//  person opens a file. That is a step of its own, ?chat=<id>&file=<id>, so Back closes it and leaves the chat. In a wide
//  one the file is beside its chat and no step)
const NARROW = matchMedia("(max-width: 900px)"), FILE = " file";
let front: string | null = null; // (the chat whose file is in front, or was opened by the person where both have room)
let step = false; // (…by an entry of its own)
/** A file to be in front once its chat is shown. `entry`: the address says it already (Back, Forward, a page loaded). */
let due: { chat: string; file: string; entry: boolean; shown?: boolean } | null = null;
let gone = false; // (the person went to something in a chat, or wrote in it, before the page's start was done: the address's file isn't due any more)
let backing = false; // (a file closed by its own ✕: its entry being left)
/** The chat's file isn't shown: the chat is in front of it (its card and "☰ Artifacts" open it). */
export const fileBehind = () => uiNext() && !fileMode && NARROW.matches && front !== state.current;
/** The file the person sees: none while the chat is in front of it (openArtifact is then the one a wide window has). */
export const shownFile = () => (fileBehind() ? null : openArtifact);
/** The person opened a file of this chat, or has to see one: in front. */
export function toFront(chat: string, file?: string) {
  if (!uiNext() || chat === FILES.id) return;
  if (fileMode || chat !== state.current) { if (file !== undefined && NARROW.matches) dueSoon({ chat, file, entry: false }); return; }
  due = null;
  if (front !== chat) step = false;
  front = chat;
  if (NARROW.matches) step = true;
}
hooks.fileOpened.push((t, id) => toFront(t.id, id));
/** The person asked to see something in the chat: it's in front of its file, and none that was on its way comes over it.
 *  Whether one was in front. */
export function toBack(): boolean {
  due = null; gone ||= !placeReady;
  if (!uiNext() || fileMode || front === null) return false;
  // (in a wide window the file stays beside it; made narrow, as a phone turned, the chat is in front)
  const was = NARROW.matches && front === state.current;
  front = null; step = false;
  return was;
}
/** Chat `was` is called `now` from here on (its host made it): its file is as much in front as it was. */
export function moveFront(was: string, now: string) {
  if (due?.chat === was) due.chat = now;
  if (front !== was) return;
  front = now;
  // (the file's entry stays the same step)
  if (placePushed === `chat:${was}${FILE}`) placePushed = `chat:${now}${FILE}`;
}
/** Another chat is shown till this one comes: its file is still due. */
export const comesYet = (chat: string) => { if (due?.chat === chat) due.shown = false; };
function dueSoon(d: { chat: string; file: string; entry: boolean; shown?: boolean }) {
  // (a host's chat has its files once it's listed and read, on a slow line in a while: given up a moment after that, or
  //  once the person goes elsewhere, writes, or presses anything; never for the time alone)
  const mine = (due = d);
  let last = false;
  const acts = ["pointerdown", "keydown", "input"], over = () => {
    clearTimeout(timer); for (const t of acts) removeEventListener(t, on, true);
    if (due === mine) { due = null; syncPlaceUrl(); }
  };
  const on = (e: Event) => { if (!(e instanceof KeyboardEvent && ["Shift", "Control", "Alt", "Meta"].includes(e.key))) over(); };
  const look = () => {
    if (due !== mine || last || (d.shown && state.current !== d.chat) || !isHostChat(d.chat)) { over(); return; }
    last = !!hostAgents && (hostAgents.whole(d.chat) || !(hostAgents.has(d.chat) || hostAgents.keptUnread(d.chat) || hostAgents.awaited(d.chat)));
    timer = window.setTimeout(look, 500);
  };
  for (const t of acts) addEventListener(t, on, { capture: true, passive: true });
  let timer = window.setTimeout(look, 5000);
}
/** As the pane is drawn: what is due is put in front, and nothing is of a chat that was left, or with no file open. */
export function takeFront() {
  if (!uiNext()) return;
  // (its chat shown and left again, however soon: the file isn't due when the person comes back)
  if (due && !fileMode && state.current === due.chat) due.shown = true;
  else if (due?.shown) due = null;
  const d = due;
  if (d && !fileMode && state.current === d.chat && current().artifacts.some((x) => x.id === d.file)) {
    if (!d.entry) queueMicrotask(() => { if (due === d) { setOpenArtifact(d.file); toFront(d.chat, d.file); renderArtifacts(); } }); // (after the chat's own step)
    else { due = null; setOpenArtifact(d.file); front = d.chat; step = true; }
  }
  if (fileMode || front !== state.current || openArtifact === null) { front = null; step = false; }
}
const fileOver = () => (fileMode ? null : due?.entry && due.chat === state.current ? due.file : step && front === state.current ? openArtifact : null);
// (made narrow, as a phone turned: the file in front if the person opened it, else the chat)
NARROW.addEventListener("change", () => { if (uiNext()) renderArtifacts(); });
const TASK = " task:", taskOver = () => (fileMode ? null : delegateUi?.showing() ?? (awaited?.chat === state.current ? awaited.task : null));
const placeKey = () => (fileMode ? "home" : `chat:${state.current}${taskOver() ? TASK + taskOver() : fileOver() !== null ? FILE : ""}`);
/** A new entry's state: the last one's, but for where the person was in it and what they were taken to (message-links.ts). */
export const stateOfNew = () => { const { sbSpot: _s, sbTo: _t, sbFile: _f, ...rest } = history.state ?? {}; return Object.keys(rest).length ? rest : null; };
let behind = ""; // (the place the board, or the bookmarks, was opened over)
const isOver = (key: string) => PLACES.some((p) => p.key === key);
let popping = false; // (a task's view being closed for the place Back or Forward went to: the address is that place's already)
let going = false; // (Back or Forward on its way to a task's entry, the chat it's over not shown yet)
let placeWas = "", moves = 0, brought: string[] = [];
/** How often another place was gone to (a chat, Home, the board, a task's view), so that what comes late doesn't take
 *  the person from where they went. A chat the page itself brings isn't counted (nor the one left for it, drawn on the way). */
export function placeMoves() {
  const task = delegateUi?.showing() ?? null, key = overPlace()?.key ?? (task !== null ? `task:${task}` : placeKey());
  if (key !== placeWas) { placeWas = key; if (!brought.includes(key)) moves++; }
  return moves;
}
export async function bringChat(id: string, show: (id: string) => Promise<void>) {
  brought = [`chat:${id}`, `chat:${state.current}`];
  try { await show(id); placeMoves(); } finally { brought = []; }
}
export function syncPlaceUrl(settled = false) {
  placeMoves();
  // (a document that is over loads afresh where the address says: it no longer moves it)
  if (!placeReady || over || popping || going || backing) return;
  if (awaited && (fileMode || awaited.chat !== state.current || delegateUi.showing() !== null)) awaited = null;
  overPlace()?.moved();
  // (the address is the board's while it's shown, or the bookmarks'; what comes after it is a new entry)
  const over1 = overPlace();
  if (over1) { if (!isOver(placePushed)) behind = placeKey(); placePushed = over1.key; return; }
  const q = new URLSearchParams(location.search);
  for (const k of ["home", "chat", "msg", "file", "task", "new", "board", "bookmarks"]) q.delete(k);
  const extra = q.toString();
  const ours = fileMode ? "home" + (openArtifact ? "&file=" + encodeURIComponent(openArtifact) : "") : "chat=" + encodeURIComponent(state.current) + (taskOver() ? "&task=" + encodeURIComponent(taskOver()!) : fileOver() !== null ? "&file=" + encodeURIComponent(fileOver()!) : "");
  const url = location.pathname + "?" + ours + (extra ? "&" + extra : "") + location.hash;
  if (url === location.pathname + location.search + location.hash) { placePushed = placeKey(); return; }
  const key = placeKey();
  // (a task closed, also one the board lay over: on the way to another place, the chat under it is no step of its own; an
  //  entry only if it stays, so not while it's being left, the person asked whether a running cell may be stopped)
  if ((!settled || leaving) && (isOver(placePushed) ? behind : placePushed).startsWith(key + TASK)) { setTimeout(() => syncPlaceUrl(true), 300); return; }
  // (the file in front closed by its ✕, or gone: back to its chat's own entry, so that it is no step twice; the entry
  //  made the chat's where there is none before it, a link opened)
  if (placePushed === key + FILE && history.state?.sbFile) {
    backing = true;
    history.back();
    setTimeout(() => { if (backing) { backing = false; placePushed = key; syncPlaceUrl(); } }, 1000);
    return;
  }
  if (placePushed && placePushed !== key && placePushed !== key + FILE) history.pushState(key.endsWith(FILE) && placePushed + FILE === key ? { ...stateOfNew(), sbFile: true } : stateOfNew(), "", url);
  else history.replaceState(history.state, "", url);
  placePushed = key;
}
// (the page's own step off a closed file's entry, not the person's: nobody else follows it, as to a message gone to before)
addEventListener("popstate", (e) => {
  if (!backing) return;
  e.stopImmediatePropagation();
  backing = false; placePushed = `chat:${new URLSearchParams(location.search).get("chat")}`;
  syncPlaceUrl();
}, { capture: true });
let pops = 0; // (which Back or Forward is the last)
function onPopState() {
  if (over) return;
  if (document.querySelector(".sb3d-view[popover]")) return; // (a 3D view over the page: that is what Back ends, web/viewer3d.js)
  const pop = ++pops;
  going = false;
  awaited = null; due = null;
  const q = new URLSearchParams(location.search);
  if (PLACES.map((p) => p.pop(q)).some(Boolean)) return;
  // (a task's own entry: its view again, over the chat it was opened over)
  const task = q.get("task"), over1 = q.get("chat");
  if (task && over1 && session.chat(over1)) { void toTask(over1, task, pop); return; }
  const leaveTask = () => { popping = true; delegateUi.close(); popping = false; };
  if (q.has("home")) {
    leaveTask();
    // (the entry's own file; none in it: Home with no file open. A tab closed since: Home as it was left)
    const f = q.get("file");
    void goHome(false, f ? homeTab(f) ?? undefined : null);
    return;
  }
  // (a new chat's entry from before its host made it: the same chat)
  const said = q.get("chat"), id = said && (hostAgents?.nowId(said) ?? said);
  // (a chat deleted since: the place shown stays, and the address says that one)
  if (!id || !session.chat(id)) { placePushed = placeKey(); syncPlaceUrl(); return; }
  leaveTask();
  placePushed = `chat:${id}`;
  const file = q.get("file"), same = !fileMode && state.current === id;
  if (file) { dueSoon({ chat: id, file, entry: true }); placePushed += FILE; }
  else if (same && step && front === id) {
    step = false;
    // (made wide since: the file is beside its chat, and was no step there)
    if (!NARROW.matches) { history.back(); return; }
    // (nor is it in full screen: made wide, it's beside its chat)
    front = null; setFullscreen(false);
  }
  if (same) renderArtifacts();
  const row = [...document.querySelectorAll<HTMLButtonElement>("#threads .thread")].find((b) => b.dataset.thread === id);
  if (row) row.click();
  else void showChat(id);
}
/** One of this browser's chats shown (its row clicked; or it has none now, its part of the sidebar being folded). */
export async function showChat(id: string) {
  // (a task's view shown: back to the chats, this one)
  if (delegateUi.showing() !== null) delegateUi.close();
  if (id === state.current && !fileMode) { syncPlaceUrl(true); return; } // (it stays: a step of its own at once)
  // (the next UI: from Home, its files saved first; the chat shown before Home, shown again as it was)
  if (!(await leaveFiles())) return;
  if (id !== state.current) {
    if (!(await mayLeaveThread()) || !session.chat(id)) return;
    state.current = id;
    // (the chat's latest artifact the person hasn't closed: a closed tab stays closed when the chat is shown again)
    setOpenArtifact(lastOpen(current()));
    save();
  }
  renderAll();
  toPlace(id);
  document.body.classList.remove("nav-open");
}

/** Back or Forward to a task's entry: its chat shown first, if another place is, then the task over it. */
async function toTask(id: string, task: string, pop: number) {
  going = true;
  if (fileMode || state.current !== id) {
    if (delegateUi.showing() !== null) delegateUi.close();
    if (hostAgents?.has(id)) await hostAgents.open(id);
    else if (id === state.current ? await leaveFiles() : (await mayLeaveThread()) && !!session.chat(id) && pop === pops) {
      state.current = id;
      setOpenArtifact(lastOpen(current()));
      save();
      renderAll();
      toPlace(id);
    }
    // (gone on to another entry meanwhile)
    if (pop !== pops) return;
  }
  going = false;
  // (the person stayed where they were: the address says that place)
  if (fileMode || state.current !== id) { placePushed = placeKey(); syncPlaceUrl(); return; }
  if (!openTask(task)) { going = true; delegateUi.close(); going = false; awaited = { chat: id, task }; placePushed = placeKey(); renderAll(); taskListed(); }
}
/** A task's view over the chat shown, at its own entry; false: it isn't listed now. */
function openTask(task: string): boolean {
  if (delegateTasks.state() !== "on" || !delegateTasks.task(task)) return false;
  awaited = null;
  placePushed = `chat:${state.current}${TASK}${task}`;
  delegateUi.show(task);
  return true;
}
/** The agent's tasks changed: the one the address names is shown once it's listed; one it doesn't have (any more) leaves
 *  the address the chat's. */
export function taskListed() {
  if (!awaited || !placeReady || over || going || overPlace() || fileMode || awaited.chat !== state.current || delegateUi.showing() !== null) return;
  if (openTask(awaited.task) || !delegateTasks.listed) return;
  awaited = null;
  placePushed = placeKey();
  syncPlaceUrl();
}

/** renderArtifacts' part for the places (the next UI only): the body's classes for Home, Home's tab kept, the address. */
export function placeRender(a: Artifact | undefined) {
  if (!uiNext()) return;
  // (Home with no file open: where to start (#home))
  document.body.classList.toggle("file-main", fileMode);
  document.body.classList.toggle("home-empty", fileMode && !a);
  if (fileMode && !a) openTabs();
  // (Home's tab as it is now, none if its pane was closed; not before startPlace has chosen the first)
  if (fileMode && placeReady) { homeOpen = a?.id ?? null; saveHome(); }
  // (the chat's files changed with the pane, not only as the chat is drawn: its "☰ Artifacts (n)" follows them)
  artsTop(current());
  syncPlaceUrl();
}

export type RecentChat = { id: string; title: string; at: number; computer?: string; waiting?: { id?: string; text: string } };
let recentKey = "";
/** Home uses the same two ways into a chat as the side panel, including the last file and reading position. */
export function renderRecent(top: RecentChat[], hasHosts: boolean, agoNode: (at: number) => HTMLElement) {
  const nav = $("#home-recent"), key = JSON.stringify(top);
  if (recentKey === key) return;
  // While waiting to learn whose computers these are, leave their places. This browser's rows
  // from the first paint are still in reach even in a folded project.
  if (!hasHosts && nav.querySelector(".first-bar") && hostRecords().length && !document.body.classList.contains("hosts-out")) {
    for (const b of nav.querySelectorAll<HTMLButtonElement>("button[data-was]")) {
      const id = b.dataset.was!;
      if (state.threads.some((t) => t.id === id)) b.onclick = () => void showChat(id);
      else b.remove();
    }
    return;
  }
  recentKey = key;
  const focus = nav.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.was : null;
  nav.hidden = !top.length;
  nav.replaceChildren(nav.firstElementChild!, ...top.map(({ id, title, at, computer, waiting }) => {
    const b = document.createElement("button"), where = computer ?? "This browser";
    b.type = "button"; b.dataset.was = id; b.title = title + " · " + where;
    b.toggleAttribute("data-at-host", computer !== undefined);
    const name = document.createElement("span");
    if (waiting) {
      name.append(Object.assign(document.createElement("em"), { textContent: "Waiting for you · " }));
      b.title = waiting.text + "\n" + b.title;
    }
    name.append(Object.assign(document.createElement("b"), { textContent: title }));
    b.append(name, Object.assign(document.createElement("small"), { textContent: where }), agoNode(at));
    b.onclick = () => {
      if (waiting?.id) hostAgents?.answer(id, waiting.id);
      else if (computer !== undefined) hostAgents?.open(id);
      else void showChat(id);
    };
    return b;
  }));
  if (focus) nav.querySelector<HTMLElement>(`[data-was="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}

/** Home with no file shown: the files still open there, one press away. */
function openTabs() {
  const p = $("#home-open"), files = FILES.artifacts;
  p.hidden = !files.length;
  p.replaceChildren("Open now: ", ...files.map((a) => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: a.title, title: a.path ?? "", onclick: () => void goHome(true, a.id) });
    b.toggleAttribute("data-at-host", atHost(a));
    return b;
  }));
  p.toggleAttribute("data-at-host", files.every(atHost));
}

/** The hosts were forgotten: what still names their files is out of the page at once. The redraw that leaves them out may
 *  wait (a press in the chat list holds it), and from here on nothing hides them (index.html, hosts-ask). */
export function unnameHosts() {
  for (const e of document.querySelectorAll("#home-open button[data-at-host], #artifacts .tab-wrap[data-at-host]")) e.remove();
  const recent = $("#home-recent");
  for (const e of recent.querySelectorAll("[data-at-host], .first-bar")) e.remove();
  recentKey = "";
  recent.hidden = !recent.querySelector("button");
  const open = $("#home-open"), bar = $("#artifacts .pane-bar");
  if (!open.querySelector("button")) open.hidden = true;
  if (bar?.hasAttribute("data-at-host")) { bar.hidden = true; bar.replaceChildren(); }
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
  notebook: ["Untitled", ".ipynb"], latex: ["Untitled", ".tex", NEW_TEX], board: ["Untitled", ".board.json"], space: ["Untitled", ".space.json", NEW_SPACE],
};
/** This browser's files, once open (a click just after the page loaded waits for them, 15 s at most). */
async function filesOpen() {
  for (let i = 0; i < 150 && !workspace; i++) await new Promise((r) => setTimeout(r, 100));
  return workspace;
}
async function newHere(base: string, ext: string, content?: string) {
  const early = ext === ".ipynb" ? notebookWords() : null;
  const ws = await filesOpen();
  if (!ws) { toast("Your files aren't open yet in this browser.", 4000); early?.lost(); return; }
  try {
    const taken = new Set((await ws.list("/")).map((e) => e.path));
    const p = freePath("/", base, ext, (x) => taken.has(x));
    if (!p) { toast("No free name for a new file here.", 4000); early?.lost(); return; }
    const e = await ws.createByPerson(p, content === undefined ? {} : { content });
    await refreshSideFiles();
    await openFromSide(e, "here");
    // Home's New notebook: ready to type in as soon as the cells show, unless the person went elsewhere meanwhile.
    const nb = e.kind === "notebook" && hosts.get(hostKey(FILES.id, e.path))?.nb;
    if (nb) await nb.drawn;
    const first = nb && nb.el.querySelector<HTMLTextAreaElement>(".cell .ed textarea");
    if (first) await early?.into(first, shownHost()?.nb !== nb); else early?.lost();
  } catch (err) { early?.lost(); toast(`Couldn't make it: ${String((err as Error)?.message ?? err)}`, 6000); }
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
  if (!n && artsHeld(t.id)) return;
  if (b.hidden !== !n) b.hidden = !n;
  if (b.textContent !== text) b.textContent = text;
  $("#all-arts-chat").hidden = true;
}

/** The next UI's Home and places, wired once as the page starts: the brand and the chat's ✕ go Home, Home's buttons,
 *  Back and Forward, and the header's "☰ Artifacts (n)". */
export function mountHome() {
  if (!uiNext()) return;
  // (pressed with Home shown already: where to start, the file staying open)
  $("#brand").onclick = () => void goHome(true, fileMode ? null : undefined);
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
  // (the person writes in the chat: it stays, and the address is its own)
  $("#editor").addEventListener("input", () => { gone ||= !placeReady; if (!awaited) return; awaited = null; placePushed = placeKey(); syncPlaceUrl(); });
}

/** The place the address names, as the page's first full draw shows it (after the chat it names is made current):
 *  Home and its tab, or the chat; from now on the address follows the place. */
export function startPlace() {
  if (!uiNext()) return;
  // (unless Home was left already, for a chat: a host paired while the page was still starting)
  if (startHome !== null && fileMode) {
    setOpenArtifact(homeTab(startHome) ?? homeTab(homeOpen));
  }
  else if (!gone && !typedFirst() && startQ.has("chat") && startQ.has("file") && !startQ.has("task")) dueSoon({ chat: startQ.get("chat")!, file: startQ.get("file")!, entry: true });
  placeReady = true;
  // (the address names a task over this chat, and the agent isn't connected yet)
  const task = startQ.get("task");
  if (task && !fileMode && startQ.get("chat") === state.current) { awaited = { chat: state.current, task }; placePushed = placeKey(); taskListed(); }
  begun();
}
