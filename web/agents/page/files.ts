// The Agents page (web/agents/page.ts): a workspace file in the pane, a .tex in the LaTeX editor's frame, and (the next
// UI) the Files tree in the sidebar.
import { tabOwner } from "../../workspace/hostlink/sign-out";
import { followChoice, paneTab, pickTab, tabKey, trashing } from "./pane-tab";
import { BlockEditor } from "../../board/blocks";
import { fileHistory, historySource } from "./text-history";
import { blockLang } from "../code-color";
import { drawTokens, tokensOf } from "../../code/tokens";
import { langOf } from "../../code/langs";
import { modeKey, modeOf, rememberMode, type DocMode } from "../../doc-mode";
import type { Artifact, Thread } from "../../workspace/agent-chat/events";
import { guardGestures, type Guard } from "../notebook-artifact";
import { lineView } from "./to-line";
import { toast, toastKept } from "./dom";
import { md, typeset } from "./render";
import { picturesOf } from "./pictures";
import { fileLinks, inPlace, mdButtons, mdComing, mdFile, pastMarkdown, turned, type MdFile } from "./md-file";
import { hostAgents, hosts, openArtifact, workspace } from "./state";
import { FILES, fileBehind, homeRenamed, paneOf, saveHome } from "./home";
import { closedOf, fileOf as fileOfHost, goesOn, hostKey, renderArtifacts, saveDownload, shownHost, type Host } from "./pane";
import { movedKernels } from "./host-kernel";
import { noted } from "../moves";
import { movedHistories } from "../notebook-chrome";
import { movedKept, placeArtifact } from "./location-file";
import { save, state } from "./session";
import { setHeadKey, setOpenArtifact } from "./state";
import { isQuiet, linkOf, onQuiet, onTried, placeNeeds } from "./host-live";
import { comingWords, filesAway } from "./host-state";
import { openShellIn } from "./host-term";
import { driveDoubt, driveHas, driveHere, driveKept, driveLine, driveOn, keysWay, onDrive, onlyPaired, driveLooked, openDriveDialog, openOlderCopy, openWaitingCopy, savedHost, savedShut } from "./host-drive";
import { hooks } from "./hooks";
import { earlyWords } from "./early-words";
import { type OpenInto, openInto, pinTab, stillThere, type TabHow, threadOfKey } from "./tabs";
import { LIMITS, type Entry } from "../../workspace/api";
import { createFiles, type Files, type PlaceIO, type TreeAddr, type TreePlace, sizeText } from "../../workspace/files-tree";
import { placeIOOf } from "../../workspace/place-io";
import { copyPath } from "../../workspace/copy-name";
import { lf, withEnds } from "../../workspace/line-ends";
import { locations, onLocations, registerLocation, type FileLocation, type LocationEntry } from "../../workspace/locations";
import { CLOUD_PLACE } from "../../workspace/address";
import { browserLocation } from "../../workspace/location-browser";
import { openVersions } from "./host-versions";
import { downloadAll } from "./download-all";
import { hostRecords } from "../../workspace/hostlink/hosts";
import { bySideOrder, moveSection, onSideOrder } from "./side-order";
import { openMyFiles } from "./my-files-window";
import { openGallery } from "../../examples/open";
import { spaceOffered } from "../../workspace/space-gate";
import { joinTexts } from "../../workspace/merge-both";
import { headOf, placesIn, tailOf } from "../../workspace/text-place";
import { uiNext } from "./ui-flag";
import { accountEmail, deletedFiles, earlierVersions, myBrowsers, myFiles, myFilesKeys, myFilesView, mySpace, onMyFiles } from "./my-files";

// (the LaTeX editor, in builds that have it: web/build.ts's define)
declare const __SB_LATEX__: boolean | undefined;
// (the 3D view, in builds that have it: web/build.ts's define)
declare const __SB_SPACE__: boolean | undefined;

export const LATEX_URL = new URL("../sagebrush-latex.js", import.meta.url).href;

// An artifact that is a workspace file: the file itself, editable here (saved as the person, with its revision as
// base, so a change the agent made meanwhile is never overwritten). Markdown in the block editor, LaTeX in the LaTeX
// editor where this build has it (web/latex, /sagebrush-latex.js), other text as text. (ART-C3, C4:) The editor
// appears once the file and its revision are read, so no write goes without a base and no late read replaces an
// edit; writes are tracked, so flush waits for them. A change made elsewhere meanwhile (another tab, another of the
// person's browsers, an agent) is put together with what was typed here, by lines, and the typing goes on; the same
// lines changed on both sides, or lines next to each other (merge-lines.ts), the text here is a copy beside the file from then on, and what is typed goes there. (The
// classic page: after a conflict nothing more is written, and the text stays here.) dispose saves the editor's latest text, or keeps it in a copy, or offers it as a file, then destroys it.
/** A text file's copy beside it, never over another: "name (copy).ext", "name (copy 2).ext", ...: the file, as it was made. */
async function keepFileCopy(path: string, text: string, signal?: AbortSignal): Promise<Entry> {
  for (let i = 1; ; i++) {
    const name = copyPath(path, i);
    try {
      return await workspace!.create(name, { content: text, ...(signal ? { signal } : {}) });
    } catch (e) {
      if ((e as { code?: string }).code !== "exists" || i >= 50) throw e;
    }
  }
}
export type Released = { ok: true } | { ok: false; why: string };
type FileHost = { text: () => string; flush: () => Promise<void>; leave: () => Promise<boolean>; saved?: () => Promise<boolean>; unsaved?: () => boolean; release: () => Promise<Released>; dispose: (unkept?: boolean) => Promise<void>; goesAlong: () => boolean; moved: (to: string) => boolean; download: () => { name: string; text: string; type: string } | null };
// (a code or text file's colours, as the code page's (web/code/tokens.ts): up to this many characters; plain above)
const FILE_COLOR_MAX = 256 * 1024;
/** `elsewhere`: called where the file shown was found at another path, and another file has its name: its tab is to go along
 *  (`moved` is called then). */
export function mountFile(threadId: string, a: Artifact, box: HTMLElement, saved: HTMLElement, elsewhere?: (from: string, to: string) => void): FileHost {
  let path = a.path!;
  if (a.kind === "markdown") void mdComing();
  let at = path; // (where what is typed here is written: the copy beside it, once there is one)
  // (✎ Edit / View, before the status: shown for a code or text file, below)
  const toggle = Object.assign(document.createElement("button"), { type: "button", className: "mode-toggle", hidden: true });
  saved.before(toggle);
  let alive = true;
  let open = true; // (this host's writer: closed at release, after which no write of its is admitted, ART-C4)
  let rev = -1; // (the revision the shown text is based on: known before anything is written)
  let fid: string | undefined; // (the file's identity: a write goes only to this file, never to another at its path, ART-C3)
  let text = a.body; // (the editor's text as last told)
  let savedText: string | null = null; // (the text the file has, as far as this host knows)
  let timer = 0;
  let inflight: Promise<void> = Promise.resolve();
  let writes = 0; // (those not ended yet: until then, what the file has isn't known)
  let stopped = false; // (a conflict or refusal: nothing more is written from here)
  let since = 0; // (when what isn't written yet was first typed)
  let latest: () => string = () => text; // (the editor's current text, its unsent edits included)
  // (an editor may give the file's text in a form of its own: without its last line end or first blank lines, with \n for
  //  its other line ends. `drawn`: the file's text as this one gives it, so one that's untouched is never taken for an edit;
  //  `asFile`: an edited text with the file's own line ends, each that wasn't changed as it is there)
  let drawn: string | null = null, asFile = (t: string) => t;
  const drew = () => {
    const t = lf(savedText ?? ""), d = lf((drawn = latest())), rest = t.startsWith(d) ? t.slice(d.length) : "", end = /^\n+$/.test(rest) ? rest : "";
    asFile = (x) => withEnds(savedText ?? "", lf(x) + (/\n$/.test(x) ? "" : end));
  };
  /** The text as the file would have it: the file's own where nothing was edited. */
  const value = () => { const t = latest(); return t === drawn && savedText !== null ? savedText : asFile(t); };
  let destroyEditor: () => void = () => {};
  const say = (s: string) => alive && (saved.textContent = s);
  // (refused under the workspace's lock, where the write would happen, once this host's writer is closed)
  const admit = () => {
    if (!open) throw Object.assign(new Error("this file's pane was closed"), { code: "closed" });
  };
  let why = ""; // (…and why there)
  // (a name; where the folder is another and the name isn't, the folder too)
  const called = () => (at.split("/").pop() === path.split("/").pop() ? at.slice(1) : at.split("/").pop());
  let along = ""; // (said on, once its tab went there too: the person didn't choose that name)
  const said = () => (at === path ? along || "Saved" : `Saved in ${called()}: ${why}`);
  /** Where this very file is by now; undefined: it is gone. */
  const whereNow = async () => (await workspace!.list("/", { recursive: true })).find((e) => e.kind === "file" && !e.trashed && e.fid === fid)?.path;
  let going: string | null = null; // (where it was found by then, under another name: its tab goes along once what was typed is written)
  const goesAlong = () => alive && open && !stopped && guard === "open" && rev >= 0;
  let named = () => {}; // (what goes by the file's path, told that it's another)
  /** The file was changed elsewhere, or is gone, since the text shown here: `now` (what the editor gave as `raw`) and what
   *  the file has are put together, and shown; or `now` is a copy beside it, where the typing goes on. */
  const together = async (raw: string, now: string) => {
    const name = path.split("/").pop();
    let base = savedText!;
    // (this file under another name: moved by the person, or by the sync, which keeps both of two versions of it: its
    //  identity says so. Moved in another of the person's browsers, it is gone here, and nothing tells the one that came
    //  from any other with the same text: what was typed is kept beside where it was)
    const own = fid === undefined ? at : await whereNow();
    why = `${name} was deleted, moved or replaced elsewhere`;
    if (own && own !== at) {
      why = (await workspace!.stat(path)) ? `${name} was changed elsewhere too` : `${name} was moved`;
      at = own;
      going = own;
      const w = await workspace!.write(at, now, { base: rev, ...(fid ? { fid } : {}), admit }).catch((e) => { if ((e as { code?: string }).code === "conflict") return null; throw e; });
      if (w) { rev = w.rev; savedText = now; drawn = raw; return; }
    }
    const mine = at;
    for (let i = 0; own && draw && i < 20; i++) {
      const asked = Date.now();
      const r = await workspace!.read(mine).catch((e) => { if ((e as { code?: string }).code === "missing") return null; throw e; });
      const theirs = r && r.entry.kind === "file" && r.entry.fid === fid ? textOf(r.content) : null;
      const all = theirs === null ? null : joinTexts(mine, base, now, theirs);
      if (!r || all === null) { why = theirs === null ? `${name} was deleted or moved elsewhere` : `${name} was changed elsewhere meanwhile, in the same lines or right beside them`; break; }
      let to = r.rev;
      if (all !== theirs) {
        const w = await workspace!.write(mine, all, { base: to, ...(fid ? { fid } : {}), admit }).catch((e) => { if ((e as { code?: string }).code === "conflict") return null; throw e; });
        if (!w) continue;
        to = w.rev;
      }
      const cur = latest();
      // (typed meanwhile: with what the file has by now, once more)
      if (cur !== raw) { base = now; raw = cur; now = asFile(cur); continue; }
      rev = to;
      text = savedText = all;
      draw(all);
      drew();
      // (what the other wrote is a version of its own first)
      tt?.came(all, theirs !== null && theirs !== all ? theirs : undefined, asked);
      return;
    }
    admit();
    // (as it was made: what somebody writes in it from then on isn't in the text here)
    const c = await keepFileCopy(path, now);
    at = c.path;
    apart = true;
    if (tt) { tt.more.hidden = true; void tt.show(false); }
    rev = c.rev ?? 0;
    fid = c.fid;
    savedText = now;
    drawn = raw;
    toast(`${why}. What you wrote is kept in ${at.split("/").pop()}, and so is what you type here now.`, 10_000);
  };
  const write = () => {
    clearTimeout(timer);
    since = 0;
    writes++;
    inflight = inflight.then(async () => {
      if (!open || stopped || rev < 0) return;
      // (what the file is about to have is a version, also where the typing goes on)
      if (!apart) tt?.flush();
      // (the text as it is at this one's turn: a write before it may have put a change made elsewhere into it)
      const raw = latest(), now = value();
      // (nothing new to write: said as saved once the text shown is the file's, so no "Saving…" stays, #1617)
      if (now === savedText) return void (value() === savedText && guard === "open" && say(said()));
      try {
        const r = await workspace!.write(at, now, { base: rev, ...(fid ? { fid } : {}), admit });
        rev = r.rev;
        savedText = now;
        drawn = raw;
        if (guard === "open") say(value() === now ? said() : "Saving…");
      } catch (err) {
        if (!open) return; // (closed meanwhile: refused by design)
        let e = err;
        const code = (e as { code?: string }).code;
        // (what an input method is composing is the browser's: nothing is put in the text till it's done, then written)
        if (composing) return;
        if (uiNext() && (code === "conflict" || code === "missing")) try {
          await together(raw, now);
          if (guard === "open") say(value() === savedText ? said() : "Saving…");
          return;
        } catch (x) { e = x; if (!open) return; }
        stopped = true;
        say((e as { code?: string }).code === "conflict" ? "Not saved: changed or replaced elsewhere since (your text stays here; reopen to see that version)" : `Not saved: ${(e as Error).message}`);
      }
    }).finally(() => {
      writes--;
      asksFirst(unsaved());
      if (going && going === at && going !== path && alive && open && !stopped && !writes && !unsaved()) elsewhere?.(path, going);
      if (behind && clean()) look();
    });
    return inflight;
  };
  let apart = false; // Changes now go to a copy beside the original.
  // (its versions, TimeTravel's: what is typed, and each change that comes from elsewhere)
  let tt: ReturnType<typeof fileHistory> | null = null;
  let pictures: ReturnType<typeof picturesOf> | null = null; // (a Markdown file's)
  const hereNow = () => locations().find((l) => l.id === "browser"), past = pastMarkdown(hereNow, () => path, () => pictures);
  // Keep the identity fixed even while a last write to the previous history is still queued.
  const startHistory = (id: string | undefined, asked: number) => {
    void tt?.close();
    if (!uiNext() || !saved.parentElement) return;
    tt = fileHistory(saved.parentElement, box, historySource({ id: "browser", kind: "browser" }, () => path, () => id), {
      name: () => path.split("/").pop()!, text: () => (rev < 0 ? null : value()), may: () => id === fid && open && !stopped && guard === "open" && rev >= 0,
      revert: (t) => { text = t; draw?.(t); changed(t); tt?.flush(); },
      ...(a.kind === "markdown" ? { looks: past.looks } : {}),
      source: (e, t) => (t.length <= FILE_COLOR_MAX ? drawTokens(e, tokensOf(t, langOf(path) ?? blockLang(t, /\.([^./]+)$/.exec(path)?.[1] ?? ""))) : (e.textContent = t)),
    });
    tt.opened(value(), asked);
    tt.more.hidden = false;
  };
  const changed = (t: string) => {
    if (!alive) return;
    text = t;
    if (!apart) tt?.typed(value());
    // (not over why a write failed (nothing more is written from here), nor over Closing…)
    if (!stopped && guard === "open") say("Saving…");
    clearTimeout(timer);
    // (a moment after the last key; never typed on for long with nothing written)
    since ||= Date.now();
    timer = window.setTimeout(() => void write(), Math.max(0, Math.min(700, since + 3000 - Date.now())));
    asksFirst(true);
  };
  // (text the file doesn't have yet: leaving the page asks first, and it's written meanwhile. The listener is there only
  //  while there is such text, as location-file.ts's is, and why)
  const onLeave = (e: BeforeUnloadEvent) => { if (!unsaved()) return; if (open && !stopped) void write(); e.preventDefault(); e.returnValue = ""; };
  let asking = false;
  const asksFirst = (on: boolean) => {
    if (on !== asking) (on ? addEventListener : removeEventListener)("beforeunload", onLeave as EventListener);
    asking = on;
  };
  // (the page left, or put behind another, as something was just typed: written now)
  const hidden = () => { if (document.hidden && open && !stopped && unsaved()) void write(); };
  document.addEventListener("visibilitychange", hidden);
  say("Loading…");
  const tex = /\.tex$/i.test(path);
  type Latex = { mountEditor?: (root: HTMLElement, o: { text: string; onChange?(t: string): void; layout?: "split" | "preview" }) => { getText(): string; destroy(): void } };
  const latexMod: Promise<Latex | null> = tex && __SB_LATEX__ ? import(/* @vite-ignore */ LATEX_URL).catch(() => null) : Promise.resolve(null);
  /** A file's content as text, or null: a data file's is its bytes, shown here only if they are UTF-8 text. */
  const textOf = (c: unknown): string | null => {
    if (typeof c === "string") return c;
    if (c instanceof Uint8Array) try { return new TextDecoder("utf-8", { fatal: true }).decode(c); } catch {}
    return null;
  };
  // (the next UI: changed elsewhere (another tab, an agent) while it's shown, and nothing typed here that the file hasn't:
  //  shown as it is now. With something typed, it stays as it is, and its write says so)
  let draw: ((t: string) => void) | null = null; // (the editor given another text; none: it can't be)
  let looking: Promise<void> | null = null, again = false, behind = false; // (behind: it was written while there was something typed here: looked at once there isn't, also where that was undone)
  let composing = false;
  const composes = () => { composing = true; }, composed = () => { if (composing) { composing = false; setTimeout(() => { if (alive && open) { if (unsaved()) changed(latest()); else look(); } }); } };
  box.addEventListener("compositionstart", composes);
  for (const t of ["compositionend", "focusout"]) box.addEventListener(t, composed);
  const clean = () => alive && open && !stopped && !composing && at === path && guard === "open" && rev >= 0 && !writes && value() === savedText;
  const look = () => {
    if (looking) { again = true; return; }
    looking = (async () => {
      do {
        again = false;
        await inflight;
        behind = true;
        if (!draw || !clean()) return;
        const p = path, asked = Date.now(), r = await workspace!.read(p);
        if (p !== path) { again = true; continue; }
        // (another file has its name, and this one is elsewhere: moved, and that one put there. This one stays, and its tab
        //  goes along: what is typed next is never put in the other)
        if (fid !== undefined && !(r.entry.kind === "file" && r.entry.fid === fid)) {
          const own = await whereNow();
          if (own) {
            if (p === path && own !== p && alive && open) elsewhere?.(p, own);
            if (p === path && own !== p) return;
            again = true;
            continue;
          }
        }
        if (!clean()) continue;
        behind = false;
        if (r.rev === rev && r.entry.kind === "file" && r.entry.fid === fid) continue;
        const t = textOf(r.content);
        if (t === null) return;
        rev = r.rev;
        const previous = fid;
        fid = r.entry.kind === "file" ? r.entry.fid : undefined;
        if (t !== savedText) {
          text = savedText = t;
          draw(t);
          drew();
          if (previous === fid) tt?.came(t, undefined, asked);
        } else if (previous === fid) tt?.stirred();
        if (previous !== fid) startHistory(fid, asked);
      } while (again);
    })().catch(() => {}).finally(() => { looking = null; });
  };
  const unwatch = uiNext() ? workspace!.watch(look) : () => {};
  // (the file as it is now: the agent may have written it again since this artifact)
  const asked = Date.now();
  void Promise.all([workspace!.read(path), latexMod]).then(
    ([r, m]) => {
      if (!alive) return;
      const content = textOf(r.content);
      if (content === null) return say("(not a text file)");
      rev = r.rev;
      fid = r.entry.kind === "file" ? r.entry.fid : undefined;
      text = savedText = content;
      say("Saved");
      if (a.kind === "markdown" && uiNext()) {
        // (the next UI: as in every other place, read, and written in after ✎ Edit, as the person last left it)
        const key = fid ? modeKey("file", fid) : null, format = mdButtons(toggle, () => ed);
        let mode: DocMode = key ? modeOf(key) : "view", ed: MdFile | null = null;
        const view = document.createElement("div"), read = () => { view.innerHTML = md(text, { picture: shown.get }); typeset(view); };
        const shown = (pictures = picturesOf(hereNow(), () => path, () => { past.again(); if (ed) ed.refresh(); else read(); }));
        view.className = "doc board-text place-view";
        fileLinks(box, hereNow, () => path);
        named = () => shown.again();
        // (`tried`: its editor was waited for: as it is now, whichever is here)
        const show = (focus = false, tried = false) => {
          const wait = mode === "edit" && !tried ? mdComing() : null;
          const was = ed;
          ed = null;
          toggle.textContent = mode === "edit" ? "View" : "✎ Edit";
          toggle.title = mode === "edit" ? "Back to reading it" : "Edit it here (saved as you type)";
          if (mode === "edit" && !wait) {
            const f = (ed = mdFile(text, { label: path, scroller: box, pictures: shown, changed: (t) => { changed(t); const c = threadOfKey(hostKey(threadId, a.id)); if (c) pinTab(c, a.id); }, turned: () => format.show() }));
            inPlace(box, f.el, was, f, focus);
          } else {
            read();
            inPlace(box, view, was);
          }
          format.show();
          // (its editor still on its way: read until then)
          void wait?.then(() => { if (alive && guard === "open" && mode === "edit" && !ed) show(focus, true); });
        };
        toggle.hidden = false;
        toggle.onclick = () => turned(() => ed, () => {
          if (guard !== "open") return;
          text = latest();
          mode = mode === "edit" ? "view" : "edit";
          if (key) rememberMode(key, mode);
          show(true);
        });
        latest = () => ed?.value ?? text;
        draw = (t) => { if (ed) ed.follow(t); else show(); };
        destroyEditor = () => { ed?.destroy(); shown.end(); };
        show();
      } else if (a.kind === "markdown") {
        let shown = text;
        const ed = new BlockEditor(text, { render: md, typeset: (el) => typeset(el), onChange: changed });
        ed.el.classList.add("doc");
        box.append(ed.el);
        latest = () => ed.value;
        // (the caret and what is being written stay at their words. The editor leaves out the blank lines around the text)
        draw = (t) => {
          const v = ed.value, was = headOf(shown) + v + (tailOf(v) ? "" : tailOf(shown)), p = placesIn(was, t), k = headOf(shown).length;
          ed.follow(t, { at: (x) => p.at(x + k), near: (x) => p.near(x + k), range: (s, e) => p.range(s + k, e + k) });
          shown = t;
        };
      } else if (m?.mountEditor) {
        const host = document.createElement("div");
        host.className = "tex-host";
        box.append(host);
        const ed = m.mountEditor(host, { text, onChange: changed, layout: "split" });
        latest = () => ed.getText();
        destroyEditor = () => ed.destroy();
      } else {
        // (code and text: in colour by its language, read only, with ✎ Edit to write in it here, the colours behind the
        //  text as it is typed; opened as the person last left this file, View by default, as the code page opens it
        //  (web/doc-mode.ts), #1618)
        const lang = langOf(path) ?? blockLang(text, /\.([^./]+)$/.exec(path)?.[1] ?? "");
        const paint = (el: HTMLElement, t: string) => (t.length <= FILE_COLOR_MAX ? drawTokens(el, tokensOf(t, lang)) : (el.textContent = t));
        const key = fid ? modeKey("file", fid) : null;
        let mode: DocMode = key ? modeOf(key) : "view";
        const view = Object.assign(document.createElement("pre"), { className: "code code-view" });
        const wrap = Object.assign(document.createElement("div"), { className: "code-wrap" });
        const hl = Object.assign(document.createElement("pre"), { className: "code code-hl" });
        hl.setAttribute("aria-hidden", "true");
        const ta = Object.assign(document.createElement("textarea"), { className: "code-edit", spellcheck: false, wrap: "off" });
        ta.setAttribute("aria-label", path);
        wrap.append(hl, ta);
        // (the colours end where the field's text does, short of its scrollbars, and scroll with it)
        const fit = () => {
          hl.style.right = `${ta.offsetWidth - ta.clientWidth}px`;
          hl.style.bottom = `${ta.offsetHeight - ta.clientHeight}px`;
          hl.scrollTop = ta.scrollTop;
          hl.scrollLeft = ta.scrollLeft;
        };
        ta.oninput = () => {
          paint(hl, ta.value + "\n");
          fit();
          changed(ta.value);
        };
        ta.onscroll = fit;
        // (and again when the field's size changes: a tab shown, full screen, the window)
        const resized = new ResizeObserver(fit);
        resized.observe(ta);
        // (let go with the editor, when the pane lets this file go)
        const seen = () => lineView(threadId, "browser", path, () => (mode === "edit" ? ta : view));
        let lines = seen();
        named = () => { lines.off(); lines = seen(); ta.setAttribute("aria-label", path); };
        destroyEditor = () => { resized.disconnect(); lines.off(); };
        const show = () => {
          // (its label says what it does: no aria-pressed beside it, which would say the opposite)
          toggle.textContent = mode === "edit" ? "View" : "✎ Edit";
          toggle.title = mode === "edit" ? "Back to reading it" : "Edit it here (saved as you type)";
          if (mode === "edit") {
            ta.value = text;
            paint(hl, text + "\n");
            box.replaceChildren(wrap);
            fit();
          } else {
            paint(view, text);
            box.replaceChildren(view);
          }
        };
        toggle.hidden = false;
        toggle.onclick = () => {
          // (not while the pane closes: its text is frozen then)
          if (guard !== "open") return;
          const same = latest() === drawn;
          mode = mode === "edit" ? "view" : "edit";
          if (key) rememberMode(key, mode);
          show();
          if (same) drew();
          if (mode === "edit") ta.focus();
        };
        latest = () => (mode === "edit" ? ta.value : text);
        draw = (t) => {
          if (mode !== "edit") return paint(view, t);
          const sel = placesIn(ta.value, t).range(ta.selectionStart, ta.selectionEnd), way = ta.selectionDirection, y = ta.scrollTop, x = ta.scrollLeft;
          ta.value = t;
          ta.setSelectionRange(...sel, way);
          ta.scrollTop = y; ta.scrollLeft = x;
          paint(hl, t + "\n"); fit();
        };
        show();
        lines.drawn();
      }
      drew();
      startHistory(fid, asked);
      // (written since it was read)
      if (behind) look();
    },
    () => {
      if (!alive) return;
      say("(not in this browser's workspace)");
      const pre = document.createElement("pre");
      pre.className = "code";
      pre.textContent = a.body;
      box.append(pre);
    },
  );
  const end = () => {
    if (!alive) return;
    open = false;
    alive = false;
    void tt?.close();
    unwatch();
    document.removeEventListener("visibilitychange", hidden);
    box.removeEventListener("compositionstart", composes);
    for (const t of ["compositionend", "focusout"]) box.removeEventListener(t, composed);
    clearTimeout(timer);
    asksFirst(false);
    destroyEditor();
    destroyEditor = () => {};
  };
  // (no edits while it closes: the editor inert (no focus, no input) and read only, and it says so, ART-C2b/C4 r4)
  let guard: Guard = "open";
  let keptText: string | null = null; // (the text a failed close kept frozen, for Download a copy)
  // (gestures inside the editor stopped at its box, before the editor's own handlers, as the guard says)
  guardGestures(box, () => guard);
  const freeze = () => {
    guard = "closing";
    box.inert = true;
    for (const t of box.querySelectorAll<HTMLTextAreaElement>("textarea")) t.readOnly = true;
    say("Closing…");
  };
  let releasing: Promise<Released> | null = null; // (one release at a time)
  // (a write under way counts, whatever the editor has now: typed back to what the file had, it's still to be written
  //  again over what that write leaves)
  const unsaved = () => alive && rev >= 0 && (writes > 0 || value() !== savedText);
  const doRelease = async (): Promise<Released> => {
    {
      if (!alive) return { ok: true };
      // (0) frozen first, before anything is awaited: the text kept below is the text shown
      freeze();
      // (1) the latest text, edits inside the editor's own debounce included, written: 3 s at most
      if (open && !stopped && unsaved()) await Promise.race([write(), new Promise((r) => setTimeout(r, 3000))]);
      // (2) then this host's writer is closed: a write still queued or waiting for the lock is refused where it would write
      open = false;
      clearTimeout(timer);
      // (3) text the file doesn't have is kept as a copy before the editor goes; if it can't be, the editor stays
      const now = value();
      if (rev >= 0 && (writes > 0 || now !== savedText)) {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 5000);
        try {
          const { path: name } = await keepFileCopy(path, now, ctl.signal);
          toastKept(`${path}: your last changes weren't saved there; they were kept as ${name}.`);
        } catch (e) {
          const why = ctl.signal.aborted ? "the workspace is busy" : (e as Error).message;
          say("Not saved, nor kept as a copy");
          // (readable again: not inert, selectable and copyable by hand; still read only, BAC-8)
          keptText = now;
          guard = "kept";
          box.inert = false;
          return { ok: false, why: `Your last changes to ${path} couldn't be saved or kept as a copy (${why}).` };
        } finally {
          clearTimeout(t);
        }
      }
      end();
      return { ok: true };
    }
  };
  /** Whoever lets it go: text the file doesn't have is saved, kept in a copy, or offered as a file, and that said. `unkept`:
   *  without keeping anything, as the person said. */
  const dispose = async (unkept = false) => {
    if (!unkept && unsaved()) {
      const r = await release().catch((e) => ({ ok: false as const, why: String((e as Error)?.message ?? e) }));
      if (!("why" in r)) return;
      const file = download();
      if (file) toastKept(r.why, () => saveDownload(file), "Download a copy"); else toastKept(r.why);
    }
    end();
  };
  const release = () => (releasing ??= doRelease().finally(() => (releasing = null)));
  const download = () => (keptText === null ? null : { name: copyPath(path.split("/").pop()!), text: keptText, type: "text/plain;charset=utf-8" });
  return {
    text: () => value(),
    flush: () => (open && unsaved() ? write() : inflight),
    unsaved,
    // (for as long as the write takes, and again for what is typed meanwhile; a conflict or a refusal ends it, unsaved,
    //  and so does a write that changed nothing: another at once would do no more)
    async leave() {
      if (releasing) await releasing;
      while (open && !stopped && unsaved()) {
        const text = latest(), was = rev;
        await write();
        if (latest() === text && rev === was) break;
      }
      return !unsaved();
    },
    // (one at a time: a Close, a thread switch and a Try again share the one under way)
    release,
    dispose,
    // (its writes go by the file's identity too, so one on its way is no other file's. A view that isn't drawn yet, or
    //  doesn't save any more, is let go of, as before)
    goesAlong,
    moved(to) {
      if (!goesAlong()) return false;
      along = at === to && going === to ? said() : "";
      if (at === path) at = to;
      path = to;
      named();
      if (!unsaved()) say(said());
      return true;
    },
    download,
  };
}

// The LaTeX editor and a board are pages of their own, in a frame in the pane. The pane asks one before closing,
// {t: "may-close", id}, and its leave guard answers, its edit written or the person asked ({t: "may-close", id, ok}); only
// from that frame, of this very origin.
const TEX_CLOSE_MS = 30_000;
export const TEX_READY = ".tex-page[data-view] .tex-main";
/** Whether the page in `frame` (the LaTeX editor's, a board's) has everything kept, asked of it once `ready` is there
 * (before that there is nothing in it to keep: nor in a page that never loaded, the network gone, say, whose document is
 * the browser's own, null here); no answer within 30 seconds counts as no, and so does another page of this site there
 * than the one it was given: nothing says what that one has. `t`: the question; "saved": only whether its file has all of
 * it (a .tex's; a board's own answer is that). */
export const askFrame = (frame: HTMLIFrameElement | null, ready: string, t: "may-close" | "saved" = "may-close"): Promise<boolean> => new Promise((done) => {
  const w = frame?.contentWindow;
  if (!w) return done(true);
  const d = frame!.contentDocument;
  if (!d) return done(true);
  const at = d.location.href;
  if (!d.querySelector(ready)) return done(at === "about:blank" || new URL(at).searchParams.get("embed") === "1");
  const id = crypto.randomUUID();
  const late = setTimeout(() => { removeEventListener("message", on); done(false); }, TEX_CLOSE_MS);
  const on = (e: MessageEvent) => {
    if (e.source !== w || e.origin !== location.origin || e.data?.t !== t || e.data.id !== id) return;
    clearTimeout(late);
    removeEventListener("message", on);
    done(e.data.ok === true);
  };
  addEventListener("message", on);
  w.postMessage({ t, id }, location.origin);
});

// ---- the next UI's Files tree (?ui=next, page landing N3): the prototype's tree (web/workspace/files-tree.ts) over every
//      registered Files location (locations.ts: This browser, a Cloud volume, a machine), each seen through
//      place-io.ts's placeIOOf; the classic UI keeps the file browser (browser.ts). A file opens beside the chat: This
//      browser's as the Files section opens it (`openEntry`: a notebook as a notebook, Markdown, code, a .tex in the
//      LaTeX editor, the rest on its own page), another place's as the pane's location file (`openLocation`).
// (`tab`: the tree's single click (a preview tab) or double click (kept), page/tabs.ts)
type TreeOpen = { openEntry: (e: Entry, how: "here" | "tab", tab?: TabHow, into?: OpenInto) => void; openLocation: (loc: FileLocation, e: LocationEntry, tab?: TabHow, into?: OpenInto) => void; shows?: (e: Entry) => boolean };
let tree: Files | null = null;
/** The tree, once mounted (tests and later slices: its search, the shown row). */
export const filesTree = () => tree;
const placeIcon = (loc: FileLocation) => (loc.kind === "browser" ? "laptop" : loc.kind === CLOUD_PLACE ? "mine" : "computer");
/** a host that's connected, but hasn't answered just now (page/host-live.ts) */
const silentHost = (loc: FileLocation) => loc.kind === "machine" && isQuiet(loc.id.slice("machine:".length));
/** what a host that isn't connected is doing: "connecting…", "restarting…"; "": nothing, it's offline (page/host-state.ts) */
const comes = (loc: FileLocation) => { const r = loc.kind === "machine" && loc.status() === "offline" && !loc.copied?.() && hostRecords().find((x) => `machine:${x.id}` === loc.id); return r ? comingWords(linkOf(r)) : ""; };
/** an offline host's copy that nothing here opens: why */
const shutHere = (loc: FileLocation) => (loc.kind === "machine" && loc.status() === "offline" && !loc.copied?.() && !loc.notShown?.() ? onlyPaired(loc.id.slice("machine:".length)) : null);
// (a place's line: whether it's live, and whether the person changes files there from here)
function placeLine(loc: FileLocation): string {
  const st = loc.status(), c = loc.copied?.();
  if (comes(loc)) return comes(loc);
  if (st === "offline") { const no = shutHere(loc); return `${filesAway(!!placeNeeds(loc.id), c, loc.notShown?.() ?? false)}${no ? ` · ${no}` : ""}` + (c && driveLooked(loc.id.replace(/^machine:/, "")) ? " · a browser you removed may have changed it" : ""); }
  if (st === "locked") return "locked: sign in to read it";
  if (silentHost(loc)) return "not answering…";
  if (loc.kind === "browser") return loc.writable() ? "on this device" : "read only (its storage needs attention)";
  const saving = loc.kind === "machine" ? driveLine(loc.id.slice("machine:".length)) : null;
  return saving ?? (loc.writable() ? "connected" : "read only here");
}
/** the lines that say a place is as it should be: a dot is enough */
const QUIET = new Set(["connected", "on this device"]);
// (the tree's messages: the page's toast, with Undo where what was done can be undone, as the prototype's)
const treeToast = (text: string, o: { ms?: number; undo?: () => unknown; near?: boolean } = {}) => toast(text, o.ms ?? 2500, o.undo ? { label: "Undo", run: o.undo } : undefined, o.near, true);
/** The 3D view (web/workspace/space3d.ts, a chunk of its own, /sagebrush-space3d.js, fetched at the first 3D action) of
 *  this browser's files: a folder's (Home's Explore in 3D is the top's), or a notebook's, its cells laid out by what
 *  each one reads. Only where this build and host offer it (space3dHere). */
export const space3dHere = () => !!__SB_SPACE__ && spaceOffered();
export async function open3d(path: string, kind: "folder" | "notebook") {
  const ws = workspace;
  if (!ws) { toast("Your files aren't open yet in this browser.", 4000); return; }
  try {
    const m = (await import(/* @vite-ignore */ new URL("/sagebrush-space3d.js", location.href).href)) as typeof import("../../workspace/space3d");
    await (kind === "notebook" ? m.openNotebookIn3D(ws, path) : m.openIn3D(ws, path));
  } catch (e) { toast(`Couldn't open the 3D view: ${String((e as Error)?.message ?? e)}`, 6000); }
}

/** A moved file's view: what it hasn't written goes to the one opened for it now; this browser's own views keep what a refused
 *  save left as a copy (their dispose). */
const letGo = async (h: Host, place: string, path: string) => { await (h.handOver ? h.handOver(place, path) : h.dispose?.()); };
/** `h` takes no keys while its file is renamed or moved, and says so over what it shows. */
function still(h: Host, on: boolean) {
  h.el.inert = on;
  h.el.querySelector(":scope > .pane-still")?.remove();
  if (on) h.el.append(Object.assign(document.createElement("div"), { className: "pane-still", textContent: "Being moved…" }));
}
/** What has a file or folder open that was moved, in a chat (or Home): its tabs go with it. True: one did. `shut`: a copy
 *  of the chat that nothing is open of. `only`: the tab of this view alone. `stays`: whether a view goes on as it is, finding
 *  its file by itself, and only its tab goes along. */
export function following(from: TreeAddr, to: TreeAddr, only?: Host, elsewhere = false, stays?: (h: Host, a: Artifact) => boolean): (t: Thread, shut?: true) => boolean {
  const under = (p: string) => p === from.path || p.startsWith(from.path === "/" ? "/" : from.path + "/");
  return (t: Thread, shut?: true) => {
    let changed = false;
    for (const art of [...t.artifacts]) {
      if (!t.artifacts.includes(art) || !art.path || (art.location ?? "browser") !== from.place || !under(art.path)) continue;
      // (what is typed in one goes on in a copy beside the file: its tab is the copy's then, never the moved file's)
      const mine = shut ? undefined : hosts.get(hostKey(t.id, art.id)), aside = from.place === to.place ? mine?.beside?.() : null;
      const now = aside && !under(aside) ? aside : to.path + (aside ?? art.path).slice(from.path.length), was = art.id, choice = tabKey(art), ext = art.path.split(".").pop();
      if (only && hosts.get(hostKey(t.id, was)) !== only) continue;
      // (in another place, or named as another kind of file (.txt to .md): the tab that file has there)
      const next = placeArtifact(to.place, now);
      const there = from.place !== to.place || next.kind !== art.kind || !next.location !== !art.location ? next : null;
      // (an agent's artifact renamed where it is stays that artifact: its id, by which its card finds it, and its text)
      const its = from.place === to.place && (art.location ? !art.id.startsWith("loc:") : art.id !== art.path);
      const id = its ? art.id : there ? there.id : art.location ? `loc:${art.location}:${now}` : now;
      const k = hostKey(t.id, was), h = shut ? undefined : hosts.get(k);
      // (a view goes along as it is, where it can: somebody may be about to type in it. Else one with work in progress handles
      //  the move itself, and so does the LaTeX editor, which any other name closes: it writes first (renamedElsewhere))
      if (elsewhere && h && (there ? !h.typing?.() : !h.goesAlong?.()) && (h.unsaved?.() || goesOn(h) || (h.follow && !/\.tex$/i.test(now)))) continue;
      // (a tab of an earlier file of that name)
      const old = t.artifacts.find((x) => x.id === id && x !== art), shutTab = (x: string) => closedOf(t).has(x);
      if (old) {
        const o = shut ? undefined : hosts.get(hostKey(t.id, id));
        // (something of the person's is in it: both stay as they are)
        if (o && (o.unsaved?.() || goesOn(o))) { if (h) { still(h, false); h.stay?.(); } continue; }
        // (one tab for the file: the moved one, unless it's closed and the other isn't)
        const out = shutTab(was) && !shutTab(id) && !h ? art : old;
        t.artifacts = t.artifacts.filter((x) => x !== out);
        if (t.closed) t.closed = [...closedOf(t)].filter((x) => x !== out.id);
        changed = true;
        if (out === art) continue;
        if (o) { hosts.delete(o.key); o.el.remove(); void o.dispose?.(); }
      }
      // (a notebook with a kernel goes on as it is, under its new name)
      // (…and so does a text the person is typing in, whatever kind its new name says it is: it's opened as that the next time)
      if (h && from.place === to.place && (!there ? h.moved?.(now) || stays?.(h, art) : h.typing?.() && there.kind !== "notebook" && there.kind !== "board" && h.moved?.(now))) { hosts.delete(k); h.key = hostKey(t.id, id); hosts.set(h.key, h); still(h, false); }
      else if (h) { hosts.delete(k); void letGo(h, to.place, now); h.el.remove(); } // (its caret is known while it is on the page)
      if (there) { delete art.location; delete art.lang; Object.assign(art, there, { turn_id: art.turn_id, ...(its ? { body: art.body } : {}) }); }
      else if (next.lang && next.path!.split(".").pop() !== ext) art.lang = next.lang;
      art.id = id; art.path = now; art.title = now.split("/").pop() || now;
      if (Array.isArray(t.closed)) t.closed = t.closed.map((x) => (x === was ? id : x));
      if (!shut && openArtifact === was && paneOf() === t) setOpenArtifact(id);
      if (t === FILES) homeRenamed(was, id);
      else if (paneTab(t.id) === choice) pickTab(t.id, tabKey(art));
      changed = true;
    }
    return changed;
  };
}
/** The file in `h` (its editor has it by its id) was renamed or moved elsewhere: another tab, the sync, an agent. Its tab goes
 *  with it, the editor as it is, so another file put at the name it had is opened in a tab of its own. (Moved in Files here:
 *  that sees to its tabs itself.) */
export function renamedElsewhere(h: Host, from: string, to: string) {
  const go = () => void goAlong(h, from, to);
  // (another kind of file by its name now, so in another editor: what's typed written first)
  if (/\.tex$/i.test(to) || !h.settle) go(); else void h.settle().then(go, () => h.stay?.());
}

/** …at once. Whether its tab went. */
export function goAlong(h: Host, from: string, to: string): boolean {
  const t = threadOfKey(h.key);
  if (!t || h.el.inert || hosts.get(h.key) !== h || !following({ place: "browser", path: from }, { place: "browser", path: to }, h)(t)) return false;
  if (t === FILES) saveHome(); else save();
  setHeadKey("");
  renderArtifacts();
  return true;
}

/** (a board's page has it by its id, so it stays as it is) */
const byId = (_h: Host, a: Artifact) => a.kind === "board";
let tellTabs = (_from: TreeAddr, _to: TreeAddr) => {}; // (once the tree is there: mountFilesTree)
/** This browser's file or folder `from` is about to be moved, not in Files by the person, who may be typing in it (what was made
 *  before signing in, into its folder: workspace/my-files-first.ts). What can be typed in goes on as it is, and each tab of it
 *  has its new path. Called with where it is by then, or null: it wasn't moved. `held`: once no save of it is on its way; false:
 *  one still is, so it isn't to be moved now. */
export function goingAlong(from: string): ((to: string | null) => void) & { held: Promise<boolean> } {
  const open = () => [...hosts.entries()].filter(([key, h]) => { const f = h.along && fileOfHost(key); return !!f && f.place === "browser" && !!f.path && (f.path === from || f.path.startsWith(from + "/")); }).map(([, h]) => h);
  const were = open();
  const held = Promise.all(were.map((h) => h.along!())).then((l) => !l.includes(false));
  const then = (to: string | null) => {
    if (to === null) { for (const h of were) h.stay?.(); return; }
    // (one opened meanwhile too)
    for (const h of open()) void h.along!();
    const [a, b] = [from, to].map((path) => ({ place: "browser", path })), follow = following(a, b, undefined, false, byId);
    // (this browser's other tabs too: one that has it open would save its tab again where the file was)
    tellTabs(a, b);
    for (const f of hooks.fileMoved) f(a, b);
    if (follow(FILES)) saveHome();
    if (state.threads.map((t) => follow(t)).some(Boolean)) save();
    // (beside a host's chats too: those open at once, the kept ones of the others after)
    void hostAgents?.follow(from, follow).catch((e) => console.warn("following a moved file:", e));
    // (and what didn't go along is let go on where it is: nothing stays held)
    for (const h of open()) h.stay?.();
    setHeadKey("");
    renderArtifacts();
  };
  return Object.assign(then, { held });
}

/** What's open beside the chat of a file or folder: its editors, by their keys. */
function openOf(a: TreeAddr): [string, Host][] {
  const under = (p: string | null) => p !== null && (p === a.path || p.startsWith(a.path === "/" ? "/" : a.path + "/"));
  return [...hosts.entries()].filter(([key]) => { const f = fileOfHost(key); return f?.place === a.place && under(f.path); });
}
// (a file shown, read only, in the Trash or among its earlier versions: Markdown drawn, a picture, else its text)
export const previewIn = (box: HTMLElement, name: string, bytes: Uint8Array) => {
  const ext = (/\.([A-Za-z0-9]+)$/.exec(name)?.[1] ?? "").toLowerCase(), text = () => new TextDecoder().decode(bytes.subarray(0, 2_000_000));
  if (ext === "md" || ext === "markdown") { const d = Object.assign(document.createElement("div"), { className: "doc board-text" }); d.innerHTML = md(text()); typeset(d); box.append(d); return; }
  const pic = ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" } as Record<string, string>)[ext];
  if (pic) { const img = Object.assign(document.createElement("img"), { alt: name, src: URL.createObjectURL(new Blob([bytes as BlobPart], { type: pic })) }); img.style.maxWidth = "100%"; box.append(img); return; }
  box.append(Object.assign(document.createElement("pre"), { className: "code", textContent: bytes.subarray(0, 8192).includes(0) ? `(a binary file, ${bytes.length} bytes)` : text() }));
};

/** The Files tree in `container`, over this browser's workspace and the other registered locations. */
export function mountFilesTree(container: HTMLElement, how: TreeOpen) {
  if (tree || !workspace) return;
  // Each tab owns its selection. Tell the others only which file moved.
  // Update their live chats too, so a save on reload cannot put the old path back.
  const moves = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("sb-pane-files");
  // Clearing the choice alone would still open a deleted file if it was
  // the last tab. Leave the current editor and any work in progress alone.
  const trashed = (from: TreeAddr, liveOnly: boolean) => {
    let redraw = false;
    const close = (t: Thread) => {
      const closed = closedOf(t), count = closed.size;
      for (const a of t.artifacts) {
        if (!a.path || (a.location ?? "browser") !== from.place || !(a.path === from.path || a.path.startsWith(from.path + "/"))) continue;
        if (paneOf() === t && openArtifact === a.id) continue;
        const h = hosts.get(hostKey(t.id, a.id));
        if (h && (h.unsaved?.() || goesOn(h))) continue;
        closed.add(a.id);
      }
      if (closed.size === count) return false;
      t.closed = [...closed];
      if (liveOnly && paneOf() === t) redraw = true;
      return true;
    };
    if (state.threads.map(t => close(t)).some(Boolean) && !liveOnly) save();
    void hostAgents?.follow(from.path, close, liveOnly).catch(e => console.warn("closing deleted tabs:", e));
    if (redraw) renderArtifacts(true);
  };
  const paneFileChanged = (from: TreeAddr, to?: TreeAddr) => {
    followChoice(from, to);
    if (!to) trashed(from, false);
    moves?.postMessage({ from, to, owner: tabOwner() });
  };
  tellTabs = paneFileChanged;
  if (moves) moves.onmessage = ({ data }) => {
    const address = (a: TreeAddr) => typeof a?.place === "string" && typeof a?.path === "string" && a.path.startsWith("/");
    if (data?.owner !== tabOwner() || !address(data.from) || (data.to && !address(data.to))) return;
    const { from, to } = data;
    followChoice(from, to);
    if (!to) return trashed(from, true);
    const move = following(from, to, undefined, true, byId);
    let redraw = false;
    const follow = (t: Thread) => {
      const changed = move(t);
      if (changed && paneOf() === t) redraw = true;
      return changed;
    };
    // (Home's files too, or a link in one would lead where that name leads now. Not saved: the tab that moved it did)
    for (const t of [FILES, ...state.threads]) follow(t);
    void hostAgents?.follow(from.path, follow, true);
    if (redraw) renderArtifacts(true);
  };
  const ws = workspace;
  // (This browser as a location: the classic file browser registers it while it's mounted; here the tree does)
  if (!locations().some((l) => l.id === "browser")) registerLocation(browserLocation(ws, "This browser", () => !!myFilesView()?.recent));
  const ios = new WeakMap<FileLocation, PlaceIO>();
  const ioOf = (loc: FileLocation) => { let io = ios.get(loc); if (!io) ios.set(loc, (io = placeIOOf(loc, loc.kind === "browser" ? { maxBytes: LIMITS.maxFileBytes } : {}))); return io; };
  // (as the person dragged them, the hosts in Agents' order: page/side-order.ts. Those never dragged: the hosts by
  //  name, as Agents has them, this browser's files last, whichever was known first: the same order after a reload)
  const MACHINE = "machine:", keyOf = (id: string) => (id.startsWith(MACHINE) ? `host:${id.slice(MACHINE.length)}` : `files:${id}`);
  const rank = (l: FileLocation) => l.kind === "machine" ? 0 : l.id === "browser" ? 2 : 1;
  const inOrder = () => locations().sort((a, b) => bySideOrder(keyOf(a.id), keyOf(b.id)) || rank(a) - rank(b) || (a.kind === "machine" ? a.label.localeCompare(b.label) : 0));
  // (this browser's files, where My files is on: "My files", its status line; the same files, the same place id, so
  //  every address and open file stays as it was: this browser's storage is My files' copy, never a place of its own.
  //  Offline it stays usable (local first): only its line says offline)
  // (…its dot is green only while its files are in Cloud, or on their way there; "(empty)" is said only of what Cloud was asked for)
  const WAITS = new Set(["starting", "locked", "offline", "error", "missing", "compaction", "other-account"]);
  const places = (): TreePlace[] => inOrder().map((loc) => {
    const mine = loc.id === "browser" ? myFilesView() : null;
    return { place: loc.id, label: mine ? "My files" : loc.label, io: ioOf(loc), state: mine || loc.status() === "online" || loc.copied?.() ? "connected" : comes(loc) ? "connecting" : "offline", ...(loc.copied?.() ? { copied: true } : {}), ...(placeNeeds(loc.id) ? { old: true } : {}), slow: silentHost(loc) || (!!mine && WAITS.has(mine.state)), ...(mine && WAITS.has(mine.state) && mine.state !== "error" ? { none: "(none here yet)" } : !mine && shutHere(loc) ? { none: `(${shutHere(loc)})` } : {}), line: mine ? mine.line : placeLine(loc), quiet: mine ? mine.line === "saved" : QUIET.has(placeLine(loc)), icon: mine ? "mine" : placeIcon(loc), writable: loc.writable(), kind: loc.kind, ...(mine?.used === undefined ? {} : { used: { text: `${sizeText(mine.used)} used`, title: `My files takes ${sizeText(mine.used)} in Cloud, encrypted, with the earlier versions of its files` } }) };
  });
  // (an artifact's file as the tree names it: a place's own, or this browser's)
  const fileOf = (a: Artifact | null | undefined): TreeAddr | null => (a?.path ? { place: a.location ?? "browser", path: a.path } : null);
  tree = createFiles({
    places,
    arrange: (place, to) => moveSection(keyOf(place), keyOf(to), inOrder().map((l) => keyOf(l.id))),
    about: (place) => {
      const id = place.startsWith(MACHINE) ? place.slice(MACHINE.length) : "";
      if (id) return hostAgents && hostRecords().some((r) => r.id === id) ? { hint: "Click for its page", open: () => hostAgents!.panel(id, placeNeeds(place) ? "updates" : undefined) } : null;
      return place === "browser" && myFilesView() ? { hint: "Click for how it is", open: openMyFiles } : null;
    },
    open: (a, o) => {
      const loc = locations().find((l) => l.id === a.place);
      if (!loc) return;
      const tab = { ...(o?.preview ? { preview: true } : {}), ...(o?.pin ? { pin: true } : {}) };
      // (into the chat clicked in: another may be shown once the file is looked up)
      const into = openInto();
      const asPlace = (l: FileLocation) => how.openLocation(l, { path: a.path, kind: "file", size: 0, mtime_ms: 0, version: "" }, tab, into);
      // (this browser's: as the Files section opens it (a notebook, a board, Markdown, code, a .tex); a picture, a PDF or
      //  any other file as a place's file, shown as it is)
      if (loc.kind === "browser") void ws.stat(a.path).then((e) => !stillThere(into) ? undefined : !e ? treeToast(`${a.path} isn't there any more`, { ms: 4000 }) : !how.shows || how.shows(e) ? how.openEntry(e, "here", tab, into) : asPlace(loc), (e) => treeToast(`Couldn't open it: ${String(e?.message ?? e)}`, { ms: 5000 }));
      else asPlace(loc);
    },
    // (what's typed from its Enter on goes into its first cell, with the cursor)
    writes: () => {
      const early = earlyWords("New notebook");
      return {
        not: early.lost,
        into: (a) => void (async () => {
          const its = () => [...hosts.entries()].find(([key, h]) => { const f = fileOfHost(key); return h.nb && f?.place === a.place && f.path === a.path; })?.[1].nb;
          for (const till = Date.now() + 20_000; !its() && Date.now() < till; ) await new Promise((r) => setTimeout(r, 30));
          let nb = its();
          await (nb?.drawn ?? nb?.ready);
          // (its view made anew meanwhile: that one)
          for (let now = its(); now && now !== nb; now = its()) { nb = now; await (nb.drawn ?? nb.ready); }
          const first = nb?.shut() ? null : nb?.el.querySelector<HTMLTextAreaElement>(".cell .ed textarea");
          if (first) await early.into(first, shownHost()?.nb !== nb); else early.lost();
        })().catch(early.lost),
      };
    },
    // (a file or folder about to move: what's open of it beside the chat saved first)
    moving: async (a, to) => {
      const open = openOf(a);
      const pathThen = (key: string) => (to.place === a.place ? to.path + fileOfHost(key)!.path!.slice(a.path.length) : undefined);
      // (nothing typed in it from here till it's moved: it would go to the file as it was, left behind)
      const back = () => { for (const [, h] of open) { still(h, false); h.stay?.(); } };
      //  A text goes on being typed in: what's typed so far is written, and what comes after waits in it till the file is where it goes
      const settled = async ([key, h]: [string, Host]) => {
        if (!h.typing) { still(h, true); return h.settle ? h.settle(pathThen(key)) : h.flush?.().catch(() => {}); }
        await Promise.race([h.flush!().catch(() => {}), new Promise((ok) => setTimeout(ok, 10_000))]);
        if ((await h.along!()) === false) throw new Error(`${fileOfHost(key)?.path?.split("/").pop() ?? "The file"} is still being saved. Try again in a moment.`);
      };
      try { await Promise.all(open.map(settled)); } catch (e) { back(); throw e; }
      return back;
    },
    // (…or about to be deleted: each saves by itself, and all can be typed in again at `release`, whatever still saves. One
    //  that ends its saving only then goes on as one whose file wasn't moved)
    deleting: (a) => {
      const open = openOf(a);
      let released = false;
      const stay = (h: Host) => { if (!h.el.inert) h.stay?.(); };
      for (const [, h] of open) h.el.inert = true;
      const saved = Promise.all(open.map(async ([, h]) => { try { await (h.settle ? h.settle() : h.flush?.()); } catch {} if (released) stay(h); }));
      return { saved, release: () => { released = true; for (const [, h] of open) h.el.inert = false; for (const [, h] of open) stay(h); } };
    },
    // (a file or folder moved or renamed, within a place or to another one: each tab of it, or of what's in it, follows it:
    //  its new place, path, title and view (read again from where it is now), what wasn't written yet with it)
    trashing,
    trashed: (at) => paneFileChanged(at),
    // (a notebook let go of as it went to the Trash is opened anew, unless something in it isn't in the file; the rest look
    //  again by themselves)
    back: (a) => {
      const look = () => {
        for (const [key, h] of [...hosts]) {
          const f = fileOfHost(key);
          if (f?.place !== a.place || !f.path || !(f.path === a.path || f.path.startsWith(a.path + "/")) || !h.nb?.letGoOf?.()) continue;
          void h.leave!().then(async (all) => {
            if (!all || hosts.get(key) !== h) return;
            hosts.delete(key); h.el.remove(); await h.dispose?.();
            setHeadKey("");
            renderArtifacts();
          }, () => {});
        }
      };
      look();
      setTimeout(look, 1500); // (one that was only just finding out that it's gone)
    },
    moved: (from, to) => {
      paneFileChanged(from, to);
      movedKept(from, to);
      movedKernels(from.place, from.path, from.place === to.place ? to.path : null);
      for (const f of hooks.fileMoved) f(from, to);
      const follow = following(from, to);
      if (follow(FILES)) saveHome();
      if (state.threads.map((t) => follow(t)).some(Boolean)) save();
      noted(from, to, () => ({
        ...(hostAgents ? { chats: hostAgents.follow(from.path, follow) } : {}),
        ...(from.place !== "browser" && to.place !== "browser" ? { histories: movedHistories(from, to) } : {}),
      }));
      setHeadKey("");
      renderArtifacts();
    },
    toast: (t, o) => treeToast(t, o),
    copyText: (t) => void navigator.clipboard.writeText(t).then(() => treeToast(`Copied ${t}`, { ms: 2500 }), () => treeToast("Couldn't copy it: this browser didn't allow it", { ms: 4000 })),
    preview: previewIn,
    deleted: (place) => (place === "browser" ? deletedFiles() : null),
    earlier: (a) => (a.place === "browser" ? earlierVersions(a.path, { toast: (t, o) => treeToast(t, o), preview: previewIn }) : null),
    // (Examples…: the gallery's, copied into this browser and opened beside the chat)
    examples: () => void openGallery(ws, (e) => how.openEntry(e, "here")).then((shown) => { if (!shown) treeToast("The examples aren't available here.", { ms: 4000 }); }),
    space: (place) => (place === "browser" ? mySpace() : null),
    // (a folder of one of the person's hosts: a shell there, page/host-term.ts)
    terminalIn: (place) => place.startsWith("machine:"),
    terminal: (a) => openShellIn(a.place, a.path),
    // (this browser's files: all of them as one .zip, page/download-all.ts; a host, or a folder of one while none is
    //  saved: its saving in Cloud, page/host-drive.ts; a file in the saved folder: as it was before, page/host-versions.ts)
    acts: (a, kind) => {
      if (a.place === "browser") return kind !== "place" ? [] : [{ label: "Download everything…", ext: ".zip", run: () => downloadAll(ws, async () => {
        const open = [...hosts.entries()].flatMap(([key, h]) => { const f = fileOfHost(key); return f?.place === "browser" && f.path ? [{ h, path: f.path }] : []; });
        return (await Promise.all(open.map(async ({ h, path }) => { try { return (await (h.saved ?? h.leave)?.()) === false ? path : ""; } catch { return path; } }))).filter(Boolean);
      }) }];
      const id = a.place.startsWith("machine:") ? a.place.slice("machine:".length) : "", rec = id && (hostRecords().find((r) => r.id === id) ?? savedHost(id));
      if (rec && kind === "file") { const abs = driveHas(id, a.path); return abs ? [{ label: "Earlier versions…", run: () => openVersions(id, abs) }] : []; }
      const loc = kind === "place" ? locations().find((l) => l.id === a.place) : undefined;
      const look = id && loc?.notShown?.() === "waits" ? [{ label: "Look and copy…", run: () => openWaitingCopy(id, loc.label) }] : [];
      if (!rec) return look;
      if (!driveHere(id) || (kind === "folder" && (driveOn(id) || locations().some((l) => l.id === a.place && l.status() !== "online")))) return look;
      const old = loc?.older?.();
      return [...look, ...(loc && old ? [{ label: old.unsaid ? "Look and copy…" : "Open the older copy…", run: () => openOlderCopy(loc) }] : []), { label: driveDoubt(id) && driveKept(id) ? "Its copy in Cloud…" : savedShut(id) ? "Let your recovery code open the copy…" : driveKept(id) ? "Saved in Cloud…" : "Save in Cloud…", run: () => openDriveDialog(rec, kind === "folder" ? a.path : undefined) }];
    },
    // (the file shown beside the chat: its row highlighted)
    shown: () => fileOf(fileBehind() ? undefined : paneOf().artifacts.find((x) => x.id === openArtifact)),
    // (the 3D view, as the prototype's place menu has it: a folder's (the place's top, any folder: "3D view"), and a
    //  notebook's ("View in 3D", its last edits here saved first); This browser's files, the ones the 3D view reads)
    ...(space3dHere() ? {
      view3dIn: (place: string) => place === "browser",
      view3d: (a: TreeAddr, kind: "folder" | "notebook") => void (async () => {
        if (kind === "notebook") await Promise.all([...hosts.entries()].filter(([key]) => key.slice(key.indexOf("\u0000") + 1) === a.path).map(([, h]) => h.flush?.().catch(() => {})));
        await open3d(a.path, kind);
      })(),
    } : {}),
  });
  // (in a box of its own that scrolls: the rows in view are the ones drawn)
  const box = Object.assign(document.createElement("div"), { className: "ft-scroll" });
  container.append(box);
  tree.mount(box);
  // (a place registered or gone: drawn again; each place's own changes, its state's too, the tree follows itself)
  onLocations(() => tree?.refresh());
  onQuiet.add(() => tree?.redraw());
  // (…and as one is tried, or that ends: its line says so. Drawn only where a line is another then: one that's off is
  //  tried again and again)
  const lines = () => locations().map((l) => comes(l) || (placeNeeds(l.id) ? "needs an update" : "")).join();
  let said = lines();
  onTried.add(() => { if (said !== (said = lines())) tree?.redraw(); });
  onSideOrder(() => tree?.redraw());
  onDrive.add(() => tree?.redraw());
  keysWay.open = myBrowsers;
  // (My files: its line, and its notice at the top of Files)
  onMyFiles(() => { tree?.redraw(); myFilesNotice(); });
  myFilesNotice();
  tree.refresh();
  // (the pane's file changed: the highlight follows)
  let shownKey = "";
  hooks.paneShown.push((a) => { const f = fileOf(a); const key = f ? `${f.place}\u0000${f.path}` : ""; if (key !== shownKey) { shownKey = key; tree?.redraw(); } });
}

// ---- My files' notice at the top of Files (page/my-files.ts): the files that were only in this browser before it became
//      My files' copy, "N files are stored only in this browser. [Move them to Cloud] [Not now]" (the prototype's); Not now
//      hides it for this tab, and it's back on the next visit until they're moved (they're never dropped, and nothing of
//      theirs is uploaded without this); what My files' keys wait for (my-files-keys-ui.ts); another account's copy, said.
const NOT_NOW = "sagebrush-myfiles-notnow";
const J = JSON.stringify;
let noticeBox: HTMLElement | null = null, noticeBusy = false, noticeKey = "";
function myFilesNotice() {
  const v = myFilesView(), m = myFiles();
  if (!tree || noticeBusy) return;
  // (drawn again only when what it says changes: a button being reached with the keyboard keeps its focus)
  let notNowKey = "";
  try { notNowKey = sessionStorage.getItem(NOT_NOW) ?? ""; } catch {}
  const key = J([v?.state, v?.held, v?.brought, myFilesKeys()?.key, !!m, notNowKey]);
  if (key === noticeKey) return;
  noticeKey = key;
  const el = (tag: string, props: Record<string, unknown>): HTMLElement => Object.assign(document.createElement(tag), props);
  const button = (text: string, title?: string, primary?: boolean) => Object.assign(document.createElement("button"), { type: "button" as const, textContent: text, ...(title ? { title } : {}), ...(primary ? { className: "primary" } : {}) });
  const box = (noticeBox ??= el("div", { className: "ft-notice", role: "status" }));
  const acts = (...b: HTMLElement[]) => { const r = el("div", { className: "ft-notice-acts" }); r.append(...b); return r; };
  let notNow = false;
  // (as many as were there then: one held back since is said)
  try { notNow = !!v && v.held <= Number(sessionStorage.getItem(NOT_NOW) ?? 0); } catch {}
  // (first what keeps My files from opening, or its keys from being in order: the files held back wait for it too)
  const keys = m && myFilesKeys();
  if (keys) {
    box.replaceChildren(el("span", { textContent: keys.text }), acts(...keys.acts.map((a) => { const b = button(a.label, a.title, a.primary); b.onclick = a.run; return b; })));
    tree.notice(box);
    return;
  }
  // (made here before the account came in, and its own now: said till the person has seen it, with the way back)
  if (v && m && v.brought) {
    const { n, into, chats } = v.brought, who = accountEmail();
    const keep = button("OK", `${n === 1 ? "It stays" : "They stay"} in My files`, true);
    const undo = button("Undo", `Only in this browser again; what is in Cloud goes to Trash there`);
    const run = (f: () => Promise<unknown>) => async () => {
      noticeBusy = true;
      keep.disabled = undo.disabled = true;
      try { await f(); } catch (e) { treeToast(`Not done: ${String((e as Error)?.message ?? e).slice(0, 200)}. Nothing was lost; try again.`, { ms: 8000 }); }
      finally { noticeBusy = false; noticeKey = ""; myFilesNotice(); }
    };
    keep.onclick = run(() => m.keepBrought());
    undo.onclick = run(async () => {
      const back = await m.undoBrought();
      try { sessionStorage.setItem(NOT_NOW, String((v.held ?? 0) + back)); } catch {}
      treeToast(`${back} file${back === 1 ? " is" : "s are"} only in this browser again.`, { ms: 8000 });
    });
    box.replaceChildren(el("span", { textContent: `${n} file${n === 1 ? "" : "s"} you made here before signing in ${n === 1 ? "is" : "are"} in ${who ? `${who}'s` : "your"} My files now${into ? `, in the folder “${into}”${chats ? ` (${chats} in Agents, where your chats have ${chats === 1 ? "it" : "them"})` : ""}` : ""}, so ${n === 1 ? "it goes" : "they go"} with your account.` }), acts(keep, undo));
    tree.notice(box);
    return;
  }
  if (v && m && v.held > 0 && !notNow) {
    const n = v.held;
    const move = button("Move them to Cloud", "Into My files, where they are now, then uploaded", true);
    const later = button("Not now", "They stay in this browser, not in Cloud; asked again next time");
    move.onclick = async () => {
      noticeBusy = true;
      noticeKey = "";
      box.replaceChildren(el("span", { textContent: `Moving ${n} file${n === 1 ? "" : "s"} to Cloud…` }));
      try {
        const moved = await m.moveHeld();
        treeToast(`Moved ${moved} file${moved === 1 ? "" : "s"} into My files: ${moved === 1 ? "it's" : "they're"} uploading to Cloud. Where Cloud had a file of the same name, both are kept.`, { ms: 8000 });
      } catch (e) {
        treeToast(`Not moved: ${String((e as Error)?.message ?? e).slice(0, 200)}. Nothing was lost; try again.`, { ms: 8000 });
      } finally { noticeBusy = false; noticeKey = ""; myFilesNotice(); }
    };
    later.onclick = () => { try { sessionStorage.setItem(NOT_NOW, String(n)); } catch {} myFilesNotice(); };
    box.replaceChildren(el("span", { textContent: `${n} file${n === 1 ? " is" : "s are"} stored only in this browser.` }), acts(move, later));
    tree.notice(box);
    return;
  }
  if (v && v.state === "other-account") {
    box.replaceChildren(el("span", { textContent: "This browser holds another account's My files. Nothing here is synced for you, and nothing of it is lost: sign in as that account to sync it." }));
    tree.notice(box);
    return;
  }
  tree.notice(null);
}
