// The Agents page's next UI (?ui=next, ui-flag.ts): a file of a Files location (a Cloud volume, a paired machine, and
// what of this browser's the workspace views don't show: web/workspace/locations.ts) opened from the Files tree beside
// the chat (or in Home), as a tab of the pane, in its own view (page landing N4, the prototype's place views): a notebook
// in the notebook component with its toolbar (../place-notebook.ts), a .tex in the LaTeX editor's frame, a board in the
// board frame, a picture, a PDF or anything binary as it is (page/place-views.ts), Markdown drawn and code in colour,
// each with ✎ Edit where the place is writable.
// Its text and the person's edits are the LocationDoc's (web/workspace/location-doc.ts): written on the version they
// started from; a change made elsewhere meanwhile shown around the caret, which stays at the same words, and merged with
// what isn't saved yet; the same lines, or lines next to each other, changed on both sides: asked, never written over (the pane's bar: Reload theirs, Keep mine,
// Save as new); what couldn't be written on Close kept as a copy beside it, or offered as a download, never dropped.
// A read-only location (Cloud for now) shows the file without ✎ Edit.
import { pickTab, tabKey } from "./pane-tab";
import type { Artifact, Thread } from "../../workspace/agent-chat/events";
import type { LocationEntry, FileLocation } from "../../workspace/locations";
import { homeOf } from "../../workspace/address";
import { locations, onLocations } from "../../workspace/locations";
import { copyPath } from "../../workspace/copy-name";
import { readOnlyWords } from "../../workspace/copied";
import { followed } from "../../workspace/followed-file";
import { LocationDoc, within, type DocState, type Sent } from "../../workspace/location-doc";
import { joinTexts } from "../../workspace/merge-both";
import { placesIn } from "../../workspace/text-place";
import { drawTokens, tokensOf } from "../../code/tokens";
import { langOf } from "../../code/langs";
import { blockLang } from "../code-color";
import { mountPlaceNotebook } from "../place-notebook";
import { hostPlace } from "./host-kernel";
import type { NotebookHost } from "../notebook-artifact";
import { esc, toast, toastKept } from "./dom";
import { hooks } from "./hooks";
import { closedOf, closeTab, goesOn, type Host, hostKey, kernelChanged, ranOrStopped, renderArtifacts, saveDownload, renderBar, shownHost, leavingThread } from "./pane";
import { copyText, md, typeset } from "./render";
import { picturesOf } from "./pictures";
import { fileLinks, inPlace, mdButtons, mdComing, mdFile, pastMarkdown, turned, type MdFile } from "./md-file";
import { save, session, state } from "./session";
import { lineView } from "./to-line";
import { FILES, homeRenamed, paneOf, saveHome } from "./home";
import { kindOf, parentOf } from "../../workspace/paths";
import { filesLocked } from "../../workspace/signed-in";
import { hereName, whyClosed } from "./my-files";
import { hosts, openArtifact, setHeadKey, setOpenArtifact, workspace } from "./state";
import { addTab, type OpenInto, placeFor, type TabArt, type TabHow, pinTab, threadOfKey } from "./tabs";
import { uiNext } from "./ui-flag";
import { over } from "./left";
import { htmlPage } from "./html-page";
import type { Earlier } from "../../timetravel/text-history";
import { fileHistory, historySource } from "./text-history";
import { formOf, lf } from "../../workspace/line-ends";
import { asWas, boardFrame, boardLook, mergeBoards, wholeBoard } from "./place-board";
import { drawTooLarge, mountPlaceTexFrame, mountShownFile, placeAddress, placeDownload, placeHead, tooLargeOver } from "./place-views";
import { mountSpaceView } from "./space-view";
import { spaceFilesOf } from "./space-files";
import { spaceOffered } from "../../workspace/space-gate";
import { saveBlob } from "../../workspace/place-download";
import { anyLeft, bound, cameFrom, fileUnkept, flush, follow, forgetTyped, inFile, isKept, leftFree, keepFile, keepInTab, keepNow, leave, leftFor, leftUnder, mayBeLeft, moveLeft, onUnkept, ownNow, settling, signedOutOf, tabText, takeLeft, typedOn } from "./kept-files";
import { hostRecords } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN, FILE_KEPT_PREFIX, UNSAVED_PREFIX } from "../../workspace/hostlink/sign-out";
// (?cloud=: the word as data (the license fence, scripts/check-no-server-imports.mjs))
import { CLOUD_KIND } from "../../cloud-volume/location";
import { modeKey, modeOf, rememberMode } from "../../doc-mode";
import type { Workspace } from "../../workspace/api";

// (the LaTeX editor, in builds that have it: web/build.ts's define)
declare const __SB_LATEX__: boolean | undefined;
// (the 3D view, likewise)
declare const __SB_SPACE__: boolean | undefined;

/** The next UI: ?cloud= loads the Cloud chunk as the notebook page does (?cloud=mock: the mock Cloud's volumes as Files
 *  locations), so the Files tree beside the chat shows them. */
export function bootCloudFromAddress(ws: Workspace) {
  if (!new URLSearchParams(location.search).has(CLOUD_KIND)) return;
  import(/* @vite-ignore */ new URL("../sagebrush-cloud.js", import.meta.url).href).then((m) => m.bootCloud(ws, { search: location.search })).catch((e) => console.warn("cloud:", e));
}

const TEXT_KINDS = new Set(["md", "markdown"]), PAGE_KINDS = new Set(["html", "htm"]);
const extOf = (p: string) => (/\.([A-Za-z0-9]+)$/.exec(p)?.[1] ?? "").toLowerCase();
// (shown as they are, never read as text: pictures and PDFs)
const SHOWN = /^(png|jpe?g|gif|webp|svg|pdf)$/;
/** An artifact's id for a location's file: one tab per file, whichever chat opened it. */
export const locationArtifactId = (locId: string, path: string) => `loc:${locId}:${path}`;

/** This browser's files that open in an editor of their own (LaTeX, the 3D view), as the sidebar opens them: by path. */
export const ownEditor = (path: string) => (!!__SB_LATEX__ && /\.tex$/i.test(path)) || /\.space\.json$/i.test(path);

/** This browser's files whose tab is known by their path, however they were opened (the sidebar, an address, an agent, in
 *  whichever browser tab): notebooks, boards, and what the page's own editors show. Any other is a location's. */
const byPath = (path: string) => kindOf(path) !== "file" || ownEditor(path) || TEXT_KINDS.has(extOf(path)) || !!langOf(path);
const pathArtifact = (path: string): Artifact => {
  const title = path.split("/").pop()!, kind = kindOf(path), ext = extOf(path);
  // (no copy of the file in the chat's record: the pane reads it from the workspace by its path)
  if (kind === "notebook" || kind === "board") return { id: path, kind, title, path, body: kind, turn_id: "" };
  return TEXT_KINDS.has(ext) ? { id: path, kind: "markdown", title, path, body: "", turn_id: "" } : { id: path, kind: "code", title, path, body: "", turn_id: "", lang: ext };
};
/** Whether `a` is a tab of this browser's file as a location's, of a kind known by its path (made before that was so). */
export const oldForm = (a: Artifact) => !!a.location && !!a.path && a.id === locationArtifactId(a.location, a.path) && byPath(a.path) && locations().some((l) => l.kind === "browser" && l.id === a.location);
/** The id of the one tab `t` is to have of this browser's file at `path`: its path, any tab of the other form closed
 *  first; that one while it can't be closed, or has the person's unsaved text. */
export function oneTab(t: Thread, path: string): string | Promise<string> {
  // (a tab of that name whose editor has another file by now: that one's, or gone with it)
  const h = t.artifacts.map((a) => (a.path === path && !a.location ? hosts.get(hostKey(t.id, a.id)) : undefined)).find((x) => x?.follow);
  return h ? itsOwn(h).then(() => tabOf(t, path)) : tabOf(t, path);
}
async function itsOwn(h: Host) {
  if (await h.follow!() || !(await h.release!()).ok || hosts.get(h.key) !== h) return;
  hosts.delete(h.key);
  h.el.remove();
}
function tabOf(t: Thread, path: string): string | Promise<string> {
  const isOpen = (a: Artifact) => t.artifacts.includes(a) && !(t.closed ?? []).includes(a.id);
  const old = t.artifacts.filter((a) => a.path === path && oldForm(a) && isOpen(a));
  if (!old.length) return path;
  return (async () => {
    for (const a of old) {
      if (!hosts.has(hostKey(t.id, a.id)) && readKept(keptKey(a.location!, path)) !== null) return a.id;
      if (t === paneOf()) await closeTab(t.id, a.id);
      else t.closed = [...(t.closed ?? []), a.id];
      if (isOpen(a)) return a.id;
    }
    return path;
  })();
}

/** Whether `a` is a text file of this browser's (Markdown, code, plain text), known by its path: shown and written by the view
 *  for every place's files (mountOwnText), in the next UI. */
export const ownText = (a: Artifact): boolean => uiNext() && !a.location && !!a.path && kindOf(a.path) === "file" && !ownEditor(a.path) && !SHOWN.test(extOf(a.path)) && locations().some((l) => l.id === "browser");
/** `renamed`: called where its file was found at another path: its tab is to go along (h.moved is called then). */
export const mountOwnText = (threadId: string, a: Artifact, h: Host, renamed: (from: string, to: string) => void) => {
  // (its tab's id changes as its file is moved: the host's key has it)
  mount(threadId, { ...a, location: "browser", get id() { return h.key.slice(h.key.indexOf("\u0000") + 1); } }, h);
  goAlong.set(h, renamed);
};
const goAlong = new WeakMap<Host, (from: string, to: string) => void>();

/** The tab of a file at `path` of the place `place` (a location's id), however it's opened, or moved there. */
export function placeArtifact(place: string, path: string): Artifact {
  if (place === "browser" && byPath(path)) return pathArtifact(path);
  const title = path.split("/").pop()!, ext = extOf(path), tab = { id: locationArtifactId(place, path), title, path, location: place, body: "", turn_id: "" };
  // (no copy of the file in the chat's record: the pane reads it from its location by path, as a workspace file)
  return TEXT_KINDS.has(ext) ? { ...tab, kind: "markdown" } : ext === "ipynb" ? { ...tab, kind: "notebook" } : /\.board\.json$/i.test(path) ? { ...tab, kind: "board" } : { ...tab, kind: "code", lang: ext };
}

/** Whether `a` is a file of one of this browser's hosts. What names one, or shows it, has `data-at-host`, by which it isn't
 *  shown while it isn't known whose the hosts are (index.html, hosts-ask). */
export const atHost = (a: Artifact) => !!a.location?.startsWith("machine:");

/** A host's tab kept under the address as it was written ("~/x", or its whole path there) is made the tab of that file of
 *  the home folder, as Files opens it; always a moment later, for its view may be being drawn. A path from the tree could
 *  itself start with the name of the home folder: a file that's there is left alone. */
function restoreHostPath(t: Thread, a: Artifact, loc: FileLocation): Promise<void> | undefined {
  const p = a.path, own = locationArtifactId(loc.id, "");
  if (!p || a.location !== loc.id || !atHost(a) || !a.id.startsWith(own)) return;
  // (version 48 put such a tab's path right, and left its id)
  const written = a.id.slice(own.length), put = written.startsWith("~/") && p === written.slice(1);
  if (p !== written && !put) return;
  if (written.startsWith("~/")) return Promise.resolve().then(() => makeTabOf(t, a, p, written.slice(1)));
  const home = homeOf(p, loc.homes?.() ?? []);
  if (!home || home === "/" || p === home || loc.status() !== "online") return;
  return loc.versions([p]).then(([v]) => {
    if (v && "missing" in v && loc.homes?.().includes(home)) makeTabOf(t, a, p, p.slice(home.length));
  }, () => {}); // (couldn't tell: keep the original tab)
}
/** `a`, a tab of `t` for the path `was`, made the tab of its place's file at `path`: its id, and its view, which was made for
 *  the old path; where that file has a tab already, that one is it. One with something of the person's in it stays. */
function makeTabOf(t: Thread, a: Artifact, was: string, path: string) {
  const from = a.id, h = hosts.get(hostKey(t.id, from)), id = locationArtifactId(a.location!, path), same = was === path;
  const there = t.artifacts.find((x) => x.id === id) as TabArt | undefined;
  if (a.path !== was || a === there || !t.artifacts.includes(a)) return;
  // (a view of the file itself goes on as it is; and two of one file share what's kept of it, so neither goes then)
  if ((!same || there) && (hasUnsaved(a.location!, was) || (h && (h.unsaved?.() || goesOn(h) || (same && h.dispose))))) return;
  if (h) {
    hosts.delete(h.key);
    if (same && !there) { h.key = hostKey(t.id, id); hosts.set(h.key, h); }
    else { h.el.remove(); void h.dispose?.(); }
  }
  const shut = closedOf(t), open = !shut.delete(from);
  if (there) {
    t.artifacts = t.artifacts.filter((x) => x !== a);
    if (open) { shut.delete(id); if (!(a as TabArt).preview) delete there.preview; }
  } else {
    a.id = id;
    a.path = path;
    if (!open) shut.add(id);
  }
  if (Array.isArray(t.closed)) t.closed = [...shut];
  const shown = t === paneOf();
  if (shown && openArtifact === from) setOpenArtifact(id);
  if (t === FILES) { homeRenamed(from, id); saveHome(); } else save();
  if (shown) { setHeadKey(""); renderArtifacts(); }
}
/** Once a host has said where its home is, include the tabs behind the one shown. */
export function restoreHostTabs(loc: FileLocation) {
  const all = new Set([FILES, ...state.threads]);
  for (const k of hosts.keys()) { const t = threadOfKey(k); if (t) all.add(t); }
  for (const t of all) for (const a of [...t.artifacts]) void restoreHostPath(t, a, loc);
}

/** A place that isn't connected in this page now, as a FileLocation: everything asked of it says so. */
const isAway = new WeakSet<FileLocation>();
function awayPlace(l: FileLocation): FileLocation {
  const no = async (): Promise<never> => { throw Object.assign(new Error("that place isn't connected here now"), { code: "offline" }); };
  const p: FileLocation = { id: l.id, label: l.label, kind: l.kind, caps: l.caps, writable: () => l.writable(), status: () => "offline", onChange: () => () => {}, list: no, read: no, versions: no, writeIfUnchanged: no, create: no, rename: no, trash: no, mkdir: no, unlink: no };
  isAway.add(p);
  return p;
}

/** `l`'s place as it's registered now, whichever FileLocation that is: a computer that reconnects is registered anew
 *  under its id; away meanwhile, all asked of it says so. Its onChange tells of each coming and going too. */
function following(l: FileLocation): FileLocation {
  const here = () => locations().find((x) => x.id === l.id), away = awayPlace(l), now = () => here() ?? away;
  const onChange = (cb: () => void, path?: string) => {
    let at = here(), off = at?.onChange(cb, path);
    const offAll = onLocations(() => { const n = here(); if (n === at) return; off?.(); at = n; off = n?.onChange(cb, path); cb(); });
    return () => { offAll(); off?.(); };
  };
  return new Proxy({} as FileLocation, { get: (_, k) => { if (k === "onChange") return onChange; const at = now(), v = Reflect.get(at, k); return typeof v === "function" ? v.bind(at) : v; } });
}

/** Open a location's file beside a chat: the chat shown (the Files tree's open action, BrowserHost.openLocation), or
 *  `threadId`'s (an agent's open: the chat whose agent asked, even if another is shown by the time it answers; its
 *  tab is there, and shown, when that chat is shown again). This browser's notebook or board opens as the Files section
 *  opens it (the notebook itself), never as its document's JSON. `how`: the tree's single click (a preview tab) or double
 *  click. `into`: the chat the person opened it from, where another may be shown by now. */
export function openLocationFile(loc: FileLocation, e: LocationEntry, threadId?: string, how: TabHow = {}, into?: OpenInto): Promise<void> | undefined {
  // (the Files tree's open: in the place shown, Home's tabs or the chat's pane, page/home.ts)
  const art = placeArtifact(loc.id, e.path);
  // (one tab of it, whichever way it was opened: `art`'s, or one of the other form that can't be closed now)
  // (…the one its agent wrote, where the chat has it)
  const its = async (t: Thread) => {
    const id = art.location ? art.id : await oneTab(t, e.path);
    if (loc.homes) {
      const ids = new Set(["~", ...loc.homes()].map((h) => locationArtifactId(loc.id, h + e.path)));
      await Promise.all(t.artifacts.filter((a) => ids.has(a.id)).map((a) => restoreHostPath(t, a, loc)));
    }
    return (art.location && t.artifacts.find((a) => a.turn_id && a.location === art.location && a.path === art.path)) || (t.artifacts.find((a) => a.id === id) ?? art);
  };
  // (the person's: through addTab, which leaves the chat shown as it is where that isn't the one it was opened in)
  if (threadId === undefined) return placeFor(into).then(async (t) => { if (t) await addTab(t, await its(t), how); });
  const thread = session.chat(threadId);
  if (!thread) return;
  void its(thread).then((a) => {
    // (an agent's open isn't the person's)
    if (thread === paneOf()) return addTab(thread, a, { ...how, agent: true });
    // (its tab open again if it was closed, and the last one: the one shown once the chat is)
    pickTab(thread.id, tabKey(a));
    const closed = !!thread.closed?.includes(a.id);
    if (!closed && thread.artifacts.at(-1) === a) return;
    if (closed) thread.closed = thread.closed!.filter((x) => x !== a.id);
    thread.artifacts = [...thread.artifacts.filter((x) => x !== a), a];
    save();
  });
}

const KEEP_OPEN = " Keep this page open";
/** two words of the line that says how a file is saved, a full stop between them where the first has no end of its own */
const stop = (said: string, more: string) => (more && !said.endsWith("…") ? `${said}.` : said) + more;
const SAY: Record<DocState["kind"], string> = { loading: "Loading…", gone: "", away: "Can't reach it", clean: "Saved", saving: "Saving…", conflict: "Not saved", failed: "Not saved" };

// (the person's unsaved text, kept in this tab across a reload of the page (sessionStorage), with the version it was
//  based on: put back when the file opens again, written if the file is still that version, else asked; a host's file's
//  also in this browser, for after the tab is closed: kept-files.ts)
const KEPT = UNSAVED_PREFIX;
export type Kept = { text: string; base: string | null; sent?: Sent | null; as?: "text" | "notebook"; /** 1 (or true): what was typed after it couldn't be kept; 2: typed on from such a text. Never saved unasked */ old?: 0 | 1 | 2 | true; /** when it was typed: only of a text kept from an earlier page */ at?: number; /** its place's name, for when that is forgotten here */ place?: string; /** what the person calls it, where its path here isn't that */ name?: string; /** which of this browser's files, by its id there */ fid?: string };
/** What a tab carries over when its place is connected again (another FileLocation under the same id) or goes: its
 *  unsaved text (not only in sessionStorage, which may be full), and where the person was. */
type Carry = { kept: Kept | null; edit: boolean; sel: [number, number] | null; focus: boolean; /** in a Markdown editor: the letters before the caret */ at?: number | null };
/** …and to the view opened next for a file that went to another place while it was typed in; by its key there. */
const arriving = new Map<string, Carry>();
/** How many letters are before the caret in `el`; null: it isn't there. */
const caretIn = (el: HTMLElement): number | null => {
  const s = getSelection();
  if (!s?.focusNode || !el.contains(s.focusNode)) return null;
  const r = document.createRange();
  r.setStart(el, 0); r.setEnd(s.focusNode, s.focusOffset);
  return r.toString().length;
};
/** The caret after the `n`th letter of `el`. */
const putCaret = (el: HTMLElement, n: number) => {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let last: Text | null = null;
  while (w.nextNode()) { last = w.currentNode as Text; if (n <= last.length) break; n -= last.length; }
  if (last) getSelection()?.collapse(last, Math.min(n, last.length));
};
const keptKey = (locId: string, path: string) => KEPT + JSON.stringify([locId, path]);
// (what this document kept, as written, by key, and what was there as it began: once it's over, a later page of this tab
//  may have kept its own text of the same file there, which isn't this one's to replace, remove or take)
const fileOfKept = (k: string): [string, string] => JSON.parse(k.slice(KEPT.length));
const keptHere = new Map<string, string>();
try { for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i)!; if (k.startsWith(KEPT)) keptHere.set(k, sessionStorage.getItem(k)!); } } catch {}
/** Whether what is kept at `k` now is this document's: always, until it's over. */
const keptIsOurs = (k: string) => { if (!over) return true; try { return sessionStorage.getItem(k) === (keptHere.get(k) ?? null); } catch { return false; } };
// (…and what a renamed or moved file's view handed to the one opened for it now, whatever room sessionStorage has; till
//  that one is shown (its chat isn't, say), leaving the page asks first)
const handed = new Map<string, Kept>();
function handTo(k: string, v: Kept) {
  letWait(k);
  waitWith(k, v);
}
function waitWith(k: string, v: Kept) {
  if (signedOutOf(k)) return;
  handed.set(k, v);
  writeKept(k, v);
  flush(); // (what was kept under its name before is gone)
  const f = () => handed.has(k);
  leftBehind.set(k, f);
  unsavedDocs.set(f, k);
  guardLeave(); // (its old view's warning may be off already)
}
// (the views that wait while text left by a page that's gone is looked for, by file: the first one still there has it;
//  none is, its tab closed meanwhile, say: it waits for the next)
const looking = new Map<string, Set<(v: Kept | null) => boolean>>();
function lookFor(k: string, view: "text" | "notebook", has: (v: Kept | null) => boolean) {
  const now = looking.get(k);
  if (now) { now.add(has); return; }
  const all = new Set([has]);
  looking.set(k, all);
  void takeLeft(k, view).then((v) => {
    looking.delete(k);
    for (const f of all) if (f(v)) v = null;
    if (v) waitWith(k, { ...v, as: view });
  });
}
/** What waits at `k`, taken from there. */
function letWait(k: string): Kept | null {
  const v = handed.get(k) ?? readKept(k), f = leftBehind.get(k);
  handed.delete(k);
  leftBehind.delete(k);
  if (f) unsavedDocs.delete(f);
  writeKept(k, null);
  return v;
}
/** A space, where the 3D view is offered. */
const isSpace = (p: string) => !!__SB_SPACE__ && /\.space\.json$/i.test(p) && spaceOffered();
/** The view a file has in a tab (mount below): "text", "notebook", or null, one that takes no text kept from another. */
const viewOf = (a: Artifact): "text" | "notebook" | null => {
  const p = a.path!, other = a.location !== "browser";
  if (!a.location) return ownText(a) ? "text" : null;
  if (extOf(p) === "ipynb" && other) return "notebook";
  return (extOf(p) === "tex" && other && __SB_LATEX__) || isSpace(p) || SHOWN.test(extOf(p)) ? null : "text";
};
// (this browser's files whose last typed text went into a copy beside them, by the files' ids, till the person has seen to it:
//  each says so when it's opened, whatever name it has by then. The newest ones; nothing of their text)
const COPIES = "sb-text-copies";
// (the third: "latest", or "other" where the file may have later text than the copy)
type InCopy = "latest" | "other";
const copiesOf = (): [string, string, InCopy][] => { try { const v = JSON.parse(localStorage.getItem(COPIES) ?? "[]"); return Array.isArray(v) ? v.filter((x) => Array.isArray(x) && x.length === 3 && x.every((y) => typeof y === "string")) : []; } catch { return []; } };
function copyNoted(of: string | undefined, copy: string | null | undefined, which: InCopy = "latest") {
  if (!of || copy === undefined || of === copy) return;
  const all = copiesOf();
  if (copy && which === "other" && all.some(([f, c, w]) => f === of && c !== copy && w === "latest")) return;
  try { localStorage.setItem(COPIES, JSON.stringify([...all.filter(([f]) => f !== of), ...(copy ? [[of, copy, which]] : [])].slice(-50))); } catch {}
  lookAgain();
}
const fidAt = (path: string) => workspace?.stat(path).then((e) => e?.fid ?? undefined, () => undefined) ?? Promise.resolve(undefined);
/** …where that copy of the file at `path` is now, if there is one. */
async function copyOf(path: string): Promise<{ path: string; which: InCopy; seen: () => void } | null> {
  if (!copiesOf().length) return null;
  const of = await fidAt(path), [, copy, which = "other"] = copiesOf().find(([f]) => f === of) ?? [], at = copy ? await workspace!.pathOfFile(copy).catch(() => null) : null;
  return at?.ok && at.path !== path ? { path: at.path, which, seen: () => copyNoted(of, null) } : null;
}
/** What a closed file's text was kept as, said, with the way there. */
const sayKept = (loc: FileLocation, as: string, text: string) => toastKept(text, () => openLocationFile(locations().find((l) => l.id === loc.id) ?? loc, { path: as, kind: "file", size: 0, mtime_ms: 0, version: "" }));
/** The person's unsaved text of a file that's at `path` of `place` now: to the view opened for it there, which asks or
 *  writes; where that view can't take it (another kind of file now, or this browser's own editors), kept as a copy
 *  beside the file, said; a host's file's is left for whoever opens it there instead (kept-files.ts), till there is a copy
 *  of it where it's an editor of this browser's own that opens it (copyLeft). `was`: its key where
 *  it was; `out`: the text as the file would have it. */
async function handOn(place: string, path: string, v: Kept, view: "text" | "notebook", was: string, out = v.text): Promise<void> {
  v = { ...v, as: view };
  const from = JSON.parse(was.slice(KEPT.length))[0] as string, now = keptKey(place, path);
  if (notOurs.has(was)) notOurs.add(now);
  if (viewOf(placeArtifact(place, path)) !== view && leave(place, path, v, from.startsWith("machine:") ? from : typedOn(was) ?? typedOn(now))) {
    // (what's typed in it from here on is no part of that text)
    ownNow(was); ownNow(now);
    lookAgain();
    return copyLeft(place, path, { text: v.text, out });
  }
  cameFrom(now, from);
  if (viewOf(placeArtifact(place, path)) === view) return handTo(keptKey(place, path), v);
  // (with this page, which asks before it's left, till the copy is made)
  const k = keptKey(place, path);
  handTo(k, v);
  await copying(async () => { if (handed.get(k) === v && await asCopy(place, path, out, undefined, v.at === undefined ? "latest" : "other") && handed.get(k) === v) { letWait(k); guardLeave(); } });
  lookAgain();
}
/** Whether an editor of this browser's own opens the file at `path` of `place`, not a view here. */
const elsewhere = (place: string, path: string) => { const a = placeArtifact(place, path); return !a.location && viewOf(a) === null; };
// (the copies, one after another; an editor offers what's left once they're made)
let copies: Promise<void> = Promise.resolve();
const copying = (f: () => Promise<void>) => (copies = copies.then(f).catch(() => {}));
/** What closed pages left of the file at `path`, or of what's under that folder, where an editor of this browser's own
 *  opens it: a copy beside the file, and kept no more once that's there. `now`: a text just left, `out` as its file has it. */
async function copyLeft(place: string, path: string, now?: { text: string; out: string }) {
  if (place !== "browser") return;
  await copying(async () => {
    for (const l of await leftUnder(place, path)) if (elsewhere(place, l.path) && l.there() && await asCopy(place, l.path, l.text === now?.text ? now.out : l.text, "in this browser: open it to download them", l.text === now?.text ? "latest" : "other")) l.drop();
  });
  lookAgain();
}
/** Text of the file at `path` as a copy beside it, said; false: it couldn't be, said too, and `where` it is then. */
async function asCopy(place: string, path: string, text: string, where = "in this page till you open it", which: InCopy = "latest"): Promise<boolean> {
  const loc = locations().find((l) => l.id === place);
  let why = "that place isn't connected here now";
  for (let i = 1; loc && i <= 50; i++) {
    const p = copyPath(path, i);
    try { await loc.create(p, new TextEncoder().encode(text)); sayKept(loc, p, `${path}: your last changes weren't saved there; they're kept as ${p}.`); if (place === "browser") void Promise.all([fidAt(path), fidAt(p)]).then(([of, copy]) => copyNoted(of, copy, which)); return true; }
    catch (e) { why = String((e as Error)?.message ?? e); if ((e as { code?: string }).code !== "exists") break; }
  }
  toast(`${path}: your last changes aren't saved (${why}); they're kept ${where}.`, 8000);
  return false;
}
// (signed out: text typed on a host goes from this page too, where its file is in this browser now: the file is shown as
//  it is, and nothing of that text is written again)
const drops = new WeakMap<Host, { key: string; end: () => void; drop: () => void; look: () => void }>();
/** Each view here offers what closed pages left of its file, and it can't show, as that is now. */
const lookAgain = () => { for (const h of hosts.values()) drops.get(h)?.look(); };
if (typeof window !== "undefined") window.addEventListener("storage", (e) => { if (e.key === COPIES || (e.key?.startsWith(FILE_KEPT_PREFIX) && (e.newValue === null) !== (e.oldValue === null))) lookAgain(); });
if (typeof window !== "undefined") window.addEventListener(HOSTS_FORGOTTEN, () => {
  const shown: (() => void)[] = [];
  forgetTyped((k) => {
    letWait(k);
    for (const h of hosts.values()) { const d = drops.get(h); if (d?.key === k) shown.push(() => d.drop()); }
  });
  // (what waits for a view of a host's file: none comes)
  for (const k of new Set([...handed.keys(), ...leftBehind.keys()])) if (fileOfKept(k)[0].startsWith("machine:")) letWait(k);
  for (const f of shown) f();
  guardLeave();
  // (once their records are gone too)
  setTimeout(lookAgain);
});
/** Text waiting for a file (its tab's view not made since it was handed over, or its place away) that was renamed or
 *  moved again, or is under a folder that was: it waits at the new path. */
export function movedKept(from: { place: string; path: string }, to: { place: string; path: string }) {
  moveLeft(from, to);
  void copyLeft(to.place, to.path);
  const keys = new Set(handed.keys());
  try { for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i)!; if (k.startsWith(KEPT)) keys.add(k); } } catch {}
  for (const k of keys) {
    let place = "", path = "";
    try { [place, path] = JSON.parse(k.slice(KEPT.length)); } catch { continue; }
    if (place !== from.place || !(path === from.path || path.startsWith(from.path === "/" ? "/" : from.path + "/"))) continue;
    // (one with a view open hands its own over; one still waiting is one its view couldn't take)
    if (!handed.has(k) && [...hosts.keys()].some((h) => h.endsWith("\u0000" + locationArtifactId(place, path)) || h.endsWith("\u0000" + placeArtifact(place, path).id))) continue;
    const v = letWait(k);
    if (v) void handOn(to.place, to.path + path.slice(from.path.length), v, v.as ?? (extOf(path) === "ipynb" ? "notebook" : "text"), k);
  }
  guardLeave();
}
/** Unsaved text waits for this tab's view. */
export const textWaits = (a: Artifact) => !!a.location && !!a.path && handed.has(keptKey(a.location, a.path));
const readKept = (k: string): Kept | null => (keptIsOurs(k) ? tabText(k) : null);
/** Whether this tab has unsaved text of a file elsewhere: kept, or only in the file's tab (sessionStorage may be full). */
export const hasUnsaved = (locId: string, path: string) => { const k = keptKey(locId, path); return readKept(k) !== null || [...unsavedDocs].some(([f, of]) => of === k && f()); };
// (the files of this browser typed in after another account was signed in here: none of that is kept, for the next page
//  would save it as the files' own account's; what was kept before stays)
const notOurs = new Set<string>();
function writeKept(k: string, v: Kept | null) {
  if (!keptIsOurs(k) || notOurs.has(k)) return;
  if (v) keepFile(k, v, keepInTab(k, v));
  else { try { sessionStorage.removeItem(k); } catch {} keepFile(k, null); }
  try { const now = sessionStorage.getItem(k); if (now === null) keptHere.delete(k); else keptHere.set(k, now); } catch {}
}
// (while any location file has text that isn't written (unsaved, refused, failed): leaving the page asks first. The
//  listener is there only while such text is: a page with a beforeunload listener at all is treated differently by the
//  browser on a reload (the paired agent's reconnect after a reload was lost with one always present), so a page with
//  nothing unwritten has none, exactly as before)
const unsavedDocs = new Map<() => boolean, string>(); // (each with its file's key)
const onlyRuns = new WeakMap<() => boolean, () => boolean>(); // (a notebook's: all that's unsaved is what its cells wrote)
// (text of this browser's own files that is kept for sure is back as its file is opened again: not asked)
const onLeave = (ev: BeforeUnloadEvent) => { if (![...unsavedDocs].some(([f, k]) => f() && !onlyRuns.get(f)?.() && !(k.startsWith(`${KEPT}["browser",`) && isKept(k)))) return; ev.preventDefault(); ev.returnValue = ""; };
let guarding = false;
// (text left waiting with a tab whose chat was left while its place wasn't connected: it still asks first)
const leftBehind = new Map<string, () => boolean>();
function guardLeave() {
  const any = [...unsavedDocs.keys()].some((f) => f());
  if (any && !guarding) addEventListener("beforeunload", onLeave);
  else if (!any && guarding) removeEventListener("beforeunload", onLeave);
  guarding = any;
}

/** Whether text of the person's in a location's file isn't written there, in a tab here or left waiting with its chat. */
/** The names of the computers' whiteboards here with something typed in an open note or code item, which isn't in their files yet. */
export const notesTyped = (): string[] => [...unsavedDocs].flatMap(([f, k]) => { const [place, path] = JSON.parse(k.slice(KEPT.length)); return inNote.get(f)?.() && place.startsWith("machine:") ? [path.split("/").pop()] : []; });
const inNote = new WeakMap<() => boolean, () => boolean>();
export const locationsUnsaved = () => [...unsavedDocs.keys()].some((f) => f());
/** The bar's clicks, per tab: one not settled yet, and from when the question shown takes answers. */
type Clicks = { clicked: boolean; from: number };
const clicks = (): Clicks => ({ clicked: false, from: 0 });

/** Whether `text` is an earlier one put back, `before` (1), or was typed on from it (2). */
const earlier = (before: Kept | null, text: string): 0 | 1 | 2 => (!before?.old ? 0 : before.old !== 2 && text === before.text ? 1 : 2);
/** The pane's bar for a doc's state: a change elsewhere (Reload theirs / Keep mine), the file gone (Save as new), a
 *  write that failed or a place out of reach (Try again); none while it's fine. `mine`/`theirs`: the view's own (a
 *  notebook's, which shows its file again itself). `unkept`: why its text would be gone with the page.
 *  `old`: it isn't the last text typed (1), or was typed on from such a one (2). */
function docBar(doc: LocationDoc, name: string, setBar: (b: Host["bar"]) => void, g: Clicks, o: { ask: () => void; keepMine?: () => Promise<void>; reloadTheirs?: () => Promise<void>; unkept?: string; old?: 0 | 1 | 2 }) {
  const st = doc.state();
  // (a choice that didn't go (Keep mine, Save as new, offline): said on the bar, the choice still the person's)
  const gone = o.unkept ? ` ${o.unkept}` : "", why = (doc.failedChoice ? ` (that didn't go: ${doc.failedChoice})` : "") + gone;
  // (a question that comes up where the person has just clicked (its first answer didn't settle it, or Try again found a
  //  change): the second click of a double click isn't an answer to it; a moment to read it first)
  if (st.kind === "clean") g.clicked = false;
  if (st.kind === "conflict" && g.clicked) { g.clicked = false; g.from = performance.now() + 600; }
  const answer = (f: () => Promise<void>) => () => { if (performance.now() < g.from) return; g.clicked = true; o.ask(); void f(); };
  if (st.kind === "conflict" && st.why === "changed") setBar({ kind: "conflict", text: (o.old === 1 ? `This is an earlier text of yours of ${name}, not saved there: what you typed after it couldn't be kept.` : o.old ? `You typed on from an earlier text of yours of ${name}, and it isn't saved there: what you had typed after that one couldn't be kept.` : `${name} changed elsewhere since you opened it; your text here isn't saved there.`) + why, actions: [{ label: "Reload theirs", run: answer(o.reloadTheirs ?? (() => doc.reloadTheirs())) }, { label: "Keep mine (replace theirs)", run: answer(o.keepMine ?? (() => doc.keepMine())) }] });
  else if (st.kind === "conflict") setBar({ kind: "gone", text: `${name} was deleted or moved; your text here isn't saved.${why}`, actions: [{ label: "Save as new", run: answer(() => doc.saveAsNew()) }] });
  else if (st.kind === "failed") setBar({ kind: "refused", text: `Not saved: ${st.why}. Your text stays here.${gone}`, actions: [{ label: "Try again", run: answer(() => doc.retry()) }] });
  else if (st.kind === "away") setBar({ kind: "refused", text: `${name} can't be reached now (${st.why})${doc.unsaved() ? "; your text stays here" : ""}.${gone}`, actions: [{ label: "Try again", run: answer(() => doc.retry()) }] });
  else setBar(null);
}

/** What there is of text from before the file at `path` had this name, that its view can't show: offered as a download. */
const offerOf = (path: string, text: string, drop: () => void): NonNullable<Host["bar"]> => ({ kind: "refused", text: `Your last changes to ${path}, from before it had this name, aren't saved and can't be shown in this view.`, actions: [{ label: "Download a copy", run: () => { saveDownload({ name: copyName(path), text, type: "text/plain;charset=utf-8" }); drop(); } }] });
/** The same for a file of this browser's in an editor of its own (pane-hosts.ts), of which no copy could be made. */
export function offerLeft(h: Host, path: string) {
  const key = keptKey("browser", path);
  let nth = 0;
  const look = async () => {
    const n = ++nth, now = () => n === nth && hosts.get(h.key) === h;
    for (let c; c !== copies; ) await (c = copies);
    if (!now()) return;
    // (a tab of the other form has its own there: oneTab)
    const form = "\u0000" + locationArtifactId("browser", path), own = handed.get(key) ?? ([...hosts.keys()].some((k) => k.endsWith(form)) ? null : readKept(key));
    const its = own ? { text: own.text, drop: () => { letWait(key); guardLeave(); } } : mayBeLeft(key) ? await leftFor(key, null) : null;
    if (!now() || (!its && !h.notice)) return;
    h.notice = its && offerOf(path, its.text, () => { its.drop(); h.notice = null; if (shownHost() === h) renderBar(h); void look(); });
    if (shownHost() === h) renderBar(h);
  };
  const again = () => void look();
  drops.set(h, { key, end: () => {}, drop: again, look: again });
  again();
}
/** The name a file's text is downloaded under when it couldn't be kept anywhere. */
const copyName = (path: string) => copyPath(path.split("/").pop()!);

/** Which of this browser's files a view was opened for, by its id, where any text waits to be put back in one. */
const identity = new WeakMap<Host, { path: string; fid: string | undefined }>();
async function identify(h: Host, path: string) {
  const fid = await workspace?.stat(path).then((e) => e?.fid ?? undefined, () => undefined);
  await follow(keptKey("browser", path), fid, async (id) => { const at = await workspace!.pathOfFile(id); return at.ok ? at.path : null; }).catch(() => {});
  identity.set(h, { path, fid });
}
const askFor = (a: Artifact) => void locations().find((l) => l.id === a.location)?.reach?.();
function mount(threadId: string, a: Artifact, h: Host, carry: Carry | null = null, checked = false) {
  const loc = locations().find((l) => l.id === a.location), here = a.location === "browser";
  if (!checked && loc && atHost(a) && !carry) {
    const t = threadOfKey(h.key);
    const wait = !loc.homes?.().length && loc.status() === "online" && loc.homesSoon
      ? loc.homesSoon().then(() => (t ? restoreHostPath(t, a, loc) : undefined)) : t && restoreHostPath(t, a, loc);
    if (wait) {
      h.el.textContent = "Loading…";
      void wait.then(() => { if (hosts.get(h.key) === h) mount(threadId, a, h, carry, true); });
      return;
    }
  }
  if (!carry) { const k = keptKey(a.location!, a.path!), c = arriving.get(k); arriving.delete(k); if (c && viewOf(a) === "text" && handed.has(k)) carry = c; }
  let path = a.path!; // (this, its name and its key: a notebook that runs is renamed as it is, h.moved)
  h.el.toggleAttribute("data-at-host", atHost(a));
  // (the classic UI: a location's file never opens as the workspace file at the same path; said where it opens)
  if (!uiNext()) {
    h.el.innerHTML = `<div class="file-path">${esc(path)}</div><div class="file-body"><p class="muted" style="padding:12px">This file is from another place in your Files; it opens in the new Agents page (add <code>?ui=next</code> to the address).</p></div>`;
    h.copy = () => "";
    return;
  }
  let name = path.split("/").pop() || path;
  let says: Host["bar"] = null, notice: Host["bar"] = null; // (`notice`: there while the view has nothing to say, `says`)
  const drawBar = () => { if (hosts.get(h.key) !== h) return; h.bar = says ?? notice; if (shownHost() === h) renderBar(h); };
  const setBar = (b: Host["bar"]) => { says = b; drawBar(); };
  // (whose the texts kept are isn't settled yet: a moment)
  // (…nor which file this is, where something was typed in one of this browser's that isn't in it: that goes by the file)
  const mine = a.location === "browser" && !carry ? identity.get(h) : undefined;
  const wait = carry ? null : settling() ?? (a.location === "browser" && mine?.path !== path && anyLeft() ? identify(h, path) : null);
  if (wait) { const head = placeHead({ name, place: here ? hereName : loc?.label ?? "", path, address: null }); head.say("Loading…"); h.el.replaceChildren(head.head); void wait.then(() => { if (hosts.get(h.key) === h) { h.el.replaceChildren(); mount(threadId, a, h); } }); return; }
  let key = keptKey(a.location!, path);
  // (a view that takes no text (a picture, the LaTeX editor's frame) leaves it waiting, the page still asking)
  const own1 = readKept(key), waits = handed.get(key) ?? (own1 && mine?.path === path ? bound(own1, mine.fid) : own1), takes = !loc || (viewOf(a) !== null && (waits?.as ?? viewOf(a)) === viewOf(a));
  const before = carry?.kept ?? (takes ? waits : null);
  const head = placeHead({ name, place: here ? (loc ? hereName : "My files") : loc?.label ?? before?.place ?? a.location ?? "", path, address: loc ? placeAddress(loc, path) : null });
  // (Reload, Try again and the rest are the person's: its place is reached for first, if it's away)
  const ask = () => askFor(a);
  head.reloadB.addEventListener("click", ask);
  const box = Object.assign(document.createElement("div"), { className: "file-body place-body" });
  h.el.replaceChildren(head.head, box);
  if (takes) handed.delete(key);
  const left = takes ? leftBehind.get(key) : undefined;
  if (left) { leftBehind.delete(key); unsavedDocs.delete(left); }
  // (…and stored: what the view keeps of its own never takes its place, till it's downloaded)
  let own = takes ? null : waits;
  if (own && !handed.has(key)) waitWith(key, own);
  // (…offered, and after it, one by one, what closed pages left of the file that this view can't show either)
  let nth = 0;
  const offer = async () => {
    const n = ++nth, its = own ? { text: own.text, drop: () => { own = null; letWait(key); guardLeave(); } } : loc && mayBeLeft(key) ? await leftFor(key, viewOf(a)) : null;
    if (n !== nth || hosts.get(h.key) !== h || drops.get(h)?.look !== look) return;
    notice = its && offerOf(path, its.text, () => { its.drop(); notice = null; drawBar(); void offer(); });
    if (!notice && loc?.kind === "browser") {
      const copy = await copyOf(path);
      if (n !== nth || hosts.get(h.key) !== h || drops.get(h)?.look !== look) return;
      const done = (then?: () => void) => () => { copy!.seen(); notice = null; drawBar(); then?.(); };
      notice = copy && { kind: "refused", text: `${copy.which === "latest" ? "Your latest typing" : "Other typing of yours"} is in ${copy.path.slice(1)}.`, actions: [{ label: "Open", run: done(() => void openLocationFile(loc, { path: copy.path, kind: "file", size: 0, mtime_ms: 0, version: "" })) }, { label: "OK", run: done() }] };
    }
    drawBar();
  };
  const look = () => void offer();
  const put = (v: Kept | null) => { if (takes || !handed.has(key)) writeKept(key, v); };
  // (text of a view that ends before the person answered for it: the file's next view has it)
  const waitHere = (v: Kept | null) => { if (v && (takes || !handed.has(key))) waitWith(key, v); };
  // (its file is at `to` now, and this view goes on: what's kept for after the page is closed is kept under its new name)
  const renamed = (to: string) => {
    put(null);
    a.path = path = to;
    a.title = name = to.split("/").pop() || to;
    key = keptKey(a.location!, to);
    own = null;
    drops.get(h)!.key = key;
    head.moved(to, placeAddress(loc!, to));
    look();
    return key;
  };
  // (this tab drawn again for the place as it's registered now)
  const again = (c: Carry | null) => { h.el.replaceChildren(); mount(threadId, a, h, c); };
  drops.set(h, { key, end: () => {}, drop() { this.end(); setBar(null); again({ kept: null, edit: false, sel: null, focus: false }); }, look });
  // (text of it typed in a page that's gone (its tab closed, the browser ended) before it was saved: put back)
  const view = viewOf(a);
  if (loc && view && !carry && !waits && (looking.has(key) || mayBeLeft(key))) {
    head.say("Loading…");
    lookFor(key, view, (v) => {
      if (hosts.get(h.key) !== h) return false;
      if (v && mine) v = bound(v, mine.fid);
      if (v) { writeKept(key, v); toast(v.old && v.old !== 2 ? `${name}: what you typed here before is back, but not the last of it, which couldn't be kept.` : `${name}: what you typed here before, and wasn't saved, is back.`, 6000); }
      again({ kept: v, edit: !!v, sel: null, focus: false });
      return true;
    });
    return;
  }
  look();
  if (loc && view && !before && mayBeLeft(key)) void whenLeft(key, view);
  if (!loc) {
    // (the place isn't connected in this page now (a host offline, Cloud not loaded): said; the tab stays, and opens
    //  the file once the place is back.  The person's unsaved text waits for it, and is never dropped by a close)
    // (its host forgotten here (a host's id, in no record): it never is, so the text itself is shown, to copy or download)
    const forgotten = /^machine:[a-z2-7]{26}$/.test(a.location ?? "") && !hostRecords().some((r) => `machine:${r.id}` === a.location);
    // (this browser's files closed, after a sign-out say: what happened, as for its files that open in an editor of their own)
    const closed = here && filesLocked();
    if (closed) box.append(Object.assign(document.createElement("p"), { className: "file-closed", textContent: whyClosed(name) }));
    head.say(closed ? "" : !forgotten ? "(that place isn't connected here now)" : before ? "Not saved" : "(its computer was forgotten in this browser)");
    const waiting = () => before !== null;
    const say = forgotten ? `Your last changes to ${path} aren't saved, and ${before?.place ?? "its computer"} was forgotten in this browser. Copy or download them before you close this.` : `Your last changes to ${path} aren't saved: that place isn't connected here now. They're put back once it is.`;
    if (forgotten && before && before.as !== "notebook" && viewOf(a) !== "notebook") {
      const pre = Object.assign(document.createElement("pre"), { className: "code code-view", textContent: before.text, tabIndex: 0 });
      pre.setAttribute("aria-label", `Your unsaved text of ${path}`);
      box.append(pre);
    }
    const off = onLocations(() => { if (locations().some((l) => l.id === a.location) && hosts.get(h.key) === h) { letGo(); again(carry); } });
    const letGo = () => { off(); unsavedDocs.delete(waiting); guardLeave(); };
    unsavedDocs.set(waiting, key);
    guardLeave();
    setBar(before ? { kind: "refused", text: say, actions: !forgotten ? [] : [{ label: "Copy", run: () => void copyText(() => before.text, "Copied your text") }, { label: "Download a copy", run: () => saveDownload(h.download!()) }] } : null);
    h.copy = () => before?.text ?? "";
    h.flush = undefined;
    h.unsaved = waiting;
    h.leave = async () => !waiting();
    // (leaving the chat isn't closing the tab: it's there when the chat is shown again, its text kept in this browser tab
    //  till then; the chat is never held up for a place that may be away for days)
    const waits = () => {
      // (by its key: a tab may have been moved to Home, pane.ts moveHost)
      if (leavingThread === null || !h.key.startsWith(`${leavingThread}\u0000`)) return false;
      writeKept(key, before);
      if (readKept(key)?.text !== before!.text) return false; // (sessionStorage is full: it isn't let go)
      const f = () => readKept(key) !== null;
      leftBehind.set(key, f);
      unsavedDocs.set(f, key);
      return true;
    };
    h.release = async () => { if (before && !waits()) return { ok: false, why: say }; letGo(); return { ok: true }; };
    h.dispose = async (drop) => { letGo(); if (before && !drop) waitWith(key, before); else writeKept(key, null); };
    h.download = () => before && { name: copyName(path), text: before.text, type: "text/plain;charset=utf-8" };
    return;
  }
  const ext = extOf(path), other = loc.kind !== "browser";
  const address = placeAddress(loc, path) ?? `${loc.label}: ${path}`;
  const use = (f: { text: () => string; flush: () => Promise<void>; release: Host["release"]; dispose: Host["dispose"]; download: Host["download"]; leave?: Host["leave"]; unsaved?: Host["unsaved"] }) => {
    h.copy = f.text; h.flush = f.flush; h.release = f.release; h.dispose = f.dispose; h.download = f.download;
    h.leave = f.leave; h.unsaved = f.unsaved;
  };
  // (a notebook: the notebook component with its toolbar, run on its host, or in this browser, its file the doc's)
  if (ext === "ipynb" && other) {
    const g = clicks();
    let letGo = false;
    let at = loc;
    // (its text for after the page is closed: written out only when it's kept, not at each key)
    // (what its host's cells still write is no loss: it comes again from there. What they wrote is kept till it's saved)
    const nbKept = (): Kept | null => { const v = nb.comesAgain() ? null : nbNow(); return v && { ...v, as: "notebook" }; };
    const keepNb = () => { if (!nb.unsaved()) put(null); else if (takes || !handed.has(key)) keepFile(key, nbKept); };
    let old = before ? earlier(before, before.text) : 0;
    // (one put back and only looked at is as it was, however the notebook would write it)
    let asPut = !!before;
    const nbNow = (): Kept | null => (nb.unsaved() ? { text: asPut && nb.doc.text() === before!.text ? before!.text : nb.text(), base: nb.baseSha(), sent: nb.doc.unanswered(), place: loc.label, old } : null);
    const nb = mountPlaceNotebook({
      box, loc, path, host: hostPlace(loc), address: placeAddress(loc, path), toast, copied: (as, text) => sayKept(loc, as, text), workspace: async () => workspace, kept: before,
      state: () => { if (letGo) return; const st = nb.doc.state(); tooLargeOver(box, following(loc), path, st.kind === "gone" && st.large ? st.why : null); bar(); keepNb(); guardLeave(); },
      stay: (said) => stop(said, fileUnkept(key) ? KEEP_OPEN : ""),
      touched: () => { asPut = false; if (!letGo && (takes || !handed.has(key))) keepFile(key, nbKept); },
      edited: (changed) => { if (letGo) return; if (changed) asPut = false; if (changed && old === 1) { old = 2; bar(); } keepNb(); guardLeave(); if (changed) { const t = threadOfKey(h.key); if (t) pinTab(t, a.id); } },
      running: (on) => ranOrStopped(h, on), kernelChanged,
    });
    // (put back: stored all the while its file is read. The tab's own copy goes once it's kept for after the page is closed)
    if (!before) put(null); else if (keepNow(key, { ...before, as: "notebook" })) try { sessionStorage.removeItem(key); } catch {}
    const bar = () => { if (nb.doc.state().kind === "clean") old = 0; docBar(nb.doc, name, setBar, g, { ask, keepMine: () => nb.keepMine(), reloadTheirs: () => nb.reloadTheirs(), unkept: fileUnkept(key), old }); };
    onUnkept.add(bar);
    const unsaved = () => nb.unsaved();
    unsavedDocs.set(unsaved, key);
    onlyRuns.set(unsaved, nb.onlyRuns);
    guardLeave(); // (text put back: leaving while its file is still being read asks too)
    // (the place registered again under its id: its file read and written through that one, the old one never again, its
    //  kernel and cells as they are; gone: said, what's typed kept here till it's back)
    const off = onLocations(() => {
      if (letGo || hosts.get(h.key) !== h) return;
      const now = locations().find((l) => l.id === a.location) ?? awayPlace(loc);
      if (now === at || (now.status() === "offline" && at.id === now.id && isAway.has(now) && isAway.has(at))) return;
      nb.connect((at = now));
    });
    const gone = () => { letGo = true; off(); onUnkept.delete(bar); put(null); unsavedDocs.delete(unsaved); guardLeave(); };
    // (a notebook's host: the pane asks it whether a cell runs before it closes, and interrupts it if the person says)
    h.nb = {
      el: box, ready: nb.ready, shut: nb.shut, isRunning: nb.isRunning, kernel: nb.kernel, stopKernel: nb.stopKernel, interrupt: nb.interrupt, flush: nb.flush, release: nb.release, dispose: nb.dispose, download: nb.download, copyText: nb.text,
      hidden: (on: boolean) => { h.el.hidden = on; if (on) for (const p of document.querySelectorAll<HTMLElement>(".sbnb-pop:not(dialog)")) p.hidden = true; },
      edit: async () => ({ ok: false, code: "busy", why: "a notebook of another place isn't edited by cell here" }),
      runCreated: () => false, canRun: () => false, pageRun: () => { throw new Error("not here"); },
    } as unknown as NotebookHost;
    use({ text: nb.text, flush: nb.flush, leave: nb.leave, unsaved, release: async () => { const r = await nb.release(); if (r.ok) gone(); else guardLeave(); return r; }, dispose: async (drop) => { const v = drop ? null : nbKept(); gone(); waitHere(v); await nb.dispose(); }, download: nb.download });
    h.settle = nb.settle;
    h.stay = nb.stay;
    h.moved = (to) => {
      if (letGo || !nb.moved(to)) return false;
      put(null); // (what's kept for after the page is closed is kept under its new name)
      path = to;
      name = to.split("/").pop() || to;
      key = keptKey(a.location!, to);
      own = null;
      drops.get(h)!.key = key;
      unsavedDocs.set(unsaved, key);
      head.moved(to, placeAddress(at, to));
      keepNb();
      look();
      return true;
    };
    h.handOver = async (place, to) => { const v = nbNow(); gone(); const kept = v && handOn(place, to, v, "notebook", key); await nb.dispose(); await kept; };
    return;
  }
  // (text of it is kept by a page the browser says is still open: it may have been closed just now. Put back once it's over,
  //  or offered where something was done here meanwhile)
  async function whenLeft(k: string, v: "text" | "notebook") {
    if (!(await leftFree(k, v, AbortSignal.timeout(60_000)))) return;
    // (a page loaded again takes its own back first)
    await new Promise((ok) => setTimeout(ok, 1000));
    const still = () => hosts.get(h.key) === h && drops.get(h)?.look === look && key === k && mayBeLeft(k);
    const back = async (asked = true) => {
      if (!still()) return;
      await h.flush?.().catch(() => {});
      if (!still()) return;
      if (h.unsaved?.()) { toast(`${name}: what you typed now isn't saved yet. Press Put it back again once it is.`, 6000); return; }
      // (one started meanwhile isn't ended unasked)
      if (!asked && h.nb?.kernel?.()) return offer(true);
      await h.dispose?.();
      if (hosts.get(h.key) !== h) return;
      setBar(null);
      h.el.replaceChildren();
      mount(threadId, a, h);
    };
    if (!still()) return;
    const runs = !!h.nb?.kernel?.();
    if (!runs && !h.unsaved?.()) return back(false);
    offer(runs);
    function offer(runs: boolean) { notice = { kind: "refused", text: `What you typed in ${name} in a tab that is closed now isn't saved yet.${runs ? " Putting it back ends the kernel that runs here." : ""}`, actions: [{ label: "Put it back", run: () => void back() }] }; drawBar(); }
  }
  // (a .tex: the LaTeX editor's own page in a frame, its source and PDF side by side)
  if (ext === "tex" && other && __SB_LATEX__) {
    const tex = mountPlaceTexFrame(box, { loc: following(loc), path, address, edited: () => { const t = threadOfKey(h.key); if (t) pinTab(t, a.id); } });
    use(tex);
    h.settle = tex.settle;
    h.stay = tex.stay;
    return;
  }
  // (a space: the 3D view, as this browser's)
  if (isSpace(path)) {
    const at = following(loc);
    let dl = placeDownload(at, path);
    if (dl) head.head.append(" ", dl);
    mountSpaceView(h, spaceFilesOf(at), path, head, at, (to) => {
      path = to; name = to.split("/").pop() || to; key = keptKey(a.location!, to);
      own = handed.get(key) ?? readKept(key);
      drops.get(h)!.key = key;
      head.moved(to, placeAddress(at, to));
      const now = placeDownload(at, to);
      if (dl && now) dl.replaceWith(now);
      dl = now;
      look();
    });
    return;
  }
  // (a picture, a PDF: shown as it is, read only, with Download)
  if (SHOWN.test(ext)) {
    use(mountShownFile(box, { loc: following(loc), path, head }));
    return;
  }
  // (a board: the board's own frame, edited there and saved here as any text; its place followed, so one that's back is
  //  no new frame, and what's being written in it stays)
  const board = other && /\.board\.json$/i.test(path);
  mountText(threadId, a, h, board ? following(loc) : loc, head, box, setBar, before, carry, again, put, waitHere, renamed, board);
}

/** How long a file's move waits for a save of it that is on its way, before it's put off. */
const MOVE_WAITS_MS = 10_000;
/** The places whose whiteboards this page has said run their code here. */
const toldRuns = new Set<string>();
/** Markdown and code (any text): drawn (Markdown) or in colour (code), with ✎ Edit where the place is writable (the
 *  block editor, or the code editor with its colours behind the text); what isn't text is shown as it is. */
function mountText(threadId: string, a: Artifact, h: Host, loc: FileLocation, head: ReturnType<typeof placeHead>, box: HTMLElement, setBar: (b: Host["bar"]) => void, before: Kept | null, carry: Carry | null, again: (c: Carry | null) => void, put: (v: Kept | null) => void, waitHere: (v: Kept | null) => void, renamed: (to: string) => string, isBoard = false) {
  let path = a.path!, name = path.split("/").pop() || path, ext = extOf(path); // (this browser's own: another once it's moved, h.moved)
  const isMd = a.kind === "markdown" || TEXT_KINDS.has(ext);
  const toggle = head.toggle, saved = head.status;
  // (an .html: the page it is, or its source, as every other text. Its scripts: only of these two kinds of places, the person's own; others may write to a
  //  Cloud folder)
  const asCode = (t: string) => { const pre = document.createElement("pre"); pre.className = "code code-view"; paint(pre, t); return pre; };
  const page = !isMd && PAGE_KINDS.has(ext) ? htmlPage({ asks: loc.kind === "browser" || loc.kind === "machine", source: () => asCode(doc.text()) }) : null;
  const sourceB = page ? Object.assign(document.createElement("button"), { type: "button", className: "mode-toggle", textContent: "Source", hidden: true }) : null;
  let source = false;
  let mode: "view" | "edit" = "view";
  let timer = 0;
  let closing = false;
  let gone = false; // (this doc let go: it draws and keeps nothing more)
  let notKept = false; // (a close could neither save nor copy it: its text as it is now downloadable)
  const g = clicks();
  let large = false; // (it's too large to be shown)
  let shownAsIs: { dispose: () => Promise<void> } | null = null;
  // (code: in colour by its language, as the code page's (web/code/tokens.ts), up to this many characters; plain above)
  const COLOR_MAX = 256 * 1024;
  const lang = () => langOf(path) ?? blockLang(doc.text(), ext);
  const paint = (e: HTMLElement, t: string) => (t.length <= COLOR_MAX ? drawTokens(e, tokensOf(t, lang())) : (e.textContent = t));
  const view = Object.assign(document.createElement("div"), { className: "place-view" });
  // (the code editor: a textarea over its own colours, which scroll with it)
  const wrap = Object.assign(document.createElement("div"), { className: "code-wrap" });
  const hl = Object.assign(document.createElement("pre"), { className: "code code-hl" });
  hl.setAttribute("aria-hidden", "true");
  const ta = Object.assign(document.createElement("textarea"), { className: "code-edit lf-edit", spellcheck: false, wrap: "off" });
  ta.setAttribute("aria-label", path);
  wrap.append(hl, ta);
  const fit = () => { hl.style.right = `${ta.offsetWidth - ta.clientWidth}px`; hl.style.bottom = `${ta.offsetHeight - ta.clientHeight}px`; hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft; };
  ta.onscroll = fit;
  const ro = new ResizeObserver(fit);
  ro.observe(ta);
  // (Markdown: its editor, and the button for its menu; fetched while the file is read)
  let ed: MdFile | null = null;
  if (isMd) { void mdComing(); fileLinks(box, () => following(loc), () => path); }
  const format = mdButtons(toggle, () => ed);
  const past = pastMarkdown(() => following(loc), () => path, () => pictures);
  const pictures = picturesOf(following(loc), () => path, () => { past.again(); if (ed) ed.refresh(); else if (isMd && !shownAsIs && !large) drawView(doc.text()); });
  const drawView = (t: string) => {
    if (isMd) { view.className = "doc board-text place-view"; view.innerHTML = md(t, { picture: pictures.get }); typeset(view); }
    else if (page && !source) { view.className = "place-view place-page"; if (page.el.parentNode !== view) view.replaceChildren(page.el); page.show(t); }
    else { view.className = "place-view"; view.replaceChildren(asCode(t)); }
  };
  // (a line of it asked for with its address: in code and plain text)
  const linesOf = () => lineView(threadId, loc.id, path, () => (isMd || shownAsIs || large || !doc.holds() ? null : mode === "edit" ? ta : view.querySelector<HTMLElement>("pre.code-view")));
  let lines = linesOf();
  let key = keptKey(loc.id, path);
  let since = before; // (what was put back, till the file has it)
  const keptNow = (): Kept => ({ text: doc.text(), base: doc.baseSha(), sent: doc.unanswered(), place: loc.label, old: earlier(since, doc.text()), ...((own?.file() ?? fid) ? { fid: own?.file() ?? fid } : {}), ...(typedHere ? {} : { at: before!.at }) });
  let restored = !before; // (what was kept is in the doc)
  let typedHere = before?.at === undefined, copied: (() => void) | null = null; // (the text is the person's latest: typed in this view, or in the one it goes on from)
  const keep = () => {
    if (gone) return;
    if (loc.others?.()) notOurs.add(key);
    const st = doc.state(), v = doc.unsaved() || st.kind === "conflict" || st.kind === "failed" ? keptNow() : null;
    put(v);
    // (saved, or given up for the file's: no text of a host's is left)
    if (!v && restored && st.kind === "clean") ownNow(key);
    guardLeave();
  };
  // (whether what's in the code editor is in the doc: only then can it be in the file)
  const inDoc = () => !!bd || isMd || mode !== "edit" || !wrap.isConnected || ta.value === doc.text();
  /** What was typed is in the editor alone: said, with a way to keep it. */
  const notHeld = () => {
    saved.textContent = SAY.failed;
    guardLeave();
    setBar({ kind: "refused", text: `What you typed in ${name} isn't saved. It is only here in the editor.`, actions: [{ label: "Keep as a copy", run: () => void (async () => {
      const t = ta.value;
      if (!(await asCopy(loc.id, path, t)) || ta.value !== t || hosts.get(h.key) !== h) return;
      if (!gone) letGo();
      doc.dispose();
      setBar(null);
      again(null);
    })() }] });
  };
  // (what isn't in the file yet is kept nowhere else: too long, or no room for it in this browser)
  const stay = () => { const why = doc.unsaved() ? fileUnkept(key) : ""; saved.title = why; return why ? KEEP_OPEN : ""; };
  const edited = (t: string) => {
    // (a close under way takes what's typed till it ends; a Markdown editor's own text as it closes is no edit)
    if (closing) { if (!bd && !isMd) { doc.edit(t); read = true; tt.typed(t); } return; }
    if (t !== doc.text()) { typedHere = true; copied?.(); copied = null; }
    if (!doc.edit(t) && !bd && !isMd) return notHeld();
    read = true; // (typed in: what comes from now on is a change)
    tt.typed(t);
    // (drawn on a board the file isn't now: asked, never written over what's there)
    if (bd && doc.unshown() && doc.unsaved()) doc.dispute();
    keep();
    // ("Saving…" only where a save will go: not while asked, or away, nor once what was typed is undone)
    const k = doc.state().kind;
    if (k === "clean" && !doc.unsaved()) paintState();
    else if (k === "clean" || k === "saving" || k === "failed") saved.textContent = stop(doc.saving(), stay());
    else if (since?.old) paintState(); // (typed on from an earlier text: said)
    clearTimeout(timer);
    timer = window.setTimeout(() => void doc.save(), 700);
  };
  let boardSay: string | null = null;
  // (where a whiteboard's code runs: short, in the room its head has left, so nothing moves; and in full over the page,
  //  once for its place, as code first runs)
  const runsHere = `Code in this whiteboard runs in this browser, not on ${loc.label}.`, note = Object.assign(document.createElement("span"), { className: "place-note", title: runsHere });
  if (isBoard) saved.before(note);
  const bd = isBoard ? boardFrame({ file: loc.id + "\u0000" + path, name, edited: (t) => edited(t), say: (why) => { boardSay = why; if (!gone) paintState(); }, runs: () => { if (gone || toldRuns.has(loc.id)) return; paintState(); if (note.textContent) { toldRuns.add(loc.id); toast(runsHere, 6000); } }, holds: () => { guardLeave(); if (!gone) paintState(); }, travel: () => void tt.show(true) }) : null;
  // (which of this browser's files it is: what is typed goes by that)
  let fid: string | undefined, rev: number | undefined, statted = false;
  const here = loc.kind === "browser", known = here ? workspace?.stat(path).then((e) => { fid = e?.fid ?? undefined; rev = e?.rev; }, () => {}).then(() => { statted = true; first = fid; }) : undefined;
  void known?.then(() => { if (!gone && doc.unsaved()) keep(); }); // (what was typed before that was known: said of this file)
  // (…and what isn't saved yet goes to that file, renamed elsewhere meanwhile, say, never to another that has its name now)
  const own = here ? followed(following(loc), () => doc.unsaved(), () => { if (!gone) paintState(); }) : null;
  let going = "", went = ""; // (where it was found under another name, and its tab is to go; and what's said of that from then on)
  let whyBeside = ""; // (what was typed is in a copy beside it from then on: why)
  // (its versions, TimeTravel's: what is typed, and each change that comes from elsewhere. The copy this browser keeps of it,
  //  shown while the file is read, is one only where the file is another by now, and once there is a history: its bundle
  //  isn't fetched to read a file)
  let copy: Earlier | null = null;
  const withCopy = (src: ReturnType<typeof historySource>) => ({ ...src, earlier: async (ms: number, after?: number) => [...((await src.earlier?.(ms, after)) ?? []), ...(copy ? [copy] : [])] });
  const startHistory = (src: ReturnType<typeof historySource>) => fileHistory(head.head, box, src, {
    name: () => name, text: () => (doc.holds() ? doc.text() : null), sure: () => sure, may: () => !closing && doc.holds() && (doc.writable() || doc.waits()),
    revert: (t) => { edited(bd ? asWas(t, doc.text()) : t); tt.flush(); show(false); },
    ...(bd ? { board: () => { const b = boardLook(name); return { ...b, show: (t: string) => b.show(asWas(t, doc.text())) }; }, settled: () => bd.settle() } : {}),
    ...(isMd ? { looks: past.looks } : {}),
    source: (e, t) => paint(e, t),
  });
  // (this browser's file: its history is its identity's, not its name's, wherever it is by now)
  const ownSource = (id: () => string | undefined) => historySource(loc, () => own?.at() ?? path, id);
  let first: string | undefined;
  let tt = startHistory(withCopy(known ? { ...ownSource(() => first), ready: () => known } : historySource(loc, path)));
  /** What is typed is another file's from here on (followed-file.ts: a copy beside it, or the one that has its name, the one before
   *  gone): its versions are its own, from the text it has, `t`. */
  const another = (t: string): boolean => {
    const id = own?.file();
    if (gone || !statted || !id || id === fid) return false;
    fid = id; rev = undefined; copy = null; read = true;
    void tt.close();
    tt = startHistory(ownSource(() => id));
    tt.opened(t, Date.now());
    return true;
  };
  /** (written elsewhere, maybe with the text it has here again: what it had between is asked for) */
  const stirs = async () => {
    await known;
    const e = await workspace?.stat(own?.at() ?? path).catch(() => null);
    if (gone || !fid || e?.fid !== fid || rev === e.rev) return;
    if (read && rev !== undefined) tt.stirred();
    rev = e.rev;
  };
  let read = false, reads = 0, theirs: string | null = null; // (theirs: the file's own text, as it was last read there)
  // (when it was asked for; the one of them that TimeTravel was told of last, and the one just read that it wasn't yet)
  let asked = 0, told: string | null = null, unsaid: string | null = null, sure = false, wait = true;
  const docOn = (at: FileLocation) => new LocationDoc(at, path, {
    // (this browser's own: never asked, and never waiting for an answer)
    ...(own ? { editing: () => mode === "edit", beside: (made, why) => {
      // (the file it was in till now: that may be a copy already)
      const was = own.at()?.split("/").pop() ?? name;
      const of = own.file(), copy = loc.fileOf?.(made.version);
      copyNoted(of, copy, typedHere ? "latest" : "other");
      if (!typedHere) copied = () => copyNoted(of, copy);
      own.goOn(made);
      another(doc.text());
      whyBeside = why === "missing" ? `${was} was deleted, moved or replaced elsewhere` : `${was} was changed elsewhere meanwhile, in the same lines or right beside them`;
      toast(`${whyBeside}. What you wrote is kept in ${made.path.split("/").pop()}, and so is what you type here now.`, 10_000);
    } } : {}),
    // (the copy shown first is what the file has: what comes from now on is a change)
    reading: () => { const n = ++reads, at = Date.now(); theirs = null; return (t) => { if (n !== reads) return; theirs = unsaid = t; asked = at; sure = true; if (t === doc.text()) { if (!doc.unsaved()) another(t); copy = null; told = t; if (!read) { read = true; tt.opened(t, at); } } }; },
    // (the file's text, shown: only ever with nothing of the person's lost from it; the caret, the selection and the block
    //  being written stay, so the next key goes where the last one did)
    text: (t) => {
      queueMicrotask(lines.drawn);
      // (what a page closed since wrote as it ended isn't there to put back any more)
      if (!doc.unsaved() && restored) void inFile(key, t);
      // (put together with what was typed here: the other's is a version of its own first)
      const its = theirs !== null && theirs !== t ? theirs : undefined;
      if (!read) {
        if (theirs === null) copy = { text: t, by: { elsewhere: true, at: Date.now() }, copy: true };
        else if (copy?.text === t) copy = null;
        read = theirs !== null;
        tt.opened(t, read ? asked : undefined);
      } else if (!own) tt.came(t, its, asked);
      // (typed in since, or undone: that version has this change too)
      else if (doc.unsaved() || !another(t)) { const at = asked, of = tt; void stirs().then(() => { if (!gone && tt === of && doc.text() === t) tt.came(t, its, at); }); }
      told = theirs; unsaid = null;
      if (bd) show();
      else if (mode === "edit" && !isMd) {
        if (ta.value === t) return;
        const sel = placesIn(ta.value, t).range(ta.selectionStart, ta.selectionEnd), way = ta.selectionDirection, y = ta.scrollTop, x = ta.scrollLeft;
        ta.value = t;
        ta.setSelectionRange(...sel, way);
        paint(hl, t + "\n");
        ta.scrollTop = y; ta.scrollLeft = x;
        fit();
      } else if (mode === "edit" && ed) ed.follow(t);
      else if (mode === "edit") show();
      else drawView(t);
    },
    // (by lines, as My files' sync does it, never a guess: the same or touching lines changed on both sides, or one of
    //  several equal ones, asked)
    merge: (base, mine, theirs) => bd ? mergeBoards(base, mine, theirs) : joinTexts(path, base, mine, theirs),
    composing: () => composing && box.contains(document.activeElement),
    ...(isBoard ? { live: true as const, whole: wholeBoard } : {}),
    moves: () => { if (!gone && doc.state().kind === "saving") paintState(); },
    // (what the file is about to have is a version, also where the typing goes on)
    writing: async (text) => {
      const written = tt.writing(text);
      return (version) => {
        if (version !== null) written(async () => {
          const [v] = await within((own ?? loc).versions([path]), 5000, path);
          return !!v && "version" in v && v.version === version;
        });
      };
    },
    state: () => {
      if (gone) return;
      if (!doc.unsaved() && doc.holds()) another(doc.text());
      // (the copy that is shown proved to be what the file has)
      if (copy && doc.compared()) { sure = true; if (!read && copy.text === doc.text()) { read = true; copy = null; tt.opened(doc.text()); } }
      // (the file was changed there, and the person is asked, their text staying here: what it has is a version all the same)
      const its = unsaid;
      unsaid = null;
      if (read && !known && its !== null && its !== told && doc.state().kind === "conflict") tt.came((told = its), undefined, asked);
      // (TimeTravel opened, or something typed, before the file was read)
      if (sure && wait) { wait = false; tt.sure(); }
      paintState(); keep(); lines.drawn();
    },
  });
  let doc: LocationDoc = docOn(own ?? loc); // (another once its place is registered anew)
  // (what an input method is still composing, "ni" on its way to 你, is the browser's: a text put in the box then would keep
  //  both. A change made elsewhere is shown, and merged, once it's done; after the input event that ends it)
  let composing = false;
  box.addEventListener("compositionstart", () => { composing = true; });
  const composed = () => { if (composing) { composing = false; setTimeout(() => { if (!gone) doc.lookAgain(); }); } };
  box.addEventListener("compositionend", composed);
  // (the field gone from under it, with no end told: over at the next thing typed, or once the focus leaves)
  box.addEventListener("input", (e) => { if (!(e as InputEvent).isComposing) composed(); });
  box.addEventListener("focusout", composed);
  // (while it closes too: until the close has written or copied it, the text is only here)
  const isUnsaved = () => (!gone && !inDoc()) || !!bd?.writing() || !!bd?.kept() || doc.unsaved() || doc.state().kind === "conflict" || doc.state().kind === "failed";
  unsavedDocs.set(isUnsaved, key);
  if (bd) inNote.set(isUnsaved, () => bd.noteChanged());
  // (the place registered again under its id (a machine back, Cloud loaded again): the doc on the old one is let go, never
  //  written through again, and another goes on from it on the new one, under the same editor: what's typed meanwhile is in
  //  it, and the caret stays. The place gone, not only for this moment: the tab says so)
  const now = () => locations().find((l) => l.id === a.location);
  const moved = () => {
    // (a board's place is followed: whether it can be drawn on now may be another answer)
    if (bd) return void (gone || paintState());
    if (!now()) return queueMicrotask(movedTo);
    movedTo();
  };
  const movedTo = () => {
    const at = now();
    if (gone || closing || shownAsIs || hosts.get(h.key) !== h || at === loc) return;
    if (at && doc.holds()) {
      const was = doc, v = isUnsaved() ? { ...keptNow(), text: inDoc() ? doc.text() : ta.value } : null;
      loc = at;
      offWay();
      offWay = wayOf();
      doc = docOn(own ?? loc);
      if (v || !doc.from(was)) {
        restored = false;
        const d = doc, t = v ?? { text: was.text(), base: was.baseSha(), sent: was.unanswered() };
        void d.restore(t.text, t.base, t.sent ?? null).then(() => { if (d === doc && !gone) { restored = true; keep(); } });
      }
      // (its file is being moved: the new one waits for that too)
      if (held) void doc.hold();
      was.dispose();
      paintState();
      guardLeave();
      return;
    }
    const c: Carry = { kept: isUnsaved() ? keptNow() : null, edit: mode === "edit", sel: isMd ? null : [ta.selectionStart, ta.selectionEnd], focus: box.contains(document.activeElement) };
    keep();
    letGo();
    doc.dispose();
    again(c);
  };
  const off = onLocations(moved);
  onUnkept.add(paintState);
  // (its place connected, or lost: what the head says of it, though nothing of the file changed)
  const wayOf = () => loc.onChange(() => { if (gone || closing) return; paintState(); void stirs(); }, ...(known ? [path] : []));
  let offWay = wayOf();
  let held: Promise<boolean> | null = null; // (its file is being renamed or moved)
  const letGo = () => { gone = true; void tt.close(); page?.end(); ed?.destroy(); pictures.end(); off(); offWay(); onUnkept.delete(paintState); ro.disconnect(); lines.off(); clearTimeout(timer); bd?.dispose(); unsavedDocs.delete(isUnsaved); guardLeave(); };
  drops.get(h)!.end = () => { letGo(); doc.dispose(); void shownAsIs?.dispose(); };
  // (`tried`: its editor was waited for: as it is now, whichever is here)
  function show(focus = true, tried = false) {
    // (too large, or shown as it is: that stays; and never a field whose text the doc wouldn't keep)
    if (large || shownAsIs) return;
    if (bd) { if (bd.el.parentNode !== box) box.replaceChildren(bd.el); if (doc.holds() && !bd.show(doc.text()) && !doc.unsaved()) doc.cantShow(); return; }
    if (mode === "edit" && !doc.holds()) mode = "view";
    const was = ed;
    ed = null;
    format.show(false);
    toggle.textContent = mode === "edit" ? "View" : "✎ Edit";
    toggle.title = mode === "edit" ? "Back to reading it" : `Edit it here (saved to ${a.location === "browser" ? hereName() : loc.label} as you type)`;
    if (mode === "edit" && isMd) {
      // (its editor still on its way: read until then)
      const wait = was || tried ? null : mdComing();
      if (wait) { drawView(doc.text()); inPlace(box, view, was); void wait.then(() => { if (!gone && !closing && mode === "edit" && !ed) show(focus, true); }); return; }
      const f = mdFile(doc.text(), { label: path, scroller: box, pictures, changed: (t) => { edited(t); const c = threadOfKey(h.key); if (c) pinTab(c, a.id); }, turned: () => format.show() });
      ed = f;
      inPlace(box, f.el, was, f, focus);
      format.show();
    } else if (mode === "edit") { ta.value = doc.text(); paint(hl, ta.value + "\n"); box.replaceChildren(wrap); fit(); if (focus) ta.focus(); }
    else { drawView(doc.text()); inPlace(box, view, was); }
    if (sourceB) sourceB.hidden = mode === "edit" || !doc.holds();
  }
  if (sourceB) { toggle.after(sourceB); sourceB.onclick = () => { if (closing || mode === "edit") return; source = !source; sourceB.textContent = source ? "Page" : "Source"; show(); }; }
  // (a file of this browser's opens as the person last left it: web/doc-mode.ts)
  let left: string | null = null;
  toggle.onclick = () => { if (!closing) turned(() => ed, () => { if (closing) return; mode = mode === "edit" ? "view" : "edit"; if (left) rememberMode(left, mode); show(); }); };
  if (loc.kind === "browser") void workspace?.stat(path).then(async (e) => {
    if (e?.kind !== "file" || !e.fid) return;
    left = modeKey("file", e.fid);
    if (carry || before || modeOf(left) !== "edit") return;
    await doc.ready();
    if (!gone && !closing && mode === "view" && doc.writable()) { mode = "edit"; show(false); }
  }, () => {});
  // (Reload: read again from where it is, its pictures too; the person's unsaved text dropped only if they say so)
  head.reloadB.hidden = false;
  head.reloadB.onclick = () => { if (closing || shownAsIs) return; if (doc.unsaved() && !confirm("Drop your edits here and read the file again?")) return; pictures.again(); void doc.reload().then(() => { if (mode === "edit") show(); }); };
  // (Download: the text as it's shown here, what was typed with it, saved there or not)
  const dl = loc.readInParts ? Object.assign(document.createElement("button"), { type: "button", className: "host-dl", textContent: "Download", hidden: true }) : null;
  if (dl) { dl.onclick = () => saveBlob({ name, data: new Blob([doc.fileText()], { type: "application/octet-stream" }) }); head.head.append(" ", dl); }
  ta.oninput = () => { paint(hl, ta.value + "\n"); fit(); edited(ta.value); };
  /** (what it's written over is a version too, where it was read) */
  async function keepMine() {
    await doc.keepMine();
    if (gone || theirs === null || theirs === doc.text() || doc.state().kind === "conflict") return;
    if (theirs !== told) tt.came(doc.text(), (told = theirs), asked);
    else { tt.typed(doc.text()); tt.flush(); }
  }
  // (where it's found, if that isn't where its tab says; a look begun before its tab went may still answer with that)
  const found = () => { const at = own?.at(); return at && at !== path ? at : null; };
  const savedIn = () => (whyBeside ? `Saved in ${parentOf(own!.at()!) === parentOf(path) ? own!.at()!.split("/").pop() : own!.at()!.slice(1)}: ${whyBeside}` : `Saved in ${own!.at()!.slice(1)}: ${name} was ${own!.replaced() ? "changed elsewhere too" : "moved"}`);
  function paintState() {
    const st = doc.state();
    tt.more.hidden = !doc.holds() || !!shownAsIs || !!(st.kind === "gone" && st.large);
    // (the editor has what the doc hasn't: taken now, and never said to be saved)
    if (st.kind === "clean" && !closing && !inDoc()) return void queueMicrotask(() => { if (!gone && !closing && !inDoc()) edited(ta.value); });
    // (not text after all (a data file): shown as it is, read only)
    if (st.kind === "gone" && st.why === "not a text file" && !shownAsIs) {
      toggle.hidden = true;
      if (sourceB) sourceB.hidden = true;
      head.reloadB.hidden = true;
      unsavedDocs.delete(isUnsaved);
      shownAsIs = mountShownFile(box, { loc: following(loc), path, head });
      return;
    }
    if (shownAsIs) return;
    if (dl) dl.hidden = !doc.holds();
    // (too large to be shown, now and at every try: said, with Download)
    if (st.kind === "gone" && st.large) { large = toggle.hidden = true; format.show(false); saved.textContent = ""; drawTooLarge(box, following(loc), path, st.why); setBar(null); return; }
    if (large && st.kind !== "loading") { large = false; show(false); }
    // (a place that's away for now takes nobody out of what they're writing)
    const writing = mode === "edit" && doc.waits();
    if (bd) bd.allow(doc.writable() || doc.waits(), st.kind === "gone" ? `This whiteboard is ${st.why}.` : "This whiteboard can only be read here.");
    if (bd) note.textContent = bd.hasCode() ? "Runs in this browser" : "";
    toggle.hidden = !!bd || (!doc.writable() && !writing) || st.kind === "loading";
    if (sourceB) sourceB.hidden = mode === "edit" || !doc.holds();
    if (!doc.writable() && !writing && mode === "edit") { mode = "view"; show(); }
    saved.textContent = boardSay && st.kind === "clean" ? boardSay : st.kind === "clean" && bd?.noteChanged() ? SAY.conflict : st.kind === "gone" ? `(${st.why})` : st.kind === "away" ? `Can't reach it: ${st.why}` : st.kind === "clean" && !loc.writable() ? (doc.waits() && !(bd ? doc.copied() : loc.copied?.(path)) ? "Not connected" : readOnlyWords(loc, path)) : st.kind === "failed" ? `Not saved: ${st.why}` : st.kind === "clean" && doc.unsaved() ? SAY.saving : st.kind === "clean" && found() ? savedIn() : st.kind === "clean" && went ? went : st.kind === "saving" ? doc.saving() : SAY[st.kind];
    if (st.kind === "clean" || st.kind === "saving") saved.textContent = stop(saved.textContent!, stay()); else saved.title = "";
    if (st.kind === "clean") since = null;
    // (all that was typed is in its file, which is elsewhere now: its tab goes along; where it can't now, asked again the next time)
    const at = found();
    if (st.kind === "clean" && at && !whyBeside && at !== going && !doc.unsaved()) { going = at; queueMicrotask(() => { if (!gone && found() === at) goAlong.get(h)?.(path, at); going = ""; }); }
    docBar(doc, name, setBar, g, { ask: () => askFor(a), keepMine, unkept: fileUnkept(key), old: earlier(since, doc.text()) });
  }
  // (text kept from before a reload of the page, or from the place as it was: put back, and in the editor and the view at
  //  once, before its save answers: an editor opened meanwhile never starts empty; shown in the editor once the file's
  //  read has answered)
  const back = (focus: boolean) => {
    if (gone || shownAsIs) return;
    const was = mode;
    if ((doc.writable() || doc.waits()) && (!carry || carry.edit)) mode = "edit";
    // (already in the editor: it goes on from the same text)
    if (bd || was !== mode || mode === "view") show(focus);
    if (carry?.sel && mode === "edit" && !isMd) ta.setSelectionRange(...carry.sel);
    if (focus && ed && typeof carry?.at === "number") putCaret(ed.el, carry.at);
  };
  if (before) {
    // (what is typed on is made on this, whatever the file has)
    tt.opened(before.text); read = true;
    void doc.restore(before.text, before.base, before.sent ?? null).then(() => { restored = true; keep(); });
    guardLeave(); // (at once: leaving while the file is still being read asks too)
    void doc.ready().then(() => { if (!carry?.edit || mode !== "edit") back(carry?.focus ?? false); });
  } else if (carry?.edit) void doc.ready().then(() => back(carry.focus));
  show(false);
  paintState();
  // (it goes on from a view that the person may be typing in: the same text, in its editor at once)
  if (before && carry?.edit) back(carry.focus);
  h.copy = () => doc.text();
  h.flush = async () => { await bd?.settle(); clearTimeout(timer); return doc.save(); };
  // (its text kept in this browser tab isn't enough to load the page afresh over: another tab of the pane may be the one
  //  shown then, and nothing would say it's waiting)
  h.unsaved = () => !shownAsIs && isUnsaved();
  h.leave = async () => {
    if (shownAsIs) return true; // (read only)
    await bd?.settle();
    clearTimeout(timer);
    await doc.ready();
    // (and again for what is typed meanwhile. A conflict or a failure ends it, unsaved; and so does a save that changed
    //  nothing: the place takes no writes now, and asking it again at once would hold up the page for ever)
    for (;;) {
      const text = doc.text(), base = doc.baseSha();
      await doc.save();
      const st = doc.state().kind;
      if (gone || !doc.unsaved() || !loc.writable() || (st !== "clean" && st !== "saving") || (doc.text() === text && doc.baseSha() === base)) break;
    }
    return !isUnsaved();
  };
  // (what's being written on a board, and its edits on their way: they're the frame's till they're kept, and so is what
  //  couldn't be)
  const notHere = async () => !bd || (await bd.settle()) ? null : bd.kept() ? `Some of your changes to ${name} couldn't be saved. Download or discard them, at the bottom of the whiteboard, first.` : `Your last change to ${name} isn't kept yet. Try again in a moment.`;
  if (bd) h.settle = async () => {
    const no = await notHere();
    if (no) throw new Error(no);
    clearTimeout(timer);
    await doc.save();
  };
  h.release = async () => {
    if (shownAsIs) { await shownAsIs.dispose(); doc.dispose(); letGo(); return { ok: true }; }
    // (only a board is waited for: a text's close has begun by the time this returns, so what happens to its place in the
    //  same moment, its host forgotten say, finds it closing)
    const no = bd ? await notHere() : null;
    if (no) return { ok: false, why: no };
    // (no edits while it closes; the newest text written, or kept as a copy beside it; if neither, it stays, its text
    //  downloadable)
    closing = true;
    ta.readOnly = true;
    box.inert = true;
    clearTimeout(timer);
    // (what was typed is the doc's already, input by input: the editor's text isn't taken for an edit of its own)
    const kept = await doc.close();
    if (!kept && doc.keptSay) { sayKept(loc, doc.keptSay.as, doc.keptSay.text); if (loc.kind === "browser") void fidAt(path.slice(0, path.lastIndexOf("/") + 1) + doc.keptSay.as.split("/").pop()).then((copy) => copyNoted(own?.file() ?? fid, copy, typedHere ? "latest" : "other")); }
    if (!kept) { if (!gone) { put(null); letGo(); } }
    else {
      notKept = true;
      closing = false;
      ta.readOnly = false;
      box.inert = false;
      guardLeave();
      queueMicrotask(moved); // (the place changed while this closed)
      return { ok: false, why: `Your last changes to ${path} couldn't be saved or kept as a copy (${kept.why}).` };
    }
    return { ok: true };
  };
  h.dispose = async (drop) => {
    const v = !drop && !shownAsIs && isUnsaved() ? keptNow() : null;
    letGo(); put(null); doc.dispose();
    waitHere(v && { ...v, as: "text" });
    await shownAsIs?.dispose();
  };
  // (renamed or moved while the person may be typing in it: in Files here, in another tab, or into the account's folder as they
  //  sign in. It goes on as it is, its text, the caret and what isn't saved; nothing of it is read or written during the move,
  //  and what's typed meanwhile is written once it's known where the file is)
  if (!isBoard) {
    const goes = () => !gone && !closing && !shownAsIs && !large && doc.holds();
    h.typing = () => goes() && mode === "edit" && (box.contains(document.activeElement) || isUnsaved());
    h.along = () => (goes() ? (held ??= doc.hold(MOVE_WAITS_MS)) : undefined);
    h.stay = () => { if (held) { held = null; doc.stay(); } };
    if (own) h.beside = () => (whyBeside ? found() : null);
    h.goesAlong = goes;
    h.moved = (to) => {
      if (!goes()) { h.stay!(); return false; }
      if (!held) void doc.hold();
      held = null;
      went = own && own.at() === to && (whyBeside || going === to) ? savedIn() : "";
      key = renamed(to);
      path = to; name = to.split("/").pop() || to; ext = extOf(to);
      unsavedDocs.set(isUnsaved, key);
      lines.off(); lines = linesOf();
      ta.setAttribute("aria-label", to);
      if (!isMd && !doc.unsaved()) paint(hl, ta.value + "\n");
      if (known) { offWay(); offWay = wayOf(); }
      // (a place's history goes by its file's name: what was typed till now is written under the old one, which the rename then
      //  takes along, and what comes next goes on under the new: so each is given its name, not asked for it later)
      else {
        const on = tt.shown;
        void tt.close();
        tt = startHistory(historySource(loc, path));
        if (doc.holds()) tt.opened(doc.text());
        if (on) void tt.show(true);
      }
      void doc.moved(to);
      keep();
      paintState();
      return true;
    };
  }
  h.handOver = async (place, to) => {
    const c: Carry | null = h.typing?.() ? { kept: null, edit: true, sel: isMd ? null : [ta.selectionStart, ta.selectionEnd], at: ed && caretIn(ed.el), focus: box.contains(document.activeElement) } : null;
    // (typed in: its text goes along saved or not, so the next view has it at once, and what's typed next goes on from it)
    const v = !shownAsIs && (c || isUnsaved()) ? { ...keptNow(), text: inDoc() ? doc.text() : ta.value } : null, out = doc.fileText();
    if (c) arriving.set(keptKey(place, to), c);
    letGo(); put(null); doc.dispose();
    if (v) await handOn(place, to, v, "text", key, out);
    await shownAsIs?.dispose();
  };
  h.download = () => (notKept ? { name: copyName(path), text: doc.fileText(), type: "text/plain;charset=utf-8" } : null);
}

// (registered in both UIs: in the classic one a location's artifact is a note where it opens, never the workspace file at
//  the same path)
hooks.paneHosts.push({ claims: (a) => !!a.location && !!a.path, mount });
