// The Agents page's next UI (?ui=next, ui-flag.ts): a file of another Files location (a Cloud volume, a paired machine:
// web/workspace/locations.ts) opened from the Files tree beside the chat, as a tab of the pane like a workspace file.
// Its text and the person's edits are the LocationDoc's (web/workspace/location-doc.ts): written on the version they
// started from; a change made elsewhere meanwhile shown, never written over (the pane's bar: Reload theirs, Keep mine,
// Save as new); what couldn't be written on Close kept as a copy beside it, or offered as a download, never dropped.
// A read-only location (Cloud for now) shows the file without ✎ Edit.
import type { Artifact } from "../../workspace/agent-chat/events";
import type { LocationEntry, FileLocation } from "../../workspace/locations";
import { locations, onLocations } from "../../workspace/locations";
import { LocationDoc, type DocState } from "../../workspace/location-doc";
import { $, esc } from "./dom";
import { hooks } from "./hooks";
import { type Host, renderArtifacts, renderBar, shownHost } from "./pane";
import { md, typeset } from "./render";
import { current, save } from "./session";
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

/** Open a location's file beside the chat shown (the Files tree's open action, BrowserHost.openLocation). */
export function openLocationFile(loc: FileLocation, e: LocationEntry) {
  const id = locationArtifactId(loc.id, e.path);
  const thread = current();
  if (!thread.artifacts.some((a) => a.id === id)) {
    const title = e.path.split("/").pop()!;
    const ext = extOf(e.path);
    // (no copy of the file in the chat's record: the pane reads it from its location by path, as a workspace file)
    thread.artifacts.push(TEXT_KINDS.has(ext) ? { id, kind: "markdown", title, path: e.path, location: loc.id, body: "", turn_id: "" } : { id, kind: "code", title, path: e.path, location: loc.id, body: "", turn_id: "", lang: ext });
    save();
  }
  setOpenArtifact(id);
  renderArtifacts();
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

function mount(threadId: string, a: Artifact, h: Host) {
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
  if (!loc) {
    // (the place isn't connected in this page now (a host offline, Cloud not loaded): said; the tab stays, and opens
    //  the file once the place is back, if it's still the tab shown)
    saved.textContent = "(that place isn't connected here now)";
    const off = onLocations(() => { if (locations().some((l) => l.id === a.location) && hosts.get(h.key) === h) { off(); h.el.replaceChildren(); mount(threadId, a, h); } });
    h.copy = () => "";
    h.dispose = async () => off();
    return;
  }
  const toggle = Object.assign(document.createElement("button"), { type: "button", className: "mode-toggle", hidden: true });
  saved.before(toggle);
  let mode: "view" | "edit" = "view";
  let timer = 0;
  let closing = false;
  let keptText: string | null = null;
  const view = document.createElement("div");
  const ta = Object.assign(document.createElement("textarea"), { className: "code-edit lf-edit", spellcheck: false });
  ta.setAttribute("aria-label", path);
  ta.style.cssText = "width:100%;height:100%;box-sizing:border-box;font:13px/1.45 ui-monospace,monospace;border:0;padding:12px;resize:none";
  const drawView = (t: string) => {
    if (a.kind === "markdown") { view.className = "doc board-text"; view.innerHTML = md(t); typeset(view); }
    else { view.className = ""; const pre = document.createElement("pre"); pre.className = "code"; pre.textContent = t; view.replaceChildren(pre); }
  };
  const key = keptKey(loc.id, path);
  // (text kept from before a reload of the page (or from this tab's location before it was replaced): kept as it is
  //  until the file has been read, however long that takes (the place away, the page reloaded again meanwhile), then
  //  put back and shown in the editor)
  let pending = readKept(key), restoring = false;
  const keep = () => { const st = doc.state(); writeKept(key, doc.unsaved() || st.kind === "conflict" || st.kind === "failed" ? { text: doc.text(), base: doc.baseSha() } : pending); guardLeave(); };
  const putBack = () => {
    if (!pending || restoring || doc.state().kind !== "clean") return;
    restoring = true;
    const before = pending;
    void doc.restore(before.text, before.base).then(() => {
      pending = null; restoring = false;
      if (doc.text() === before.text && ta.value !== before.text) { ta.value = before.text; mode = "edit"; show(); }
      keep();
    });
  };
  const doc = new LocationDoc(loc, path, {
    // (the file's text, shown: only ever when nothing of the person's is unsaved, so it never replaces their typing)
    text: (t) => { drawView(t); if (ta.value !== t) ta.value = t; },
    state: () => { paint(); putBack(); keep(); },
  });
  const isUnsaved = () => !closing && (pending !== null || doc.unsaved() || doc.state().kind === "conflict" || doc.state().kind === "failed");
  unsavedDocs.add(isUnsaved);
  guardLeave();
  // (this tab's place replaced (a host paired again: a new link, the same place) or gone: the tab opened afresh on what's
  //  there now, the person's unsaved text kept for it as across a reload)
  const offLoc = onLocations(() => {
    if (closing || hosts.get(h.key) !== h || locations().find((l) => l.id === a.location) === loc) return;
    offLoc();
    clearTimeout(timer);
    if (mode === "edit") doc.edit(ta.value);
    keep();
    unsavedDocs.delete(isUnsaved);
    doc.dispose();
    h.el.replaceChildren();
    mount(threadId, a, h);
  });
  const show = () => {
    toggle.textContent = mode === "edit" ? "View" : "✎ Edit";
    toggle.title = mode === "edit" ? "Back to reading it" : "Edit it here (saved as you type)";
    if (mode === "edit") { box.replaceChildren(ta); ta.focus(); }
    else { drawView(doc.text()); box.replaceChildren(view); }
  };
  toggle.onclick = () => { if (closing) return; mode = mode === "edit" ? "view" : "edit"; show(); };
  ta.oninput = () => {
    if (closing) return;
    doc.edit(ta.value);
    keep();
    // ("Saving…" only where a save will go: not while asked, or away)
    const k = doc.state().kind;
    if (k === "clean" || k === "saving" || k === "failed") saved.textContent = "Saving…";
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
    if (st.kind === "conflict" && st.why === "changed") setBar({ kind: "conflict", text: `${name} changed elsewhere since you opened it; your text here isn't saved there.${why}`, actions: [{ label: "Reload theirs", run: () => void doc.reloadTheirs() }, { label: "Keep mine (replace theirs)", run: () => void doc.keepMine() }] });
    else if (st.kind === "conflict") setBar({ kind: "gone", text: `${name} was deleted or moved elsewhere; your text here isn't saved.${why}`, actions: [{ label: "Save as new", run: () => void doc.saveAsNew() }] });
    else if (st.kind === "failed") setBar({ kind: "refused", text: `Not saved: ${st.why}. Your text stays here.`, actions: [{ label: "Try again", run: () => void doc.retry() }] });
    else if (st.kind === "away") setBar({ kind: "refused", text: `${name} can't be reached now (${st.why})${doc.unsaved() ? "; your text stays here" : ""}.`, actions: [{ label: "Try again", run: () => void doc.retry() }] });
    else setBar(null);
  }
  box.replaceChildren(view);
  paint();
  h.copy = () => doc.text();
  h.flush = () => { clearTimeout(timer); return doc.save(); };
  h.release = async () => {
    // (no edits while it closes; the newest text written, or kept as a copy beside it; if neither, it stays, its text
    //  downloadable)
    closing = true;
    ta.readOnly = true;
    clearTimeout(timer);
    if (mode === "edit") doc.edit(ta.value);
    // (text kept from before a reload that couldn't be put back yet (the file not read since): never dropped by a
    //  close; offered as a download, the tab kept)
    const kept = pending && !restoring ? { text: pending.text, why: "the file couldn't be read to put it back" } : await doc.close();
    if (!kept) { writeKept(key, null); unsavedDocs.delete(isUnsaved); guardLeave(); }
    if (kept) {
      keptText = kept.text;
      closing = false;
      ta.readOnly = false;
      return { ok: false, why: `Your last changes to ${path} couldn't be saved or kept as a copy (${kept.why}).` };
    }
    return { ok: true };
  };
  h.dispose = async () => { offLoc(); clearTimeout(timer); unsavedDocs.delete(isUnsaved); guardLeave(); writeKept(key, null); doc.dispose(); };
  h.download = () => (keptText === null ? null : { name: path.split("/").pop()!.replace(/^(.*?)(\.[^.]*)?$/, "$1 (copy)$2"), text: keptText, type: "text/plain;charset=utf-8" });
}

// (registered in both UIs: in the classic one a location's artifact is a note where it opens, never the workspace file at
//  the same path)
hooks.paneHosts.push({ claims: (a) => !!a.location && !!a.path, mount });
