// The Agents page's next UI (?ui=next, ui-flag.ts): a file of a Files location (a Cloud volume, a paired machine, and
// what of this browser's the workspace views don't show: web/workspace/locations.ts) opened from the Files tree beside
// the chat (or in Home), as a tab of the pane, in its own view (page landing N4, the prototype's place views): a notebook
// in the notebook component with its toolbar (../place-notebook.ts), a .tex in the LaTeX editor's frame, a board in the
// board frame, a picture, a PDF or anything binary as it is (page/place-views.ts), Markdown drawn and code in colour,
// each with ✎ Edit where the place is writable.
// Its text and the person's edits are the LocationDoc's (web/workspace/location-doc.ts): written on the version they
// started from; a change made elsewhere meanwhile shown, never written over (the pane's bar: Reload theirs, Keep mine,
// Save as new); what couldn't be written on Close kept as a copy beside it, or offered as a download, never dropped.
// A read-only location (Cloud for now) shows the file without ✎ Edit.
import type { Artifact } from "../../workspace/agent-chat/events";
import type { LocationEntry, FileLocation } from "../../workspace/locations";
import { locations, onLocations } from "../../workspace/locations";
import { LocationDoc, type DocState } from "../../workspace/location-doc";
import { BlockEditor } from "../../board/blocks";
import { drawTokens, tokensOf } from "../../code/tokens";
import { langOf } from "../../code/langs";
import { blockLang } from "../code-color";
import { mountPlaceNotebook } from "../place-notebook";
import type { NotebookHost } from "../notebook-artifact";
import { esc, toast } from "./dom";
import { hooks } from "./hooks";
import { type Host, renderArtifacts, renderBar, shownHost } from "./pane";
import { md, typeset } from "./render";
import { save, state } from "./session";
import { FILES, paneOf, saveHome } from "./home";
import { kindOf } from "../../workspace/paths";
import { hosts, setHeadKey, workspace } from "./state";
import { addTab, type TabHow } from "./tabs";
import { uiNext } from "./ui-flag";
import { mountPlaceBoard, mountPlaceTexFrame, mountShownFile, placeAddress, placeHead } from "./place-views";
// (?cloud=: the word as data (the license fence, scripts/check-no-server-imports.mjs))
import { CLOUD_KIND } from "../../cloud-volume/location";
import type { Workspace } from "../../workspace/api";

// (the LaTeX editor, in builds that have it: web/build.ts's define)
declare const __SB_LATEX__: boolean | undefined;

/** The next UI: ?cloud= loads the Cloud chunk as the notebook page does (?cloud=mock: the mock Cloud's volumes as Files
 *  locations), so the Files tree beside the chat shows them. */
export function bootCloudFromAddress(ws: Workspace) {
  if (!new URLSearchParams(location.search).has(CLOUD_KIND)) return;
  import(/* @vite-ignore */ new URL("../sagebrush-cloud.js", import.meta.url).href).then((m) => m.bootCloud(ws, { search: location.search })).catch((e) => console.warn("cloud:", e));
}

const TEXT_KINDS = new Set(["md", "markdown"]);
const extOf = (p: string) => (/\.([A-Za-z0-9]+)$/.exec(p)?.[1] ?? "").toLowerCase();
// (shown as they are, never read as text: pictures and PDFs)
const SHOWN = /^(png|jpe?g|gif|webp|svg|pdf)$/;
/** An artifact's id for a location's file: one tab per file, whichever chat opened it. */
export const locationArtifactId = (locId: string, path: string) => `loc:${locId}:${path}`;

/** Open a location's file beside a chat: the chat shown (the Files tree's open action, BrowserHost.openLocation), or
 *  `threadId`'s (an agent's open: the chat whose agent asked, even if another is shown by the time it answers; its
 *  tab is there when that chat is shown again). This browser's notebook or board opens as the Files section opens it
 *  (the notebook itself), never as its document's JSON. `how`: the tree's single click (a preview tab) or double click. */
export function openLocationFile(loc: FileLocation, e: LocationEntry, threadId?: string, how: TabHow = {}) {
  // (the Files tree's open: in the place shown, Home's tabs or the chat's pane, page/home.ts)
  const thread = threadId === undefined ? paneOf() : state.threads.find((t) => t.id === threadId);
  if (!thread) return;
  const shown = thread === paneOf();
  const kind = loc.kind === "browser" ? kindOf(e.path) : "file";
  const title = e.path.split("/").pop()!;
  let art: Artifact;
  if (kind !== "file") art = kind === "notebook" ? { id: e.path, kind: "notebook", title, path: e.path, body: "notebook", turn_id: "" } : { id: e.path, kind: "board", title, path: e.path, body: "board", turn_id: "" };
  else {
    const ext = extOf(e.path);
    // (no copy of the file in the chat's record: the pane reads it from its location by path, as a workspace file)
    const id = locationArtifactId(loc.id, e.path);
    art = TEXT_KINDS.has(ext) ? { id, kind: "markdown", title, path: e.path, location: loc.id, body: "", turn_id: "" } : ext === "ipynb" ? { id, kind: "notebook", title, path: e.path, location: loc.id, body: "", turn_id: "" } : /\.board\.json$/i.test(e.path) ? { id, kind: "board", title, path: e.path, location: loc.id, body: "", turn_id: "" } : { id, kind: "code", title, path: e.path, location: loc.id, body: "", turn_id: "", lang: ext };
  }
  if (!shown) {
    if (!thread.artifacts.some((a) => a.id === art.id)) { thread.artifacts.push(art); thread === FILES ? saveHome() : save(); }
    return;
  }
  void addTab(thread, art, how);
}

const SAY: Record<DocState["kind"], string> = { loading: "Loading…", gone: "", away: "Can't reach it", clean: "Saved", saving: "Saving…", conflict: "Not saved", failed: "Not saved" };

// (the person's unsaved text, kept in this tab across a reload of the page (sessionStorage), with the version it was
//  based on: put back when the file opens again, written if the file is still that version, else asked)
const KEPT = "sb-location-unsaved:";
type Kept = { text: string; base: string | null };
const keptKey = (locId: string, path: string) => KEPT + JSON.stringify([locId, path]);
function readKept(k: string): Kept | null { try { const v = JSON.parse(sessionStorage.getItem(k) ?? "null"); return v && typeof v.text === "string" ? v : null; } catch { return null; } }
function writeKept(k: string, v: Kept | null) { try { if (v) sessionStorage.setItem(k, JSON.stringify(v)); else sessionStorage.removeItem(k); } catch {} }
// (while any location file has text that isn't written (unsaved, refused, failed): leaving the page asks first. The
//  listener is there only while such text is: a page with a beforeunload listener at all is treated differently by the
//  browser on a reload (the paired agent's reconnect after a reload was lost with one always present), so a page with
//  nothing unwritten has none, exactly as before)
const unsavedDocs = new Set<() => boolean>();
const onLeave = (ev: BeforeUnloadEvent) => { ev.preventDefault(); ev.returnValue = ""; };
let guarding = false;
function guardLeave() {
  const any = [...unsavedDocs].some((f) => f());
  if (any && !guarding) addEventListener("beforeunload", onLeave);
  else if (!any && guarding) removeEventListener("beforeunload", onLeave);
  guarding = any;
}

/** The pane's bar for a doc's state: a change elsewhere (Reload theirs / Keep mine), the file gone (Save as new), a
 *  write that failed or a place out of reach (Try again); none while it's fine. `mine`/`theirs`: the view's own (a
 *  notebook's, which shows its file again itself). */
function docBar(doc: LocationDoc, name: string, setBar: (b: Host["bar"]) => void, o: { keepMine?: () => Promise<void>; reloadTheirs?: () => Promise<void> } = {}) {
  const st = doc.state();
  // (a choice that didn't go (Keep mine, Save as new, offline): said on the bar, the choice still the person's)
  const why = doc.failedChoice ? ` (that didn't go: ${doc.failedChoice})` : "";
  if (st.kind === "conflict" && st.why === "changed") setBar({ kind: "conflict", text: `${name} changed elsewhere since you opened it; your text here isn't saved there.${why}`, actions: [{ label: "Reload theirs", run: () => void (o.reloadTheirs ?? (() => doc.reloadTheirs()))() }, { label: "Keep mine (replace theirs)", run: () => void (o.keepMine ?? (() => doc.keepMine()))() }] });
  else if (st.kind === "conflict") setBar({ kind: "gone", text: `${name} was deleted or moved elsewhere; your text here isn't saved.${why}`, actions: [{ label: "Save as new", run: () => void doc.saveAsNew() }] });
  else if (st.kind === "failed") setBar({ kind: "refused", text: `Not saved: ${st.why}. Your text stays here.`, actions: [{ label: "Try again", run: () => void doc.retry() }] });
  else if (st.kind === "away") setBar({ kind: "refused", text: `${name} can't be reached now (${st.why})${doc.unsaved() ? "; your text stays here" : ""}.`, actions: [{ label: "Try again", run: () => void doc.retry() }] });
  else setBar(null);
}

function mount(threadId: string, a: Artifact, h: Host) {
  const path = a.path!;
  // (the classic UI: a location's file never opens as the workspace file at the same path; said where it opens)
  if (!uiNext()) {
    h.el.innerHTML = `<div class="file-path">${esc(path)}</div><div class="file-body"><p class="muted" style="padding:12px">This file is from another place in your Files; it opens in the new Agents page (add <code>?ui=next</code> to the address).</p></div>`;
    h.copy = () => "";
    return;
  }
  const loc = locations().find((l) => l.id === a.location);
  const name = path.split("/").pop() || path;
  const head = placeHead({ name, place: loc?.label ?? a.location ?? "", path, address: loc ? placeAddress(loc, path) : null });
  const box = Object.assign(document.createElement("div"), { className: "file-body place-body" });
  h.el.replaceChildren(head.head, box);
  const setBar = (b: Host["bar"]) => { if (hosts.get(h.key) !== h) return; h.bar = b; if (shownHost() === h) renderBar(h); };
  if (!loc) {
    // (the place isn't connected in this page now (a host offline, Cloud not loaded): said; the tab stays, and opens
    //  the file once the place is back, if it's still the tab shown)
    head.say("(that place isn't connected here now)");
    const off = onLocations(() => { if (locations().some((l) => l.id === a.location) && hosts.get(h.key) === h) { off(); h.el.replaceChildren(); mount(threadId, a, h); } });
    h.copy = () => "";
    h.dispose = async () => off();
    return;
  }
  const ext = extOf(path), other = loc.kind !== "browser";
  const address = placeAddress(loc, path) ?? `${loc.label}: ${path}`;
  const use = (f: { text: () => string; flush: () => Promise<void>; release: Host["release"]; dispose: () => Promise<void>; download: Host["download"] }) => {
    h.copy = f.text; h.flush = f.flush; h.release = f.release; h.dispose = f.dispose; h.download = f.download;
  };
  // (a notebook: the notebook component with its toolbar, run in this browser, its file the doc's)
  if (ext === "ipynb" && other) {
    const nb = mountPlaceNotebook({
      box, loc, path, address: placeAddress(loc, path), toast, workspace: async () => workspace,
      state: () => { docBar(nb.doc, name, setBar, { keepMine: () => nb.keepMine(), reloadTheirs: () => nb.reloadTheirs() }); guardLeave(); },
      running: (on) => { h.running = on; setHeadKey(""); if (paneOf().id === threadId) renderArtifacts(); },
    });
    const unsaved = () => nb.unsaved();
    unsavedDocs.add(unsaved);
    const gone = () => { unsavedDocs.delete(unsaved); guardLeave(); };
    // (a notebook's host: the pane asks it whether a cell runs before it closes, and interrupts it if the person says)
    h.nb = {
      el: box, ready: nb.ready, isRunning: nb.isRunning, interrupt: nb.interrupt, flush: nb.flush, release: nb.release, dispose: nb.dispose, download: nb.download, copyText: nb.text,
      hidden: (on: boolean) => { h.el.hidden = on; if (on) for (const p of document.querySelectorAll<HTMLElement>(".sbnb-pop:not(dialog)")) p.hidden = true; },
      edit: async () => ({ ok: false, code: "busy", why: "a notebook of another place isn't edited by cell here" }),
      runCreated: () => false, canRun: () => false, pageRun: () => { throw new Error("not here"); },
    } as unknown as NotebookHost;
    use({ text: nb.text, flush: nb.flush, release: async () => { const r = await nb.release(); if (r.ok) gone(); return r; }, dispose: async () => { gone(); await nb.dispose(); }, download: nb.download });
    return;
  }
  // (a .tex: the LaTeX editor's own page in a frame, wide in Home)
  if (ext === "tex" && other && __SB_LATEX__) {
    use(mountPlaceTexFrame(box, { loc, path, address, wide: threadId === FILES.id }));
    return;
  }
  // (a board: the board frame, live from the file)
  if (/\.board\.json$/i.test(path) && other) {
    use(mountPlaceBoard(box, { loc, path, say: head.say }));
    return;
  }
  // (a picture, a PDF: shown as it is, read only, with Download)
  if (SHOWN.test(ext)) {
    use(mountShownFile(box, { loc, path, head }));
    return;
  }
  mountText(a, h, loc, head, box, setBar);
}

/** Markdown and code (any text): drawn (Markdown) or in colour (code), with ✎ Edit where the place is writable (the
 *  block editor, or the code editor with its colours behind the text); what isn't text is shown as it is. */
function mountText(a: Artifact, h: Host, loc: FileLocation, head: ReturnType<typeof placeHead>, box: HTMLElement, setBar: (b: Host["bar"]) => void) {
  const path = a.path!, name = path.split("/").pop() || path, ext = extOf(path);
  const isMd = a.kind === "markdown" || TEXT_KINDS.has(ext);
  const toggle = head.toggle, saved = head.status;
  let mode: "view" | "edit" = "view";
  let timer = 0;
  let closing = false;
  let keptText: string | null = null;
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
  // (Markdown: the block editor, as the prototype's; its leading and trailing blank lines kept)
  let ed: BlockEditor | null = null, edInitial = "";
  const mdValue = (t: string) => {
    if (!ed) return t;
    const v = ed.value;
    if (v === edInitial) return t;
    const lead = /^(?:[ \t]*\n)*/.exec(t)![0], trail = /\s*$/.exec(t)![0];
    return lead + v + (/\s$/.test(v) ? "" : trail);
  };
  const drawView = (t: string) => {
    if (isMd) { view.className = "doc board-text place-view"; view.innerHTML = md(t); typeset(view); }
    else { view.className = "place-view"; const pre = document.createElement("pre"); pre.className = "code code-view"; paint(pre, t); view.replaceChildren(pre); }
  };
  const key = keptKey(loc.id, path);
  const keep = () => { const st = doc.state(); writeKept(key, doc.unsaved() || st.kind === "conflict" || st.kind === "failed" ? { text: doc.text(), base: doc.baseSha() } : null); guardLeave(); };
  const edited = (t: string) => {
    if (closing) return;
    doc.edit(t);
    keep();
    // ("Saving…" only where a save will go: not while asked, or away)
    const k = doc.state().kind;
    if (k === "clean" || k === "saving" || k === "failed") saved.textContent = "Saving…";
    clearTimeout(timer);
    timer = window.setTimeout(() => void doc.save(), 700);
  };
  const doc = new LocationDoc(loc, path, {
    // (the file's text, shown: only ever when nothing of the person's is unsaved, so it never replaces their typing)
    text: (t) => {
      if (mode === "edit" && !isMd) { if (ta.value !== t) { ta.value = t; paint(hl, t + "\n"); fit(); } }
      else if (mode === "edit" && isMd) show();
      else drawView(t);
    },
    state: () => { paintState(); keep(); },
  });
  const isUnsaved = () => !closing && (doc.unsaved() || doc.state().kind === "conflict" || doc.state().kind === "failed");
  unsavedDocs.add(isUnsaved);
  // (text kept from before a reload of the page: put back, and shown in the editor)
  const before = readKept(key);
  if (before) void doc.restore(before.text, before.base).then(() => { if (doc.text() === before.text) { mode = "edit"; show(); } keep(); });
  function show() {
    toggle.textContent = mode === "edit" ? "View" : "✎ Edit";
    toggle.title = mode === "edit" ? "Back to reading it" : `Edit it here (saved to ${loc.label} as you type)`;
    if (mode === "edit" && isMd) {
      edInitial = "";
      ed = new BlockEditor(doc.text(), { render: md, typeset: (e) => typeset(e), onChange: () => edited(mdValue(doc.text())) });
      edInitial = ed.value;
      ed.el.classList.add("doc");
      box.replaceChildren(ed.el);
    } else if (mode === "edit") { ed = null; ta.value = doc.text(); paint(hl, ta.value + "\n"); box.replaceChildren(wrap); fit(); ta.focus(); }
    else { ed = null; drawView(doc.text()); box.replaceChildren(view); }
  }
  toggle.onclick = () => { if (closing) return; mode = mode === "edit" ? "view" : "edit"; show(); };
  // (Reload: read again from where it is; the person's unsaved text dropped only if they say so)
  head.reloadB.hidden = false;
  head.reloadB.onclick = () => { if (closing || shownAsIs) return; if (doc.unsaved() && !confirm("Drop your edits here and read the file again?")) return; void doc.reloadTheirs().then(() => { if (mode === "edit") show(); }); };
  ta.oninput = () => { paint(hl, ta.value + "\n"); fit(); edited(ta.value); };
  function paintState() {
    const st = doc.state();
    // (not text after all (a data file): shown as it is, read only)
    if (st.kind === "gone" && st.why === "not a text file" && !shownAsIs) {
      toggle.hidden = true;
      head.reloadB.hidden = true;
      unsavedDocs.delete(isUnsaved);
      shownAsIs = mountShownFile(box, { loc, path, head });
      return;
    }
    if (shownAsIs) return;
    toggle.hidden = !doc.writable() || st.kind === "loading";
    if (!doc.writable() && mode === "edit") { mode = "view"; show(); }
    saved.textContent = st.kind === "gone" ? `(${st.why})` : st.kind === "away" ? `Can't reach it: ${st.why}` : st.kind === "clean" && !loc.writable() ? "Read only" : st.kind === "failed" ? `Not saved: ${st.why}` : SAY[st.kind];
    docBar(doc, name, setBar);
  }
  show();
  paintState();
  h.copy = () => doc.text();
  h.flush = () => { clearTimeout(timer); return doc.save(); };
  h.release = async () => {
    if (shownAsIs) { await shownAsIs.dispose(); doc.dispose(); ro.disconnect(); return { ok: true }; }
    // (no edits while it closes; the newest text written, or kept as a copy beside it; if neither, it stays, its text
    //  downloadable)
    closing = true;
    ta.readOnly = true;
    clearTimeout(timer);
    if (mode === "edit") doc.edit(isMd ? mdValue(doc.text()) : ta.value);
    const kept = await doc.close();
    if (!kept) { writeKept(key, null); unsavedDocs.delete(isUnsaved); guardLeave(); ro.disconnect(); }
    if (kept) {
      keptText = kept.text;
      closing = false;
      ta.readOnly = false;
      return { ok: false, why: `Your last changes to ${path} couldn't be saved or kept as a copy (${kept.why}).` };
    }
    return { ok: true };
  };
  h.dispose = async () => { clearTimeout(timer); ro.disconnect(); unsavedDocs.delete(isUnsaved); guardLeave(); writeKept(key, null); doc.dispose(); await shownAsIs?.dispose(); };
  h.download = () => (keptText === null ? null : { name: path.split("/").pop()!.replace(/^(.*?)(\.[^.]*)?$/, "$1 (copy)$2"), text: keptText, type: "text/plain;charset=utf-8" });
}

// (registered in both UIs: in the classic one a location's artifact is a note where it opens, never the workspace file at
//  the same path)
hooks.paneHosts.push({ claims: (a) => !!a.location && !!a.path, mount });
