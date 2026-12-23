// The Agents page's next UI (?ui=next, ui-flag.ts): a file of another Files location (a Cloud volume, a paired machine:
// web/workspace/locations.ts) opened from the Files tree beside the chat, as a tab of the pane like a workspace file.
// Its text and the person's edits are the LocationDoc's (web/workspace/location-doc.ts): written on the version they
// started from; a change made elsewhere meanwhile shown, never written over (the pane's bar: Reload theirs, Keep mine,
// Save as new); what couldn't be written on Close kept as a copy beside it, or offered as a download, never dropped.
// A read-only location (Cloud for now) shows the file without ✎ Edit.
import { fileOpened } from "./hooks";
import type { Artifact, Thread } from "../../workspace/agent-chat/events";
import type { LocationEntry, FileLocation } from "../../workspace/locations";
import { locations, onLocations } from "../../workspace/locations";
import { LocationDoc, type DocState, type Sent } from "../../workspace/location-doc";
import { $, esc } from "./dom";
import { hooks } from "./hooks";
import { closeTab, type Host, hostKey, leavingThread, renderArtifacts, renderBar, shownHost } from "./pane";
import { md, typeset } from "./render";
import { save, state } from "./session";
import { FILES, paneOf, saveHome } from "./home";
import { kindOf } from "../../workspace/paths";
import { langOf } from "../../code/langs";
import { IMAGE_NAME, imageType } from "../../workspace/image-store";
import { hosts, setOpenArtifact } from "./state";
import { uiNext } from "./ui-flag";
// (?cloud=: the word as data (the license fence, scripts/check-no-server-imports.mjs))
import { CLOUD_KIND } from "../../cloud-volume/location";
import type { Workspace } from "../../workspace/api";

/** The next UI: ?cloud= loads the Cloud chunk as the notebook page does (?cloud=mock: the mock Cloud's volumes as Files
 *  locations), so the Files tree beside the chat shows them. */
export function bootCloudFromAddress(ws: Workspace) {
  if (!new URLSearchParams(location.search).has(CLOUD_KIND)) return;
  import(/* @vite-ignore */ new URL("../sagebrush-cloud.js", import.meta.url).href).then((m) => m.bootCloud(ws, { search: location.search })).catch((e) => console.warn("cloud:", e));
}

const TEXT_KINDS = new Set(["md", "markdown"]);
const extOf = (p: string) => (/\.([A-Za-z0-9]+)$/.exec(p)?.[1] ?? "").toLowerCase();
/** An artifact's id for a location's file: one tab per file, whichever chat opened it. */
export const locationArtifactId = (locId: string, path: string) => `loc:${locId}:${path}`;

declare const __SB_LATEX__: boolean | undefined;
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

/** Open a location's file beside a chat: the chat shown (the Files tree's open action, BrowserHost.openLocation), or
 *  `threadId`'s (an agent's open: the chat whose agent asked, even if another is shown by the time it answers; its
 *  tab is there, and shown, when that chat is shown again). This browser's notebook or board opens as the Files section
 *  opens it (the notebook itself), never as its document's JSON. */
export function openLocationFile(loc: FileLocation, e: LocationEntry, threadId?: string) {
  // (the Files tree's open: in the place shown, Home's tabs or the chat's pane, page/home.ts)
  const thread = threadId === undefined ? paneOf() : state.threads.find((t) => t.id === threadId);
  if (!thread) return;
  const own = loc.kind === "browser" && byPath(e.path);
  const go = (id: string) => {
    const shown = thread === paneOf();
    let a = thread.artifacts.find((x) => x.id === id), changed = !a;
    if (!a) {
      const title = e.path.split("/").pop()!, ext = extOf(e.path);
      // (no copy of the file in the chat's record: the pane reads it from its location by path, as a workspace file)
      thread.artifacts.push(a = own ? pathArtifact(e.path) : TEXT_KINDS.has(ext) ? { id, kind: "markdown", title, path: e.path, location: loc.id, body: "", turn_id: "" } : { id, kind: "code", title, path: e.path, location: loc.id, body: "", turn_id: "", lang: ext });
    }
    if (!shown) {
      // (its tab open again if it was closed, and the last one: the one shown once the chat is)
      if (thread.closed?.includes(id)) { thread.closed = thread.closed.filter((x) => x !== id); changed = true; }
      if (thread.artifacts.at(-1) !== a) { thread.artifacts.push(...thread.artifacts.splice(thread.artifacts.indexOf(a), 1)); changed = true; }
    }
    if (changed) thread === FILES ? saveHome() : save();
    // (an agent's open isn't the person's)
    if (threadId === undefined) fileOpened(thread, id);
    if (!shown) return;
    setOpenArtifact(id);
    renderArtifacts();
  };
  const id = own ? oneTab(thread, e.path) : locationArtifactId(loc.id, e.path);
  if (typeof id === "string") go(id); else void id.then(go);
}

const SAY: Record<DocState["kind"], string> = { loading: "Loading…", gone: "", away: "Can't reach it", clean: "Saved", saving: "Saving…", conflict: "Not saved", failed: "Not saved" };

// (the person's unsaved text, kept in this tab across a reload of the page (sessionStorage), with the version it was
//  based on: put back when the file opens again, written if the file is still that version, else asked)
const KEPT = "sb-location-unsaved:";
type Kept = { text: string; base: string | null; sent?: Sent | null };
/** What a tab carries over when its place is connected again (another FileLocation under the same id) or goes: its
 *  unsaved text (not only in sessionStorage, which may be full), and where the person was. */
type Carry = { kept: Kept | null; edit: boolean; sel: [number, number] | null; focus: boolean };
const keptKey = (locId: string, path: string) => KEPT + JSON.stringify([locId, path]);
function readKept(k: string): Kept | null { try { const v = JSON.parse(sessionStorage.getItem(k) ?? "null"); return v && typeof v.text === "string" ? v : null; } catch { return null; } }
function writeKept(k: string, v: Kept | null) {
  if (!v) { try { sessionStorage.removeItem(k); } catch {} return; }
  // (no room for the write on its way beside the text: the text alone)
  for (const x of [v, { text: v.text, base: v.base }]) try { sessionStorage.setItem(k, JSON.stringify(x)); return; } catch {}
}
// (while any location file has text that isn't written (unsaved, refused, failed): leaving the page asks first. The
//  listener is there only while such text is: a page with a beforeunload listener at all is treated differently by the
//  browser on a reload (the paired agent's reconnect after a reload was lost with one always present), so a page with
//  nothing unwritten has none, exactly as before)
const unsavedDocs = new Set<() => boolean>();
const onLeave = (ev: BeforeUnloadEvent) => { ev.preventDefault(); ev.returnValue = ""; };
let guarding = false;
// (text left waiting with a tab whose chat was left while its place wasn't connected: it still asks first)
const leftBehind = new Map<string, () => boolean>();
function guardLeave() {
  const any = [...unsavedDocs].some((f) => f());
  if (any && !guarding) addEventListener("beforeunload", onLeave);
  else if (!any && guarding) removeEventListener("beforeunload", onLeave);
  guarding = any;
}

/** The name a file's text is downloaded under when it couldn't be kept anywhere. */
const copyName = (path: string) => path.split("/").pop()!.replace(/^(.*?)(\.[^.]*)?$/, "$1 (copy)$2");

/** An image of a place, as it is now and as it changes: judged by its bytes (PNG, JPEG, GIF, WebP), never by its name. */
function showImage(h: Host, loc: FileLocation, path: string, saved: HTMLElement, box: HTMLElement, again: () => void) {
  let url = "", version = "", n = 0, off = () => {}, offPlace = () => {};
  const img = Object.assign(document.createElement("img"), { alt: path.split("/").pop()! });
  img.style.cssText = "display:block;max-width:100%;margin:12px auto";
  const draw = async () => {
    const no = ++n;
    try {
      const v = (await loc.versions([path]))[0];
      if (v && !("missing" in v) && v.version === version) return;
      const got = await loc.read(path), type = imageType(got.bytes);
      if (no !== n) return;
      if (!type) { saved.textContent = "(not an image this page can show)"; box.replaceChildren(); return; }
      const was = url;
      url = URL.createObjectURL(new Blob([got.bytes as BlobPart], { type: type.mime })); version = got.version;
      img.src = url; if (was) URL.revokeObjectURL(was);
      saved.textContent = "";
      if (!img.isConnected) box.replaceChildren(img);
    } catch (e) { if (no === n) saved.textContent = `(can't be shown: ${String((e as Error)?.message ?? e).slice(0, 200)})`; }
  };
  const letGo = () => { n++; off(); offPlace(); if (url) URL.revokeObjectURL(url); url = ""; };
  off = loc.onChange(() => void draw());
  // (the place registered again under its id, or gone: drawn from the one there is now)
  offPlace = onLocations(() => { if (hosts.get(h.key) === h && locations().find((l) => l.id === loc.id) !== loc) { letGo(); again(); } });
  h.copy = () => "";
  h.release = async () => { letGo(); return { ok: true }; };
  h.dispose = async () => letGo();
  void draw();
}

function mount(threadId: string, a: Artifact, h: Host, carry: Carry | null = null) {
  const path = a.path!;
  // (the classic UI: a location's file never opens as the workspace file at the same path; said where it opens)
  if (!uiNext()) {
    h.el.innerHTML = `<div class="file-path">${esc(path)}</div><div class="file-body"><p class="muted" style="padding:12px">This file is from another place in your Files; it opens in the new Agents page (add <code>?ui=next</code> to the address).</p></div>`;
    h.copy = () => "";
    return;
  }
  const loc = locations().find((l) => l.id === a.location);
  h.el.innerHTML = `<div class="file-path"><span class="lf-where"></span>${esc(path)} <span class="saved"></span></div><div class="file-body"></div>`;
  const saved = $(".saved", h.el), box = $(".file-body", h.el);
  $(".lf-where", h.el).textContent = loc ? `${loc.label}: ` : "";
  const setBar = (b: Host["bar"]) => { if (hosts.get(h.key) !== h) return; h.bar = b; if (shownHost() === h) renderBar(h); };
  const key = keptKey(a.location!, path);
  const before = carry?.kept ?? readKept(key);
  const left = leftBehind.get(key);
  if (left) { leftBehind.delete(key); unsavedDocs.delete(left); }
  // (this tab drawn again for the place as it's registered now)
  const again = (c: Carry | null) => { h.el.replaceChildren(); mount(threadId, a, h, c); };
  if (!loc) {
    // (the place isn't connected in this page now (a host offline, Cloud not loaded): said; the tab stays, and opens
    //  the file once the place is back.  The person's unsaved text waits for it, and is never dropped by a close)
    saved.textContent = "(that place isn't connected here now)";
    const waiting = () => before !== null;
    const say = `Your last changes to ${path} aren't saved: that place isn't connected here now. They're put back once it is.`;
    const off = onLocations(() => { if (locations().some((l) => l.id === a.location) && hosts.get(h.key) === h) { letGo(); again(carry); } });
    const letGo = () => { off(); unsavedDocs.delete(waiting); guardLeave(); };
    unsavedDocs.add(waiting);
    guardLeave();
    setBar(before ? { kind: "refused", text: say, actions: [] } : null);
    h.copy = () => before?.text ?? "";
    h.flush = undefined;
    // (leaving the chat isn't closing the tab: it's there when the chat is shown again, its text kept in this browser tab
    //  till then; the chat is never held up for a place that may be away for days)
    const waits = () => {
      if (leavingThread !== threadId) return false;
      writeKept(key, before);
      if (readKept(key)?.text !== before!.text) return false; // (sessionStorage is full: it isn't let go)
      const f = () => readKept(key) !== null;
      leftBehind.set(key, f);
      unsavedDocs.add(f);
      return true;
    };
    h.release = async () => { if (before && !waits()) return { ok: false, why: say }; letGo(); return { ok: true }; };
    h.dispose = async () => { letGo(); writeKept(key, null); };
    h.download = () => before && { name: copyName(path), text: before.text, type: "text/plain;charset=utf-8" };
    return;
  }
  if (IMAGE_NAME.test(path)) { showImage(h, loc, path, saved, box, () => again(null)); return; }
  const toggle = Object.assign(document.createElement("button"), { type: "button", className: "mode-toggle", hidden: true });
  saved.before(toggle);
  let mode: "view" | "edit" = "view";
  let timer = 0;
  let closing = false;
  let gone = false; // (this doc let go: it draws and keeps nothing more)
  let clicked = false, answersFrom = 0; // (a click on the bar not settled yet; the question shown takes answers from)
  let notKept = false; // (a close could neither save nor copy it: its text as it is now downloadable)
  const view = document.createElement("div");
  const ta = Object.assign(document.createElement("textarea"), { className: "code-edit lf-edit", spellcheck: false });
  ta.setAttribute("aria-label", path);
  ta.style.cssText = "width:100%;height:100%;box-sizing:border-box;font:13px/1.45 ui-monospace,monospace;border:0;padding:12px;resize:none";
  const drawView = (t: string) => {
    if (a.kind === "markdown") { view.className = "doc board-text"; view.innerHTML = md(t); typeset(view); }
    else { view.className = ""; const pre = document.createElement("pre"); pre.className = "code"; pre.textContent = t; view.replaceChildren(pre); }
  };
  const keptNow = (): Kept => ({ text: doc.text(), base: doc.baseSha(), sent: doc.unanswered() });
  const keep = () => { if (gone) return; const st = doc.state(); writeKept(key, doc.unsaved() || st.kind === "conflict" || st.kind === "failed" ? keptNow() : null); guardLeave(); };
  const doc = new LocationDoc(loc, path, {
    // (the file's text, shown: only ever when nothing of the person's is unsaved, so it never replaces their typing)
    text: (t) => { drawView(t); if (ta.value !== t) ta.value = t; },
    state: () => { if (gone) return; paint(); keep(); },
  });
  // (the place registered again under its id (a machine back, Cloud loaded again), or gone: the doc on the old one is let
  //  go, never written through again, and the tab opened on the new one, the person's text and place in it carried over)
  const moved = () => {
    if (gone || closing || hosts.get(h.key) !== h || locations().find((l) => l.id === a.location) === loc) return;
    const c: Carry = { kept: isUnsaved() ? keptNow() : null, edit: mode === "edit", sel: [ta.selectionStart, ta.selectionEnd], focus: document.activeElement === ta };
    keep();
    letGo();
    doc.dispose();
    again(c);
  };
  const off = onLocations(moved);
  const letGo = () => { gone = true; off(); clearTimeout(timer); unsavedDocs.delete(isUnsaved); guardLeave(); };
  // (while it closes too: until the close has written or copied it, the text is only here)
  const isUnsaved = () => doc.unsaved() || doc.state().kind === "conflict" || doc.state().kind === "failed";
  unsavedDocs.add(isUnsaved);
  const show = (focus = true) => {
    toggle.textContent = mode === "edit" ? "View" : "✎ Edit";
    toggle.title = mode === "edit" ? "Back to reading it" : "Edit it here (saved as you type)";
    if (mode === "edit") { box.replaceChildren(ta); if (focus) ta.focus(); }
    else { drawView(doc.text()); box.replaceChildren(view); }
  };
  toggle.onclick = () => { if (closing) return; mode = mode === "edit" ? "view" : "edit"; show(); };
  ta.oninput = () => {
    if (closing) return;
    doc.edit(ta.value);
    keep();
    // ("Saving…" only where a save will go: not while asked, or away, nor once what was typed is undone)
    const k = doc.state().kind;
    if (k === "clean" && !doc.unsaved()) paint();
    else if (k === "clean" || k === "saving" || k === "failed") saved.textContent = "Saving…";
    clearTimeout(timer);
    timer = window.setTimeout(() => void doc.save(), 700);
  };
  function paint() {
    const st = doc.state();
    toggle.hidden = !doc.writable() || st.kind === "loading";
    if (!doc.writable() && mode === "edit") { mode = "view"; show(); }
    saved.textContent = st.kind === "gone" ? `(${st.why})` : st.kind === "away" ? `Can't reach it: ${st.why}` : st.kind === "clean" && !loc!.writable() ? "Read only" : st.kind === "failed" ? `Not saved: ${st.why}` : SAY[st.kind];
    const name = path.split("/").pop();
    // (a choice that didn't go (Keep mine, Save as new, offline): said on the bar, the choice still the person's)
    const why = doc.failedChoice ? ` (that didn't go: ${doc.failedChoice})` : "";
    // (a question that comes up where the person has just clicked (its first answer didn't settle it, or Try again found a
    //  change): the second click of a double click isn't an answer to it; a moment to read it first)
    if (st.kind === "clean") clicked = false;
    if (st.kind === "conflict" && clicked) { clicked = false; answersFrom = performance.now() + 600; }
    const answer = (f: () => Promise<void>) => () => { if (performance.now() < answersFrom) return; clicked = true; void f(); };
    if (st.kind === "conflict" && st.why === "changed") setBar({ kind: "conflict", text: `${name} changed elsewhere since you opened it; your text here isn't saved there.${why}`, actions: [{ label: "Reload theirs", run: answer(() => doc.reloadTheirs()) }, { label: "Keep mine (replace theirs)", run: answer(() => doc.keepMine()) }] });
    else if (st.kind === "conflict") setBar({ kind: "gone", text: `${name} was deleted or moved elsewhere; your text here isn't saved.${why}`, actions: [{ label: "Save as new", run: answer(() => doc.saveAsNew()) }] });
    else if (st.kind === "failed") setBar({ kind: "refused", text: `Not saved: ${st.why}. Your text stays here.`, actions: [{ label: "Try again", run: answer(() => doc.retry()) }] });
    else if (st.kind === "away") setBar({ kind: "refused", text: `${name} can't be reached now (${st.why})${doc.unsaved() ? "; your text stays here" : ""}.`, actions: [{ label: "Try again", run: answer(() => doc.retry()) }] });
    else setBar(null);
  }
  box.replaceChildren(view);
  // (text kept from before a reload of the page, or from the place as it was: put back, and in the editor and the view at
  //  once, before its save answers: an editor opened meanwhile never starts empty; shown in the editor once the file's
  //  read has answered)
  const back = (focus: boolean) => {
    if (gone) return;
    if (doc.writable() && (!carry || carry.edit)) mode = "edit";
    if (ta.value !== doc.text()) ta.value = doc.text();
    show(focus);
    if (carry?.sel && mode === "edit") ta.setSelectionRange(...carry.sel);
  };
  if (before) {
    void doc.restore(before.text, before.base, before.sent ?? null).then(keep);
    guardLeave(); // (at once: leaving while the file is still being read asks too)
    ta.value = doc.text();
    drawView(doc.text());
    void doc.ready().then(() => back(carry?.focus ?? false));
  } else if (carry?.edit) void doc.ready().then(() => back(carry.focus));
  paint();
  h.copy = () => doc.text();
  h.flush = () => { clearTimeout(timer); return doc.save(); };
  h.release = async () => {
    // (no edits while it closes; the newest text written, or kept as a copy beside it; if neither, it stays, its text
    //  downloadable)
    closing = true;
    ta.readOnly = true;
    clearTimeout(timer);
    // (what was typed is the doc's already, input by input: the editor's text isn't taken for an edit of its own)
    const kept = await doc.close();
    if (!kept) { if (!gone) { writeKept(key, null); letGo(); } }
    else {
      notKept = true;
      closing = false;
      ta.readOnly = false;
      guardLeave();
      queueMicrotask(moved); // (the place changed while this closed)
      return { ok: false, why: `Your last changes to ${path} couldn't be saved or kept as a copy (${kept.why}).` };
    }
    return { ok: true };
  };
  h.dispose = async () => { letGo(); writeKept(key, null); doc.dispose(); };
  h.download = () => (notKept ? { name: copyName(path), text: doc.fileText(), type: "text/plain;charset=utf-8" } : null);
}

// (registered in both UIs: in the classic one a location's artifact is a note where it opens, never the workspace file at
//  the same path)
hooks.paneHosts.push({ claims: (a) => !!a.location && !!a.path, mount });
