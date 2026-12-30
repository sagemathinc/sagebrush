// A board, mounted in an element of a page by its host (design/board.md,
// "One package, two hosts"): the board (board.ts), editing (edit.ts,
// inplace.ts), the top bar and its ⋯ menu, the Edit toolbar, the tour's
// caption, TimeTravel's bar, the dialogs (Examples, Import Mermaid, Print).
// Everything that depends on where the board lives is the host's:
// - store: where the document comes from, and where its edits go;
// - images: where pictures' bytes are kept;
// - code: the engine of code items (and so the kernel: in this browser, in
//   the runner, or elsewhere);
// - math: KaTeX;
// - history: TimeTravel's versions;
// - address, title, home, examples, exportHtml: the page's.
// What a host does not provide is not offered (no code engine: code shows
// as text; no history: no TimeTravel; no examples: no Examples…).
// sagebrush.space's board page is one host (page.ts); CoCalc is to be another.
//
// Edit (edit.ts) changes the document; the host keeps it (store.save).  The
// menu downloads it as JSON, opens a JSON file (or drop one on the page), or
// starts a new board.  A Mermaid flowchart opens as a board too (mermaid.ts):
// the Open menu and a dropped file, or Import Mermaid… (pasted); so does a
// CoCalc whiteboard (cocalc.ts).
//
// Code items (notes with code) are run on one interpreter for the board as a
// notebook's cells are, in reading order (code.ts); their output shows under
// their code, or alone (hideCode; { } on the item shows the code: in Edit,
// for the board, otherwise only for this reader).
//
// TimeTravel (history.ts): every change kept is a version; the ⋯ menu's
// TimeTravel shows a bar with a slider over them, to look at any version
// (read only: its code is shown, not run) and Revert to it (an edit,
// undoable).
//
// mountBoard returns the board, `agent` (the API an agent driving the page
// uses, window.sagebrush.board on sagebrush.space: load(doc), focus(ids),
// step(n), snapshot(), edit(f), run(), outputs(), versions(), version(i),
// ...), and destroy().
import { Board, type Camera, type CodeHost, type Edge, type Item, plainTitle, titleEl as titleOf } from "./board";
import { Drawer } from "./drawer";
import { renderFileMenu, fileMenuKey } from "../workspace/filemenu";
import { boardFileText } from "./file-text";
import { answered, asksOf, ASK_LIMITS } from "./ask";
import { uuid, type AnswerChannel } from "./channel";
import { FALLBACK_MODES, FALLBACK_TITLES, isFallbackMode } from "../notebook/fallback-kernel.js";
import { ITEM_MODES, LANGUAGE_NAMES, setOwn, boardLink, layout, isBoard, isNote, type AskAnswer, type DocAsk, formatError, pageCount, pageOf, pageView, codeOrder, type CodeCell, cleanDoc, anyCode, canonical, templateOf, lookOf, shownPages, type BoardDoc, paged, unpaged, type MeasuredNote, type DocNode, type DocNote, type BoardMode } from "./doc";
import type { BoardCode, Evaluated } from "./code";
import { codeDigest, runnableOf, mayRun, approve, allowOnce, forget, wasStopped, markStopped, clearStopped, SEED } from "./capability";
import type { DocEntry } from "../docsearch";
import { BoardCodes } from "./codes";
import { overCap, sameOutputs } from "./preview";
import { PICTURE_REFUSED } from "./refused";
import { sizeOf, type CachedOutputs, type OutputCache } from "./outcache";
import { PixelBudget } from "../image-size";
import { loadRemotePicture, safeImage } from "../safe-html";
import { Toolbar, defaultTools } from "./toolbar";
import { PenRow } from "./pen";
import { effect } from "@preact/signals-core";
import { Editor, type EditSource, menuKey, tidy } from "./edit";
import { deployedText, lastDeploy } from "../deploys";
import { findIndex, findIn, textRanges, type FindEntry } from "./find";
import { printSheets, type Sheet, type PrintOptions } from "./print";
import { boardFromText, toMermaid, toMermaidMarkdown } from "./mermaid";
import { canvasLeftOut, toCanvas } from "./canvas";
import { render, type Options } from "../markdown";
import { IMAGE_TYPES, prepare, type ImageStore } from "./images";
import { COLORS } from "./colors";
import type { Version } from "./history";
import { track, active } from "./focus";
import { shortcutMode, EDIT_TITLE, EDITING_TITLE } from "../doc-mode";
import { keepView, viewToRestore, type View, type ViewKey } from "../workspace/view-state";
import { allKnown, codeChanged, folded, givenUp, hasTyped, pageOfTyped, putBack, readKept, type TypedNote } from "./note-kept";
import css from "./board.css" with { type: "text" };

// (a board's text: \(...\) is math in it, as in CoCalc's)
const markdown = (s: string, o: Options = {}) => render(s, { texParens: true, ...o });

/** How a document from elsewhere is shown (BoardStore's subscribe). */
export interface FromElsewhere {
  /** The stored revision, before taking out fields the editor does not display. */
  asRead?: BoardDoc;
  /** its new and changed code waits for the person's Run (a write made elsewhere, whoever wrote it: write access isn't
   * leave to run code) */
  held?: true;
  /** the document with what the page has of its own in it (take.ts; `own`: it has some; `theirs`: the document without
   * it, a version of its own in TimeTravel), asked at the moment it is shown, with the document shown then; null: not
   * to be shown */
  with?: (shown: BoardDoc) => { doc: BoardDoc; own: boolean; theirs?: BoardDoc; base?: BoardDoc } | null;
  /** told as it is shown, before anything else can happen; what the page had of its own is saved after it */
  shown?: () => void;
  /** another version than the one the person's steps were made on (theirs is kept elsewhere): Undo forgets them */
  instead?: true;
}
/** Where a board's document comes from, and where its edits go. */
export interface BoardStore {
  /** The document to show (and the original, before this browser's or this
   * person's edits, for Revert; and a notice to show, e.g. what a conversion
   * left out); null: nothing (the benchmark's boards are set by hand). */
  load(): Promise<{ doc: BoardDoc; original?: BoardDoc | null; notice?: string } | null>;
  /** Keep the document as it is now (after every change kept). */
  save(doc: BoardDoc): void;
  /** Forget the edits: the original is the document again (Revert). */
  revert?(): void;
  /** This document's name in this browser, kept beside it, not in it: its
   * output cache's (outcache.ts) and its history's; `fresh`: another
   * document is shown here, so a new name (SEC-B88-1; each its own
   * TimeTravel).  None: no cache, one history. */
  documentId?(fresh: boolean): string;
  /** Whether the document was written in this browser (a new board), kept
   * beside it; `set`: so it is now.  Its notes' remote pictures show at
   * once; else each when clicked (William, SEC-89C-3). */
  writtenHere?(set?: boolean): boolean;
  /** The document as it is elsewhere, when it changes there (another person;
   * or newer than the copy load() gave at once: cached.ts), with a notice
   * for the caption (a merge's); shown in place, `f` resolving once it is
   * (edits made before were made from the one before) to whether it was.  Returns: stop. */
  subscribe?(f: (doc: BoardDoc, notice?: string, from?: FromElsewhere) => unknown): () => void;
  /** Whether Edit is offered (`hidden`: not at all) and allowed now (not: left, with `why` said), as it
   * changes, the current state at once.  None: always.  Returns: stop. */
  editing?(f: (s: { allowed: boolean; hidden?: boolean; why?: string }) => void): () => void;
}
/** TimeTravel's versions (history.ts's BoardHistory). */
export interface BoardTimeTravel {
  /** `d` as a version, made from `base` (the board it was edited from; history.ts recordInto) */
  record(d: BoardDoc, base: BoardDoc | { noVersions: true }): unknown;
  /** the history's head as a board, the base of a catch-up to a newer one (none: no versions yet) */
  docOfHead?(): BoardDoc | { noVersions: true };
  versions(): Version[];
  docAt(time: string): BoardDoc;
  on(f: () => void): () => void;
  close?(): void;
}
export interface BoardHost {
  /** What is typed in an open note, which isn't the document's till the note is left, kept as it is typed (note-kept.ts), so
   * that a page that goes loses none of it; none: it is lost with the page */
  typed?: {
    /** it is this now; null: the document has all of it, and is kept. `name`: the board's title */
    keep(text: string | null, name?: string): void;
    /** what a page gone before this one left, given to `back`; `say`: why what is typed can't be kept */
    left(back: (text: string) => void, say: (why: string) => void): void;
    /** whether all that was given to `store.save` is kept by now, waited for */
    saved(): Promise<boolean>;
  };
  /** Whether what is typed now is no version of this board either (its files are another account's). */
  noVersions?(): boolean;
  store?: BoardStore;
  /** View or Edit as the board opens, and the person's own toggles, to keep (web/doc-mode.ts: documents open in View,
   * except one made here or last left in Edit); none: View, nothing kept */
  mode?: { start: boolean; toggled(on: boolean): void };
  /** where pictures' bytes are kept (images.ts: Images, this browser's IndexedDB) */
  images: ImageStore;
  /** a CoCalc icon by its name (a converted board's stickers), as the host draws it; none: an emoji close to it (stickers.ts) */
  icon?(name: string): Element | null;
  /** the engine of code items, made the first time a board has code (the document then) */
  /** an interpreter for a language (a board's items may be in several: codes.ts) */
  code?: (d: BoardDoc, mode: BoardMode) => BoardCode;
  /** Website only. The preference controls the menu, never the language of a saved item. */
  fallbacks?: { enabled: boolean; available(): Promise<boolean>; make(): any };
  /** An unavailable exported engine: an explicit reader action, not a document's request. */
  engineRecovery?(): (() => boolean) | null;
  /** KaTeX, loaded the first time a board has math */
  math?: () => Promise<{ typeset(el: Element): void }>;
  /** The new Markdown editor's file, for a note's text (inplace.ts), asked for only with that option on. */
  mdEditor?: () => Promise<import("./inplace").MdModule>;
  /** TimeTravel's history, asked for the first time it is needed */
  history?: (id: string | null) => Promise<BoardTimeTravel | null>;
  /** Forget the versions of the document named `id` (another document is shown in its place), opened or not. */
  dropHistory?: (id: string | null) => Promise<void>;
  /** where the page and step shown are kept (#p2-3: the address's hash) */
  address?: { get(): string; set(hash: string): void };
  /** A board in a frame whose host remembers the page shown in this tab. */
  page?: { id: string; show(id: string): void };
  /** this board's key for where its reader was: its page, position and zoom, kept in this browser and put back when
   * it opens again (design/view-state.md); none: not kept */
  view?: ViewKey;
  /** the board's title changed (the page's title follows it) */
  title?(title: string): void;
  /** where "Sagebrush" in the top bar goes */
  home?: string;
  /** the title shown for a board, where it isn't its own (a new board nobody named: its file's name) */
  titleOf?(d: BoardDoc): string | undefined;
  /** Examples…: the gallery's panel (web/examples/open.ts), where the site has it: whether it opened (else said) */
  examples?: {
    panel(): Promise<boolean>;
  };
  /** which Sagebrush runs this board's code: the site's version, its build (as
   * `sagebrush --version` says it) and its engine; or only the engine (round 0's 17) */
  version?: () => Promise<BoardVersion | null>;
  /** where slow code items' outputs are kept between visits (outcache.ts; design/outputs.md) */
  outputs?: OutputCache;
  /** the board as one HTML file (Download as HTML); with `python`, the file
   * carries the code's engine, so its code runs without the network; with
   * `outputs`, the slow items' outputs computed here (BoardCode.carry()) */
  exportHtml?(d: BoardDoc, o?: { python?: boolean; outputs?: CachedOutputs[]; carried?: (site?: string) => void }): Promise<string>;
  /** an edit made on this page changed the board's title (never a change from elsewhere, nor a load): the board page
   * renames its file to follow (William's B2) */
  titleEdited?(title: string): void;
  /** whether Ctrl/Cmd+S downloads the board as HTML (default); false: the
   * key is left to the browser, as on a page that is itself a saved board
   * (an exported file), whose ⋯ menu still downloads it again */
  saveKey?: boolean;
  /** whether what is edited here goes to the file after all: by the page this one is a frame of */
  savedElsewhere?: () => boolean;
  /** whether exportHtml can carry the engine, and about how much more that is ("6 MB") */
  exportPython?(d: BoardDoc): string | null;
  /** New board: a new board of its own, in this language, opened in this
   * one's place (this one stays as it is); none: this board emptied, as an
   * edit (Undo brings it back).  Throws, saying why, if it can't be kept
   * (this board then stays) */
  newBoard?(mode: string): void | Promise<void>;
  /** Duplicate: a copy of this board as a board of its own, opened in its place; none: no Duplicate.  Throws as newBoard does */
  duplicate?(d: BoardDoc): void | Promise<void>;
  /** The File menu's items that need the host's files (web/workspace/filemenu.ts): a new notebook or
   * folder, Open… (the file browser as a dialog), Recent, and Delete (this board to Trash); none: disabled */
  /** A board brought in from a file (an upload, a drop, Open as…): its code doesn't run until the person
   * presses "Run this board's code" (an interim, until design/capabilities.md's gate); `codeResumed` when they do. */
  codePaused?: boolean;
  codeResumed?(): void;
  /** The board page's gate on code by capability (capability.ts): `confined`, whether its interpreter is meant to be
   * the runner's sandbox (code there runs, whoever wrote it); unconfined, code runs only if approved. `ref`: the board,
   * for "its last run was stopped" (it opens paused); `approved`, told when an approval is made (the desktop app keeps
   * it in grants.json); `shipped`, the board as Sagebrush shipped it when the page shows one of its own examples (code
   * exactly as shipped is Sagebrush's own: approved). With it, codePaused is not read. */
  codeGate?: { confined: boolean; ref?: string; approved?(): void; shipped?(): BoardDoc | null };
  /** File ▸ New window (the desktop app's board page, #1541); none: not drawn */
  newWindow?(): void;
  /** Sagebrush's own board page: the File menu shows what the host can't do here disabled
   * (design/workspace-files.md §3); otherwise (the library in another site) it is hidden */
  fullFileMenu?: boolean;
  files?: {
    newNotebook?(mode: string): void | Promise<void>;
    /** New ▸ LaTeX document (the site's LaTeX editor, where it is on: U0); none: not drawn */
    newLatex?(): void | Promise<void>;
    newFolder?(): void | Promise<void>;
    open?(): void;
    recent?(): Promise<{ label: string; title?: string; open: () => void }[]>;
    delete?(): void | Promise<void>;
    /** Upload… and files dropped on the board (not pictures), in `mode` (the board's): the rule of
     * design §3 (workspace/upload.ts); what to say, if anything.  None: a file opens in this board, as before. */
    upload?(files: File[], mode: string): Promise<string | void>;
    /** File ▸ Download ▸ Everything (.zip)…: the whole workspace as one .zip (the Storage panel's export) */
    exportAll?(): void;
  };
  /** whether a board with nothing in it opens in Edit (default); false: as any other (an exported file, a frame's) */
  editBlank?: boolean;
  /** the function search's index of a language (web/docsearch.ts), shown
   * beside a code item being written; none (or null for a language): no search */
  docs?: (lang: string) => Promise<DocEntry[] | null>;
  /** where the reader's answers go (web/board-host-protocol.md: a frame's
   * channel to its host): a page with questions then has Submit, and a
   * question with `decide`, "Get feedback on my words".  Read once the board
   * is loaded (a frame's channel comes with its board) */
  answers?: AnswerChannel | null;
}

// (its stylesheet, once a page, first: the page's own rules win; it goes
// with the last board unmounted)
// Find's marked words: one highlight for the page ("sb-find", board.css),
// made of every mounted board's own ranges, so that two boards don't take
// each other's, and a board destroyed takes only its own (CORR-8CE-2)
const findRanges = new Map<object, Range[]>();
function setFindRanges(owner: object, ranges: Range[] | null) {
  const reg = (CSS as any).highlights, H = (globalThis as any).Highlight;
  if (ranges?.length) findRanges.set(owner, ranges);
  else findRanges.delete(owner);
  if (!reg || !H) return;
  const all = [...findRanges.values()].flat();
  if (all.length) reg.set("sb-find", new H(...all));
  else reg.delete("sb-find");
}

let mounted = 0;
function addStyle() {
  mounted++;
  if (document.querySelector("style[data-sbb-css]")) return;
  const s = document.createElement("style");
  s.dataset.sbbCss = "";
  s.textContent = css;
  document.head.prepend(s);
}

// The parts around the board: the top bar and its ⋯ menu, the tour's
// caption, TimeTravel's bar, the dialogs.  (Fixed markup, no content.)
// (the toolbar's Code: a note with code in the board's language)
const codeTitle = (mode: string) => `Add a note with ${LANGUAGE_NAMES[mode] ?? "Python"} code (any note can have code: + Code in its editor)`;
/** Whether the focus `t` is in an open menu or on its button (a File, ⋯ or account menu's own wrapper holding an open one). */
function inOpenMenu(t: EventTarget | null): boolean {
  const w = t instanceof Element ? t.closest(".menuwrap, [data-sbb=acct]") : null;
  return !!w?.querySelector(".menu:not([hidden]), [role=menu]:not([hidden])");
}
const CHROME = `<div data-sbb="top"><a data-sbb="home" href="/" aria-label="Sagebrush"><span>S</span><span class="sbb-wide">agebrush</span></a><span data-sbb="title"></span><span data-sbag-slot="1" data-sbag-inline style="display:flex;min-width:0;flex:0 1 auto"></span><button data-sbb="runpaused" hidden title="This board came from a file you brought in: its code hasn't run yet" aria-label="Run this board's code">▶<span class="sbb-runword"> Run</span><span class="sbb-wide"> this board's code</span></button><span data-sbb="pages" hidden><button data-sbb="pgprev" title="Previous page (PageUp)" aria-label="Previous page">‹</button><select data-sbb="pgsel" title="Page"></select><button data-sbb="pgnext" title="Next page (PageDown)" aria-label="Next page">›</button></span><button data-sbb="submitbtn" hidden title="Send your answers to whoever made this board" aria-haspopup="dialog">Submit</button><button data-sbb="help" title="Help: what the keys and gestures do (?)" aria-label="Help">?</button><button data-sbb="edit" aria-pressed="false" aria-label="Edit" title="Move, write, add and connect notes">✎<span class="lbl"> Edit</span></button><button data-sbb="fit" title="Show everything (0)" aria-label="Show everything">⤢</button><span class="menuwrap"><button data-sbb="filebtn" title="New, open, download" aria-haspopup="menu">File<span class="caret sb-caret" aria-hidden="true"></span></button><div data-sbb="filemenu" class="menu" role="menu" aria-label="File" hidden></div></span><span class="menuwrap"><button data-sbb="menubtn" title="Pages, layout, language, Present, TimeTravel" aria-label="More" aria-haspopup="menu">⋯</button><div data-sbb="menu" class="menu" hidden><button data-sbb="pageitem" class="sbb-narrow" aria-expanded="false" hidden>Page: <span data-sbb="pagecur"></span> ▸</button><div data-sbb="pagelist" class="sbb-pagelist" role="group" aria-label="Pages" hidden></div><button data-sbb="fititem" class="sbb-narrow">Show everything<kbd>0</kbd></button><button data-sbb="addpage">Add a page</button><button data-sbb="pageprops">Page…</button><button data-sbb="rmpage" hidden>Delete this page</button><button data-sbb="tidy">Tidy (automatic layout)</button><button data-sbb="mermaid">Import Mermaid…</button><button data-sbb="revert" hidden>Revert to the original</button><div data-sbb="lang" role="group" aria-label="The language of this board's code">Code: <button data-mode="python" aria-pressed="true">Python</button><button data-mode="sage" aria-pressed="false">Sage</button><button data-mode="magma" aria-pressed="false">Magma</button><button data-mode="matlab" aria-pressed="false">MATLAB</button></div><hr><button data-sbb="present">Present (a slideshow)</button><button data-sbb="timetravel">TimeTravel…</button><button data-sbb="forgetrun" hidden title="This board's code runs here only with your approval: forget it, so that it waits for Run again">Forget the approval of this code</button><button data-sbb="term" hidden title="A bash shell on your workspace's files">Terminal</button><button data-sbb="termend" hidden title="Stop the shell and clear its output and command history">End terminal session…</button><button data-sbb="agent" hidden title="Connect an agent on this computer (Claude Code, Codex, …) to files you choose">Connect an agent…</button><button data-sbb="review" hidden title="Review what an agent changed in its branches">Review changes…</button><hr><button data-sbb="helpitem">Help: keys and gestures…</button></div></span><button data-sbb="sharebtn" title="Share this board" aria-haspopup="dialog" hidden><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 10.5V2.2M4.9 5.1 8 2l3.1 3.1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 8.5v4.3c0 .4.3.7.7.7h8.6c.4 0 .7-.3.7-.7V8.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>Share</button><span data-sbb="acct"></span><input data-sbb="openfile" type="file" accept=".json,.html,.htm,.canvas,.mmd,.mermaid,.md,.board,.slides,application/json,text/html,text/markdown,text/plain" hidden></div>
<div data-sbb="pr-mask" hidden></div><div data-sbb="pr-say" hidden></div><div data-sbb="pr-bar" hidden><button data-sbb="pr-prev" title="Back (←)" aria-label="Back">‹</button><span data-sbb="pr-where"></span><button data-sbb="pr-next" title="Next (→, Space)" aria-label="Next">›</button><button data-sbb="pr-exit" title="Stop (Esc)" aria-label="Stop presenting">✕</button></div>
<div data-sbb="tour" hidden><div data-sbb="say"></div><div data-sbb="nav"><div><button data-sbb="prev" title="Back (←)" aria-label="Back" disabled>←</button><button data-sbb="next" title="Next (→)" aria-label="Next">→</button></div><span data-sbb="where"></span></div></div>
<div data-sbb="find" hidden role="search" aria-label="Find in this board"><input data-sbb="findq" type="text" placeholder="Find in this board" aria-label="Find in this board" spellcheck="false" autocomplete="off"><span data-sbb="findn" aria-live="polite"></span><button data-sbb="findprev" title="Previous (Shift+Enter)" aria-label="Previous match">↑</button><button data-sbb="findnext" title="Next (Enter)" aria-label="Next match">↓</button><button data-sbb="findx" title="Close (Esc)" aria-label="Close Find">✕</button></div>
<div data-sbb="submit" hidden role="dialog" aria-label="Submit your answers"><div data-sbb="subhead"></div><label data-sbb="sublabel">A comment for whoever made this board (optional; math in $…$ is typeset)<textarea data-sbb="subcomment" rows="3" placeholder="Anything to add?"></textarea></label><div data-sbb="subpreview" class="board-text" hidden></div><div data-sbb="subrow"><button data-sbb="subsend">Send</button><button data-sbb="subclose">Close</button></div><div data-sbb="substatus" class="board-text" role="status" aria-live="polite"></div></div>
<div data-sbb="tt" hidden role="group" aria-label="TimeTravel"><input type="range" data-sbb="ttslider" min="0" max="0" value="0" aria-label="Version"><span data-sbb="ttwhen"></span><button data-sbb="ttrevert" title="Make the board this version again (undo takes it back)">Revert</button><button data-sbb="ttclose" title="Close (Esc): the board as it is" aria-label="Close">✕</button></div>
<dialog data-sbb="sharedlg" aria-label="Share this board"><h3>Share this board</h3><p>A board can't be shared as a link yet. Download it as one HTML file instead: anyone you send the file to can open it in their browser, with its notes, math and pictures.</p><p><button data-sbb="sharehtml" class="primary">Download as one HTML file</button></p><form method="dialog"><button>Close</button></form></dialog>\n<dialog data-sbb="helpdlg" aria-label="Using a board"><h3>Using a board</h3>
<h4>Looking</h4><ul>
<li><kbd>→</kbd> or <kbd>Space</kbd>, <kbd>←</kbd>: the tour's next and previous step; <kbd>Esc</kbd>: the board as it opens; <kbd>0</kbd>: all of it, however small</li>
<li>Drag the background to move about; <kbd>+</kbd> <kbd>−</kbd>, Ctrl and the wheel, or two fingers to zoom</li>
<li><kbd>PageDown</kbd> <kbd>PageUp</kbd>: the next and previous page</li>
<li><kbd>Ctrl</kbd>+<kbd>F</kbd> (<kbd>⌘</kbd><kbd>F</kbd>): find words in the board</li>
</ul>
<h4>Editing (✎ Edit)</h4><ul>
<li>Drag an item to move it, into a group or out of one</li>
<li>Double-click an item to write in it; the background, to add a note there; an edge, to label it</li>
<li>Shift-drag from one note to another to connect them</li>
<li>Shift-click to select several, or shift-drag a rectangle over the background; <kbd>Ctrl</kbd>+<kbd>A</kbd>: everything</li>
<li>The arrow keys move what is selected (with Shift, ten at a time); <kbd>Delete</kbd> removes it; <kbd>Enter</kbd> writes in it</li>
<li>A code item's <kbd>Shift</kbd>+<kbd>Enter</kbd> runs it, and what depends on it</li>
<li><kbd>Ctrl</kbd>+<kbd>Z</kbd> (<kbd>⌘</kbd><kbd>Z</kbd>) undoes; with Shift, redoes</li>
</ul>
<h4>More</h4><ul>
<li><a href="https://sagebrush.space/board-format.md" target="_blank" rel="noopener">The board format</a>: what a board's file holds, for people and agents writing one</li>
<li><a href="https://sagebrush.space/articles/notebook/01-how-cells-run" target="_blank" rel="noopener">How cells run</a>: a board's code items run as a notebook's cells do</li>
<li><a href="https://sagebrush.space/articles/" target="_blank" rel="noopener">All the articles</a></li>
</ul>
<div data-sbb="ver" class="ver" hidden></div><form method="dialog"><button>Close</button></form></dialog>
<dialog data-sbb="mmdlg"><h3>Import a Mermaid flowchart</h3><form method="dialog"><p class="prnote">Paste a flowchart (<code>graph</code> or <code>flowchart</code>), or Markdown with <code>\`\`\`mermaid</code> blocks (a page each). The board lays it out and routes its edges, so labels do not overlap. It replaces this board (Undo brings it back).</p><textarea data-sbb="mmtext" spellcheck="false" placeholder="flowchart LR&#10;  A[Start] --> B{Is it?}&#10;  B -->|Yes| C[OK]&#10;  B -->|No| D[Rethink]"></textarea><div data-sbb="mmerr"></div><div class="prbtns"><button value="cancel" formnovalidate>Cancel</button><button data-sbb="mm-go" class="be-done">Import</button></div></form></dialog>
<dialog data-sbb="pgdlg"><h3>Page</h3><form data-sbb="pgform" method="dialog">
<fieldset data-sbb="pg-title-set"><label>Title <input type="text" data-sbb="pg-title" maxlength="200"></label></fieldset>
<fieldset><label><input type="checkbox" data-sbb="pg-slide"> A slide (16:9): a card it is arranged on, which Present shows</label></fieldset>
<fieldset data-sbb="pg-tpl-set"><label><input type="checkbox" data-sbb="pg-template"> A template: pages made from it show its card, background and items under their own</label></fieldset>
<fieldset data-sbb="pg-uses-set"><label>Made from <select data-sbb="pg-uses"></select></label></fieldset>
<fieldset><legend>Background</legend><div data-sbb="pg-colors" role="group" aria-label="Background color"></div></fieldset>
<fieldset data-sbb="pg-pic-set"><button type="button" data-sbb="pg-pic">Picture…</button><button type="button" data-sbb="pg-nopic">No picture</button><span data-sbb="pg-pic-on"></span></fieldset>
<div class="prbtns"><button value="cancel" formnovalidate>Cancel</button><button data-sbb="pg-go" class="be-done">Done</button></div></form></dialog>
<dialog data-sbb="htmldlg"><h3>Download as HTML</h3><form data-sbb="htmlform" method="dialog">
<p class="prnote">One file, which opens in any browser. To run its code, it loads Sagebrush from the web, unless in offline mode.</p>
<fieldset data-sbb="html-py-set"><label><input type="checkbox" name="python" data-sbb="html-py"> Offline mode: code runs without the network <span data-sbb="html-size"></span></label></fieldset>
<fieldset data-sbb="html-out-set"><label><input type="checkbox" name="outputs" data-sbb="html-out" checked> Slow code's outputs, so they show at once <span data-sbb="html-out-size"></span></label></fieldset>
<fieldset><legend>Its code runs with</legend><label><input type="radio" name="engine" value="pinned" checked> the version of Sagebrush it was saved with</label><label><input type="radio" name="engine" value="latest"> the latest version, when online (else that one)</label></fieldset>
<div class="prbtns"><button value="cancel" formnovalidate>Cancel</button><button data-sbb="html-go" class="be-done">Download</button></div></form></dialog>
<dialog data-sbb="prdlg"><h3>Print or save as PDF</h3><form data-sbb="prform" method="dialog">
<fieldset><legend>What</legend><label><input type="radio" name="mode" value="pages" data-sbb="pr-pages" checked> Every page <span data-sbb="pr-pages-n"></span></label><label><input type="radio" name="mode" value="tour" data-sbb="pr-tour"> The tour <span data-sbb="pr-tour-n"></span></label></fieldset>
<fieldset><legend>Paper</legend><label><input type="radio" name="paper" value="letter" checked> Letter</label><label><input type="radio" name="paper" value="a4"> A4</label><span class="sep"></span><label><input type="radio" name="orient" value="landscape" checked> Landscape</label><label><input type="radio" name="orient" value="portrait"> Portrait</label></fieldset>
<p class="prnote">Your browser's print dialog opens next: choose <b>Save as PDF</b> as its destination for a PDF. Text stays text, and math and arrows stay sharp at any zoom.</p>
<div class="prbtns"><button value="cancel" formnovalidate>Cancel</button><button data-sbb="pr-go" class="be-done">Print…</button></div></form></dialog>`;

export type BoardApi = ReturnType<typeof mountBoard>;

/** Which Sagebrush a board's code runs with (/version.json, as `sagebrush --version`). */
export interface BoardVersion { version?: string; build?: string; engine?: string }
/** The largest file Open… or a drop reads: well past a board downloaded as
 * HTML with every language's engine in it (about 10 MB) and its pictures
 * (CoCalc shows boards of up to 16 MB). */
export const FILE_MAX = 128 * 2 ** 20;

/** Mount a board in `root` (which the host places and sizes), with what the host provides. */
// The code notes of a document, by their cells' ids (codeOrder: every
// page, in groups too; an id on several pages, each page's its own).
function codeNotes(d: BoardDoc): Map<string, DocNote> {
  const out = new Map<string, DocNote>(), cells = codeOrder(d);
  for (let i = 0; i < pageCount(d); i++) {
    const on = new Map<string, DocNote>();
    const walk = (ns: DocNode[] | undefined) => {
      for (const n of ns ?? []) {
        if (n.kind === "group") walk(n.children);
        else if (isNote(n) && n.code !== undefined) on.set(n.id, n);
      }
    };
    walk(pageOf(d, i).nodes);
    for (const c of cells) if (c.page === i && on.has(c.item)) out.set(c.id, on.get(c.item)!);
  }
  return out;
}
// Code items in reading order with their previews (code.ts shows a preview,
// and doesn't run it, when it opens).  Only an item whose cell is its id's:
// one whose id other pages' items have too is a cell by its page, and its
// cell (and its seed) changes as those come and go, so a preview kept may be
// another cell's: it has none, and runs (CORR-79B-3). Nor, once its own
// again, does an item that was one since the board was loaded, until it has
// run as its own (what it kept may be dropped only after a later sync takes
// it, CORR-BB9-1): byPage, those items.
// (code shown as text, its language's highlighter not loaded yet)
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
function withPreviews(d: BoardDoc, order: CodeCell[], byPage: Set<string>) {
  const notes = codeNotes(d);
  return order.map(({ id, code, item, mode }) => { const p = id === item && !byPage.has(item) ? notes.get(id)?.preview : undefined; return p ? { id, code, mode, preview: p } : { id, code, mode }; });
}

export function mountBoard(root: HTMLElement, host: BoardHost) {
  addStyle();
  root.classList.add("sbb");
  const board = new Board(root);
  root.insertAdjacentHTML("beforeend", CHROME);
  // (a remote picture shown when clicked: safe-html.ts remotePicture)
  root.addEventListener("click", loadRemotePicture, true);
  // (the parts, found within root by their data-sbb: no ids, which two
  // boards on a page, or the host's own elements, would share)
  const $ = (part: string) => root.querySelector<HTMLElement>(`[data-sbb="${part}"]`)!;
  // (code paused until the person runs it: a board brought in from a file, host.codePaused, where there is no gate;
  // with one, as the gate decides: capability.ts)
  let paused = !host.codeGate && !!host.codePaused;
  // The one File menu, as the notebook's (design/workspace-files.md §3):
  // drawn by filemenu.ts with this board's keys; what isn't here, disabled
  renderFileMenu($("filemenu"), {
    attr: "data-sbb",
    latex: !!host.files?.newLatex,
    newWindow: host.newWindow ? "newwindow" : undefined,
    keys: { newNotebook: "newnotebook", newBoard: "newboard", newLatex: "newlatex", newFolder: "newfolder", fromExample: "examples", open: "openfiles", upload: "open", saveCopy: "duplicate", rename: "rename", print: "print", share: "share", delete: "deleteboard" },
    disabled: {
      newNotebook: !host.files?.newNotebook, newFolder: !host.files?.newFolder, fromExample: !host.examples, open: !host.files?.open,
      saveCopy: !host.duplicate, share: true, delete: !host.files?.delete,
    },
    // (a board has no share link yet (design/board-sharing.md): what to do instead, where the disabled item is)
    why: { share: "Sharing a board isn't available yet: File ▸ Download ▸ HTML (one file) makes a page anyone can open" },
    downloads: [
      { key: "download", label: ".board.json" },
      { key: "html", label: "HTML (one file)", disabled: !host.exportHtml },
      { key: "canvas", label: "JSON Canvas" },
      { key: "copyjson", label: "Copy JSON" },
      { key: "allzip", label: "Everything (.zip)…", title: "All your current files, folders, notebooks and boards in one .zip", disabled: !host.files?.exportAll },
    ],
    recent: host.files?.recent,
    // (Sagebrush's board page shows what it can't do here disabled; a board
    // in another site's page offers only what its host gives)
    hideDisabled: !host.fullFileMenu,
    chosen: () => { $("filemenu").hidden = true; },
  });
  ($("home") as HTMLAnchorElement).href = host.home ?? "/";
  if (host.newWindow) root.querySelector<HTMLElement>('[data-sbb="newwindow"]')!.onclick = () => host.newWindow!();
  // pictures: where the host keeps them (by name); a board that carries them (data: URLs) gives them up on the way in
  const images = host.images;
  board.imageUrl = (name) => images.url(name);
  board.icon = host.icon ? (name) => host.icon!(name) : null;
  // (listeners on the page, taken off by destroy())
  const offs: (() => void)[] = [];
  const on = (t: EventTarget, type: string, f: (e: any) => void, capture = false) => { t.addEventListener(type, f, capture); offs.push(() => t.removeEventListener(type, f, capture)); };
  // (the page's keys are this board's only when it is the active one: focus.ts)
  offs.push(track(root));
  // (and none of its dialogs open, Help, Print…: that one has the keys, the
  // board's shortcuts waiting until it closes, and Esc is the browser's,
  // closing it; the correctness review's UI-D74-1)
  const mine = () => active(root) && !root.querySelector("dialog[open]");
  let doc: BoardDoc | null = null;
  // (a note's drawer, its whole content beside the board (drawer.ts), and the room it takes from the camera)
  let drawer: Drawer | null = null;
  // (the focus, or the text selected, in the drawer: the board's keys and clipboard aren't for it)
  const inDrawer = () => {
    const el = drawer?.el, sel = getSelection();
    return !!el && (el.contains(document.activeElement) || (!!sel && !sel.isCollapsed && el.contains(sel.anchorNode)));
  };
  // (the items that have one: notes, a template's not, questions not)
  const drawable = (it: Item | undefined): it is Item => !!it && it.kind === "note" && !it.inert && !it.ask;
  let drawerRoom = { right: 0, bottom: 0 };
  // (the tour's caption, at the bottom: the camera keeps clear of it too)
  const tourRoom = () => ($("tour").hidden ? 0 : $("tour").offsetHeight + 18);
  // (a code item on the page shown: its cell's id, codeOrder's)
  let cellOf = new Map<string, string>();
  const cell = (id: string) => cellOf.get(id) ?? id;
  // (items that were cells by their page since the board was loaded: withPreviews)
  const byPage = new Set<string>();
  let at = -1; // the tour's step; -1 before it starts
  let pageIx = 0, shownPage = -1; // the page shown
  let canvasPage: string | undefined; // the page we made from a plain canvas here
  // where the reader was in this board (design/view-state.md): its page, position and zoom, kept in this browser as
  // they move, and put back once, at its first load, unless they moved first or the address names a step; a page in
  // the address (#p2, as the board writes it, kept by a reload) is the page shown, its camera put back if it was kept
  // there; and none kept before the first document is shown, its view put back or not (the kept one isn't overwritten)
  const restoreView = host.view ? viewToRestore(host.view, root, /^#(?:p\d+-\d+|\d+)$/.test(host.address?.get() ?? "")) : null;
  const pinned = /^#p(\d+)$/.exec(host.address?.get() ?? "");
  const keptView = host.view ? keepView(host.view, () => {
    if (!doc || !board.shown || presenting || viewing) return null;
    const pageId = doc.pages?.[pageIx]?.id;
    const v: View = { x: board.camera.x, y: board.camera.y, zoom: board.camera.z, page: pageIx };
    if (pageId && /^[\w.:-]{1,64}$/.test(pageId)) v.pageId = pageId;
    return v;
  }) : null;
  if (keptView) board.onView = () => keptView.changed();
  let pageGen = 0; // page()'s: only the page asked for last starts its tour
  let placed: { id: string; kind: string; x: number; y: number; w: number; h: number }[] = [];
  let routingGen = 0, routed = false;

  let mathModule: Promise<{ typeset: (el: Element) => void }> | null = null;
  const hasMath = (s: string) => /\$|\\\(|\\\[/.test(s);

  // (a note's height at a width, measured once)
  const heights = new Map<string, number>();
  // (the document as it came, before this browser's or this person's edits: Revert)
  let original: BoardDoc | null = null;
  // (documents loaded: a preview computed for one is not kept in another)
  let loads = 0;
  // (the checks running, by question: any version of the document whose
  // answer to it is another than the one checked makes theirs stale, even
  // if a later one puts the first value back, CORR-A19-4)
  const checking = new Map<string, { given: string; stale: boolean }>();
  // (the last submission of the Submit bar: its id, what it sent, and how
  // it stands; and the answers given being kept, which a press awaits)
  type Sent = { id: string; key: string; state: "sending" | "late" | "received" | "refused"; message?: string };
  let sub: Sent | null = null;
  let answering: Promise<unknown> = Promise.resolve();
  // (each decision's question as it was asked: its page, its id and askSig then)
  // (`choice`: Something else, the reader's own words chosen, bound to the
  // question as defined (its page and all of it but the reader's answers),
  // not to their words: the correctness review's CORR-E29-2, CORR-548-1)
  const decidedSigs = new Map<string, { page: number; id: string; sig: string | null; choice?: boolean }>();
  // (each Check's question as it was checked, the same way: its page's
  // identity and the question's definition; done, its answer and verdict
  // too; one entry for each key, its own object, CORR-F11-1)
  type CheckSig = { page: number; id: string; sig: string | null; done: boolean };
  const checkSigs = new Map<string, CheckSig>();
  // The name of the shown document's output cache (outcache.ts): the host
  // store's, beside the document and not in it, since a document's seed is
  // portable and anyone can copy it (SEC-B88-1).  Another document shown
  // here (loaded, opened, a new board, reverted) gets a new one, and the
  // old one's outputs go (SEC-B88-3).
  let outputsId: string | null = null, docId: string | null = null;
  // (one document's pictures' pixels, image-size.ts: the pictures it
  // carries, its notes' and its code's, afresh for each document shown, CORR-71A-2)
  let docPixels = new PixelBudget();
  // (whether the document was written in this browser: its remote pictures shown at once)
  let writtenHere = false;
  // (why the last save of what was written failed; null once one is kept)
  let unkept: unknown = null;
  // What is typed in a note and isn't kept with the document yet, given to the host four times a second (BoardHost.typed):
  // of the note open now, and of each left (`given`) till the document it went into is kept.
  const typing = new Map<object, () => TypedNote | null>(), given = new Set<object>();
  // (what a newer page kept that this one can't read: kept on with the rest)
  let unread: unknown[] = [];
  let typedNow: string | null = null, typedTimer: ReturnType<typeof setInterval> | null = null;
  const typedText = () => { const l = [...[...typing.values()].map((f) => f()).filter((t) => t !== null), ...unread]; return l.length ? JSON.stringify(l) : null; };
  const tellTyped = () => {
    const text = typedText();
    if (text !== typedNow) host.typed?.keep((typedNow = text), doc?.title);
    if (!typing.size && typedTimer) { clearInterval(typedTimer); typedTimer = null; }
  };
  const typedOn = () => { if (host.typed) typedTimer ??= setInterval(tellTyped, 250); };
  async function typedSaved() {
    const l = [...given];
    if (!l.length || unkept || !host.typed || !(await host.typed.saved()) || unkept) return;
    for (const k of l) { given.delete(k); typing.delete(k); }
    tellTyped();
  }
  /** The person's change is about to be kept: what they took out of the board by it (the note deleted, cut or undone) goes
   * first, so that no crash in between brings it back. */
  function dropGivenUp() {
    for (const k of [...given]) { const t = typing.get(k)?.(); if (t && givenUp(doc!, t, editor.takingBack)) { given.delete(k); typing.delete(k); } }
    tellTyped();
  }
  /** What a page gone before left, `text`: the note open again with it, as it was, or, where it can't be (it's gone, or on
   * another page), put into the board as an edit. One that changes code is shown beside the board, and goes in only as the
   * person saves it. Where the board can't be edited now, once it can. It's kept as it was all the while, typed when it was:
   * only what is typed from here on is newer than another tab's. */
  let onAllowed: (() => void) | null = null;
  function typedLeft(text: string) {
    const { notes, rest } = readKept(text), l = notes.map((t) => [{}, t] as const);
    unread = rest;
    if (rest.length) say("**Something typed here before can't be shown by this version of the page.** It's kept: reload the page to see it.");
    for (const [k, t] of l) typing.set(k, () => t);
    typedNow = typedText() ?? text;
    typedOn();
    const put = async () => {
      for (const { keys, t, earlier } of folded(doc!, l)) {
        const [k] = keys;
        if (!doc || destroyed || !keys.every((k) => typing.has(k))) return;
        if (codeChanged(doc, t).length || earlier.length) { for (const [k, t] of l) if (keys.includes(k)) toSave.set(k, t); sayWaiting(); continue; }
        if (l.length === 1 && !hasTyped(doc, t) && pageOfTyped(doc, t) === pageIx && allKnown(t) && editor.reopen(t)) { typing.delete(k); typedNow = typedText() ?? text; continue; }
        await putIn(keys, t);
      }
      await typedSaved();
    };
    const go = () => { put().catch((e) => console.warn("board: what was typed in a note:", e)); };
    if (editor.allowed) go(); else onAllowed = go;
  }
  async function putIn(keys: object[], t: TypedNote) {
    await editor.commit((d) => putBack(d, t), false, true, "inplace");
    if (doc && hasTyped(doc, t)) for (const k of keys) given.add(k);
  }
  // (what would change the board's code: kept, and said, till the person saves it. What was typed in one item is one)
  const toSave = new Map<object, TypedNote>();
  // (each as Save puts it in: after those before it)
  const waitingNow = () => {
    const d: BoardDoc = JSON.parse(JSON.stringify(doc));
    return folded(d, toSave).map((f) => { const code = codeChanged(d, f.t); putBack(d, f.t); return { ...f, code }; });
  };
  const textOf = (l: ReturnType<typeof waitingNow>) => JSON.stringify(l.map(({ code, earlier, t }) => [code, earlier, t.now]));
  let saidText = "";
  async function saveWaiting() {
    // (another change has come since it was shown: what would go in now is shown first)
    const all = waitingNow();
    if (textOf(all) !== saidText) return sayWaiting();
    for (const { keys, t, code } of all) {
      // (another board is shown by now: these aren't its)
      if (!doc || destroyed || !keys.every((k) => typing.has(k))) return;
      // (nor what this one would do now, if that isn't what was shown: the rest is shown anew)
      if (JSON.stringify(codeChanged(doc, t)) !== JSON.stringify(code)) return sayWaiting();
      const raw = keys.map((k) => [k, toSave.get(k)!] as const);
      for (const k of keys) toSave.delete(k);
      try { await putIn(keys, t); } finally {
        // (what didn't go in waits on, in its place)
        const rest = [...toSave];
        toSave.clear();
        for (const [k, t] of raw) if (!given.has(k) && typing.has(k)) toSave.set(k, t);
        for (const [k, t] of rest) toSave.set(k, t);
      }
    }
    if (toSave.size) sayWaiting(); else words();
    await typedSaved();
  }
  function sayWaiting() {
    const p = document.createElement("p"), what = document.createElement("b"), b = document.createElement("button");
    what.textContent = "Code you typed here isn't saved yet.";
    b.type = "button"; b.textContent = "Save";
    b.onclick = () => { b.disabled = true; saveWaiting().catch((e) => console.warn("board: what was typed in a note:", e)).finally(() => { b.disabled = false; }); };
    p.append(what, " ", b);
    // (all that would go in, as plain text: the words typed, and the code of each)
    const all = document.createElement("div"), box = document.createElement("div");
    box.className = "sbb-waits"; box.tabIndex = 0; box.setAttribute("role", "region"); box.setAttribute("aria-label", "Code that isn't saved yet");
    const now = waitingNow(), put = (tag: "div" | "pre" | "b", text: string) => { const e = document.createElement(tag); e.textContent = text; box.append(e); };
    for (const { t, code, earlier } of now) {
      for (const f of ["title", "text", "detail", "ref"]) if (typeof t.now[f] === "string") put("div", t.now[f] as string);
      for (const c of code) { if (c.out) put("b", "Taken out:"); put("pre", c.code); }
      // (what was typed before it, and doesn't go in)
      for (const c of earlier) { put("b", "Typed before that, not saved with it:"); put("pre", c); }
    }
    saidText = textOf(now);
    all.append(p, box);
    say(all);
  }
  function newOutputs(fresh: boolean) {
    // (first: what is being written was the document's before, CORR-A48-4)
    editor.drop();
    if (fresh && typing.size) { typing.clear(); given.clear(); toSave.clear(); tellTyped(); }
    const old = outputsId, was = docId;
    docId = host.store?.documentId?.(fresh) ?? null;
    outputsId = host.outputs ? docId : null;
    if (fresh && old && old !== outputsId) host.outputs?.drop(old).catch(() => {});
    if (code) code.cacheId = outputsId;
    docPixels = new PixelBudget();
    code?.usePictures(docPixels);
    board.epoch++;
    // (and its history: another document's, the one before gone with what it recorded)
    // (the document replaced: its name, if it had one, or none where the host names none)
    if (fresh || docId !== was) newHistory(fresh && (was !== null || docId === null) ? was : undefined);
  }

  // a page made from a template: the template's items and edges under its
  // `own` (inert: shown, not the page's to edit; their code shown on the
  // template's page only, unless `keepCode`: a JSON Canvas).  Their ids are
  // "tpl:...", or "tpl2:..." and so on: a prefix none of the page's own ids
  // starts with (CORR-00C-1)
  function underlay(d: BoardDoc, i: number, own: { items: Item[]; edges: Edge[] }, keepCode = false): { items: Item[]; edges: Edge[] } {
    const t = templateOf(d, i);
    if (t < 0) return { items: [], edges: [] };
    const taken = [...own.items, ...own.edges].map((x) => x.id);
    let pre = "tpl:";
    for (let k = 2; taken.some((s) => s.startsWith(pre)); k++) pre = `tpl${k}:`;
    const tl = layout(pageView(d, t), measure), id = (s: string) => pre + s;
    return {
      items: tl.items.map((it) => ({ ...it, id: id(it.id), parent: it.parent && id(it.parent), inert: true, ...(keepCode ? {} : { code: undefined, order: undefined, hideCode: undefined }) })),
      edges: tl.edges.map((e) => ({ ...e, id: id(e.id), from: id(e.from), to: id(e.to), src: undefined })),
    };
  }

  // (each load is a new generation: a show() of an earlier one, resuming
  // from an await, then does nothing more; nor does any once the board is
  // destroyed, CORR-C08-1)
  let loadGen = 0, destroyed = false;
  /** Lay out and draw a document, the camera where it is (`view`: a version
   * being looked at in TimeTravel, which is not the document and does not
   * run).  False if it was overtaken (another document loaded, the board
   * destroyed) and drew nothing. */
  // (the board's language, as the toolbar's Code says it)
  let codeMode = "python";
  // Whether the board's code may run where it runs (capability.ts; Codex S14 F1, William's ruling of Nov 28): in the
  // runner always; unconfined only if this code, its digest, is approved. Decided on the very cells given to the
  // engine; an edit of the person's carries the approval of the code it edited, never over code it didn't approve (D4).
  let gateGen = 0, codeEpoch = -1, lastIds: string[] = [];
  // (each document shown decided after the one shown before it, in that order: an edit of the person's carries the
  // approval of its exact predecessor's decision, that document's, even one overtaken before it was drawn, never an
  // earlier one's (Codex F1 on #2477))
  type Decision = { digest: string | null; empty: boolean };
  let decided: Promise<Decision> = Promise.resolve({ digest: null, empty: true });
  let shippedDigest: { doc: BoardDoc; digest: string | null } | null = null;
  // (the gate's decision for the document shown, its code given (or held) once it settles: what waits for the code's
  // first run waits for it first)
  let gating: Promise<void> = Promise.resolve();
  // (N1: stopped by the person, or left running as the page goes: opened paused next time)
  const stoppedNow = (states: string[]) => { const ref = host.codeGate?.ref; if (ref && code && lastIds.some((id) => states.includes(code!.state(id)))) markStopped(ref); };
  const onPageHide = () => stoppedNow(["running", "queued"]);
  if (host.codeGate?.ref) globalThis.addEventListener?.("pagehide", onPageHide);
  /** the digest of the code shown, as last decided (Run approves it) */
  let shownDigest: string | null = null;
  /** the board's language when its code was last decided on */
  let shownMode: string | null = null;
  // (N1: a board whose last run the person stopped, or left running, opens paused until they run it)
  let stoppedHere = !!host.codeGate?.ref && wasStopped(host.codeGate.ref);
  let fallbacksHere = false, usesFallback = false;
  // A fallback run goes to a separate frame even when the ordinary worker is confined.
  const confinedNow = (fallback = usesFallback) => !fallback && !!host.codeGate && (code ? code.confined(host.codeGate.confined) : host.codeGate.confined);
  function holdCode(why: "unconfined" | "stopped" | "imported", any: boolean) {
    paused = true;
    $("runpaused").title = why === "unconfined" && usesFallback ? "This board uses a fallback runtime. Approve its code to run it." : why === "stopped" ? "This board's code was stopped the last time it ran: it hasn't run yet" : why === "unconfined" ? "Files can't be protected here, and this code hasn't been approved: it hasn't run yet" : "This board came from a file you brought in: its code hasn't run yet";
    $("runpaused").hidden = !any;
  }
  // Cleaning a document for display can remove fields. Check the revision as
  // read before allowing its code, and keep that decision through local edits
  // and redraws until a new revision is actually shown.
  let knownItems = true;
  function digestOf(...args: Parameters<typeof codeDigest>) {
    return knownItems ? codeDigest(...args) : Promise.resolve(null);
  }
  async function gateSync(d: BoardDoc, order: CodeCell[], by: EditSource | "load", rememberOnly = false) {
    const cells = withPreviews(d, order, byPage), mode = d.mode ?? "python", gate = host.codeGate;
    let digest: string | null = null;
    if (gate) {
      const fallback = usesFallback;
      const g = ++gateGen, before = decided, empty = knownItems && !order.length && !runnableOf(d)?.length;
      let settle!: (x: Decision) => void;
      decided = new Promise<Decision>((r) => (settle = r));
      try {
        digest = await digestOf(cells, d, mode, d.seed ?? SEED);
        if (rememberOnly) { await before; return; }
        // (one of Sagebrush's own examples, its code exactly as shipped: Sagebrush's code, allowed in this page, as it
        // is each time it is shown so, nothing written to the person's storage; any change to it, by anyone, gives
        // another digest, which this doesn't allow)
        const sh = gate.shipped?.();
        if (sh && digest && !mayRun(digest)) {
          // (as the board shows it: cleaned, as every document it shows is)
          if (shippedDigest?.doc !== sh) { const c = cleanDoc(sh); shippedDigest = { doc: sh, digest: await codeDigest(withPreviews(c, codeOrder(c), byPage), c, c.mode ?? "python", c.seed ?? SEED) }; }
          if (shippedDigest.digest === digest) allowOnce(digest);
        }
        const prev = await before;
        if (by === "person" && !confinedNow(fallback) && (prev.empty || mayRun(prev.digest))) { if (approve(digest)) gate.approved?.(); }
      } finally { settle({ digest, empty }); }
      if (g !== gateGen || destroyed) return;
      shownDigest = digest;
      lastIds = cells.map((x) => x.id);
      const any = order.length > 0 || !!runnableOf(d)?.length;
      const sameBoard = codeEpoch === board.epoch;
      codeEpoch = board.epoch;
      const recoloured = shownMode !== null && shownMode !== mode;
      shownMode = mode;
      if (stoppedHere || (!confinedNow() && !mayRun(digest))) {
        // On a write to this board, keep the last outputs and the cells to
        // diff against on approval. Never sync held code. Retire a language
        // when its last item goes, even if there's no Run button left.
        if (code) {
          code.hold(sameBoard && !stoppedHere ? order : [], d.seed);
          // (states and outputs only: the items built again here, at every layout, changed their outputs' sizes, which
          // laid the board out again, about 15 times a second while an item was being written. Built again once when the
          // board's language has changed: their code is coloured by it, the one being written too)
          if (recoloured) board.setCode(board.code);
          else board.codeStates();
        }
        return holdCode(stoppedHere ? "stopped" : "unconfined", any);
      }
      if (paused) { paused = false; $("runpaused").hidden = true; }
    } else if (paused) { $("runpaused").hidden = !order.length; return; }
    // (a board of questions only, their checks its only code: given too, so its digest is the engines')
    if (order.length || code || (gate && runnableOf(d)?.length)) engine()?.sync(cells, mode, d.seed, digest).catch((e) => console.warn("board: code items:", e));
  }
  // A page can move while a note is open. Look for the note on the same page that show will follow.
  function pageAfter(d: BoardDoc) {
    const id = doc && (doc.pages?.length ? doc.pages : paged({ ...doc }))[pageIx]?.id;
    // On the first move to pages the canvas never had an explicit id.
    // A writer may have used the generated name for a different page.
    const match = doc && !doc.pages?.length && d.pages ? editor.pageWithEdge(doc, d.pages) : -1;
    const i = match >= 0 ? match : id && d.pages ? d.pages.findIndex((p) => p.id === id) : -1;
    return { id, index: i >= 0 ? i : Math.min(pageIx, pageCount(d) - 1) };
  }
  async function show(d: BoardDoc, view = false, ifStill?: () => boolean, by: EditSource | "load" = "load", asRead?: BoardDoc): Promise<boolean> {
    const g = loadGen, over = () => destroyed || g !== loadGen;
    if (over()) return false;
    // (another document than the one shown, during a drag or resize: the
    // gesture dropped, nothing of it kept in this one, CORR-59E-1; the same
    // one laid out again waits for its release, below)
    const replacing = !view && d !== doc;
    // (the document shown, drawn again (a relayout, a refit): if another is
    // shown meanwhile, an edit's while this one awaited its pictures, this
    // one stands down, or it would put the older document back)
    const again = !view ? doc : null;
    if (replacing && editor.moving) editor.cancelGesture();
    const bad = formatError(d);
    if (bad) throw new Error(bad);
    if (!isBoard(d)) throw new Error("board: a document needs nodes (or pages of them)");
    // (only data: whatever it came from, REACT-XSS)
    d = cleanDoc(d);
    const order = codeOrder(d);
    const fallback = isFallbackMode(d.mode) || order.some((c) => isFallbackMode(c.mode));
    if (host.fallbacks && (host.fallbacks.enabled || fallback)) {
      fallbacksHere = await host.fallbacks.available();
      if (over()) return false;
    }
    await images.absorb(d, docPixels);
    if (over()) return false;
    await images.ensure(Object.keys(d.images ?? {}));
    if (over()) return false;
    // (KaTeX: the host's, loaded the first time a board has math; awaited here, with the pictures, before anything
    //  of this document is committed: nothing awaited follows the checks below)
    let math: { typeset: (el: Element) => void } | null = null;
    if (host.math && hasMath(JSON.stringify(d))) {
      mathModule ??= host.math();
      // (it can't be loaded: the board shown, and a change to it kept, with its math as written; tried again next time)
      try { math = await mathModule; } catch (e) { mathModule = null; console.warn("board: its math isn't drawn, KaTeX couldn't be loaded:", e); }
      if (over()) return false;
    }
    if (!view && !replacing && doc !== again) return false;
    // (a document from elsewhere, fenced: an edit made here while it awaited its pictures or KaTeX wins; it stands
    //  down.  From here to the end, nothing is awaited)
    if (ifStill && !ifStill()) return false;
    if (!view) {
      // (each decision, pending or done, kept only while its page's
      // question, as defined, has the words it was asked about: any other
      // document (an edit, the API's, Undo, Redo) that changes them, or
      // removes it, drops it, so that changing them back doesn't bring it
      // back either, CORR-B21-1)
      for (const [key, was] of decidedSigs) if ((was.choice ? checkSig(d, was.page, was.id, false) : askSig(d, was.page, was.id)) !== was.sig) { decidedSigs.delete(key); board.askDecided.delete(key); }
      // (and each Check's, pending or done: another page at its place (the pages reordered), or its question changed, drops it, CORR-F11-1)
      for (const [key, was] of checkSigs) if (checkSig(d, was.page, was.id, was.done) !== was.sig) { checkSigs.delete(key); board.askFeedback.delete(key); }
      if (checking.size) {
        // (another version of the board's code: every check running is for the code before, CORR-729-1)
        const codeKey = (x: BoardDoc | null) => (x ? JSON.stringify([x.mode ?? null, x.seed ?? null, codeOrder(x).map((c) => [c.id, c.mode, c.code])]) : "");
        if (codeKey(doc) !== codeKey(d)) for (const run of checking.values()) run.stale = true;
        // (each question by its page and id: an id is its page's own)
        const was = new Map(doc ? asksOf(doc).map((q) => [askKey(q.page, q.ask.id), JSON.stringify(q.ask.answer ?? null)]) : []);
        for (const q of asksOf(d)) {
          const k = askKey(q.page, q.ask.id), run = checking.get(k), now = JSON.stringify(q.ask.answer ?? null);
          if (run && now !== was.get(k) && now !== run.given) run.stale = true;
        }
      }
      if (by === "elsewhere" && d.pages) {
        const { id, index } = pageAfter(d);
        // (an older version is being looked at: moved to as the bar is closed)
        if (id && !$("tt").hidden) ttPage ??= { at: pageIx, id };
        else if (index !== pageIx) {
          pageIx = index;
          host.address?.set(hashFor(at));
        }
      }
      if (host.codeGate && asRead) {
        try { knownItems = runnableOf(asRead) !== null; } catch { knownItems = false; }
      }
      doc = d;
      // (an older version is being looked at: it stays on the screen; this is drawn as the bar is closed)
      if (by === "elsewhere" && !$("tt").hidden) {
        if (host.codeGate) gating = gateSync(d, order, by, true);
        ttSince = true;
        ttUpdate();
        return true;
      }
    }
    board.onDecide = host.answers && !view ? decideWords : null;
    pageIx = Math.max(0, Math.min(pageCount(d) - 1, pageIx));
    board.askScope = askKey(pageIx + 1, "");
    const v = flipped.size ? flip(pageView(d, pageIx)) : pageView(d, pageIx);
    board.markdown = (s) => markdown(s, { pixels: docPixels, remote: writtenHere ? true : "click" });
    if (math) { const m = math; board.typeset = (el) => m.typeset(el); }
    // (edges' routes are found between frames: large boards show at once,
    // their edges straight until routed)
    const laid = premeasure(v);
    if (templateOf(d, pageIx) >= 0) premeasure(pageView(d, templateOf(d, pageIx)));
    const { items, edges, routing } = laid ?? layout(v, measure, { deferRoutes: true });
    // (laid out again after an edit: an edge whose ends did not move keeps its
    // route until the new ones are ready, so only the moved items' edges are
    // straight meanwhile; the new routes replace them all at once)
    const before = new Map((shownPage === pageIx ? board.edgeList() : []).map((e) => [`${e.from}\0${e.to}\0${e.label ?? ""}`, e]));
    const now = new Map(items.map((it) => [it.id, it]));
    const still = (id: string) => {
      const a = board.item(id), b = now.get(id);
      return !!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
    };
    for (const e of edges) {
      const old = before.get(`${e.from}\0${e.to}\0${e.label ?? ""}`);
      if (old?.points && still(e.from) && still(e.to)) { e.points = old.points; e.lx = old.lx; e.ly = old.ly; }
    }
    // code items: their places in the reading order; the engine runs what changed
    const nth = new Map(order.map((c, i) => [c.id, i + 1]));
    // (the board's items are the page's: their cells, by their ids on it)
    cellOf = new Map(order.filter((c) => c.page === pageIx).map((c) => [c.item, c.id]));
    for (const it of items) if (it.code !== undefined) it.order = nth.get(cellOf.get(it.id) ?? it.id);
    if (!view) for (const c of order) if (c.id !== c.item) byPage.add(c.item);
    // (the code given to run, unless it waits for the person's "Run this board's code": capability.ts)
    if (!view) {
      usesFallback = fallback && fallbacksHere;
      if (fallback && !fallbacksHere) engine()?.refuseUnavailable(order, d.mode ?? "python");
      gating = gateSync(d, order, by);
    }
    showLanguage(d.mode ?? "python");
    // (the toolbar's Code: the board's language; its tool's title reads it
    // when the toolbar's menu is drawn, UI-231-1, and what is drawn already,
    // the button and an open menu's row (on document.body), is told now)
    codeMode = d.mode ?? "python";
    for (const el of root.querySelectorAll<HTMLElement>(".board-toolbar [data-tool=code][data-tip]")) el.dataset.tip = codeTitle(codeMode);
    for (const el of [...root.querySelectorAll<HTMLElement>("[data-tool=code][title]"), ...document.querySelectorAll<HTMLElement>(".board-toolbar-panel [data-tool=code][title]")]) el.title = codeTitle(codeMode);
    // (a template's under the page's own)
    const under = underlay(d, pageIx, { items, edges });
    // (code items' heights were for these two layouts, the page's and its template's: PERF-F2A-1)
    codeHeights.clear();
    // (an item being dragged or resized: not put back where the document has
    // it; the board laid out again once it is let go, CI Oct 14)
    if (editor.moving && !view && !replacing) { relayoutHeld = true; return true; }
    board.setItems([...under.items, ...items], [...under.edges, ...edges]);
    // (the page's slide and background, or its template's)
    const look = lookOf(d, pageIx);
    board.backdrop = look.slide || look.background ? { slide: look.slide, ...look.background } : null;
    // (only when they are other tools: a new list each drawing rebuilt the
    // toolbar's buttons under the pointer, so "⋯" flickered as it was hovered)
    const tools = d.tools ?? defaultTools();
    if (JSON.stringify(tools) !== JSON.stringify(toolbar.tools.value)) toolbar.tools.value = tools;
    shownPage = pageIx;
    const gen = ++routingGen;
    routed = false;
    // (routed now if that is quick, 40 ms; the rest between frames)
    const work = (budget: number) => {
      if (gen !== routingGen) return;
      const t0 = performance.now();
      while (performance.now() - t0 < budget) {
        if (routing.next().done) { routed = true; board.request(); return; }
      }
      setTimeout(() => work(12), 0);
    };
    // (routed now if that is quick: 40 ms; laid out again after an edit,
    // the routes it had kept meanwhile, 8: the edit is drawn first)
    work(before.size ? 8 : 40);
    placed = items.map(({ id, kind, x, y, w, h }) => ({ id, kind, x, y, w, h }));
    host.title?.(d.title ?? "");
    // (not while it is being renamed)
    if (!$("title").querySelector("input")) $("title").textContent = host.titleOf?.(d) ?? d.title ?? "";
    // (the tour's caption: not over TimeTravel's bar; a notice, until the next edit)
    // (and on a board of pages, always: its arrows go on to the next page, UI-118-2)
    $("tour").hidden = view || (!v.steps?.length && !v.intro && !notice && pageCount(d) < 2);
    if (notice && !view && !v.steps?.length && !v.intro) caption(notice, "");
    pageBar();
    if (!view) host.page?.show(d.pages?.[pageIx]?.id ?? "");
    // (compared with the original as it is shown: cleaned, so that its keys'
    // order, or the format's name and version added, are no edit)
    if (original && originalKey?.[0] !== original) originalKey = [original, shownKey(cleanDoc(original))];
    $("revert").hidden = view || !original || originalKey![1] === shownKey(d);
    submitBar();
    // (the drawer: drawn again from the document; a version looked at in TimeTravel is not the document, closed)
    if (view) drawer?.close();
    else drawer?.changed();
    return true;
  }
  /** Draw again what is shown: the document, or the version being looked at (false: nothing drawn). */
  const redraw = () => (viewing ? show(viewing, true) : doc ? show(doc) : Promise.resolve(false));
  // (a board's pictures aside: carried, or kept here, they are the same)
  const shownKey = (d: BoardDoc) => JSON.stringify({ ...d, images: undefined });
  let originalKey: [BoardDoc, string] | null = null;

  // A reader's { } outside Edit: the code items whose code shows (or hides)
  // otherwise than the board says, for this reader only.
  const flipped = new Set<string>();
  function flip(v: BoardDoc): BoardDoc {
    const node = (n: any): any => (n.kind === "group" ? { ...n, children: n.children.map(node) } : flipped.has(n.id) && n.code !== undefined ? { ...n, hideCode: !n.hideCode } : n);
    return { ...v, nodes: (v.nodes ?? []).map(node) };
  }
  // (a question answered with its controls: kept in the document, as any
  // change; not in a version being looked at, which is not the document)
  const answer = (id: string, patch: { answer?: AskAnswer | null; note?: string | null }) => {
    if (viewing) return;
    // (what the host decided was of the words before: gone with them)
    // (pending too: its answer, when it comes, is to words no longer there, and dropped, CORR-B21-1)
    // (but "Something else", the reader's own words chosen, stands as they write them)
    if ("note" in patch || askOn(pageIx + 1, id)?.input === "text") {
      const k = askKey(pageIx + 1, id);
      // (its signature, the question's, kept with it)
      if (board.askDecided.get(k)?.chosen === "") board.askDecided.set(k, { chosen: "" });
      else { board.askDecided.delete(k); decidedSigs.delete(k); }
    }
    answering = editor.answer(id, patch).catch(fail);
  };
  board.onAnswer = answer;
  // (a question's answer checked: its check run in the board's interpreter,
  // with a deadline; the verdict kept with the answer, the check's words and
  // the hints shown so far only here.  One Check runs alone in its
  // language's interpreter, no sync, run or other Check between its steps:
  // the board's code run again in a new interpreter if anything was
  // evaluated there since it last was; then the check; then, before each
  // computed hint, the code run again, so the hint sees the state the code
  // leaves, not the check's; and once more at the end, so that what runs
  // next does too (the coordinator's rule for CORR-A19-1).  Each step is
  // bounded: a run of the code REFRESH_MS, the check checkMs, and the
  // computed hints, with the runs before them, share 2 x checkMs, at most
  // 20 s (HARD-A19-1, HARD-729-1).)
  const REFRESH_MS = 60_000;
  // (the languages where something was evaluated since the board's code last ran in a new interpreter)
  const dirty = new Set<BoardMode>();
  const check = async (id: string, given: AskAnswer) => {
    // (the question of the page shown, by its page and id: another page may have a question of that id, CORR-B21-2's sibling)
    const page = pageIx + 1, key = askKey(page, id);
    const c = engine(), a = askOn(page, id);
    if (viewing || !c || !a?.check) return;
    // (a check is the board's code too: unconfined, it runs only if the board's code as it is now may run)
    if (host.codeGate && (paused || !confinedNow())) {
      const d0 = doc!, digest = await digestOf(withPreviews(d0, codeOrder(d0), byPage), d0, d0.mode ?? "python", d0.seed ?? SEED);
      if (paused || (!confinedNow() && !mayRun(digest))) return holdCode(stoppedHere ? "stopped" : "unconfined", true);
      if (doc !== d0) return;
    }
    const mode: BoardMode = doc!.mode ?? "python", ms = a.checkMs ?? 2000, test = a.check;
    // (what it ran on: a completion for another document, another engine, or
    // a question whose answer or check changed meanwhile is dropped, CORR-A19-4)
    // (the field checked may be saved meanwhile, as it loses its focus: that answer is the one checked, not another)
    // (and the board's code it ran with: a result for code since changed, as an edit, is dropped too, CORR-729-1)
    const codeOf = (d: BoardDoc | null) => (d ? JSON.stringify([d.mode ?? null, d.seed ?? null, codeOrder(d).map((x) => [x.id, x.mode, x.code])]) : "");
    const loaded = loads, was = JSON.stringify(a.answer ?? null), checked = JSON.stringify(given), ranWith = codeOf(doc);
    const run = { given: checked, stale: false };
    checking.set(key, run);
    const stale = () => {
      const now = askOn(page, id), ans = JSON.stringify(now?.answer ?? null);
      return run.stale || checkSigs.get(key) !== mine || loads !== loaded || code !== c || !!viewing || !now || now.check !== a.check || (ans !== was && ans !== checked) || codeOf(doc) !== ranWith;
    };
    board.askFeedback.set(key, { pending: true });
    const mine: CheckSig = { page, id, sig: checkSig(doc!, page, id, false), done: false };
    checkSigs.set(key, mine);
    redraw().catch(fail);
    // A refused Check never touches the interpreter or needs a refresh.
    const refused = isFallbackMode(mode) && { outcome: "error" as const, message: "The check failed: Checks need a Python or Sage board.", hints: [] };
    const done = refused || await c.exclusive(mode, async (ops) => {
      const reset = async (within: number) => {
        if (!dirty.has(mode)) return true;
        const ok = within > 0 && (await ops.refresh(Math.min(REFRESH_MS, within)));
        if (ok) dirty.delete(mode);
        return ok;
      };
      const evaluate = (code: string, within: number, by?: number) => { dirty.add(mode); return ops.evaluate(code, given, within, by); };
      const r: Evaluated = (await reset(REFRESH_MS)) ? await evaluate(test, ms) : { ok: false, error: `the board's code didn't finish running again within ${REFRESH_MS / 1000} s, so it wasn't checked` };
      const outcome = !r.ok ? "error" : r.value === true ? "right" : "wrong";
      const message = !r.ok ? (r.undecided ? "The check could not decide: " : "The check failed: ") + (r.error ?? "it could not run") : typeof r.value === "string" ? r.value : null;
      // (the hints shown after this attempt: the computed ones computed now, with the same answer)
      const until = Date.now() + Math.min(2 * ms, 20_000), left = () => Math.min(ms, until - Date.now());
      const wrong = (a.wrongAttempts ?? 0) + (outcome === "wrong" ? 1 : 0);
      const hints: (string | null)[] = [];
      for (const [k, h] of (a.hints ?? []).slice(0, Math.min(wrong, ASK_LIMITS.hints)).entries()) {
        if (typeof h === "string") { hints[k] = null; continue; }
        if (left() < 1 || !(await reset(until - Date.now())) || left() < 1) { hints[k] = "(this hint was not computed: this check's time ran out)"; continue; }
        // (all of it, the interpreter taking it up too, by the hints' shared deadline, HARD-729-1)
        const got = await evaluate(h.code, left(), until);
        hints[k] = got.ok && typeof got.value === "string" ? got.value : "(this hint could not be computed: " + (got.ok ? "it gave no text" : got.error ?? "it could not run") + ")";
      }
      await reset(REFRESH_MS);
      return { outcome, message, hints } as const;
    });
    if (!done) { checking.delete(key); board.askFeedback.delete(key); if (checkSigs.get(key) === mine) checkSigs.delete(key); redraw().catch(fail); return; }
    const { outcome, message, hints } = done;
    if (checking.get(key) === run) checking.delete(key);
    if (stale()) { if (checkSigs.get(key) === mine) { checkSigs.delete(key); board.askFeedback.delete(key); } redraw().catch(fail); return; }
    board.askFeedback.set(key, { message, hints });
    // (kept with the question it checked, on its page, whichever page is shown now)
    await editor.attempt(id, given, outcome, page - 1).catch(fail);
    // (what it said, kept while that page's question is as it was answered and checked)
    if (checkSigs.get(key) === mine && doc) checkSigs.set(key, { page, id, sig: checkSig(doc, page, id, true), done: true });
    redraw().then((drawn) => { if (drawn && pageIx + 1 === page) board.keepClear(id); }).catch(fail);
  };
  const checked = host.code ? (id: string, given: AskAnswer) => { const key = askKey(pageIx + 1, id); check(id, given).catch((e) => { board.askFeedback.delete(key); checkSigs.delete(key); fail(e); }); } : null;
  board.onCheck = checked;

  // The Submit bar, where the host takes answers (a frame's channel,
  // web/board-host-protocol.md): the page's answers, the reader's own words
  // and a comment, sent as one submission.  "Once": Send is disabled in its
  // own click, until the host says received or refused; with no answer in
  // 30 s it offers Send again, the same id; answers changed since,
  // a new id.  And a question's words decided among its `decide` options,
  // when the reader asks (the host's model), shown with the question.
  // (the wait before Send again; a test's shorter one, as __sbEvaluateStartMs is for the kernel's)
  const sendAgainMs = () => (globalThis as any).__sbSendAgainMs ?? 30_000;
  const comment = $("subcomment") as HTMLTextAreaElement, sendBtn = $("subsend") as HTMLButtonElement;
  // (the questions of the page shown, and what the reader gave them, as a submission sends them)
  function pageAnswers() {
    if (!doc) return null;
    const n = pageIx + 1, qs = asksOf(doc).filter((q) => q.page === n);
    const answers: Record<string, AskAnswer> = {}, notes: Record<string, string> = {}, missing: string[] = [];
    for (const { ask: a } of qs) {
      // (by its id, whatever it is: "__proto__" too, the object's own entry, not its prototype)
      if (a.answer !== undefined) setOwn(answers, a.id, a.answer);
      if (a.note?.trim()) setOwn(notes, a.id, a.note);
      if (a.required && !answered(a)) missing.push(plainTitle(a.title || a.text || a.id).slice(0, 60));
    }
    const p = pageOf(doc, pageIx), many = !!doc.pages?.length;
    const page = { number: n, ...(many && p.id ? { id: p.id } : {}), ...(many && p.title ? { title: p.title } : {}) };
    return { page, answers, notes, count: qs.length, done: qs.filter((q) => answered(q.ask)).length, missing };
  }
  const subKey = (pa: NonNullable<ReturnType<typeof pageAnswers>>) => JSON.stringify([pa.page, pa.answers, pa.notes, comment.value]);
  // (the bar as things stand: shown only with a channel and a page with questions, not over a version looked at)
  function submitBar() {
    const pa = host.answers && !viewing ? pageAnswers() : null;
    const shown = !!pa && pa.count > 0;
    $("submitbtn").hidden = !shown;
    if (!shown) { $("submit").hidden = true; return; }
    const same = !!sub && sub.key === subKey(pa!), long = comment.value.length > ASK_LIMITS.comment;
    const status = $("substatus"), say = (md: string) => { status.innerHTML = markdown(md); typesetIn(status); };
    $("subhead").textContent = `${pa!.count === 1 ? "The question" : `The ${pa!.count} questions`} on ${pageCount(doc!) > 1 ? `page ${pa!.page.number}` : "this board"}: ${pa!.done} answered.`;
    $("submitbtn").textContent = sub?.state === "sending" ? "Sending…" : same && sub!.state === "received" ? "Submitted ✓" : "Submit";
    sendBtn.textContent = sub && (sub.state === "late" || sub.state === "refused") && same ? "Send again" : "Send";
    sendBtn.disabled = sub?.state === "sending" || (same && sub!.state === "received") || pa!.missing.length > 0 || long;
    if (sub?.state === "sending") say("Sending…");
    else if (long) say(`The comment is longer than ${ASK_LIMITS.comment} characters.`);
    else if (pa!.missing.length) say(`**Answer the required questions first:** ${pa!.missing.map(esc).join("; ")}. A question answered in your own words counts.`);
    else if (sub?.state === "late") say(same ? "No answer yet from the page this board is in. You can send again: it won't arrive twice." : "No answer yet about your last answers. Send to send these instead.");
    else if (sub?.state === "received") say(same ? "**Received.** Whoever made this board has your answers." : "**Received** your earlier answers. You've changed them since: send to send these too.");
    else if (sub?.state === "refused") say(`**Not sent:** ${esc(sentence(sub.message ?? "refused"))} ${same ? "You can send again, or change your answers first." : "Send to try with your answers as they are now."}`);
    else say("");
  }
  // (a host's words, shown as text in Markdown: nothing in them formats or links)
  const esc = (s: string) => s.replace(/[\\`*_[\]<>#!|~$]/g, "\\$&");
  // (a host's words as a sentence: its own full stop, or one added)
  const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : s.trim() + ".");
  const typesetIn = (el: HTMLElement) => { if (board.typeset && hasMath(el.textContent ?? "")) board.typeset(el); };
  // (the comment shown typeset under its field, as a question's words are, a moment after typing stops)
  let commentSoon = 0;
  comment.addEventListener("input", () => {
    clearTimeout(commentSoon);
    commentSoon = window.setTimeout(() => {
      const pv = $("subpreview");
      pv.hidden = !/\$[^$]+\$/.test(comment.value) || comment.value.length > ASK_LIMITS.comment;
      if (!pv.hidden) {
        pv.innerHTML = markdown(comment.value, { pixels: docPixels });
        // (KaTeX loaded for the comment's math, if the board had none)
        if (host.math) (mathModule ??= host.math()).then((m) => { if (pv.isConnected) m.typeset(pv); }).catch(() => {});
      }
      submitBar();
    }, 200);
  });
  // (the id a send awaits the answer to, and the timer that offers Send again: one of each)
  let awaiting: string | null = null, lateTimer = 0;
  async function send() {
    const ch = host.answers;
    if (sendBtn.disabled || !ch) return;
    // (disabled in this click, before anything else, Once)
    sendBtn.disabled = true;
    const g = loadGen;
    // (an answer still being kept, as its field lost its focus to this press: sent with the rest)
    await answering;
    const pa = pageAnswers();
    if (g !== loadGen || destroyed || !pa || pa.missing.length || sub?.state === "sending") { submitBar(); return; }
    const key = subKey(pa), id = sub && sub.key === key && sub.state !== "received" ? sub.id : uuid();
    const mine: Sent = sub?.id === id ? sub : { id, key, state: "sending" };
    mine.state = "sending";
    sub = mine;
    submitBar();
    clearTimeout(lateTimer);
    lateTimer = window.setTimeout(() => { if (sub === mine && mine.state === "sending") { mine.state = "late"; submitBar(); } }, sendAgainMs());
    const answer = ch.submit(id, { page: pa.page, answers: pa.answers, notes: pa.notes, comment: comment.value });
    // (sent again: the channel's one promise of that id, which a send already awaits)
    if (awaiting === id) return;
    awaiting = id;
    const r = await answer;
    if (awaiting === id) awaiting = null;
    if (sub !== mine || destroyed) return;
    clearTimeout(lateTimer);
    if ("received" in r) mine.state = "received";
    else if ("refused" in r) { mine.state = "refused"; mine.message = r.refused; }
    // (given up on, unanswered: Send again sends it again)
    else mine.state = "late";
    submitBar();
  }
  sendBtn.onclick = () => { send().catch(fail); };
  $("submitbtn").onclick = () => {
    const p = $("submit");
    p.hidden = !p.hidden;
    if (!p.hidden) { submitBar(); comment.focus(); }
  };
  $("subclose").onclick = () => { $("submit").hidden = true; };
  // (a question's words decided among its options: the host asked, its answer shown with the question; stale (another document, other words) dropped)
  // (a question's key, for its decision and its check: its page and its id, which is the page's own, CORR-B21-2)
  const askKey = (page: number, id: string) => `p${page}/${id}`;
  // (a question's definition and words as a decision depends on them: its
  // page, all of it but its answer, note, verdict, attempts and place, and
  // its words; null if the page has no such question)
  // (a question as its Check's feedback depends on it: its page's identity
  // (its id), all of it but its note, verdict, attempts and place, and,
  // done, its answer and verdict; null if the page has no such question)
  function checkSig(d: BoardDoc, page: number, id: string, done: boolean): string | null {
    if (page > pageCount(d)) return null;
    const a = asksOf(d).find((q) => q.page === page && q.ask.id === id)?.ask;
    if (!a) return null;
    const { answer: _a, note: _n, result: _r, attempts: _t, wrongAttempts: _w, x: _x, y: _y, w: _ww, h: _h, ...def } = a as DocAsk & { x?: number; y?: number; w?: number; h?: number };
    return JSON.stringify([pageOf(d, page - 1).id ?? null, def, done ? [a.answer ?? null, a.result ?? null] : null]);
  }
  function askSig(d: BoardDoc, page: number, id: string): string | null {
    if (page > pageCount(d)) return null;
    const a = asksOf(d).find((q) => q.page === page && q.ask.id === id)?.ask;
    if (!a) return null;
    const { answer: _a, note: _n, result: _r, attempts: _t, wrongAttempts: _w, x: _x, y: _y, w: _ww, h: _h, ...def } = a as DocAsk & { x?: number; y?: number; w?: number; h?: number };
    return JSON.stringify([pageOf(d, page - 1).id ?? null, def, wordsOf(a)]);
  }
  // (the words a question has now, as kept: its note, or a text question's answer)
  const wordsOf = (a: DocAsk | undefined) => (a ? (a.note?.trim() ? a.note : a.input === "text" && typeof a.answer === "string" ? a.answer : "") : "");
  const askOn = (page: number, id: string) => (doc ? asksOf(doc).find((q) => q.page === page && q.ask.id === id)?.ask : undefined);
  const decide = async (id: string, words: string) => {
    const ch = host.answers, pa = pageAnswers();
    if (!ch || !pa || viewing) return;
    const page = pa.page.number, key = askKey(page, id), g = loadGen, mark = { pending: true };
    board.askDecided.set(key, mark);
    redraw().catch(fail);
    // (the words being kept first, as the field lost its focus to this press)
    await answering;
    if (board.askDecided.get(key) !== mark || !doc || wordsOf(askOn(page, id)) !== words) { if (board.askDecided.get(key) === mark) board.askDecided.delete(key); redraw().catch(fail); return; }
    const sig = askSig(doc, page, id);
    decidedSigs.set(key, { page, id, sig });
    const r = await ch.decide(pa.page, id, words);
    // (another document, or other words since: this answer is not theirs, dropped, CORR-B21-1)
    if (g !== loadGen || destroyed || board.askDecided.get(key) !== mark) return;
    const a = askOn(page, id);
    if (!doc || askSig(doc, page, id) !== sig) { board.askDecided.delete(key); decidedSigs.delete(key); redraw().catch(fail); return; }
    // (only a name of this question's own options, on its own page: anything else said so, never shown as the host's words)
    const names = new Set(a?.decide?.map((o) => o.name) ?? []);
    board.askDecided.set(key, "refused" in r ? { refused: r.refused } : r.option === null || names.has(r.option) ? { option: r.option } : { refused: "the answer was not one of this question's ideas" });
    // (what it says, and where to go next, clear of the caption)
    redraw().then((drawn) => { if (drawn && pageIx + 1 === page) board.keepClear(id, true); }).catch(fail);
  };
  // (set as each document is shown: a host's channel comes with its board)
  function decideWords(id: string, words: string) {
    decide(id, words).catch((e) => { board.askDecided.delete(askKey(pageIx + 1, id)); decidedSigs.delete(askKey(pageIx + 1, id)); fail(e); });
  }
  // (another document: what was sent and decided was the last one's)
  function forgetAnswered() {
    sub = null;
    board.askDecided.clear();
    decidedSigs.clear();
    checkSigs.clear();
  }
  // (a question's card grown or shrunk: laid out again, its element kept, so its field keeps its text and focus)
  // (and, grown, kept clear of the caption, which never covers it)
  // (a reader's choice, or their asking for the options again: bound to the
  // question as it is now and to their words, as a host's decision is;
  // Something else, their own words chosen, to the question only, as it
  // stands while they write them: the correctness review's CORR-548-1)
  board.onChoose = (id) => {
    const page = pageIx + 1, key = askKey(page, id);
    if (!doc || viewing) return;
    if (board.askDecided.get(key)?.chosen === "") decidedSigs.set(key, { page, id, sig: checkSig(doc, page, id, false), choice: true });
    else decidedSigs.set(key, { page, id, sig: askSig(doc, page, id) });
  };
  board.onAskResize = (id, grown, bottom) => { redraw().then((drawn) => { if (drawn && grown) board.keepClear(id, bottom); }).catch(fail); };
  board.onToggleCode = (id) => {
    if (editor.on) { flipped.delete(id); editor.toggleCode(id); return; }
    if (!flipped.delete(id)) flipped.add(id);
    redraw().catch(fail);
  };

  // (a question's height also as its fields are open, as far as it has grown (UI-448-2) and with what its check said, and what the host decided its words show)
  const askState = (n: MeasuredNote) => { const a = (n as { ask?: DocAsk }).ask; return a ? [a, board.askOpen.has(a.id), board.askGrown.get(a.id) ?? 0, board.askFeedback.get(board.askScope + a.id) ?? null, board.askDecided.get(board.askScope + a.id) ?? null] : null; };
  const atLeastGrown = (n: MeasuredNote, h: number) => { const a = (n as { ask?: DocAsk }).ask; return a ? Math.max(h, board.askGrown.get(a.id) ?? 0) : h; };
  const heightKey = (n: MeasuredNote, w: number) => JSON.stringify([n.title, n.text, n.detail, n.ref, n.shape, n.img?.w, n.img?.h, w, askState(n)]);
  const widthKey = (n: MeasuredNote, max: number) => JSON.stringify(["w", n.title, n.text, n.detail, n.ref, n.shape, n.img?.w, n.img?.h, max]);
  // (code items' heights measured with the rest for one layout: premeasure)
  const codeHeights = new Map<string, number>();
  function measure(n: MeasuredNote, w: number) {
    // (a code item's height changes with its output: measured each time)
    if (n.code !== undefined) {
      const k = n.id + "\0" + heightKey(n, w), h = codeHeights.get(k);
      if (h !== undefined) { codeHeights.delete(k); return h; }
      return board.measure({ ...n, kind: "note", order: 1, image: n.img }, w);
    }
    const k = heightKey(n, w);
    let h = heights.get(k);
    if (h === undefined) heights.set(k, (h = atLeastGrown(n, board.measure({ ...n, kind: "note", image: n.img }, w))));
    return h;
  }
  // (and a `fit` note's width)
  measure.width = (n: MeasuredNote, max: number) => {
    const k = widthKey(n, max);
    let w = heights.get(k);
    if (w === undefined) heights.set(k, (w = board.measureWidth({ ...n, kind: "note", image: n.img }, max)));
    return w;
  };
  // What layout() will measure for `v`, measured at once: the notes all put
  // on the page together and read after one layout of it, not one layout
  // each (a large board's first drawing: 1000 notes, 250 ms of the 440).
  // Found by laying it out with a measure that only notes what it is asked:
  // the widths first (a fitted note's height is measured at its width), then
  // the heights.  Nothing to measure (an edit, every note measured before):
  // that layout is the board's, given back, not made twice.
  function premeasure(v: BoardDoc): ReturnType<typeof layout> | undefined {
    for (let pass = 0; pass < 2; pass++) {
      const hs = new Map<string, [MeasuredNote, number]>(), ws = new Map<string, [MeasuredNote, number]>();
      const ask = Object.assign((n: MeasuredNote, w: number) => {
        const k = n.code !== undefined ? n.id + "\0" + heightKey(n, w) : heightKey(n, w), h = (n.code !== undefined ? codeHeights : heights).get(k);
        if (h === undefined) hs.set(k, [n, w]);
        return h ?? 60;
      }, { width: (n: MeasuredNote, max: number) => { const k = widthKey(n, max), w = heights.get(k); if (w === undefined) ws.set(k, [n, max]); return w ?? max; } });
      const laid = layout(v, ask, { deferRoutes: true });
      if (!pass && !ws.size && !hs.size) return laid;
      if (ws.size) {
        const got = board.measureMany([...ws.values()].map(([n, max]) => ({ it: { ...n, kind: "note" as const, image: n.img }, w: max, width: true })));
        [...ws.keys()].forEach((k, i) => heights.set(k, got[i]));
        continue;
      }
      if (hs.size) {
        const got = board.measureMany([...hs.values()].map(([n, w]) => ({ it: { ...n, kind: "note" as const, image: n.img, ...(n.code !== undefined ? { order: 1 } : {}) }, w })));
        [...hs].forEach(([k, [n]], i) => (n.code !== undefined ? codeHeights : heights).set(k, atLeastGrown(n, got[i])));
      }
      return undefined;
    }
    return undefined;
  }

  // The engine of code items: the host's (none: the code shows, as text, as in an exported file)
  // (one interpreter for each language its items are in: codes.ts, item 16)
  let code: BoardCodes | null = null;
  function engine(): BoardCodes | null {
    if (code || !host.code) return code;
    const c = (code = new BoardCodes((mode) => {
      const e = host.code!(doc!, mode);
      // A dependent can become ready while a different board's digest is
      // being computed. An approval for the old cells cannot authorize it.
      if (host.codeGate && isFallbackMode(mode)) e.fallbackDigest = async () => {
        const decision = gating;
        await decision;
        return decision === gating && !paused && !destroyed ? shownDigest : null;
      };
      return e;
    }, () => fallbacksHere, () => !!doc && asksOf(doc).some(({ ask }) => !!ask.check)));
    c.onChange = () => { board.codeStates(); relayout(); drawer?.changed(); stoppedNow(["interrupted"]); };
    c.onRan = (ids) => { keepPreviews(c, ids).catch((e) => console.warn("board: previews:", e)); };
    // (a language's sync held at the gate: its interpreter turned out unconfined, the code not approved)
    c.onHeld = () => { if (!destroyed && doc) holdCode("unconfined", codeOrder(doc).length > 0 || !!runnableOf(doc)?.length); };
    c.cache = host.outputs ?? null;
    c.cacheId = outputsId;
    c.usePictures(docPixels);
    // (a language's interpreter could not start: the caption says why, until the next edit)
    c.onError = async (why) => {
      // All languages are registered synchronously by sync(). Wait for their
      // checks, not just the first failure, before offering substitution.
      await c.ready;
      if (destroyed || code !== c) return;
      const note = plain("The code can't run here:", why);
      const recover = host.engineRecovery?.();
      if (recover) {
        const button = document.createElement("button");
        button.textContent = "Use the latest engine from sagebrush.space";
        button.onclick = () => {
          if (destroyed || code !== c || !doc) return;
          if (!recover()) return; // recheck pending checks and the load generation
          button.disabled = true;
          c.close();
          code = null;
          say("Loading the latest compatible engine from sagebrush.space…");
          const d = doc, order = codeOrder(d);
          if (order.length) engine()?.sync(withPreviews(d, order, byPage), d.mode ?? "python", d.seed).catch((e) => console.warn("board: engine recovery:", e));
        };
        note.append(" ", button, " Or upload this HTML file to sagebrush.space, then choose Open as a board in Files.");
      }
      say(note);
    };
    const codeHost: CodeHost = { highlight: (s, id) => c.highlight(s, cell(id)) ?? escapeHtml(s), output: (id, copy) => c.output(cell(id), copy), state: (id) => c.state(cell(id)), run: runItem };
    // (an interpreter ready later, made as its language's items came: their
    // code shown again, highlighted now, UI-C5A-1)
    c.onReady = () => { if (code === c && board.code === codeHost) { board.setCode(codeHost); relayout(); } };
    c.ready.then((ok) => {
      if (!ok) return;
      board.setCode(codeHost);
      relayout();
    });
    return c;
  }
  // Previews of slow code items (preview.ts, design/outputs.md): after a run,
  // an item that ran keeps one if it is slow from root and loses it if not,
  // written only when what it shows changed, and not as a step to undo
  // (each of one run: dropped if its item ran again, or another board was
  // loaded, while its picture was drawn, SEC-14C-1)
  async function keepPreviews(c: BoardCodes, ids: string[]) {
    const loaded = loads;
    const got = await c.previews(ids);
    if (!got.size || code !== c || loads !== loaded) return;
    await editor.commit((d) => {
      const notes = codeNotes(d), own = new Set(codeOrder(d).filter((x) => x.id === x.item).map((x) => x.id));
      for (const [id, { preview: p, gen }] of got) {
        const n = notes.get(id);
        if (!n || c.generation(id) !== gen) continue;
        // (a cell by its page keeps none: withPreviews; one that ran as its own, what it showed)
        if (p === null || !own.has(id)) delete n.preview;
        else if (!sameOutputs(p, n.preview)) n.preview = p;
        if (own.has(id)) byPage.delete(id);
      }
      const kept = new Map([...notes].filter(([, n]) => n.preview).map(([id, n]) => [id, n.preview!]));
      for (const id of overCap(kept)) delete notes.get(id)!.preview;
    }, false, false);
  }

  // (laid out again as outputs change size: once a frame at most; never
  // while items are dragged or resized, which a layout would put back where
  // the document has them: once they are let go)
  let relayoutFrame = 0, relayoutHeld = false;
  function relayout() {
    if (editor.moving) { relayoutHeld = true; return; }
    // (and if an item came to be dragged or resized meanwhile: once it is let go)
    if (!relayoutFrame) relayoutFrame = requestAnimationFrame(() => { relayoutFrame = 0; if (editor.moving) { relayoutHeld = true; return; } redraw().catch(fail); });
  }
  // (fonts that came after notes were measured, KaTeX's among them: the
  // notes measured again, or their text would overflow them)
  if (document.fonts) on(document.fonts, "loadingdone", () => { heights.clear(); relayout(); });
  // (and when a picture of a downloaded file is refused: its line takes another height, in an item drawn yet or not)
  on(document, PICTURE_REFUSED, () => { heights.clear(); relayout(); });

  /** Show a document from the start: the whole board, or the page and step in the address (#N, #pP, #pP-N). */
  async function load(d: BoardDoc, stored = false) {
    board.cancelClick();
    drawer?.close();
    loads++;
    dirty.clear();
    forgetAnswered();
    loadGen++;
    // (Find's matches were the old document's: gone, before its items are
    // drawn again, CORR-F33-1; its query asked of the new one once shown)
    forgetFound();
    byPage.clear();
    newOutputs(!stored);
    // (a document loaded from elsewhere was not written here; the one kept, as it says)
    writtenHere = stored ? host.store?.writtenHere?.() ?? false : host.store?.writtenHere?.(false) ?? false;
    const m = /^#(?:p(\d+)(?:-(\d+))?|(\d+))$/.exec(host.address?.get() ?? "");
    canvasPage = undefined;
    pageIx = m?.[1] ? Number(m[1]) - 1 : 0;
    if (!m && loads === 1 && host.page?.id && d.pages) pageIx = Math.max(0, d.pages.findIndex(p => p.id === host.page!.id));
    // (a page of the old document still being drawn: not shown over this one)
    pageGen++;
    closeTimeTravel(false);
    // (tests only, on a loopback page: the first load held until the test lets it go, so it can act meanwhile)
    const held = loads === 1 && /^(127\.0\.0\.1|localhost)$/.test(globalThis.location?.hostname ?? "") ? (globalThis as any).__sbTestHoldLoad : undefined;
    if (held) { (globalThis as any).__sbTestLoadHeld = true; await held; }
    if (!(await show(d, false, undefined, "load", d))) return;
    if (boardHistory) remember();
    at = -1;
    const n = Number(m?.[2] ?? m?.[3] ?? 0);
    step(n && pageView(d, pageIx).steps?.length ? n - 1 : -1, true);
    // (where the reader was, put back: then not fitted again after the code's first run, which would move them)
    const back = loads === 1 && restoreView ? await restore(d, restoreView()) : false;
    board.shown = true;
    // (a board the page opens with nothing in it, a new one: all there is to do
    // is write in it, so in Edit, William; a document loaded into the page
    // later, an agent's or Open…'s, leaves Edit as it is.  By the button's own
    // handler, not a click: a click bubbles to the window, which closes the
    // menus, so File or ⋯ opened while the board loaded would shut: board's
    // root cause of the "⋯ opens its menu" flake, on #957)
    if (loads === 1 && host.editBlank !== false && !editor.on && !editBtn.hidden && Array.from({ length: pageCount(d) }, (_, i) => pageView(d, i).nodes ?? []).every((ns) => !ns.length)) toggle(true);
    if (!findBar.hidden && findQ.value) findNow();
    if (!back) refitAfterRun().catch(fail);
  }

  // A board is fitted as it opens, before its code has run; its outputs then
  // make it larger, and what they push down or out may start out of view.
  // So once the code has first run, its outputs drawn, the view is fitted
  // again, as the board now is, unless the reader has moved it meanwhile
  // (William): told the camera to move at all, a flight not yet begun
  // included (Find, a double-click; CORR-300-1)
  async function refitAfterRun() {
    const loaded = loads, moves = board.moves;
    await gating;
    const c = code;
    if (!c || loads !== loaded) return;
    await c.idle();
    // (code that can't run here has no first run: nothing to fit again)
    if (!(await c.ready)) return;
    // (its pictures decoded, so the layout has their sizes)
    await Promise.all([...root.querySelectorAll<HTMLImageElement>(".board-world img")].map((i) => i.decode().catch(() => {})));
    if (loads !== loaded || code !== c || presenting || viewing || !(await redraw()) || loads !== loaded || board.moves !== moves) return;
    // (the camera only: the caption, and a notice in it, stay as they are)
    look();
  }

  // (a kept view put back: its page, if the board still has it, then its camera; else the board as it opened)
  async function restore(d: BoardDoc, v: View | null): Promise<boolean> {
    const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
    // Older views have only a position. With an id, restore the camera
    // on that page only, even if its position has changed.
    const p = typeof v?.pageId === "string" ? d.pages?.findIndex(q => q.id === v.pageId) ?? -1 : num(v?.page);
    const x = num(v?.x), y = num(v?.y), z = num(v?.zoom);
    if (p === null || !Number.isInteger(p) || p < 0 || p >= pageCount(d) || x === null || y === null || z === null || z <= 0) return false;
    // (a page in the address is the one shown: a view kept on another isn't put back)
    if (pinned && p !== Number(pinned[1]) - 1) return false;
    if (p !== pageIx) await page(p);
    if (pageIx !== p) return false;
    board.setCamera({ x, y, z });
    return true;
  }

  /** Show page i (0-based), from its start (`end`: at its tour's last step). */
  async function page(i: number, end = false) {
    if (!doc) return;
    // (a picture on its way is this page's: in first)
    const coming = editor.arriving(), mine = loadGen;
    if (coming) { await coming; if (mine !== loadGen || destroyed || !doc) return; }
    // (an item's id is its page's own: the drawer is closed on another page, and a click waiting forgotten)
    board.cancelClick();
    drawer?.close();
    // (first: what is being written is kept on its own page)
    editor.clear();
    const g = ++pageGen;
    pageIx = Math.max(0, Math.min(pageCount(viewing ?? doc) - 1, i));
    // (the cursor the new page's, page and step together, while it is drawn;
    // and only the page asked for last is shown, as its tour starts, UI-118-1)
    at = end ? steps().length - 1 : -1;
    if (!(await redraw()) || g !== pageGen) return;
    // (Find's item outlined and marked only on its own page: another item
    // there may have its id, CORR-8CE-1)
    if (found[foundAt] && found[foundAt].page !== pageIx) unmark();
    step(end ? steps().length - 1 : -1, true);
  }

  // the page picker: shown when there are pages
  function pageBar() {
    const d = doc!, n = pageCount(d), sel = $("pgsel") as HTMLSelectElement;
    $("pages").hidden = n < 2;
    const name = (i: number) => {
      const p = pageOf(d, i);
      return (p.title ? `${i + 1}. ${p.title}` : `Page ${i + 1}`) + (d.pages?.length && p.template ? " (template)" : "");
    };
    sel.replaceChildren(...Array.from({ length: n }, (_, i) => new Option(name(i), String(i))));
    sel.value = String(pageIx);
    // (on a narrow phone the page picker is ⋯'s Page item, its whole name, and its list of the pages, this one marked)
    $("pageitem").hidden = n < 2;
    $("pagecur").textContent = n < 2 ? "" : name(pageIx);
    // (its whole name, where two lines cut it, in its title)
    $("pageitem").title = n < 2 ? "" : name(pageIx);
    $("pagelist").replaceChildren(...Array.from({ length: n < 2 ? 0 : n }, (_, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = name(i);
      b.title = name(i);
      if (i === pageIx) b.setAttribute("aria-current", "page");
      b.onclick = () => go(() => page(i));
      return b;
    }));
    ($("pgprev") as HTMLButtonElement).disabled = pageIx <= 0;
    ($("pgnext") as HTMLButtonElement).disabled = pageIx >= n - 1;
    $("rmpage").hidden = n < 2;
  }

  // Links to places on the board (`#p2`, `#p2-3`, `#3`, `#page-id`,
  // `#item-id`, `#page-id/item-id`) in a note's ref, its text, the caption:
  // a click goes there, a move of the reader's (round 0's 15); one naming
  // nothing does nothing (the address is the tour's)
  // (an item's link says what it goes to: its title, or its text's first
  // line (its math's source, its Markdown dropped), cut short; never its id)
  const NEXT_STEP = "Go to the next step", LABEL_MAX = 60;
  const firstLine = (text: string) => {
    const line = text.split("\n").find((l) => l.trim()) ?? "";
    const plain = plainTitle(line.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`|^\s*(?:#+|>|[-+*])\s+/g, "")).replace(/\s+/g, " ").trim();
    if (plain.length <= LABEL_MAX) return plain;
    const cut = plain.slice(0, LABEL_MAX), at = cut.lastIndexOf(" ");
    return (at > LABEL_MAX / 2 ? cut.slice(0, at) : cut) + "…";
  };
  board.linkLabel = (ref) => {
    const l = doc && boardLink(doc, pageIx, ref);
    if (!l) return null;
    if (l.item) { const it = (function find(ns: DocNode[]): DocNode | undefined { for (const x of ns) { if (x.id === l.item) return x; if (x.kind === "group") { const y = find(x.children); if (y) return y; } } })(pageView(doc!, l.page).nodes ?? []); const n = it as { title?: string; text?: string } | undefined; return plainTitle(n?.title ?? "") || firstLine(n?.text ?? "") || NEXT_STEP; }
    return pageOf(doc!, l.page).title || (pageCount(doc!) > 1 ? `Page ${l.page + 1}` : doc!.title || "the start");
  };
  on(root, "click", (e: MouseEvent) => {
    const a = (e.target as Element | null)?.closest?.("a[href^='#']") as HTMLAnchorElement | null;
    if (!a || !root.contains(a) || a.closest(".board-editing")) return;
    e.preventDefault();
    const l = doc && boardLink(doc, pageIx, a.getAttribute("href") ?? "");
    if (!l) return;
    const fromDrawer = !!a.closest(".sbb-drawer");
    go(async () => {
      const g = loadGen, other = l.page !== pageIx;
      if (other) {
        await editor.arriving();
        if (destroyed || g !== loadGen) return;
        const p = page(l.page), mine = pageGen;
        await p;
        // (the link is retired with its document, or when another page was
        // asked for meanwhile: nothing of it is done to what is shown now, UI-07E-2)
        if (destroyed || g !== loadGen || mine !== pageGen || pageIx !== l.page) return;
      }
      if (l.item) {
        board.focus([l.item]);
        // (a link in the drawer to a note: the drawer shows that note)
        if (fromDrawer && drawable(board.item(l.item))) drawer?.open(l.item);
      }
      // (a page's start on the page shown too: its intro, the tour from the
      // top, as from another page, UI-07E-1; page() has shown it otherwise)
      else if (l.step >= 0 || !other) step(l.step);
    });
  }, true);

  /** The steps of the page shown. */
  const steps = () => (doc ? pageView(doc, pageIx).steps ?? [] : []);
  const hashFor = (i: number) => (pageIx ? `#p${pageIx + 1}${i >= 0 ? "-" + (i + 1) : ""}` : i >= 0 ? `#${i + 1}` : "");

  function caption(md: string | HTMLElement, where: string) {
    const el = $("say");
    el.classList.remove("open");
    if (typeof md === "string") {
      el.innerHTML = markdown(md);
      if (board.typeset && hasMath(md)) board.typeset(el);
    } else el.replaceChildren(md);
    $("where").textContent = where;
    // the camera keeps clear of the title bar and the caption
    board.insets = { top: 44, right: drawerRoom.right, left: 0, bottom: drawerRoom.bottom + tourRoom() };
  }

  /** The caption of the step shown; what waits to be saved is said instead of the board's own words. */
  function words() {
    const ss = steps();
    if (toSave.size && at < 0) sayWaiting();
    else if (at < 0) caption(intro(), ss.length ? `${ss.length} step${ss.length === 1 ? "" : "s"}` : "");
    else caption(ss[at].say ?? "", `${at + 1} / ${ss.length}`);
  }
  /** Go to step `i` of the tour (-1: the whole board, and the intro). */
  function step(i: number, now = false) {
    const ss = steps();
    at = Math.max(-1, Math.min(ss.length - 1, i));
    words();
    look(now);
    host.address?.set(hashFor(at));
    // (back and on across pages: only the board's own start and end stop them, B4)
    ($("prev") as HTMLButtonElement).disabled = at < 0 && pageIx <= 0;
    ($("next") as HTMLButtonElement).disabled = at >= ss.length - 1 && pageIx >= pageTotal() - 1;
  }
  // The tour on, and back: past a page's last step to the next page's start,
  // and back before its start to the previous page's last step, so that →
  // alone goes through every tour of every page (William's B4)
  const pageTotal = () => (doc ? pageCount(viewing ?? doc) : 0);
  const onward = () => (at < steps().length - 1 ? step(at + 1) : pageIx < pageTotal() - 1 ? page(pageIx + 1) : undefined);
  const back = () => (at > -1 ? step(at - 1) : pageIx > 0 ? page(pageIx - 1, true) : undefined);
  // The reader's moves (the arrows, keys, the page picker), one after
  // another: one asked for while a page is still being drawn is made from
  // where that page lands, never from the old page's step (the correctness review's
  // UI-118-1); one still waiting as another document loads (or a file is
  // opened, or dropped) is dropped, and a new document's moves don't wait
  // for the last one's (the correctness review, on 3df6006)
  let moving: Promise<unknown> = Promise.resolve(), waiting = 0, movesOf = 0;
  function go(move: () => unknown) {
    const g = loadGen;
    if (movesOf !== g) { movesOf = g; moving = Promise.resolve(); waiting = 0; }
    const run = () => (g === loadGen && !destroyed ? move() : undefined);
    if (!waiting) {
      const r = run();
      if (!(r instanceof Promise)) return;
      moving = r;
    } else moving = moving.then(run);
    waiting++;
    moving = moving.catch(fail).finally(() => { if (movesOf === g) waiting--; });
  }
  /** What the caption says before a page's tour: its intro, or else its title, as text (friction 9). */
  function intro(): string | HTMLElement {
    const v = doc && pageView(doc, pageIx);
    if (v?.intro) return v.intro;
    const t = document.createElement("strong");
    t.textContent = doc?.pages?.length ? pageOf(doc, pageIx).title || `Page ${pageIx + 1}` : doc?.title ?? "";
    return t;
  }

  // (the camera on the step shown: the whole board, or its slide's card, or the step's items)
  function look(now = false) {
    const ss = steps();
    if (at < 0) {
      // (a slide: its card)
      const s = doc && lookOf(doc, pageIx).slide;
      if (s) { const c = board.cameraFor(s.x, s.y, s.x + s.w, s.y + s.h); if (now) board.setCamera(c); else board.flyTo(c); }
      // (the whole board, as legible as it can be: from its start if it is large, friction 6)
      else board.overview(now);
    } else {
      const s = ss[at];
      board.focus(typeof s.focus === "string" ? [s.focus] : s.focus, now);
    }
  }

  // (on a phone the caption is one line: a tap shows it whole, or one line again)
  $("say").onclick = (e) => {
    if ((e.target as Element).closest("a")) return;
    $("say").classList.toggle("open");
    board.insets = { ...board.insets, bottom: drawerRoom.bottom + tourRoom() };
  };
  $("prev").onclick = () => go(back);
  $("next").onclick = () => go(onward);
  $("fit").onclick = () => board.focus();
  // (on a narrow phone, ⋯'s Page item opens its list of the pages, ⋯ staying open)
  $("pageitem").onclick = (e) => {
    e.stopPropagation();
    const l = $("pagelist"), open = l.hidden;
    l.hidden = !open;
    $("pageitem").setAttribute("aria-expanded", String(open));
    fitMenu($("menu"));
  };
  // (on a narrow phone, ⤢ is in ⋯ instead, with its key, 0)
  $("fititem").onclick = () => board.focus();
  // (reading, a click on a group's title band shows its whole title, or hides it; a click elsewhere, none: UI-0CC-2)
  board.onTitleClick = (id) => { if (!editor.on) board.reveal(id && id !== board.revealedId ? id : null); else if (board.revealedId) board.reveal(null); };
  on(window, "keydown", (e: KeyboardEvent) => {
    if (!mine() || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey || e.altKey) return;
    // (the drawer's keys are its own: drawer.ts stops them; and with the focus in it, never the tour's, say; nor a
    //  menu's: PageDown or an arrow in the account's menu doesn't turn the page or step the tour)
    if (inDrawer() || menuKey(e)) return;
    // (Space on a focused button or the like presses it, as a browser's own does: not the next step; a link isn't
    //  pressed by Space, so there Space still turns the page)
    if (e.key === " " && e.target instanceof Element && e.target.closest('button, select, summary, [role="button"], [role="menuitem"]')) return;
    // (items selected in Edit: the arrow keys move them; in Edit, Space held pans)
    if (editor.hasSelection && e.key.startsWith("Arrow")) return;
    if (editor.on && e.key === " ") return;
    if (e.key === "ArrowRight" || e.key === " ") go(onward);
    else if (e.key === "ArrowLeft") go(back);
    // (E for Edit; Esc, with nothing of the editor's to stop, back to View: web/doc-mode.ts, the same in every editor)
    else if (shortcutMode(e) === "edit" && !editor.on) { e.preventDefault(); toggle(true); }
    else if (shortcutMode(e) === "view" && editor.on && !editor.escapes) { e.preventDefault(); toggle(false); }
    // (Esc stopping a tool, or a selection, in Edit is the editor's: the camera stays)
    else if (e.key === "Escape" && !editor.escapes) go(() => step(-1));
    // (0, as the button that says so: everything, out of the tour; Esc, the board as it opens)
    else if (e.key === "0") go(() => { step(-1); board.focus(); });
    else if (e.key === "?") help();
    else if (e.key === "PageDown") go(() => page(pageIx + 1));
    else if (e.key === "PageUp") go(() => page(pageIx - 1));
    else if (e.key === "+" || e.key === "=") board.zoomAt(1.25, board.el.clientWidth / 2, board.el.clientHeight / 2);
    else if (e.key === "-") board.zoomAt(0.8, board.el.clientWidth / 2, board.el.clientHeight / 2);
    else return;
    e.preventDefault();
  });

  function fail(e: unknown) {
    if (destroyed) return;
    $("tour").hidden = false;
    // (as text, not Markdown: an error says what a file said, its format or
    // an id, which is anyone's: as Markdown, a picture in it was fetched, SEC-36E-1)
    caption(plain("This board could not be shown:", String((e as Error)?.message ?? e)), "");
  }
  // A caption of a bold head and text, as text.
  function plain(head: string, text: string): HTMLElement {
    const p = document.createElement("p"), b = document.createElement("strong");
    b.textContent = head;
    p.append(b, " " + text);
    return p;
  }

  // the document: the host's (none: nothing is shown until load(), as for the benchmark's boards)
  // (a document the host or an agent loads meanwhile wins: the store's,
  // arriving later, is not shown over it)
  const opening = loads;
  const opened = host.store?.load().then((r) => {
    if (!r || loads !== opening) return;
    original = r.original ?? null;
    converted = r.notice ?? "";
    // (a notice said while it loaded, e.g. File ▸ Examples… on a site without them, is there until the next edit:
    //  shown again over the caption the load put back, unless another document was loaded meanwhile)
    return load(r.doc, true).then(() => {
      if (notice && loads === opening + 1 && !destroyed) caption(notice, "");
    }).then(sayConverted);
  }).catch(fail);

  // editing, and keeping what was edited
  const editor = new Editor(board, () => doc, async (d, by = "person") => {
    // (an edit, an agent's say, while a version is looked at: the board as it is)
    closeTimeTravel(false);
    notice = "";
    const prev = doc, g = loadGen;
    // (not drawn, the board destroyed meanwhile: the edit is still saved; another board loaded: not)
    if (!(await show(d, false, undefined, by))) {
      if (destroyed && g === loadGen) {
        // (and a version of it: recorded before the history is closed, CORR-54B-2)
        const kept = cleanDoc(d);
        try { host.store?.save(kept); } catch {}
        if (host.noVersions?.()) return;
        if (!remembered && prev && prev !== replaced) toRecord.push(prev);
        remembered = true;
        toRecord.push(kept);
      }
      return;
    }
    // (the document as shown: its pictures' bytes are kept apart, by the
    // host's images; not kept, said, HARD-7F9-1)
    if (toSave.size) words();
    if (given.size) dropGivenUp();
    try { host.store?.save(doc!); unkept = null; } catch (e: any) { unkept = e; say(`**Not kept in this browser:** ${String(e?.message ?? e)}. Download the board (File) to keep it.`); }
    if (!unkept) void typedSaved();
    if (!unkept && (prev?.title ?? "") !== (doc!.title ?? "")) host.titleEdited?.(doc!.title ?? "");
    remember(prev);
  }, (d) => pageOf(d, pageIx));
  editor.isActive = mine;
  editor.which = () => loadGen;
  editor.pageNow = () => { const id = doc?.pages?.[pageIx]?.id; return { at: pageIx, ...(id === undefined ? {} : { id }) }; };
  editor.keepTyped = (key, now) => { if (now) { typing.set(key, now); typedOn(); } else if (typing.delete(key)) queueMicrotask(tellTyped); }; // (at once: a note deleted as it's written has nothing to keep; one left has given its text again by then)
  editor.typedGiven = (key) => { given.add(key); void typedSaved(); };
  on(window, "pagehide", tellTyped);
  opened?.then(() => { if (!destroyed && doc) host.typed?.left(typedLeft, (why) => say(`**${why}**`)); });
  // a document from elsewhere (the store's: another person's change, or the
  // remote's, newer than the copy shown first): shown in place, the same
  // document (its camera, outputs and history kept), once the first is; the
  // person's undo steps then have it in them (Editor.took), so that an undo
  // takes back their own steps and never writes an older document over it
  // (one after another: an older one never drawn over a newer; resolved once shown, for the store)
  let elsewhere: Promise<unknown> = opened ?? Promise.resolve();
  const unsubscribe = host.store?.subscribe?.((given, note, from) => {
    let gen = -1;
    const once = async (): Promise<boolean | "again"> => {
      // (a drag goes on, and an edit being drawn is kept first: both are in the board this is put into)
      await editor.still();
      if (gen < 0) gen = loadGen;
      if (destroyed || !doc || gen !== loadGen) return false;
      if (from?.instead) closeTimeTravel(false);
      const before = pageOf(doc, pageIx);
      // A note id is local to its page. Finish there before the page disappears
      // so the merge sees the typing, even if another page has a note of that id.
      if (editor.writing && doc.pages?.length && (!before.id || !given.pages?.some(p => p.id === before.id))) {
        await editor.keepWriting();
        return "again";
      }
      const prev = doc, m = from?.with ? from.with(prev) : { doc: given, own: false, theirs: undefined, base: undefined };
      if (!m) return false;
      let d = m.doc, own = m.own;
      // (what the person is writing in was deleted elsewhere: it stays, at the top level)
      const { index } = pageAfter(d), stays = editor.writingGone(pageOf(d, index));
      if (stays) { d = JSON.parse(JSON.stringify(d)); (pageOf(d, index).nodes ??= []).push(stays); own = true; }
      // (written elsewhere: shown, its new and changed code not run until the person runs it, with "Run this board's
      //  code"; what didn't change keeps its outputs.  Set before it is drawn, and put back if it stands down)
      const wasPaused = paused, wasTitle = $("runpaused").title;
      if (from?.held && !host.codeGate) {
        paused = true;
        $("runpaused").title = "This board was changed elsewhere: its new and changed code hasn't run yet";
      }
      const fence = from?.with ? () => doc === prev && editor.isStill : undefined;
      if (!(await show(d, false, fence, "elsewhere", from?.asRead ?? given))) {
        paused = wasPaused;
        $("runpaused").title = wasTitle;
        return from?.with && !destroyed ? "again" : false;
      }
      from?.shown?.();
      if (from?.instead) editor.forget(); else editor.took(prev, doc!, before, m.base, m.theirs ?? (stays ? m.doc : doc!), !!stays);
      if (own) { try { host.store?.save(doc!); unkept = null; } catch (e: any) { unkept = e; say(`**Not kept in this browser:** ${String(e?.message ?? e)}. Download the board (File) to keep it.`); } }
      remember(prev, m.theirs);
      if (note) say(note);
      return true;
    };
    const shown = elsewhere.then(async () => { for (;;) { const r = await once(); if (r !== "again") return r; } });
    elsewhere = shown.catch(fail);
    return shown;
  });
  if (unsubscribe) offs.push(unsubscribe);
  // The board's title: in Edit, a click renames it where it is (Enter, or
  // leaving, keeps the name, as an edit; Esc does not)
  const titleEl = $("title");
  titleEl.onclick = () => {
    if (!editor.on || !doc || titleEl.querySelector("input")) return;
    const input = Object.assign(document.createElement("input"), { value: doc.title ?? "", placeholder: "Untitled board" });
    input.setAttribute("aria-label", "The board's title");
    titleEl.replaceChildren(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (keep: boolean) => {
      if (done) return;
      done = true;
      const t = input.value.trim(), was = doc?.title ?? "";
      titleEl.textContent = keep ? t : was;
      if (keep && t !== was) editor.commit((d) => { if (t) d.title = t; else delete d.title; });
    };
    input.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); finish(true); input.blur(); }
      else if (e.key === "Escape") { e.preventDefault(); finish(false); }
    };
    input.onblur = () => finish(true);
  };
  editor.onSettled = () => { if (relayoutHeld) { relayoutHeld = false; relayout(); } };
  async function runItem(id: string) {
    const decision = gating;
    await decision;
    if (decision === gating && !paused && !destroyed) await code?.run([cell(id)]);
  }
  editor.onRun = (id) => { if (paused && !usesFallback) return resumeCode(); runItem(id); };
  editor.highlight = (id) => { const c = code; return c && c.highlight("", cell(id)) !== null ? (src: string) => c.highlight(src, cell(id))! : null; };
  // (Tab's completions, from the interpreter of the code's language, as the notebook's; and the host's function search)
  editor.complete = (mode, before) => code?.complete(mode as BoardMode, before) ?? Promise.resolve(null);
  editor.docs = host.docs ?? null;
  editor.mdEditor = host.mdEditor ?? null;
  editor.picture = (src) => safeImage(src, { pixels: docPixels, remote: false });
  editor.remotePictures = () => writtenHere;
  editor.typeset = (el) => { if (board.typeset) board.typeset(el); else if (host.math) (mathModule ??= host.math()).then((m) => m.typeset(el)).catch(() => {}); };
  editor.images = images;
  editor.say = (text) => say(esc(text));
  const editBtn = $("edit");
  // (the person's own toggle, by the button or the shortcut: kept by the host; Present, TimeTravel and a dropped
  // picture change the mode for their own reasons, and aren't kept)
  // (an exported file, edited: where the changes go, said the first time Edit is turned on)
  let toldWhereEdits = false;
  const toggle = (on: boolean) => {
    if (on && !editor.allowed) return;
    if (on) closeTimeTravel();
    editor.setOn(on);
    if (editor.on === on) host.mode?.toggled(on);
    if (on && editor.on && host.saveKey === false && !host.savedElsewhere?.() && !toldWhereEdits) {
      toldWhereEdits = true;
      say("**Changes to this file are kept in this browser, not in the file.** To keep them in a file, download it again (File ▸ Download ▸ HTML).");
    }
  };
  editBtn.onclick = () => toggle(!editor.on);
  // (an edit chosen from a menu in View (Add page, Tidy, a version restored): the board goes to Edit first, as a
  // dropped picture does, so the change is made in Edit; where Edit isn't allowed, nothing is changed)
  const inEdit = () => { if (!editor.on) toggle(true); return editor.on; };
  // (a CoCalc board, converted: said in the caption, with what was left out,
  // until the next edit; and a notice, there until the next edit too: declared
  // before the store's editing hook, which may say why at once)
  let converted = "", notice: string | HTMLElement = "";
  // (whether Edit is offered and allowed, as the store says: a frame its host doesn't let edit offers none; one
  // paused at its bound, or whose host ended editing, leaves Edit and says why: web/board-host-protocol.md)
  const offEditing = host.store?.editing?.((s) => {
    editBtn.hidden = !!s.hidden;
    editBtn.toggleAttribute("disabled", !s.allowed);
    editor.allowed = s.allowed && !s.hidden;
    editBtn.title = s.allowed ? (editor.on ? EDITING_TITLE : EDIT_TITLE) : s.why ?? "";
    if (!editor.allowed && editor.on) editor.setOn(false);
    if (editor.allowed && onAllowed) { const go = onAllowed; onAllowed = null; queueMicrotask(go); }
    if (s.why) say(s.why.startsWith("**") ? s.why : `**${s.why}**`);
  });
  if (offEditing) offs.push(offEditing);
  // (opening in Edit, where the host says the person made this board here or last left it in Edit, and Edit is allowed)
  if (host.mode?.start) editor.setOn(true);
  offs.push(effect(() => {
    editBtn.setAttribute("aria-pressed", String(editor.editing.value));
    if (!editBtn.hasAttribute("disabled")) editBtn.title = editor.editing.value ? EDITING_TITLE : EDIT_TITLE;
    root.classList.toggle("sbb-editing", editor.editing.value);
    // (Find's bar under the Edit toolbar, once it is shown or gone)
    requestAnimationFrame(placeFind);
  }));
  // the toolbar, in Edit mode: adds at the middle of the view
  const center = () => { const v = board.view(); return { x: (v.x0 + v.x1) / 2, y: (v.y0 + v.y1) / 2 }; };
  const toolbar = new Toolbar(root, [
    { id: "select", label: "Select", icon: "↖", title: "Select: drag on the background to select what the rectangle holds (Space-drag pans); Esc to stop", toggle: editor.selecting },
    { id: "note", label: "Note", icon: "¶", title: "Add a note (Markdown, with math)", run: () => { const c = center(); editor.addNote(c.x, c.y, true); } },
    { id: "code", label: "Code", icon: "{ }", get title() { return codeTitle(codeMode); }, run: () => { const c = center(); editor.addCode(c.x, c.y, true); } },
    { id: "image", label: "Image", icon: "▨", title: "Add pictures (or paste one, or drop files on the board)", run: () => pickImages() },
    { id: "sticker", label: "Sticker", icon: "☺", title: "Add a sticker: an emoji (double-click one to change it)", run: () => editor.pickSticker({ at: center(), under: toolbar.el }) },
    { id: "group", label: "Group", icon: "▣", title: "Add a group (drag notes into it)", run: () => { const c = center(); editor.addGroup(c.x, c.y, true); } },
    { id: "connect", label: "Connect", icon: "⤳", title: "Connect notes: tap one, then another (or shift-drag from one to the other); Esc to stop", toggle: editor.connecting },
    { id: "draw", label: "Draw", icon: "✎", title: "Draw: drag to draw (a pen's pressure counts; once a pen has drawn, a finger pans); Esc to stop", toggle: editor.drawing },
    { id: "erase", label: "Erase", icon: "⌫", title: "Erase: drag across strokes to remove them; Esc to stop", toggle: editor.erasing },
    { id: "page", label: "Page", icon: "⧉", title: "Add a page after this one", run: () => $("addpage").click() },
    { id: "undo", label: "↶", icon: "↶", title: "Undo (Ctrl+Z)", run: () => editor.undo() },
    { id: "redo", label: "↷", icon: "↷", title: "Redo (Ctrl+Shift+Z)", run: () => editor.redo() },
  // (which tools a board shows is a setting, not an edit to undo)
  ], editor.editing, (ids) => editor.commit((d) => { d.tools = ids; }, false, false));
  // the pen row: the pen's color and width, a highlighter, the eraser (pen.ts)
  const pen = new PenRow(root, editor.drawing, editor.erasing, () => toolbar.el);
  editor.onPickPicture = () => pickImages();

  // The drawer (drawer.ts): a note's whole content beside the board, its card keeping its size.  In View a click on
  // a note opens it; in Edit, O or the in-place toolbar's button, and an open drawer follows the one note selected.
  // Not in Present or TimeTravel.  It holds the note's id only, and is drawn again from what the card is drawn from.
  const dr = (drawer = new Drawer({
    root,
    key: (id) => {
      const it = board.item(id);
      if (!drawable(it)) return null;
      // (its output by its run, its text and its size: not serialized whole, a picture's data and all, at each change)
      const out = it.code !== undefined ? code?.output(cell(id), false) : null;
      return JSON.stringify([it.title, it.text, it.detail, it.ref, it.code, it.hideCode, it.lang, it.order, it.image, it.shape,
        // (a link's label is its target's title; code is highlighted once its language's interpreter is ready)
        it.ref ? board.linkLabel?.(it.ref) ?? null : null, !!board.code,
        it.code !== undefined ? [code?.state(cell(id)) ?? null, code?.generation(cell(id)) ?? null] : null,
        out ? [out.textContent, out.innerHTML.length, out.childElementCount] : null]);
    },
    exists: (id) => !!board.item(id),
    content: (id) => {
      const it = board.item(id);
      // (its title is the drawer's heading)
      return drawable(it) ? board.content({ ...it, title: undefined }, true) : null;
    },
    title: (id) => {
      const t = board.item(id)?.title;
      if (!t) return null;
      const el = titleOf(t);
      if (board.typeset && hasMath(t)) board.typeset(el);
      return el;
    },
    label: (id) => plainTitle(board.item(id)?.title ?? ""),
    insets: (right, bottom) => {
      drawerRoom = { right, bottom };
      board.insets = { ...board.insets, right, bottom: bottom + tourRoom() };
    },
    shown: (id) => board.bringIntoView(id),
    edit: (id) => { if (editor.on) { board.bringIntoView(id); editor.open(id); } },
  }));
  const canDraw = () => !presenting && !viewing;
  board.onItemClick = (it) => { if (!editor.on && canDraw() && drawable(it)) dr.open(it.id); };
  editor.onOpenDrawer = (id, keyboard) => { const it = board.item(id); if (canDraw() && drawable(it)) dr.open(id, keyboard); };
  editor.canOpenDrawer = (id) => drawable(board.item(id));
  editor.inDrawer = inDrawer;
  // (following the selection: the camera stays, as a drag of the note may be starting)
  editor.onSelect = (ids) => { if (dr.isOpen && ids.length === 1 && ids[0] !== dr.id && drawable(board.item(ids[0]))) dr.open(ids[0], false, true); };
  offs.push(effect(() => dr.setEditing(editor.editing.value)));
  // (Esc closes it first, before the board's own Esc, but not what is being written or typed into, nor a dialog's)
  on(window, "keydown", (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !dr.isOpen || !mine() || e.defaultPrevented || editor.writing) return;
    // (an edge's panel, the toolbar's, an open menu or Find: theirs first)
    if (document.querySelector(".board-editor, .board-toolbar-panel:not([hidden])") || root.querySelector(".menu:not([hidden]), [role=menu]:not([hidden]), [data-sbb=find]:not([hidden])")) return;
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLElement && (t.isContentEditable || t.closest(".board-editing, .ip-bar")))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    dr.close();
  }, true);
  editor.penStyle = () => pen.style();
  // pictures chosen from files (or the camera, on a phone), added in the middle of the view
  function pickImages() {
    const input = Object.assign(document.createElement("input"), { type: "file", accept: "image/png,image/jpeg,image/gif,image/webp,image/svg+xml", multiple: true });
    // (in the DOM, out of sight: some browsers do not open the chooser for a detached input)
    input.className = "sb-fileinput";
    input.style.cssText = "position:fixed;left:-9999px";
    input.onchange = () => { input.remove(); const c = center(); if (input.files?.length) editor.addImages(input.files, c.x, c.y).catch(fail); };
    // (one at most: a chooser cancelled earlier left its input behind)
    for (const old of document.querySelectorAll("input.sb-fileinput")) old.remove();
    document.body.append(input);
    input.click();
  }
  // the top bar's two menus, File and ⋯, as the notebook's: one open at a time; a click anywhere closes it
  const menus = [[$("filebtn"), $("filemenu")], [$("menubtn"), $("menu")]] as const;
  for (const [b, m] of menus) {
    b.onclick = (e) => {
      e.stopPropagation();
      const open = m.hidden;
      for (const [, x] of menus) x.hidden = true;
      m.hidden = !open;
      // (on a narrow phone, a menu as wide as its items is kept in the window: moved right, or left, as far as it
      //  would have crossed the window's edge; where it crosses neither, it stays where it is)
      m.style.right = "";
      if (m === $("menu")) { $("pagelist").hidden = true; $("pageitem").setAttribute("aria-expanded", "false"); }
      if (open) {
        const r = m.getBoundingClientRect(), right = parseFloat(getComputedStyle(m).right);
        if (r.left < 8) m.style.right = `${right - (8 - r.left)}px`;
        else if (r.right > innerWidth - 8) m.style.right = `${right + (r.right - (innerWidth - 8))}px`;
      }
      fitMenu(m);
      // (opened again, from its top: not where it was scrolled to last time)
      if (open) m.scrollTop = 0;
    };
  }
  // (and in a short board (a phone on its side, a notice above the board) no taller than the board below the bar: the
  //  board clips what is past its foot, so the menu scrolls instead, its last item reachable, #6267. Measured again as
  //  ⋯'s Page list opens or closes; while the menu scrolls, the list is a part of it, not a second scroller inside it,
  //  so its last page is reached by the menu's one scroll)
  function fitMenu(m: HTMLElement) {
    const at = m.scrollTop;
    m.style.maxHeight = ""; m.style.overflowY = ""; m.classList.remove("sbb-menu-fit");
    if (m.hidden) return;
    const r = m.getBoundingClientRect(), foot = Math.min(innerHeight, (m.closest(".sbb") ?? root).getBoundingClientRect().bottom) - 8;
    if (r.bottom <= foot) return;
    // (max-height is the content box's where the menu's box-sizing is content-box: its padding and border off it)
    const cs = getComputedStyle(m), edges = cs.boxSizing === "border-box" ? 0 : r.height - parseFloat(cs.height);
    m.style.maxHeight = `${Math.max(80, foot - r.top - edges)}px`; m.style.overflowY = "auto"; m.classList.add("sbb-menu-fit");
    m.scrollTop = at;
  }
  // (at the Help dialog's foot (⋯, Help), out of the way, as William asked: which Sagebrush runs this board's code, as text,
  // asked each time: the engine that runs it may be chosen, or change, after
  // the first time, CORR-20A-1; round 0's 17, to compare with `sagebrush --version`)
  const versionOf = () => (host.version ? host.version().catch(() => null) : Promise.resolve(null));
  let deployAsked = 0;
  function showVersion() {
    // (each Help numbered as it opens: only the latest one's answers are applied, whichever arrives first, and an
    //  earlier one failing never undoes a later one)
    const mine = ++deployAsked;
    versionOf().then((v) => {
      if (mine !== deployAsked) return;
      const el = $("ver"), parts = v ? [v.version && `Sagebrush ${v.version}`, v.build && `build ${v.build}`, v.engine && `engine ${v.engine.slice(0, 12)}`].filter(Boolean) : [];
      el.textContent = parts.join(" · ");
      el.title = v ? "Which Sagebrush runs this board's code (compare `sagebrush --version`)" + (v.engine ? `: engine ${v.engine}` : "") : "";
      el.hidden = !parts.length;
      // (and when this site was last deployed, in the reader's time, linked to what changed in each deploy (/changes,
      //  web/changes.ts), once the site's /deploys.json says; without it, the line stays as it is)
      if (parts.length) void lastDeploy().then((d) => {
        if (!d || mine !== deployAsked || el.textContent !== parts.join(" · ")) return;
        const a = document.createElement("a");
        a.href = "/changes";
        a.textContent = `${parts.join(" · ")} · ${deployedText(d.at)}`;
        a.title = `deployed ${d.at}: what changed in each deploy`;
        el.replaceChildren(a);
      });
    });
  }
  // (their keys, with the focus in an open one or on its button, as the account's menu has them: Escape closes it,
  //  the focus back on its button; the arrows, Home and End move among its items shown; none reaches the board)
  for (const [b, m] of menus) {
    const keys = (e: KeyboardEvent) => {
      if (m.hidden || e.altKey || e.ctrlKey || e.metaKey) return;
      const items = [...m.querySelectorAll<HTMLButtonElement>("button")].filter((x) => x.getClientRects().length && !x.disabled);
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === "Escape") { m.hidden = true; b.focus(); }
      else {
        const to = e.key === "ArrowDown" ? (at + 1) % items.length : e.key === "ArrowUp" ? (at <= 0 ? items.length - 1 : at - 1) : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : -1;
        if (to < 0 || !items.length) return;
        items[to].focus();
      }
      e.preventDefault();
      e.stopPropagation();
    };
    b.addEventListener("keydown", keys);
    m.addEventListener("keydown", keys);
  }
  on(window, "click", () => { for (const [, m] of menus) m.hidden = true; });
  // (foo.board.json: the board's file, canonical JSON)
  const fileName = () => ((doc?.title ?? "board").replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "board") + ".board.json";
  // Help: what the keys and gestures do, and where to read more (the ? in
  // the top bar, ⋯'s Help, or ?), where the hint once was (William's B5)
  const help = () => { const h = $("helpdlg") as HTMLDialogElement; if (!h.open) { showVersion(); h.showModal(); } };
  $("help").onclick = help;
  // Share, at the top right as on the notebook page (William, Nov 12): a board has no share link yet, so it says so
  // and offers what to send instead, File ▸ Download ▸ HTML; shown where that download is
  $("sharebtn").hidden = !host.exportHtml;
  $("sharebtn").onclick = () => { const d = $("sharedlg") as HTMLDialogElement; if (!d.open) d.showModal(); };
  $("sharehtml").onclick = () => { ($("sharedlg") as HTMLDialogElement).close(); $("html").click(); };
  $("helpitem").onclick = help; // (the menu closes, as at any click)
  // (a dialog that only shows something, Help and Examples: a click outside
  // it, on its backdrop, closes it, as Esc does; a press that starts inside
  // it, selecting its text, and ends outside doesn't (William, Oct 17).  The
  // dialogs with fields to fill in close only by their buttons or Esc)
  const closeOnBackdrop = (d: HTMLDialogElement) => {
    let fromOutside = false;
    const outside = (e: MouseEvent) => { const r = d.getBoundingClientRect(); return e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom); };
    on(d, "pointerdown", (e: PointerEvent) => { fromOutside = outside(e); });
    on(d, "click", (e: MouseEvent) => { if (fromOutside && outside(e)) d.close(); fromOutside = false; });
  };
  closeOnBackdrop($("helpdlg") as HTMLDialogElement);
  $("examples").onclick = async () => {
    // (the gallery's panel, the only list of examples; where this page can't reach it, said)
    if (!(await host.examples?.panel())) say("The examples aren't available here.");
  };
  $("tidy").onclick = () => inEdit() && editor.commit((d) => { const p = pageOf(d, pageIx); Object.assign(p, tidy(p)); });
  // As in the notebook, a saved fallback language can be seen and switched away from
  // with the preference off. The next ordinary board loses the extra choices again.
  function showLanguage(mode: BoardMode) {
    const menu = $("lang"), offer = fallbacksHere && (host.fallbacks?.enabled || isFallbackMode(mode));
    for (const m of ITEM_MODES) {
      let b = menu.querySelector<HTMLButtonElement>(`[data-mode="${m}"]`);
      if (isFallbackMode(m) && !offer) { b?.remove(); continue; }
      if (!b) {
        if (m !== "cpython" && m !== "gnur") continue;
        b = document.createElement("button");
        b.dataset.mode = m;
        b.textContent = FALLBACK_MODES[m].label;
        b.title = FALLBACK_TITLES[m];
        menu.append(b);
      }
      b.setAttribute("aria-pressed", String(m === mode));
      b.onclick = () => inEdit() && editor.commit((d) => { if (m === "python") delete d.mode; else d.mode = m; });
    }
  }
  $("pgprev").onclick = () => go(() => page(pageIx - 1));
  $("pgnext").onclick = () => go(() => page(pageIx + 1));
  ($("pgsel") as HTMLSelectElement).onchange = (e) => { const n = Number((e.target as HTMLSelectElement).value); go(() => page(n)); (e.target as HTMLElement).blur(); };
  $("addpage").onclick = async () => {
    if (!inEdit()) return;
    let n = 0;
    // (made from the template the page shown uses, or is)
    await editor.commit((d) => {
      const plain = !d.pages?.length;
      const ps = paged(d), cur = ps[pageIx], uses = cur?.template ? cur.id : cur?.uses;
      if (plain) canvasPage = ps[0].id;
      ps.splice(pageIx + 1, 0, { id: "t" + uuid().replaceAll("-", ""), nodes: [], ...(uses ? { uses } : {}) });
      n = pageIx + 1;
    });
    await page(n);
    if (!editor.on) editBtn.click();
  };
  // Page…: the page's title (a board with pages), whether it is a slide,
  // its background color, a slide's picture; Done is one undo step
  const pgdlg = $("pgdlg") as HTMLDialogElement;
  let pend: { color?: string; image?: string; info?: { w: number; h: number } } = {};
  const swatches = $("pg-colors");
  for (const [name, c] of [["None", ""], ["White", "#ffffff"], ...COLORS] as [string, string][]) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pg-c";
    b.title = name;
    b.setAttribute("aria-label", name);
    b.dataset.color = c;
    if (c) b.style.setProperty("--c", c);
    b.onclick = () => { pend.color = c || undefined; pgShow(); };
    swatches.append(b);
  }
  const pgShow = () => {
    const slide = ($("pg-slide") as HTMLInputElement).checked, tpl = ($("pg-template") as HTMLInputElement).checked;
    $("pg-uses-set").hidden = tpl || ($("pg-uses") as HTMLSelectElement).options.length < 2;
    for (const b of swatches.querySelectorAll<HTMLButtonElement>("button")) b.setAttribute("aria-pressed", String((b.dataset.color || undefined) === pend.color));
    $("pg-pic-set").hidden = !slide;
    $("pg-nopic").hidden = !pend.image;
    $("pg-pic-on").textContent = pend.image ? "a picture covers the card" : "";
  };
  $("pg-slide").onchange = $("pg-template").onchange = pgShow;
  $("pageprops").onclick = () => {
    if (!doc) return;
    const p = pageOf(doc, pageIx);
    $("pg-title-set").hidden = !doc.pages?.length;
    ($("pg-title") as HTMLInputElement).value = p.title ?? "";
    ($("pg-slide") as HTMLInputElement).checked = !!p.slide;
    // (templates: a board with pages; this page one, or made from one of the others)
    const paged = !!doc.pages?.length;
    $("pg-tpl-set").hidden = !paged;
    ($("pg-template") as HTMLInputElement).checked = paged && !!p.template;
    const uses = $("pg-uses") as HTMLSelectElement, tpls = paged ? doc.pages!.map((q, k) => [q, k] as const).filter(([q, k]) => q.template && q.id && k !== pageIx) : [];
    uses.replaceChildren(new Option("No template", ""), ...tpls.map(([q, k]) => new Option(q.title || `Page ${k + 1}`, q.id!)));
    uses.value = p.uses && tpls.some(([q]) => q.id === p.uses) ? p.uses : "";
    pend = { color: p.background?.color, image: p.background?.image };
    pgShow();
    pgdlg.showModal();
  };
  $("pg-pic").onclick = () => {
    const input = Object.assign(document.createElement("input"), { type: "file", accept: "image/png,image/jpeg,image/gif,image/webp,image/svg+xml" });
    input.className = "sb-fileinput";
    input.style.cssText = "position:fixed;left:-9999px";
    input.onchange = async () => {
      input.remove();
      const f = input.files?.[0], p = f && (await prepare(f));
      if (!p) return;
      pend.image = await images.put(p.blob);
      pend.info = { w: p.w, h: p.h };
      pgShow();
    };
    for (const old of document.querySelectorAll("input.sb-fileinput")) old.remove();
    document.body.append(input);
    input.click();
  };
  $("pg-nopic").onclick = () => { pend.image = undefined; pgShow(); };
  $("pg-go").onclick = async (e) => {
    e.preventDefault();
    pgdlg.close();
    if (!inEdit()) return;
    const title = ($("pg-title") as HTMLInputElement).value.trim(), slide = ($("pg-slide") as HTMLInputElement).checked;
    const card = slide && !pageOf(doc!, pageIx).slide ? cardAround() : null;
    await editor.commit((d) => {
      const p = pageOf(d, pageIx);
      if (d.pages?.length) {
        p.title = title || undefined;
        const tpl = ($("pg-template") as HTMLInputElement).checked, uses = ($("pg-uses") as HTMLSelectElement).value;
        if (tpl) { p.template = true; p.id ??= "t" + Math.random().toString(36).slice(2, 8); delete p.uses; }
        else { delete p.template; if (uses) p.uses = uses; else delete p.uses; }
      }
      if (!slide) delete p.slide;
      else if (card) p.slide = card;
      const bg = { ...(pend.color ? { color: pend.color } : {}), ...(slide && pend.image ? { image: pend.image } : {}) };
      if (Object.keys(bg).length) p.background = bg;
      else delete p.background;
      if (slide && pend.image && pend.info) (d.images ??= {})[pend.image] = pend.info;
    });
  };
  // a new slide's card: 16:9, around what the page holds (or the view, on an empty page), with a margin
  function cardAround() {
    const b = board.bounds() ?? board.view(), m = Math.max(40, (b.x1 - b.x0) * 0.06);
    const bw = b.x1 - b.x0 + 2 * m, bh = b.y1 - b.y0 + 2 * m;
    const w = Math.round(Math.max(bw, (bh * 16) / 9)), h = Math.round((w * 9) / 16);
    return { x: Math.round((b.x0 + b.x1) / 2 - w / 2), y: Math.round((b.y0 + b.y1) / 2 - h / 2), w, h };
  }
  $("rmpage").onclick = async () => {
    if (!inEdit()) return;
    await editor.arriving();
    const p = pageOf(doc!, pageIx);
    if (pageCount(doc!) < 2 || (p.nodes?.length && !confirm(`Delete the page “${p.title || "Page " + (pageIx + 1)}” and everything on it? (Undo brings it back.)`))) return;
    // The last page keeps its id and title, so that another tab can tell which page was deleted;
    // the board's own canvas, whose id and title any tab makes again, is no page any more.
    await editor.commit((d) => {
      d.pages!.splice(pageIx, 1);
      // An existing page can also be called page-1. Only undo our own
      // promotion, and never replace an introduction added to the board.
      if (canvasPage && d.pages?.[0]?.id === canvasPage && d.intro === undefined) unpaged(d);
    });
    await page(Math.min(pageIx, pageCount(doc!) - 1));
  };
  $("download").onclick = async () => {
    const a = document.createElement("a");
    // (with its pictures)
    a.href = URL.createObjectURL(new Blob([await boardFileText(doc!, images)], { type: "application/json" }));
    a.download = fileName();
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  // Download JSON Canvas (canvas.ts): the board as it is laid out, each page
  // below the one before (a template's items on each page made from it, as
  // shown; CORR-00C-3); what a canvas has nothing like is said in the caption
  async function canvasText() {
    const d = await images.inline(doc!);
    const { canvas, left } = toCanvas(d, (i) => {
      const l = layout(pageView(d, i), measure), u = underlay(d, i, l, true);
      return { items: [...u.items, ...l.items], edges: [...u.edges, ...l.edges] };
    });
    return { text: JSON.stringify(canvas, null, "\t") + "\n", left: canvasLeftOut(left) };
  }
  $("canvas").onclick = async () => {
    if (!doc) return;
    try {
      const { text, left } = await canvasText();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      a.download = fileName().replace(/\.board\.json$/, ".canvas");
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      if (left) say(`Downloaded as JSON Canvas. Left out, as a canvas has nothing like them: ${left}.`);
    } catch (e) {
      fail(e);
    }
  };
  // Download as HTML: the board in one file (export.ts); a board with code
  // asks first whether the file carries Sagebrush (offline mode: every
  // language's runtime), and which version it runs
  const htmldlg = $("htmldlg") as HTMLDialogElement;
  // (the outputs it would carry, as they were when the dialog opened)
  let carried: CachedOutputs[] = [];
  $("html").onclick = async () => {
    if (!doc) return;
    if (!anyCode(doc)) return void downloadHtml(false);
    const size = host.exportPython?.(doc) ?? null;
    $("html-py-set").hidden = !size;
    ($("html-py") as HTMLInputElement).checked = false;
    $("html-size").textContent = size ? `(the file is about ${size} larger)` : "";
    carried = (await code?.carry().catch(() => [])) ?? [];
    const bytes = carried.reduce((s, e) => s + sizeOf(e.outputs), 0);
    $("html-out-set").hidden = !carried.length;
    ($("html-out") as HTMLInputElement).checked = true;
    $("html-out-size").textContent = `(${bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} kB` : `${(bytes / 1e6).toFixed(1)} MB`})`;
    for (const r of root.querySelectorAll<HTMLInputElement>("[data-sbb=htmlform] input[name=engine]")) r.checked = r.value === (doc.engine ?? "pinned");
    htmldlg.showModal();
  };
  $("html-go").onclick = async (e) => {
    e.preventDefault();
    const f = new FormData($("htmlform") as HTMLFormElement);
    htmldlg.close();
    // (which version it runs is the board's: kept in it)
    const use = f.get("engine") === "latest" ? "latest" : undefined;
    // (kept with the board in Edit only: in View, this download uses it, and the board is left as it is)
    if (editor.on && doc && use !== doc.engine) await editor.commit((d) => { if (use) d.engine = use; else delete d.engine; });
    // (the outputs as they are now: not as when the dialog opened, another board perhaps, CORR-2D0-1)
    await downloadHtml(f.get("python") === "on", f.get("outputs") === "on" && carried.length > 0, use ?? null);
  };
  /** The document to export and, with `outputs`, its slow items' outputs:
   * of the same moment, the notebook's code that of this document (else read
   * again), so a file never carries an output of code it doesn't have
   * (CORR-2D0-1, CORR-2BF-1). */
  async function toExport(outputs: boolean): Promise<{ d: BoardDoc; outputs: CachedOutputs[] }> {
    for (let i = 0; i < 5; i++) {
      const d = doc!;
      if (!outputs || !code) return { d, outputs: [] };
      const got = await code.carry({ mode: d.mode ?? "python", seed: d.seed, items: codeOrder(d) }).catch(() => []);
      if (got && doc === d) return { d, outputs: got };
      await new Promise((r) => setTimeout(r, 100));
    }
    return { d: doc!, outputs: [] };
  }
  // (`engine`: the version chosen for this download (null: the pinned one), whether or not it is kept in the board)
  async function downloadHtml(python: boolean, outputs = false, engine?: string | null) {
    if (!doc) return;
    try {
      const a = document.createElement("a");
      const x = await toExport(outputs);
      const d = engine === undefined ? x.d : engine ? { ...x.d, engine } : (({ engine: _e, ...rest }) => rest)(x.d);
      let carried = false, far: string | undefined;
      a.href = URL.createObjectURL(new Blob([await host.exportHtml!(await images.inline(d as BoardDoc), { python, outputs: x.outputs, carried: (site) => { carried = true; far = site; } })], { type: "text/html" }));
      a.download = fileName().replace(/\.board\.json$/, ".html");
      a.click();
      // (the app's engine not confirmed on sagebrush.space, unpublished or not checkable alike: the file carries it,
      // larger, so that its code runs; or this site's address is one a downloaded file can't fetch from)
      if (carried) { const size = host.exportPython?.(d as BoardDoc); say(`**Downloaded in offline mode${size ? ` (about ${size} larger)` : ""}:** ${far ? `a downloaded file can't fetch Sagebrush from this address (${far})` : "this app couldn't confirm that sagebrush.space has its version of Sagebrush"}, so the file carries it, and its code runs.`); }
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      fail(e);
    }
  }
  $("allzip").onclick = () => host.files?.exportAll?.();
  $("copyjson").onclick = async () => navigator.clipboard?.writeText(canonical(await images.inline(doc!)));
  async function openText(text: string, name?: string) {
    const d = boardFromText(text, name, (md) => { converted = md; });
    const bad = formatError(d);
    if (bad) throw new Error(bad);
    if (!isBoard(d)) throw new Error("not a board: a document needs nodes (or pages of them)");
    pageIx = 0;
    newOutputs(true);
    forgetAnswered();
    writtenHere = host.store?.writtenHere?.(false) ?? false;
    // (another document: what the last one was still drawing (a page, an
    // edit) not shown over it, its reader's moves dropped, as for a load;
    // the correctness review, on 3df6006)
    loadGen++;
    pageGen++;
    await editor.commit((cur) => { for (const k of Object.keys(cur)) delete (cur as any)[k]; Object.assign(cur, d); }, false, true, "page", "elsewhere");
    // (its own caption from its start: not the last document's intro and
    // tour, the welcome's on /board/, friction 7)
    step(-1, true);
    sayConverted();
  }
  function sayConverted() {
    if (!converted) return;
    say(converted);
    converted = "";
  }
  /** A notice in the caption, until the next edit. */
  function say(md: string | HTMLElement) {
    notice = md;
    $("tour").hidden = false;
    caption(notice, "");
  }
  // A file opened or dropped, as text: refused by its size, before it is
  // read, past FILE_MAX (HARD-36E-2)
  async function readFile(f: File): Promise<string> {
    if (f.size > FILE_MAX) throw new Error(`too large to open: ${Math.ceil(f.size / 2 ** 20)} MB (at most ${FILE_MAX / 2 ** 20} MB)`);
    return f.text();
  }
  const picker = $("openfile") as HTMLInputElement;
  $("open").onclick = () => picker.click();
  // (with the host's files: Upload's rule, design §3, any files, several)
  if (host.files?.upload) { picker.multiple = true; picker.removeAttribute("accept"); }
  // "Run this board's code": the person's consent, for a board brought in from a file (or a cell's own ▶)
  async function resumeCode() {
    if (!paused) return;
    const d = doc, gate = host.codeGate;
    if (gate && d) {
      // (the person's Run: this code, as it is now, approved; and not opened paused again for a stop)
      const order = codeOrder(d), cells = withPreviews(d, order, byPage), mode = d.mode ?? "python";
      const digest = await digestOf(cells, d, mode, d.seed ?? SEED);
      if (doc !== d || destroyed) return;
      if (!digest) return say("This board's code can't be approved here: it has parts this page doesn't know, and files can't be protected here.");
      if (approve(digest)) gate.approved?.();
      else { allowOnce(digest); say("Your approval of this code couldn't be kept in this browser: it runs now, in this page only."); }
      stoppedHere = false;
      if (gate.ref) clearStopped(gate.ref);
      shownDigest = digest;
      paused = false;
      $("runpaused").hidden = true;
      host.codeResumed?.();
      if (order.length || code || runnableOf(d)?.length) engine()?.sync(cells, mode, d.seed, digest).catch((e) => console.warn("board: code items:", e));
      return;
    }
    paused = false;
    $("runpaused").hidden = true;
    host.codeResumed?.();
    if (d) { const order = codeOrder(d); if (order.length) engine()?.sync(withPreviews(d, order, byPage), d.mode ?? "python", d.seed).catch((e) => console.warn("board: code items:", e)); }
  }
  $("runpaused").onclick = resumeCode;
  // ("Forget the approval of this code" (D6): shown where an approval is what lets it run, unconfined)
  $("menubtn").addEventListener("click", () => { $("forgetrun").hidden = !host.codeGate || confinedNow() || !shownDigest || !mayRun(shownDigest); });
  $("forgetrun").onclick = () => {
    if (!forget(shownDigest)) return say("The approval couldn't be forgotten in this browser.");
    host.codeGate?.approved?.();
    if (doc && !confinedNow()) holdCode("unconfined", codeOrder(doc).length > 0 || !!runnableOf(doc)?.length);
    say("This board's code waits for Run again.");
  };
  // (what is being written kept first, and kept by the host: else this board stays, nothing uploaded
  // and why said, as New board's (the correctness review's CORR-4B3-2))
  async function uploadToHost(files: File[]) {
    await editor.keepWriting();
    elsewhereNot("Not uploaded", async () => {
      const said = await host.files!.upload!(files, doc?.mode ?? "python");
      if (said && !destroyed) say(said);
    });
  }
  // (a file read while another document is loaded, by an agent or the
  // host: that one, newer, wins; the file, read too late, is not opened
  // over it)
  picker.onchange = async () => {
    const files = [...(picker.files ?? [])], f = files[0], g = loadGen;
    picker.value = "";
    if (!f) return;
    if (host.files?.upload) return uploadToHost(files);
    const text = await readFile(f).catch(fail);
    if (typeof text === "string" && g === loadGen && !destroyed) await openText(text, f.name).catch(fail);
  };
  // (files dropped on this board)
  on(root, "dragover", (e: DragEvent) => e.preventDefault());
  on(root, "drop", async (e: DragEvent) => {
    e.preventDefault();
    // pictures: added where they were dropped (in Edit); another file opens as a board
    const files = [...(e.dataTransfer?.files ?? [])];
    const pics = files.filter((f) => IMAGE_TYPES.test(f.type));
    if (pics.length) {
      if (!editor.on) editor.setOn(true);
      const w = board.toWorld(e.clientX, e.clientY);
      await editor.addImages(pics, w.x, w.y).catch(fail);
      return;
    }
    const f = files[0], g = loadGen;
    if (!f) return;
    if (host.files?.upload) return uploadToHost(files);
    const text = await readFile(f).catch(fail);
    if (typeof text === "string" && g === loadGen && !destroyed) await openText(text, f.name).catch(fail);
  });
  // Import Mermaid…: a flowchart pasted in
  const mmdlg = $("mmdlg") as HTMLDialogElement, mmtext = $("mmtext") as HTMLTextAreaElement;
  $("mermaid").onclick = () => { $("mmerr").textContent = ""; mmdlg.showModal(); mmtext.focus(); };
  $("mm-go").onclick = async (e) => {
    e.preventDefault();
    try {
      await openText(mmtext.value);
      mmdlg.close();
    } catch (err) {
      $("mmerr").textContent = String((err as Error)?.message ?? err);
    }
  };
  // (a board of its own, where the host keeps several: what is being written kept first)

  // (one that can't be kept: not gone to, this board staying, and why said)
  // (nor while what was written here isn't kept: kept now, or this board
  // stays, HARD-933-1)
  const elsewhereNot = (what: string, f: () => void | Promise<void>) => {
    if (unkept && doc && host.store) {
      try { host.store.save(doc); unkept = null; } catch (e: any) { return say(`**${what}:** this board isn't kept in this browser (${String(e?.message ?? e)}), so it stays open. Download it (File) to keep it.`); }
    }
    // (a host that makes the board elsewhere first, the workspace's: its failure said too)
    try { void Promise.resolve(f()).catch((e: any) => say(`**${what}:** ${String(e?.message ?? e)}.`)); } catch (e: any) { say(`**${what}:** ${String(e?.message ?? e)}.`); }
  };
  $("duplicate").onclick = async () => {
    await editor.keepWriting();
    if (doc) elsewhereNot("No copy made", () => host.duplicate!(doc!));
  };
  $("newboard").onclick = async () => {
    if (!host.newBoard) return emptyBoard();
    await editor.keepWriting();
    elsewhereNot("No new board made", () => host.newBoard!(doc?.mode ?? "python"));
  };
  // (the File menu's items that are the host's files: as New board's, what is being written kept first)
  $("newnotebook").onclick = async () => {
    await editor.keepWriting();
    elsewhereNot("No new notebook made", () => host.files!.newNotebook!(doc?.mode ?? "python"));
  };
  $("newfolder").onclick = () => elsewhereNot("No folder made", () => host.files!.newFolder!());
  const newLatex = root.querySelector<HTMLElement>('[data-sbb="newlatex"]');
  // (what is being written kept by the host's departure, which says so when it can't be: board/page.ts settled)
  if (newLatex) newLatex.onclick = () => elsewhereNot("No LaTeX document made", () => host.files!.newLatex!());
  $("openfiles").onclick = () => host.files?.open?.();
  $("deleteboard").onclick = async () => {
    await editor.keepWriting();
    elsewhereNot("Not moved to Trash", () => host.files!.delete!());
  };
  // (Rename…: the title, renamed where it is, in Edit)
  $("rename").onclick = () => { if (!editor.on) editBtn.click(); $("title").click(); };
  // (Ctrl+Alt+N a new notebook, Ctrl+O Open…: the File menu's keys, as on the notebook page; idle while a dialog
  //  or a panel is open over the board (Help, Account, Open…, Sync and storage…), whose menu the File menu isn't:
  //  the browser's own Open not run either, blocked as the key comes in, before the dialog's own keys see it)
  //  (a key typed into a field is the field's: AltGr, Ctrl+Alt to the browser, types letters, ń among them, and a
  //  field takes Ctrl+O as it would anywhere)
  const overBoard = () => !!document.querySelector("dialog[open], .sbfopen, .sbfprev");
  const typed = (e: KeyboardEvent) => e.getModifierState?.("AltGraph") || (e.target instanceof Element && !!e.target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])"));
  on(window, "keydown", (e: KeyboardEvent) => { if (fileMenuKey(e) && overBoard() && !typed(e)) e.preventDefault(); }, true);
  on(window, "keydown", (e: KeyboardEvent) => {
    const it = fileMenuKey(e);
    if (!it || overBoard()) return;
    const b = $("filemenu").querySelector<HTMLButtonElement>(`[data-item="${it}"]`);
    if (!b || b.disabled) return;
    e.preventDefault();
    b.click();
  });
  const emptyBoard = () => (newOutputs(true), (writtenHere = host.store?.writtenHere?.(true) ?? false), editor.commit((d) => {
    for (const k of Object.keys(d)) delete (d as any)[k];
    Object.assign(d, { title: "Untitled board", seed: [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join(""), nodes: [] });
    pageIx = 0;
  }, false, true, "page")).then(() => { if (!editor.on) editBtn.click(); });
  $("revert").onclick = async () => {
    if (!original || !inEdit()) return;
    pageIx = 0;
    newOutputs(true);
    writtenHere = host.store?.writtenHere?.(false) ?? false;
    await editor.commit((d) => { for (const k of Object.keys(d)) delete (d as any)[k]; Object.assign(d, JSON.parse(JSON.stringify(original))); }, false, true, undefined, "history");
    // (the original again: no edits of it are kept)
    host.store?.revert?.();
    board.focus(undefined, true);
  };
  // Print, or save as PDF: the sheets
  /** Sheets for printing: each page whole ("pages"), or each step of each
   * page's tour with its caption ("tour"; a page with no tour, whole). */
  function sheets(mode: "pages" | "tour" = "pages"): Sheet[] {
    const d = doc!, n = pageCount(d), out: Sheet[] = [];
    // (a template is no sheet of its own, unless all are; a page made from one has its items under its own)
    for (const i of shownPages(d)) {
      const v = pageView(d, i), own = layout(v, measure), under = underlay(d, i, own);
      const items = [...under.items, ...own.items], edges = [...under.edges, ...own.edges];
      const box = (ids?: string[]) => {
        const its = ids ? items.filter((it) => ids.includes(it.id)) : items;
        if (!its.length) return { x0: 0, y0: 0, x1: 400, y1: 300 };
        return { x0: Math.min(...its.map((it) => it.x)), y0: Math.min(...its.map((it) => it.y)), x1: Math.max(...its.map((it) => it.x + it.w)), y1: Math.max(...its.map((it) => it.y + it.h)) };
      };
      const title = d.pages?.length ? [d.title, pageOf(d, i).title || `Page ${i + 1}`].filter(Boolean).join(" — ") : d.title;
      // (a slide: its sheet is its card; and its backdrop under it all)
      const look = lookOf(d, i), sl = look.slide;
      const backdrop = sl || look.background ? { slide: sl, ...look.background } : undefined;
      const whole = sl ? { x0: sl.x, y0: sl.y, x1: sl.x + sl.w, y1: sl.y + sl.h } : box();
      const where = n > 1 ? `page ${i + 1} of ${n}` : "";
      const ss = mode === "tour" ? v.steps ?? [] : [];
      if (!ss.length || v.intro) out.push({ items, edges, box: whole, title, caption: mode === "tour" ? v.intro : undefined, folio: where, backdrop });
      ss.forEach((s, k) => out.push({ items, edges, box: box(typeof s.focus === "string" ? [s.focus] : s.focus), title, caption: s.say, folio: [where, `step ${k + 1} of ${ss.length}`].filter(Boolean).join(", "), backdrop }));
    }
    return out;
  }
  async function printBoard(o: PrintOptions & { mode?: "pages" | "tour"; dialog?: boolean } = {}) {
    if (!doc) return null;
    // (math typeset in sheets too)
    return printSheets(board, sheets(o.mode), { ...o, markdown: (s) => markdown(s, { pixels: docPixels, remote: writtenHere ? true : "click" }) });
  }
  const prdlg = $("prdlg") as HTMLDialogElement;
  $("print").onclick = () => {
    const d = doc!, tours = Array.from({ length: pageCount(d) }, (_, i) => pageView(d, i).steps?.length ?? 0).reduce((a, b) => a + b, 0);
    const n = pageCount(d);
    $("pr-pages-n").textContent = n > 1 ? `${n} pages, a sheet each` : "the whole board, on one sheet";
    ($("pr-tour") as HTMLInputElement).disabled = !tours;
    $("pr-tour-n").textContent = tours ? `${tours} steps, a sheet each with its caption (and a page's intro, with the whole page)` : "this board has no tour";
    if (!tours) ($("pr-pages") as HTMLInputElement).checked = true;
    prdlg.showModal();
  };
  $("pr-go").onclick = async (e) => {
    e.preventDefault();
    const f = new FormData($("prform") as HTMLFormElement);
    prdlg.close();
    await printBoard({ mode: f.get("mode") as "pages" | "tour", paper: f.get("paper") as "letter" | "a4", orientation: f.get("orient") as "landscape" | "portrait" });
  };
  // Present (⋯): a slideshow, the whole screen: each page (a slide's card,
  // fitted, the rest dark around it; or the page whole), then its tour's
  // steps, each step's words under it (not the page's intro: a slide's
  // speaker notes).  → Space PageDown next, ← PageUp back, Home End, Esc
  // leaves, the page, step and camera as they were.  Code items run as
  // ever: a slide is live.
  let presenting: { frames: { page: number; step: number }[]; i: number; fs?: boolean; asked?: boolean; was: { camera: Camera; page: number; at: number; editing: boolean; insets: typeof board.insets } } | null = null;
  let idle = 0;
  const prMask = $("pr-mask");
  async function present(on: boolean) {
    if (!doc || !!presenting === on) return;
    if (on) {
      const frames: { page: number; step: number }[] = [];
      // (a template is shown on the pages made from it, not on its own;
      // all templates: themselves, CORR-00C-2)
      for (const p of shownPages(doc)) {
        frames.push({ page: p, step: -1 });
        (pageView(doc, p).steps ?? []).forEach((_, k) => frames.push({ page: p, step: k }));
      }
      drawer?.close();
      presenting = { frames, i: 0, was: { camera: { ...board.camera }, page: pageIx, at, editing: editor.on, insets: { ...board.insets } } };
      editor.setOn(false);
      root.classList.add("sbb-present");
      for (const id of ["pr-bar", "pr-say"]) $(id).hidden = false;
      presenting.asked = !!root.requestFullscreen;
      root.requestFullscreen?.().catch(() => {});
      board.onRender = placeMask;
      wake();
      // (where it was: the frame of the page and step shown)
      const i = frames.findIndex((f) => f.page === pageIx && f.step === Math.max(-1, at));
      await showFrame(Math.max(0, i));
    } else {
      const was = presenting!.was;
      presenting = null;
      presentGen++;
      board.onRender = null;
      root.classList.remove("sbb-present");
      for (const id of ["pr-bar", "pr-say", "pr-mask"]) $(id).hidden = true;
      if (document.fullscreenElement === root) document.exitFullscreen?.().catch(() => {});
      if (was.page !== pageIx) await page(was.page);
      step(was.at, true);
      board.insets = was.insets;
      board.setCamera(was.camera);
      if (was.editing) editor.setOn(true);
    }
  }
  // (each move, and leaving, is a new generation: a move whose page took
  // a while to draw, overtaken by a later one, then does nothing more)
  let presentGen = 0;
  async function showFrame(i: number, now = false) {
    const P = presenting, g = ++presentGen;
    if (!P || !doc) return;
    const k = Math.max(0, Math.min(P.frames.length - 1, i)), f = P.frames[k];
    if (f.page !== pageIx) {
      // (the page drawn, not its whole view: the frame says where the camera goes)
      editor.clear();
      pageIx = f.page;
      if (!(await redraw()) || g !== presentGen || presenting !== P || !doc) return;
    }
    P.i = k;
    const v = pageView(doc, pageIx), s = lookOf(doc, pageIx).slide, st = f.step >= 0 ? v.steps?.[f.step] : undefined;
    at = f.step;
    board.insets = { top: 0, right: 0, bottom: 0, left: 0 };
    // (a slide's card fills the screen one way, the rest dark: letterboxed)
    const W = board.el.clientWidth, H = board.el.clientHeight;
    let cam: Camera | null = null;
    if (st) {
      const ids = typeof st.focus === "string" ? [st.focus] : st.focus, b = board.bounds(ids);
      if (b) cam = board.cameraFor(b.x0, b.y0, b.x1, b.y1, 2);
    } else if (s) {
      const z = Math.min(W / s.w, H / s.h);
      cam = { x: s.x - (W / z - s.w) / 2, y: s.y - (H / z - s.h) / 2, z };
    } else {
      const b = board.bounds();
      if (b) cam = board.cameraFor(b.x0, b.y0, b.x1, b.y1);
    }
    prMask.hidden = !s;
    if (cam) { if (now) board.setCamera(cam); else board.flyTo(cam, 350); }
    const say = $("pr-say");
    say.innerHTML = st?.say ? markdown(st.say, { pixels: docPixels, remote: writtenHere ? true : "click" }) : "";
    if (st?.say && board.typeset && hasMath(st.say)) board.typeset(say);
    say.hidden = !st?.say;
    $("pr-where").textContent = `${P.i + 1} / ${P.frames.length}`;
    ($("pr-prev") as HTMLButtonElement).disabled = P.i <= 0;
    ($("pr-next") as HTMLButtonElement).disabled = P.i >= P.frames.length - 1;
  }
  // (the dark around a slide's card: where the card is on the screen, as the camera moves)
  function placeMask() {
    const s = doc && presenting ? lookOf(doc, pageIx).slide : undefined;
    if (!s) return;
    const c = board.camera;
    Object.assign(prMask.style, { left: (s.x - c.x) * c.z + "px", top: (s.y - c.y) * c.z + "px", width: s.w * c.z + "px", height: s.h * c.z + "px" });
  }
  // (the controls fade while the pointer is still)
  function wake() {
    root.classList.remove("sbb-idle");
    clearTimeout(idle);
    idle = window.setTimeout(() => root.classList.add("sbb-idle"), 2500);
  }
  $("present").onclick = () => present(true).catch(fail);
  $("pr-prev").onclick = () => showFrame((presenting?.i ?? 0) - 1).catch(fail);
  $("pr-next").onclick = () => showFrame((presenting?.i ?? 0) + 1).catch(fail);
  $("pr-exit").onclick = () => present(false).catch(fail);
  on(root, "pointermove", () => { if (presenting) wake(); });
  // (and with any pointer put down, a finger's tap too; a tap on a control
  // faded out only brings them back, it does not press it unseen)
  let woken = false;
  on(root, "pointerdown", (e: PointerEvent) => {
    if (!presenting) return;
    woken = root.classList.contains("sbb-idle") && !!(e.target as Element).closest?.("[data-sbb=pr-bar]");
    wake();
  }, true);
  on($("pr-bar"), "click", (e: MouseEvent) => { if (woken) { woken = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  // (the board's size changed: full screen, a phone turned: the frame fitted
  // again, once the board has its new size: a window's resize comes first,
  // and a camera fitted then is fitted to the old one)
  board.onResize = () => { if (presenting) showFrame(presenting.i, true).catch(fail); drawer?.layout(); };
  // (leaving the full screen a presentation entered, by the browser's own Esc
  // say, leaves Present; an Esc that left Present itself has left full screen
  // too: nothing more happens; full screen granted once Present was left is left)
  on(document, "fullscreenchange", () => {
    const full = document.fullscreenElement === root;
    if (!presenting) { if (full) document.exitFullscreen?.().catch(() => {}); return; }
    // (one granted late, asked for by an earlier presentation, when this one could not ask: left)
    if (full && !presenting.asked) return void document.exitFullscreen?.().catch(() => {});
    if (full) presenting.fs = true;
    else if (presenting.fs) return void present(false).catch(fail);
    requestAnimationFrame(() => presenting && showFrame(presenting.i, true).catch(fail));
  });
  on(window, "keydown", (e: KeyboardEvent) => {
    if (!presenting || !mine() || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey || e.altKey) return;
    const i = presenting.i, k = e.key;
    if (k === "ArrowRight" || k === " " || k === "PageDown" || k === "Enter") showFrame(i + 1).catch(fail);
    else if (k === "ArrowLeft" || k === "PageUp" || k === "Backspace") showFrame(i - 1).catch(fail);
    else if (k === "Home") showFrame(0).catch(fail);
    else if (k === "End") showFrame(presenting.frames.length - 1).catch(fail);
    else if (k === "Escape") present(false).catch(fail);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);

  // (⌘P prints the sheets, not the screen)
  on(window, "keydown", (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "p" && doc && mine()) { e.preventDefault(); $("print").click(); }
  });
  // (⌘S downloads the board as one HTML file, as ⋯ Download as HTML does,
  // not the page (William); what is being written in a note is kept first.
  // Seen before a field's own keys; with a dialog open, nothing more)
  on(window, "keydown", async (e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s" || !doc || !mine() || !host.exportHtml || host.saveKey === false) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (root.querySelector("dialog[open]")) return;
    await editor.keepWriting();
    $("html").click();
  }, true);

  // Find (Ctrl/Cmd+F, William): a small bar over the board, searching what
  // its items say as written, in the document (find.ts); Enter and
  // Shift+Enter go to the next and the previous item that says it, on its
  // page, in view, outlined, the words marked; Esc closes it
  const findBar = $("find"), findQ = $("findq") as HTMLInputElement;
  let found: FindEntry[] = [], foundAt = -1, findGen = 0;
  // (this board's own part of the page's highlight: gone with it)
  const findOwner = {};
  offs.push(() => setFindRanges(findOwner, null));
  const indexes = new WeakMap<BoardDoc, FindEntry[]>();
  const findDoc = () => viewing ?? doc;
  const index = () => { const d = findDoc()!; let x = indexes.get(d); if (!x) indexes.set(d, (x = findIndex(d))); return x; };
  // (under the top bar, or under the Edit toolbar when it shows)
  function placeFind() {
    if (findBar.hidden) return;
    const tb = root.querySelector(".board-toolbar:not([hidden])")?.getBoundingClientRect();
    findBar.style.top = tb?.height ? `${Math.round(tb.bottom - root.getBoundingClientRect().top + 6)}px` : "";
  }
  function openFind() {
    findBar.hidden = false;
    placeFind();
    findQ.focus();
    findQ.select();
  }
  function closeFind() {
    findBar.hidden = true;
    forgetFound();
  }
  // (no match: none counted, outlined or marked, and a mark still coming dropped)
  function forgetFound() {
    found = [];
    foundAt = -1;
    findGen++;
    unmark();
  }
  function unmark() {
    board.setFound(null);
    setFindRanges(findOwner, null);
  }
  // (as it is typed: the first item on the page shown or after it, else the first)
  function findNow() {
    if (!findDoc()) return;
    found = findIn(index(), findQ.value);
    foundAt = found.length ? Math.max(0, found.findIndex((e) => e.page >= pageIx)) : -1;
    showFound().catch(fail);
  }
  // (the next or the previous, from the one shown, by its page and id, ids
  // being unique only on a page; the document may have changed since, CORR-8CE-1)
  function findStep(dir: 1 | -1) {
    if (!findDoc()) return;
    const was = found[foundAt];
    found = findIn(index(), findQ.value);
    const k = was ? found.findIndex((e) => e.id === was.id && e.page === was.page) : -1;
    foundAt = !found.length ? -1 : k < 0 ? (dir > 0 ? 0 : found.length - 1) : (k + dir + found.length) % found.length;
    showFound().catch(fail);
  }
  async function showFound() {
    const g = ++findGen, e = found[foundAt];
    $("findn").textContent = !findQ.value ? "" : found.length ? `${foundAt + 1} of ${found.length}` : "No matches";
    findBar.classList.toggle("none", !!findQ.value && !found.length);
    if (!e) return unmark();
    if (e.page !== pageIx) await page(e.page);
    if (g !== findGen || !board.item(e.id)) return;
    board.setFound(e.id);
    revealFound(e.id);
    markFound(e.id, g);
  }
  // In view, below the bars, at the zoom it is (or close enough to read):
  // the board moves only if the item is not wholly in view.
  function revealFound(id: string) {
    const b = board.bounds([id]);
    if (!b) return;
    const c = board.camera, i = board.insets, W = board.el.clientWidth, H = board.el.clientHeight;
    const top = Math.max(i.top, findBar.getBoundingClientRect().bottom - board.el.getBoundingClientRect().top) + 8, bottom = H - i.bottom - 8;
    const z = c.z >= 0.5 ? c.z : Math.min(1, board.cameraFor(b.x0, b.y0, b.x1, b.y1, 1).z);
    const sx = (x: number) => (x - c.x) * c.z, sy = (y: number) => (y - c.y) * c.z;
    if (z === c.z && sx(b.x0) >= i.left && sx(b.x1) <= W - i.right && sy(b.y0) >= top && sy(b.y1) <= bottom) return;
    const y = (b.y1 - b.y0) * z <= bottom - top ? (b.y0 + b.y1) / 2 - (top + bottom) / 2 / z : b.y0 - top / z;
    board.flyTo({ x: (b.x0 + b.x1) / 2 - (i.left + (W - i.left - i.right) / 2) / z, y, z });
  }
  // (its words marked, once it is mounted; not where a browser has no highlights)
  function markFound(id: string, g: number, tries = 60) {
    const reg = (CSS as any).highlights, H = (globalThis as any).Highlight;
    if (!reg || !H || g !== findGen) return;
    const el = board.element(id);
    if (!el) { if (tries > 0) requestAnimationFrame(() => markFound(id, g, tries - 1)); return; }
    setFindRanges(findOwner, textRanges(el, findQ.value));
  }
  on(window, "keydown", (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f" && doc && mine() && !presenting) {
      e.preventDefault();
      e.stopImmediatePropagation();
      openFind();
    // (an open menu's Escape, with the focus in it or on its button, is the menu's: it closes first, Find stays; with
    //  the focus in Find, Escape closes Find, and a menu left open stays so)
    } else if (e.key === "Escape" && !findBar.hidden && mine() && (e.target === findQ || !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) && !board.editing && !root.querySelector("dialog[open]") && !inOpenMenu(e.target)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeFind();
    }
  }, true);
  findQ.addEventListener("input", findNow);
  findQ.addEventListener("keydown", (e) => {
    // (the board's keys are not for this field)
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); findStep(e.shiftKey ? -1 : 1); }
  });
  $("findprev").onclick = () => findStep(-1);
  $("findnext").onclick = () => findStep(1);
  $("findx").onclick = closeFind;

  function outputs() {
    return doc ? codeOrder(doc).map(({ id, code: src }) => ({ id, code: src, state: code?.state(id) ?? "", output: code?.text(id) ?? "" })) : [];
  }

  // Measure frames while the camera moves along `path` (one camera per frame):
  // the intervals between frames and the time render() takes in each.
  async function bench(path: Camera[]) {
    const intervals: number[] = [], work: number[] = [];
    let last = performance.now();
    for (const c of path) {
      await new Promise<void>((r) => requestAnimationFrame(() => {
        const t0 = performance.now();
        board.setCamera(c);
        board.render();
        work.push(performance.now() - t0);
        intervals.push(t0 - last);
        last = t0;
        r();
      }));
    }
    const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
    return {
      frames: path.length,
      interval: { p50: pct(intervals, 0.5), p95: pct(intervals, 0.95), max: Math.max(...intervals) },
      work: { p50: pct(work, 0.5), p95: pct(work, 0.95), max: Math.max(...work) },
      mounted: board.stats.mounted, mounts: board.stats.mounts, drawn: board.stats.drawn,
    };
  }
  // TimeTravel: the host's history (none: no TimeTravel), asked for the first
  // time it is needed: the first edit, or the menu's TimeTravel.
  let boardHistory: BoardTimeTravel | null = null;
  let historyReady: Promise<BoardTimeTravel | null> | null = null;
  // (the history before, being forgotten: the next one opens once it is)
  let historyGone: Promise<unknown> = Promise.resolve();
  // (each document shown its generation: an open finishing after another
  // document was shown is not the board's history; the one replacing it
  // records into it what was its, and closes it, CORR-CA3-2)
  let historyGen = 0, historyShut = false;
  function timeTravel(): Promise<BoardTimeTravel | null> {
    if (!host.history || historyShut) return Promise.resolve(null);
    if (historyReady) return historyReady;
    const g = historyGen;
    return (historyReady = historyGone.then(() => host.history!(docId)).then((h) => {
      if (g !== historyGen) return h;
      h?.on(() => { if (!$("tt").hidden) ttUpdate(); });
      return (boardHistory = h);
    }, (e) => {
      console.warn("board: TimeTravel:", e);
      return null;
    }));
  }
  // Another document is shown: its own history, opened when it is next
  // needed; the one before closed, and the versions of the document it
  // replaced (`forget`, its name) dropped, whether its history was opened
  // or not (CORR-F75-1: after a reload it is opened only when needed)
  function newHistory(forget?: string | null) {
    closeTimeTravel(false);
    const old = historyReady;
    historyGen++;
    historyReady = null;
    boardHistory = null;
    remembered = false;
    replaced = doc;
    // (the versions it was yet to record: the one before's, recorded there before it is closed)
    const pending = toRecord.splice(0), from = recordedFrom;
    // (the next history's first version made from the board shown now: what this page has of it, never its head,
    // which another page may have moved meanwhile)
    recordedFrom = doc;
    historyGone = Promise.all([historyGone, old?.then((h) => { if (h) { let base = from; for (const d of pending) { h.record(d, base ?? h.docOfHead?.() ?? { noVersions: true }); base = d; } } h?.close?.(); })])
      .then(() => (forget !== undefined ? host.dropHistory?.(forget) : undefined))
      .catch((e) => console.warn("board: TimeTravel:", e));
  }
  // Keep the board as a version (and, the first time, the board as it was
  // before this change, if the history does not have it yet: not the
  // document it replaced, New board, Open…, Revert, which was another's).
  let remembered = false, replaced: BoardDoc | null = null;
  // (recorded once the edit is drawn, not before: a large board's version
  // is a moment's work, its first one, the whole board, longer; in order,
  // and at once when the history is read)
  let toRecord: BoardDoc[] = [], recordFrame = 0;
  // (the board each version is made from, exactly: the one shown when the history began (newHistory), then each one
  // recorded; none (no board yet): the history's head.  A version not kept (`record` answers null: a host's history
  // with no merge, over a head another page moved) leaves the base where it was, and is said once on the page)
  let recordedFrom: BoardDoc | null = null, recordSkipSaid = false;
  const recordOne = (h: BoardTimeTravel, d: BoardDoc) => {
    // (a version not kept: answered as such ({notKept}), or a merge refused (thrown); the history (re)opening
    // ({pending}): nothing said, the base where it was, so the next version has this change too; null is "nothing
    // changed")
    let notKept = false, pending = false;
    try { const r = h.record(d, recordedFrom ?? h.docOfHead?.() ?? { noVersions: true }) as { notKept?: boolean; pending?: boolean } | null; notKept = !!r?.notKept; pending = !!r?.pending; } catch (e) { notKept = true; console.warn("board: TimeTravel:", e); }
    if (pending) return;
    if (notKept) {
      if (!recordSkipSaid) { recordSkipSaid = true; fail(new Error("TimeTravel stopped keeping this board's versions: it changed in another tab. Reload this page to keep them again")); }
      return;
    }
    recordedFrom = d;
  };
  function remember(prev?: BoardDoc | null, between?: BoardDoc) {
    if (host.noVersions?.()) return;
    if (!remembered && prev && prev !== replaced) toRecord.push(prev);
    remembered = true;
    if (between) toRecord.push(between);
    if (doc) toRecord.push(doc);
    if (!recordFrame) recordFrame = requestAnimationFrame(() => setTimeout(() => { recordFrame = 0; if (toRecord.length) recordNow().catch((e) => console.warn("board: TimeTravel:", e)); }, 0));
  }
  // The versions waiting, recorded: taken with their history (the
  // document's as it is now) before anything is waited for (CORR-CA3-1)
  function recordNow(): Promise<BoardTimeTravel | null> {
    const list = toRecord.splice(0), ready = timeTravel();
    return ready.then((h) => { if (h) for (const d of list) recordOne(h, d); return h; });
  }
  // (and when the page goes away or out of sight: recorded, CORR-CA3-3)
  const recordPending = () => { if (toRecord.length) recordNow().catch((e) => console.warn("board: TimeTravel:", e)); };
  on(window, "pagehide", recordPending);
  on(document, "visibilitychange", () => { if (document.visibilityState === "hidden") recordPending(); });
  // (the history of the document shown, its versions recorded; another shown meanwhile: its)
  async function currentHistory(): Promise<BoardTimeTravel | null> {
    for (;;) {
      const g = historyGen, h = await recordNow();
      if (g === historyGen) return h;
    }
  }
  // The bar: a slider over the versions (the newest at the right), when, Revert, ✕.
  let viewing: BoardDoc | null = null;
  let liveCode: Board["code"] = null;
  const slider = $("ttslider") as HTMLInputElement;
  let ttSince = false, ttPage: { at: number; id: string } | null = null;
  async function openTimeTravel() {
    const g = historyGen;
    const h = await recordNow();
    // (another document shown meanwhile: nothing more, CORR-CA3-2)
    if (g !== historyGen || destroyed) return;
    if (!h || !doc) { fail(new Error("TimeTravel is not available here (it keeps its history in this browser's storage)")); return; }
    drawer?.close();
    // (not on a page that keeps nothing: its versions are looked at, what is on it now is none)
    if (!host.noVersions?.()) { recordOne(h, doc); remembered = true; }
    editor.setOn(false);
    $("tour").hidden = true;
    $("tt").hidden = false;
    // (code is shown, not run: the live outputs are the board's as it is now)
    liveCode = board.code;
    board.setCode(null);
    ttSince = false;
    slider.max = String(h.versions().length - 1);
    slider.value = slider.max;
    ttUpdate();
    slider.focus();
  }
  function ttUpdate() {
    const vs = boardHistory?.versions() ?? [];
    const atEnd = slider.value === slider.max;
    slider.max = String(Math.max(0, vs.length - 1));
    if (atEnd) slider.value = slider.max;
    const i = Number(slider.value), v = vs[i];
    if (!v) return;
    $("ttwhen").textContent = `Version ${i + 1} of ${vs.length} · ${new Date(v.ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` + (ttSince && i < vs.length - 1 ? " · the board has changed meanwhile" : "");
    ($("ttrevert") as HTMLButtonElement).disabled = i === vs.length - 1;
    viewing = boardHistory!.docAt(v.time);
    // (a version being looked at: its questions shown, not answered, CORR-448-3)
    board.onAnswer = null;
    board.onCheck = null;
    redraw().catch(fail);
  }
  /** Close the bar: the board as it is again (`now`: drawn at once). */
  function closeTimeTravel(now = true) {
    if ($("tt").hidden) return;
    $("tt").hidden = true;
    viewing = null;
    const i = ttPage?.at === pageIx ? doc?.pages?.findIndex((p) => p.id === ttPage!.id) ?? -1 : -1;
    if (i >= 0) pageIx = i;
    ttPage = null;
    board.onAnswer = answer;
    board.onCheck = checked;
    if (liveCode) board.setCode(liveCode);
    liveCode = null;
    if (now) redraw().catch(fail);
  }
  let ttFrame = 0;
  slider.oninput = () => { if (!ttFrame) ttFrame = requestAnimationFrame(() => { ttFrame = 0; ttUpdate(); }); };
  $("timetravel").onclick = () => openTimeTravel();
  $("ttclose").onclick = () => closeTimeTravel();
  $("ttrevert").onclick = async () => {
    const v = viewing;
    if (!v) return;
    closeTimeTravel(false);
    if (!inEdit()) return;
    // (an edit like any other: undoable, and a version itself; the toolbar's tools are a setting, left as they are)
    editor.takingBack = true;
    try {
      await editor.commit((d) => { const tools = d.tools; for (const k of Object.keys(d)) delete (d as any)[k]; Object.assign(d, JSON.parse(JSON.stringify(v))); if (tools) d.tools = tools; else delete d.tools; }, false, true, undefined, "history");
    } finally { editor.takingBack = false; }
  };
  on(window, "keydown", (e: KeyboardEvent) => { if (e.key === "Escape" && !$("tt").hidden && mine()) { e.preventDefault(); e.stopImmediatePropagation(); closeTimeTravel(); } }, true);
  $("timetravel").hidden = !host.history;

  return {
    board,
    bench,
    /** Settled once the document the page opened with is shown, or none was to come, or it couldn't be. */
    opened: Promise.resolve(opened),
    /** What is being written where it is, ended and kept in the document (the host saves it): before
     * the host leaves the board, whichever way (the correctness review's CORR-BCD-1). */
    keepWriting: () => editor.keepAll(),
    writing: () => editor.writing,
    noteChanged: () => editor.noteChanged,
    /** What was typed in notes left by now, told to be kept with the document, if it is. */
    typedSaved,
    /** Its code's interpreters (codes.ts), and a Stop for what runs in them. */
    kernel: () => code?.kernel() ?? "",
    stop: () => code?.interrupt(),
    /** Whether a change made here hasn't been given to the host to save yet. */
    unkept: () => editor.unkept,
    /** Nothing written or changed by the person while the page makes where it goes (the correctness review's CORR-134-1). */
    freeze: (on: boolean) => editor.holdForLeaving(on),
    /** The board's title made `t` if it is `was` (its file renamed by the
     * page, CORR-0B0-2): saved as a change of this page's, not a step to undo. */
    retitle: (t: string, was: string) => (doc && (doc.title ?? "") === was ? editor.commit((d) => { d.title = t; }, false, false, "page", "elsewhere") : Promise.resolve(null)),
    /** Unmount: what is being written is kept first; then nothing of the
     * board is left (its listeners and effects, the code engine and its
     * interpreter, TimeTravel's history, its elements; its stylesheet with
     * the last board on the page). */
    async destroy() {
      // (first, at once: whatever is waiting draws nothing more, CORR-C08-1;
      // what is being written is still kept, saved though not drawn; Find's
      // mark still coming dropped, F33)
      destroyed = true;
      globalThis.removeEventListener?.("pagehide", onPageHide);
      board.onItemClick = null;
      board.cancelClick();
      findGen++;
      presenting = null;
      presentGen++;
      routingGen++;
      await editor.destroy();
      for (const f of offs.splice(0)) f();
      drawer?.destroy();
      drawer = null;
      toolbar.destroy();
      pen.destroy();
      code?.close();
      code = null;
      // (the versions waiting, recorded first, CORR-CA3-3)
      cancelAnimationFrame(recordFrame);
      if (toRecord.length) await recordNow().catch((e) => console.warn("board: TimeTravel:", e));
      // (and the history closed, one still opening too, once it is: not the
      // board's, nor listened to, CORR-54B-1)
      historyShut = true;
      const last = historyReady;
      historyGen++;
      historyReady = null;
      boardHistory = null;
      last?.then((h) => h?.close?.(), () => {});
      cancelAnimationFrame(relayoutFrame);
      clearTimeout(idle);
      presenting = null;
      presentGen++; // (no more of Present's moves)
      cancelAnimationFrame(ttFrame);
      routingGen++; // (no more routing)
      keptView?.stop();
      board.destroy();
      // (what it put in the page: printed sheets, a file chooser left open)
      document.getElementById("board-print")?.remove();
      for (const i of document.querySelectorAll("input.sb-fileinput")) i.remove();
      root.replaceChildren();
      root.classList.remove("sbb");
      if (--mounted === 0) document.querySelector("style[data-sbb-css]")?.remove();
    },
    agent: {
      /** Show a board document (see web/board/doc.ts); resolves when it is laid out. */
      load,
      /** Which Sagebrush runs this board's code: { version, build, engine } (any of them; null when the host does not say). */
      engine: () => versionOf(),
      /** Fly to these item ids (all items when none). */
      focus: (ids?: string[]) => board.focus(ids),
      /** Go to step n of the tour (0-based; -1 for the whole board). */
      step,
      /** A Mermaid flowchart (or Markdown with some) as a board document, to load(), or to edit first. */
      fromMermaid: (text: string) => boardFromText(text),
      /** The board as one self-contained HTML file (its text); with `outputs`, carrying its slow items' outputs. */
      exportHtml: async (o?: { python?: boolean; outputs?: boolean }) => {
        const x = await toExport(!!o?.outputs);
        return host.exportHtml!(await images.inline(x.d), { python: o?.python, outputs: x.outputs });
      },
      /** the document as a file carries it: with its pictures (data: URLs) */
      portable: () => images.inline(doc!),
      /** the board's file (foo.board.json), as Download JSON writes it */
      json: async () => boardFileText(doc!, images),
      /** the board as a JSON Canvas (Download JSON Canvas), and what that left out, in words */
      canvas: () => canvasText(),
      /** the page shown as a Mermaid flowchart (with `all`, every page, as Markdown), and what that left out, in words */
      mermaid: (o?: { all?: boolean }) => (doc ? (o?.all ? toMermaidMarkdown(doc) : toMermaid(doc, pageIx)) : null),
      /** Code items slower than this from root (ms; default 10 s) keep a preview of their output in the document (design/outputs.md). */
      setPreviewThreshold(ms: number) { const c = engine(); if (c && Number.isFinite(ms) && ms >= 0) c.previewMs = ms; },
      /** each code item's output key, time from root, and whether a widget moved since it ran (design/outputs.md) */
      outputKeys: async () => (await engine()?.outputKeys()) ?? null,
      /** Show page n (0-based). */
      page,
      /** Lay out the sheets to print (mode "pages" or "tour"; paper "letter" or "a4"; orientation) and open the print dialog, unless dialog: false. */
      /** Present (a slideshow): on or off; the frame shown, and how many */
      present: async (on = true) => { await present(on); return presenting ? { frame: presenting.i, of: presenting.frames.length } : null; },
      print: async (o: PrintOptions & { mode?: "pages" | "tour"; dialog?: boolean } = {}) => { const r = await printBoard(o); return r?.querySelectorAll(".pr-sheet").length ?? 0; },
      /** The document, the tour's step, the camera, and the laid out items' boxes. */
      snapshot: () => ({ doc, page: pageIx, pages: doc ? pageCount(doc) : 0, step: at, camera: board.camera, view: board.view(), items: placed, routed, edges: board.edgeList().map(({ id, from, to, points, label, lx, ly, src }) => ({ id, from, to, points, label, lx, ly, src })), selectedEdge: board.selectedEdge }),
      /** Resolves once the store's document, the one the page opened with, is shown (or none was to come): true if it was. */
      opened: async () => !!opened && (await opened.then(() => doc !== null)),
      /** Change the document (undoable, as an edit): f gets a copy to modify. (An agent's edit: it approves no code.) */
      edit: (f: (d: BoardDoc) => void) => editor.commit(f, false, true, "page", "elsewhere"),
      /** (tests only, on a loopback page: an edit as the person's own in Edit, which carries its code's approval) */
      ...(/^(127\.0\.0\.1|localhost)$/.test(globalThis.location?.hostname ?? "") ? { personEditForTests: (f: (d: BoardDoc) => void) => editor.commit(f) } : {}),
      /** Run code items (all when none are given), then what depends on them; resolves to outputs(). */
      run: async (ids?: string[]) => {
        const decision = gating;
        await decision;
        const c = code;
        if (c) await c.idle();
        if (c && decision === gating && !paused && !destroyed) await (ids ? c.run(ids) : c.runAll());
        return outputs();
      },
      /** Code items in reading order: their state ("" when up to date, or queued, running, stale, error, cancelled) and output as text, after what was asked for has run. */
      outputs: async () => { await gating; await code?.idle(); return outputs(); },
      /** Turn Edit mode on or off. */
      editing: (on: boolean) => editor.setOn(on),
      /** TimeTravel: the versions kept in this browser, oldest first ({index, ms}). */
      versions: async () => (await currentHistory())?.versions().map(({ index, ms }) => ({ index, ms })) ?? [],
      /** The board at version i (a document, as load() takes it). */
      version: async (i: number) => { const h = await currentHistory(), v = h?.versions()[i]; return v ? h!.docAt(v.time) : null; },
    },
  };
}
