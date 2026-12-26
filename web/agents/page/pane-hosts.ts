// The Agents page (web/agents/page.ts): what each of the pane's hosts holds.
import { spaceOffered } from "../../workspace/space-gate";
import { filesLocked } from "../../workspace/signed-in";
import type { Artifact } from "../../workspace/agent-chat/events";
import { diffHtml } from "../../workspace/agent-chat/view";
import type { SpaceHost } from "../../workspace/space3d";
import { mountNotebook, type NotebookExtras, type NotebookUi } from "../notebook-artifact";
import { notebookChrome, type NotebookChrome } from "../notebook-chrome";
import { locations } from "../../workspace/locations";
import { mountPlaceTexFrame, nameHeads, placeAddress, placeHead } from "./place-views";
import { uiNext } from "./ui-flag";
import { openAddress } from "./addresses";
import { $, esc, toast, toastKept } from "./dom";
import { askFrame, mountFile, mountTexFrame } from "./files";
import { pinTab, threadOfKey } from "./tabs";
import { hooks } from "./hooks";
import { offerLeft } from "./location-file";
import { hereName, myFilesView, onMyFiles, whyClosed } from "./my-files";
import { type Host, kernelChanged, mountAnew, ranOrStopped, renderBar, shownHost } from "./pane";
import { md, typeset } from "./render";
import { agentName } from "./session";
import { FILES } from "./home";

/** The next UI: a file of this browser's, its head as every place's file has it (its name, This browser, or My files where
 *  it's on, as Files says, and its folder,
 *  how it is, Copy address: page/place-views.ts), in place of the path line. Null in the classic UI. */
function browserHead(path: string, place: string | (() => string) = hereName) {
  if (!uiNext()) return null;
  const loc = locations().find((l) => l.id === "browser");
  return placeHead({ name: path.split("/").pop() || path, place, path, address: loc ? placeAddress(loc, path) : null });
}
// (a file open as My files comes on, or goes)
let called = hereName();
onMyFiles(() => { if (called !== (called = hereName())) nameHeads(); });
import { agentCellsByPath, hosts, pairing, workspace } from "./state";

// (the LaTeX editor, in builds that have it: web/build.ts's define)
declare const __SB_LATEX__: boolean | undefined;

// (the 3D view, in builds that have it and where ../workspace/space-gate.ts offers it (web/build.ts's SPACE_DEFINE and
//  SPACE_HOSTS, never the desktop app); its code is a chunk of its own, fetched when a .space.json is shown)
declare const __SB_SPACE__: boolean | undefined;

// What an artifact's host holds: a notebook, a workspace file (Markdown, LaTeX, code), or the artifact's own text.
/** Whether `a` is a file of this browser's, with nothing but its name here, while this browser's files aren't open. */
export const closedHere = (a: Artifact) => !!a.path && !a.location && !workspace && (!a.body || a.body === a.kind);
/** Whether My files may still bring files here. */
const bringing = () => { const v = myFilesView(); return !!v && v.state !== "saved" && v.state !== "waiting"; };
/** A file of this browser's shown before it is here (signed in again, My files' files come back one by one): shown anew once
 *  it is. */
async function comesLater(path: string, h: Host) {
  const ws = workspace!, there = () => ws.stat(path).then((e) => !!e, () => false);
  if (await there()) return;
  let looking = false;
  const off = ws.watch(() => {
    if (hosts.get(h.key) !== h || workspace !== ws) return off();
    if (looking) return;
    looking = true;
    void there().then((is) => { looking = false; if (is && hosts.get(h.key) === h) { off(); mountAnew(h); } });
  });
}
/** Edited: a preview's tab is kept (page/tabs.ts). */
const pinHost = (h: Host, a: Artifact) => { const t = threadOfKey(h.key); if (t) pinTab(t, a.id); };
export function mountHost(threadId: string, a: Artifact, h: Host) {
  const before = document.activeElement as HTMLElement | null;
  const keepFocus = () => {
    // (an artifact opened by the agent never takes the composer's focus: BAP-6)
    if (before && document.activeElement !== before && $("#artifacts").contains(document.activeElement)) before.focus();
  };
  const own = hooks.paneHosts.find((p) => p.claims(a));
  if (own) {
    own.mount(threadId, a, h);
    keepFocus();
    return;
  }
  // (text of it from before it was in this browser, or had this name, that is nowhere else: offered)
  if (a.path && uiNext()) offerLeft(h, a.path);
  if (a.path && workspace) void comesLater(a.path, h);
  if (a.kind === "notebook" && a.path && workspace) {
    const bh = browserHead(a.path);
    if (bh) { const body = Object.assign(document.createElement("div"), { className: "file-body" }); h.el.replaceChildren(bh.head, body); }
    else h.el.innerHTML = `<div class="file-path">${esc(a.path)} <span class="saved"></span> </div><div class="file-body"></div>`;
    const saved = $(".saved", h.el);
    // (the next UI: the notebook page's toolbar above it, its line saying where it runs and whether it's saved)
    let chrome: NotebookChrome | null = null;
    const path = a.path, ws = workspace;
    const extras: NotebookExtras = bh ? {
      reactive: true,
      chrome: (o) => (chrome = notebookChrome({ ...o, path, where: () => "Runs in this browser", whereTitle: () => o.notice, savedIn: hereName(), address: placeAddress(locations().find((l) => l.id === "browser")!, path), workspace: async () => ws, toast, history: null })),
    } : {};
    const ui: NotebookUi = {
      saved: (t) => (chrome ? chrome.saved(t) : (saved.textContent = t)),
      // (kept with this host, shown when it is the host shown: a hidden notebook's warning waits for it)
      bar: (b) => {
        if (hosts.get(h.key) !== h) return;
        h.bar = b;
        if (shownHost() === h) renderBar(h);
      },
      agentName,
      running: (on) => ranOrStopped(h, on),
      kernel: kernelChanged,
      notice: (text) => toastKept(text),
      missing: () => (bringing() ? `${path.split("/").pop()} isn't in this browser yet. It opens here once it has come from your My files.` : null),
      ...(bh ? { open: (to: string) => void openAddress(placeAddress(locations().find((l) => l.id === "browser")!, to)!) } : {}),
    };
    // (the handle at once: closing never waits for the mount, nor for any read it makes, ART-C2)
    const nb = mountNotebook(workspace, a.path, $(".file-body", h.el), ui, agentCellsByPath.get(a.path) ?? Promise.resolve(null), extras);
    h.nb = nb;
    h.copy = nb.copyText;
    h.flush = nb.flush;
    h.leave = nb.leave;
    h.release = nb.release;
    h.dispose = nb.dispose;
    h.download = nb.download;
    if (bh) {
      h.settle = nb.settle;
      h.stay = nb.stay;
      h.moved = (path) => {
        if (!nb.moved(path)) return false;
        const address = placeAddress(locations().find((l) => l.id === "browser")!, path);
        bh.moved(path, address);
        chrome?.renamed(path, address, null);
        return true;
      };
    }
    nb.hidden(shownHost() !== h);
    // (not once the person went into it themselves while it opened, by a press in it or Tab: the focus is where they want it; nor
    //  once another is shown in its place: the focus is that one's)
    let theirs = false;
    const opening = new AbortController(), listen = { capture: true, signal: opening.signal };
    h.el.addEventListener("pointerdown", () => { theirs = true; }, listen);
    document.addEventListener("keydown", (e) => { if (e.key === "Tab") theirs = true; }, listen);
    void nb.ready.then(() => { opening.abort(); if (hosts.get(h.key) === h && shownHost() === h && !theirs) keepFocus(); });
    return;
  }
  // (a board the person opened from the sidebar: the board page itself in a frame of this site, as a .tex is the LaTeX
  //  editor's page (William, Dec 15: a .board.json "should work the same as .tex or .ipynb"). Only on the person's own
  //  click (an artifact of no turn): a board the agent made stays the card below, opened by the person, as reviewed.
  //  A board it can't find in the workspace says so. Copy: the board's JSON, read at open)
  if (a.kind === "board" && a.path && workspace && !a.turn_id) {
    const ws = workspace, path = a.path, name = path.split("/").pop()!;
    const head = browserHead(path)?.head ?? document.createElement("div"), body = document.createElement("div");
    if (!head.classList.contains("place-head")) { head.className = "file-path"; head.append(path); }
    body.className = "file-body";
    h.el.replaceChildren(head, body);
    void ws.stat(path).catch(() => undefined).then((e) => {
      if (hosts.get(h.key) !== h) return;
      if (e?.kind !== "board" || !e.ref) return void (body.textContent = "Couldn't find this board in your files.");
      const frame = document.createElement("iframe");
      frame.className = "board-frame";
      frame.title = name;
      frame.style.cssText = "display:block;width:100%;height:100%;border:0;background:#fff";
      frame.src = "/board/?doc=local:" + encodeURIComponent(e.ref) + "&embed=1";
      // (in a host the pane's layout fills, as the LaTeX editor's frame is: the frame takes the pane's whole height)
      const host = document.createElement("div");
      host.className = "board-host";
      host.append(frame);
      body.append(host);
      // (this page about to load afresh, back from the browser's cache: a board whose last changes aren't kept in the
      //  files says no)
      h.leave = () => askFrame(frame, "html[data-asks]");
      h.code = () => { const b = (frame.contentWindow as { sagebrushBoard?: { tab: string; kernel(): "" | "running" | "idle"; stop(): void } } | null)?.sagebrushBoard; return b ? { state: b.kernel(), stop: b.stop, tab: b.tab } : null; };
      // (and closing asks the same: a frame taken away takes what it was still saving with it)
      h.release = async () => {
        if (await h.leave!()) return { ok: true };
        return { ok: false, why: `${name}: the board's last changes aren't saved yet, or it didn't answer within 30 seconds.` };
      };
    });
    let json: string | null = null;
    void ws.read(path).then((r) => { json = JSON.stringify(r.content, null, 2); }, () => {});
    h.copy = () => json ?? "";
    keepFocus();
    return;
  }
  // (a board the agent made: said as what the agent did, with Open, a link to the board page in a tab of its own, so
  //  the person's click opens it as any link (where its code runs), and View source for its JSON)
  if (a.kind === "board" && a.path && workspace) {
    const ws = workspace, path = a.path, name = path.split("/").pop()!;
    // (built as elements, its words as text: nothing of the agent's name or the file's is read as markup)
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
    const who = el("span", "who", `${agentName()} made `), b = el("b", "", name);
    who.append(b);
    const open = el("a", "open-board", "Open"), view = el("button", "view-source", "View source"), src = el("pre", "code board-source");
    open.target = "_blank"; open.rel = "noopener"; open.setAttribute("aria-disabled", "true");
    view.type = "button"; src.hidden = true;
    const row = el("div", "board-made");
    row.append(who, open, view);
    h.el.replaceChildren(row, src);
    // (its address is its id, read from the workspace: a board it can't find there (removed, or not a board now, or the
    //  lookup failed) says so, with no Open)
    void ws.stat(path).catch(() => undefined).then((e) => {
      if (e?.kind === "board" && e.ref) {
        open.href = "/board/?doc=local:" + encodeURIComponent(e.ref);
        open.removeAttribute("aria-disabled");
      } else open.replaceWith(Object.assign(document.createElement("span"), { className: "gone", textContent: "Couldn't find this board in your files." }));
    });
    view.onclick = () => {
      if (!src.hidden) { src.hidden = true; view.textContent = "View source"; return; }
      void ws.read(path).then((r) => { src.textContent = JSON.stringify(r.content, null, 2); src.hidden = false; view.textContent = "Hide source"; }, (e) => toast(`Couldn't read ${name}: ${String(e?.message ?? e)}`, 6000));
    };
    // (Copy: the board's JSON, read now, as View source shows it; what View source shows if that read failed)
    let json: string | null = null;
    void ws.read(path).then((r) => { json = JSON.stringify(r.content, null, 2); }, () => {});
    h.copy = () => json ?? src.textContent ?? "";
    keepFocus();
    return;
  }
  // (a .space.json, where this build and host offer the 3D view: the viewer in a frame, following the file as the agent
  //  writes it, and the person's selection written back to it; web/workspace/space3d.ts's mountSpace)
  if (__SB_SPACE__ && a.path && workspace && spaceOffered() && /\.space\.json$/i.test(a.path)) {
    const ws = workspace, path = a.path;
    let m: SpaceHost | null = null, gone = false;
    h.copy = () => m?.copy() ?? "";
    // (the object last selected is written a moment after; and edits in the view that aren't saved)
    h.leave = async () => !m || (await m.leave());
    h.unsaved = () => !!m?.unsaved();
    h.dispose = async () => { gone = true; await m?.dispose(); };
    h.release = async () => {
      // (the selection written, 3 s at most, and looked at again after: another object selected or an edit made meanwhile
      //  isn't in the file)
      for (const until = Date.now() + 3000; m && !m.dirty() && m.unsaved(); ) {
        if (!(await Promise.race([m.leave(), new Promise<boolean>((r) => setTimeout(r, Math.max(0, until - Date.now()), false))]))) break;
      }
      if (m?.dirty()) return { ok: false, why: "Unsaved changes in the 3D view. Save the space before closing." };
      if (m?.unsaved()) return { ok: false, why: "The object selected last in the 3D view isn't saved in the file yet." };
      await h.dispose!();
      return { ok: true };
    };
    void (import(new URL("../sagebrush-space3d.js", import.meta.url).href) as Promise<typeof import("../../workspace/space3d")>).then(
      (mod) => { if (!gone) m = mod.mountSpace(ws, path, h.el); },
      (e) => { if (!gone) h.el.replaceChildren(`Couldn't load the 3D view: ${String(e?.message ?? e)}`); });
    keepFocus();
    return;
  }
  // (a .tex, in a build with the LaTeX editor's page (on wherever it is built): that
  //  page in a frame, embedded (web/latex page.ts's embed): Run, the PDF, comments and its leave guard, as on the LaTeX
  //  page; mountTexFrame. Elsewhere (the CLI's page) the editor itself, in mountFile)
  if (a.path && workspace && __SB_LATEX__ && /\.tex$/i.test(a.path)) {
    const head = browserHead(a.path)?.head ?? document.createElement("div"), body = document.createElement("div");
    if (!head.classList.contains("place-head")) { head.className = "file-path"; head.append(a.path); }
    body.className = "file-body";
    h.el.replaceChildren(head, body);
    // (the next UI: as a place's .tex, as the prototype has its own files: the source and the PDF side by side, beside a
    //  chat as in Home, the place mode's File menu, no Terminal button. The classic UI: the workspace's page, the source
    //  and the PDF side by side in Home, at full width)
    // (…but one the connected agent made (created, or built) in this chat: the workspace's page there too, side by side,
    //  as only that one asks the pairing whether it may run once by itself: workspace/agent-made-tex.ts)
    const p = pairing, agents = !!a.turn_id && p?.state === "granted" && [p.created, p.built].some((c) => c?.kind === "file" && c.path === a.path);
    const loc = uiNext() && !agents ? locations().find((l) => l.id === "browser") : undefined;
    const f = loc ? mountPlaceTexFrame(body, { loc, path: a.path, address: placeAddress(loc, a.path) ?? a.path, edited: () => pinHost(h, a) }) : mountTexFrame(a.path, body, threadId === FILES.id || uiNext());
    h.copy = f.text;
    h.settle = f.settle;
    h.stay = f.stay;
    h.flush = f.flush;
    h.leave = f.leave;
    h.release = f.release;
    h.dispose = f.dispose;
    h.download = f.download;
    keepFocus();
    return;
  }
  if (a.path && workspace) {
    const bh = browserHead(a.path);
    if (bh) { const body = Object.assign(document.createElement("div"), { className: "file-body" }); h.el.replaceChildren(bh.head, body); }
    else h.el.innerHTML = `<div class="file-path">${esc(a.path)} <span class="saved"></span></div><div class="file-body"></div>`;
    const f = mountFile(a, $(".file-body", h.el), $(".saved", h.el));
    h.leave = f.leave;
    h.unsaved = f.unsaved;
    h.copy = f.text;
    h.flush = f.flush;
    h.release = f.release;
    h.dispose = f.dispose;
    h.download = f.download;
    keepFocus();
    return;
  }
  // (a file of this browser's whose files are closed here, after a sign-out say: what happened, in place of its view)
  if (closedHere(a)) {
    const says = Object.assign(document.createElement("p"), { className: "file-closed", textContent: whyClosed(a.path!.split("/").pop()!) });
    const bh = browserHead(a.path!, filesLocked() ? "My files" : undefined);
    h.el.replaceChildren(...(bh ? [bh.head] : []), says);
    return;
  }
  if (a.kind === "markdown") h.el.innerHTML = `<div class="doc board-text">${md(a.body)}</div>`;
  else if (a.kind === "diff") {
    const d = JSON.parse(a.body) as { before: string; after: string };
    h.el.innerHTML = diffHtml(d.before, d.after);
    h.copy = () => d.after;
  } else h.el.innerHTML = `<pre class="code">${esc(a.body)}</pre>`;
  typeset(h.el);
}

