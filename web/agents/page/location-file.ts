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

const SAY: Record<DocState["kind"], string> = { loading: "Loading…", gone: "", clean: "Saved", saving: "Saving…", conflict: "Not saved", failed: "Not saved" };

function mount(threadId: string, a: Artifact, h: Host) {
  void threadId;
  const path = a.path!;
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
  const doc = new LocationDoc(loc, path, {
    // (the file's text, shown: only ever when nothing of the person's is unsaved, so it never replaces their typing)
    text: (t) => { drawView(t); if (ta.value !== t) ta.value = t; },
    state: () => paint(),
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
    saved.textContent = "Saving…";
    clearTimeout(timer);
    timer = window.setTimeout(() => void doc.save(), 700);
  };
  function paint() {
    const st = doc.state();
    toggle.hidden = !doc.writable() || st.kind === "loading";
    if (!doc.writable() && mode === "edit") { mode = "view"; show(); }
    saved.textContent = st.kind === "gone" ? `(${st.why})` : st.kind === "clean" && !loc!.writable() ? "Read only" : st.kind === "failed" ? `Not saved: ${st.why}` : SAY[st.kind];
    if (st.kind === "conflict" && st.why === "changed") setBar({ kind: "conflict", text: `${path.split("/").pop()} changed elsewhere since you opened it; your text here isn't saved there.`, actions: [{ label: "Reload theirs", run: () => void doc.reloadTheirs() }, { label: "Keep mine (replace theirs)", run: () => void doc.keepMine() }] });
    else if (st.kind === "conflict") setBar({ kind: "gone", text: `${path.split("/").pop()} was deleted or moved elsewhere; your text here isn't saved.`, actions: [{ label: "Save as new", run: () => void doc.saveAsNew() }] });
    else if (st.kind === "failed") setBar({ kind: "refused", text: `Not saved: ${st.why}. Your text stays here.`, actions: [{ label: "Try again", run: () => void doc.retry() }] });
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
    const kept = await doc.close();
    if (kept) {
      keptText = kept.text;
      closing = false;
      ta.readOnly = false;
      return { ok: false, why: `Your last changes to ${path} couldn't be saved or kept as a copy (${kept.why}).` };
    }
    return { ok: true };
  };
  h.dispose = async () => { clearTimeout(timer); doc.dispose(); };
  h.download = () => (keptText === null ? null : { name: path.split("/").pop()!.replace(/^(.*?)(\.[^.]*)?$/, "$1 (copy)$2"), text: keptText, type: "text/plain;charset=utf-8" });
}

// (registered only in the next UI: the classic page never sees a location's artifact)
if (uiNext()) hooks.paneHosts.push({ claims: (a) => !!a.location && !!a.path, mount });
