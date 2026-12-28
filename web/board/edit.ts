// Editing a board (Edit mode on the board page): drag notes and groups
// (into another group, or out of one, by letting go there), double-click to
// write a note (or, on the background, to add one), shift-drag from one note
// to another to connect them; click an edge to select it, double-click it
// (or Enter) for its label, arrowheads and line; Delete, undo and redo.
// Every change is a change to the document (web/board/doc.ts), laid out
// again: a moved item, and the others in its group, keep the positions they
// have (x and y), so nothing else moves; "Tidy" forgets them all.

import { effect, signal } from "@preact/signals-core";
import { INK, type Board, type InkStyle, type Item } from "./board";
import { answerProblem, ASK_LIMITS } from "./ask";
import { getOwn, setOwn, inkNode, isNote, paged, pageOf, STICKER_SIZE, GROUP_PAD, ITEM_GAP, type AskAnswer, type BoardDoc, type BoardPage, type DocEdge, type DocGroup, type DocNode, type DocNote } from "./doc";
import { EMOJI } from "./stickers";
import { ONLY_PICTURES, PICTURE_GONE, prepare, type ImageStore, type ImageInfo } from "./images";
import { InPlace, type InPlaceHost } from "./inplace";
import type { DocEntry } from "../docsearch";
import { answerOnly } from "./answer-only";
import { carry, takeIn } from "./take";
import { canon } from "./merge";
import { Typing, type Going } from "./typing";
import { pageId, type TypedCode } from "./typed-code";
import { SharedText, type Texts } from "./shared-text";

interface Found { node: DocNode; parent: DocGroup | null; siblings: DocNode[] }

/** Whether a key is a menu's, not the board's: the focus in an open menu (the account's, File, More), whose keys run
 * and move among its items; or Enter or Space on a button opening a menu or a dialog, which it presses. A closed
 * menu's button keeping the focus leaves the other keys the board's: a note clicked then takes its arrows. */
export function menuKey(e: Event): boolean {
  const t = e.target instanceof Element ? e.target : null;
  if (!t) return false;
  if (t.closest('[role="menu"]:not([hidden]), .menu:not([hidden])')) return true;
  // (the button of a menu that is open, the focus left on it: its keys are the menu's until it closes (PageDown
  //  doesn't turn the page behind File))
  const opener = t.closest("[aria-haspopup]");
  if (opener?.parentElement?.querySelector(':scope > [role="menu"]:not([hidden]), :scope > .menu:not([hidden])')) return true;
  return e instanceof KeyboardEvent && (e.key === "Enter" || e.key === " ") && !!opener;
}
/** Whether a key is a focused control's own: plain Enter or Space on a button, link, select or menu item in a panel
 * or menu (Submit's panel, say) presses it, never the selected note's editor (its Close closes the panel).  A bar's
 * button that kept the focus after a note was clicked leaves the board its keys (Enter opens the note, Alt+Enter adds
 * one below it), as before. */
export function controlKey(e: KeyboardEvent): boolean {
  const t = e.target instanceof Element ? e.target : null;
  if (!t || (e.key !== "Enter" && e.key !== " ") || e.altKey || e.ctrlKey || e.metaKey) return false;
  // (Space presses buttons and the like, never a link)
  const pressed = e.key === " " ? 'button, select, summary, [role="button"], [role="menuitem"]' : 'button, a[href], select, summary, [role="button"], [role="menuitem"]';
  return !!t.closest(pressed) && !!t.closest('[role="dialog"], dialog, [role="menu"], .menu');
}
export function find(doc: BoardDoc | BoardPage, id: string): Found | null {
  const walk = (list: DocNode[], parent: DocGroup | null): Found | null => {
    for (const n of list) {
      if (n.id === id) return { node: n, parent, siblings: list };
      if (n.kind === "group") {
        const f = walk(n.children, n);
        if (f) return f;
      }
    }
    return null;
  };
  return walk(doc.nodes ?? [], null);
}

function ids(n: DocNode): string[] {
  return n.kind === "group" ? [n.id, ...n.children.flatMap(ids)] : [n.id];
}

/** A copy of the document without positions (automatic layout again). */
export function tidy<T extends BoardDoc | BoardPage>(doc: T): T {
  const strip = (n: DocNode): DocNode => {
    const { x: _x, y: _y, ...rest } = n as any;
    return rest.kind === "group" ? { ...rest, children: rest.children.map(strip) } : rest;
  };
  return { ...doc, nodes: (doc.nodes ?? []).map(strip) };
}

export type EditSource = "person" | "elsewhere" | "history";

type Step = { doc: string; at: number };
/** Something being written (a note, an arrow's label, the title): its undo step, once it has one, which what it keeps next
 * joins while no other step came after it. */
export type Visit = { step?: Step };
/** A field, or an item's, open here while others may write it too. */
export interface Open {
  texts: Texts;
  /** what it is of, in a document made of the one shown, whose page that is given: null: it isn't there */
  of(d: BoardDoc, page: BoardPage): any;
  /** …all it might be, in one made elsewhere */
  any(d: BoardDoc, page: BoardPage): any[];
  /** gone from what comes from elsewhere, with something typed in it: put back into `d` (none: it's the caller's to do) */
  back?(d: BoardDoc, page: BoardPage, was: BoardPage): any;
  /** what came from elsewhere is shown, with this in it */
  shown?(d: BoardDoc): void;
}
const put = (n: any, k: string, v: unknown) => { if (v === undefined || v === "" && k !== "code") delete n[k]; else n[k] = v; };

export class Editor {
  /** Edit mode (the toolbar shows while it is on) */
  readonly editing = signal(false);
  /** connecting by taps (the toolbar's Connect, for touch screens too): a
   * note tapped, then another, makes an edge between them */
  readonly connecting = signal(false);
  /** the Select tool: a drag on the background draws a rectangle selecting what it holds (no shift needed; Space-drag pans) */
  readonly selecting = signal(false);
  /** the Draw tool: a drag draws a stroke, in the pen's style (the pen row: pen.ts; Space-drag pans) */
  readonly drawing = signal(false);
  /** the Erase tool: a drag removes the strokes it goes across (one undo brings them all back) */
  readonly erasing = signal(false);
  /** the pen's style (the pen row's) */
  penStyle: () => InkStyle = () => ({ size: 3, color: INK });
  private connectFrom: string | null = null;
  private space = false;
  get on() { return this.editing.value; }
  /** whether items are selected in Edit (the arrow keys then move them) */
  get hasSelection() { return this.on && this.selected.length > 0; }
  /** whether Esc is the editor's now: a tool on, something selected, an edge's panel open (else it is the page's: the whole board) */
  get escapes() {
    return this.on && (this.edgeSel !== null || this.selected.length > 0 || !!this.panel || this.drawing.value || this.erasing.value || this.connecting.value || this.selecting.value);
  }
  // (each step: the board as it was, and how many changes from elsewhere it has in it, of `outside`)
  private undos: Step[] = [];
  private redos: Step[] = [];
  /** the changes from elsewhere since the oldest step, `gone` of them let go: a step takes those after it in when it is used */
  private outside: { from: string; to: string }[] = [];
  private outsideGone = 0;
  private get outsideNow() { return this.outsideGone + this.outside.length; }
  private selected: string[] = [];
  private edgeSel: number | null = null; // the selected edge: its index in the page's edges
  private panel: HTMLElement | null = null; // an edge's
  private inplace: InPlace | null = null; // the item being written where it is
  /** whether items are being dragged or resized now (the board is not laid out again meanwhile: mount.ts) */
  moving = false;
  // (the drag or resize going on: how to drop it)
  private gesture: (() => void) | null = null;
  /** Drop the drag or resize going on, keeping nothing of it (another document is shown). */
  cancelGesture() { const g = this.gesture; this.gesture = null; g?.(); }
  /** a drag or a resize ended */
  onSettled: (() => void) | null = null;
  private hold(on: boolean) {
    this.moving = on;
    if (!on) this.onSettled?.();
  }
  /** Whether the page's keys and clipboard are this board's (one of several on a page: focus.ts) */
  isActive: () => boolean = () => true;
  /** Run a code item (its code is as it was: a changed one runs as the board is laid out again) */
  onRun: ((id: string) => void) | null = null;
  /** the code highlighter (HTML), once the notebook is loaded: code is written in the notebook's editor */
  highlight: ((id: string) => ((src: string) => string) | null) | null = null;
  /** Tab's completions in a code item's language (mount.ts: its interpreter's) */
  complete: ((mode: string, before: string) => Promise<{ matches: string[]; prefix: string } | null>) | null = null;
  /** the function search's index of a language (the host's), or none */
  docs: ((lang: string) => Promise<DocEntry[] | null>) | null = null;
  /** the new Markdown editor's file (inplace.ts), and math typeset wherever it is written */
  /** says something on the board */
  say: (text: string) => void = () => {};
  mdEditor: InPlaceHost["mdEditor"] = null;
  typeset: InPlaceHost["typeset"] = () => {};
  picture: InPlaceHost["picture"] = () => null;
  remotePictures: InPlaceHost["remotePictures"] = () => false;
  /** which document is on the board, by number (mount.ts): another one, loaded or opened, has another */
  which: () => number = () => 0;
  /** where pictures are kept (images.ts) */
  images: ImageStore | null = null;
  /** choose pictures to add (mount.ts): "Picture…" in the sticker picker, a note that is only a picture */
  onPickPicture: (() => void) | null = null;
  /** the selection changed (mount.ts: an open drawer follows one note selected) */
  onSelect: ((ids: readonly string[]) => void) | null = null;
  /** open a note's drawer (mount.ts): O with one note selected, and the in-place toolbar's button; null: none */
  onOpenDrawer: ((id: string, keyboard: boolean) => void) | null = null;
  /** whether this item has a drawer (a note: not a group, a question, a shape...) */
  canOpenDrawer: ((id: string) => boolean) | null = null;
  /** whether the focus, or the text selected, is in the drawer (its keys and clipboard aren't the board's) */
  inDrawer: () => boolean = () => false;

  // (edits are to the page shown: pg(d) is it, within the whole document d)
  constructor(private board: Board, private doc: () => BoardDoc | null, private change: (d: BoardDoc, by?: EditSource, kept?: boolean) => Promise<void>,
    private pg: (d: BoardDoc) => BoardPage = (d) => d as BoardPage) {
    // (a change is drawn, then kept: keepWriting waits for those under way. One whose drawing failed isn't kept: held
    //  here until it is, or a later change of the person's is, made on the board without it)
    this.change = (d, by, kept) => {
      const p = change(d, by, kept), n = ++this.made;
      this.pending++;
      this.making = d;
      const ended = p.then(() => { if (this.failed && this.failed.n < n) this.failed = null; }, (error) => { this.failed = { n, d, by, at: this.doc(), error }; }).finally(() => { this.pending--; });
      this.changing = Promise.all([this.changing, ended]);
      return p;
    };
    board.onItemDown = (it, e) => this.down(it, e);
    board.onDoubleClick = (it, x, y) => this.dblclick(it, x, y);
    board.onEdgeDown = (ed) => {
      if (!this.on || this.panel || ed.src === undefined) return false;
      this.select(null);
      this.selectEdge(ed.src);
      return true;
    };
    board.onEdgeDoubleClick = (ed) => {
      if (!this.on || ed.src === undefined) return false;
      this.openEdge(ed.src);
      return true;
    };
    board.onBackgroundDown = (e) => this.backgroundDown(e);
    // (a second finger during a drag or a resize: dropped, the board pinches)
    board.onTouchJoin = () => { if (!this.gesture) return false; this.cancelGesture(); return true; };
    // drawing and erasing: the board follows the pointer (board.ts); a
    // stroke drawn goes at the page's top level, over what is there
    board.pen = () => (this.on && this.drawing.value && !this.space && !this.panel ? this.penStyle() : null);
    board.eraser = () => this.on && this.erasing.value && !this.space && !this.panel;
    board.onStroke = (points, style) => {
      if (!points.length) return;
      this.commit((d) => { (this.pg(d).nodes ??= []).push(inkNode("s" + Math.random().toString(36).slice(2, 8), points, style)); });
    };
    board.onErase = (gone) => { this.commit((d) => { for (const id of gone) remove(this.pg(d), id); }); };
    // (the resize handle's cursor)
    board.el.addEventListener("pointermove", (e) => {
      const at = this.on && !this.panel && e.pointerType === "mouse" && this.atHandle(e);
      if (this.on && !this.panel && e.pointerType === "mouse" && this.board.gripAt(e.clientX, e.clientY)) { board.el.style.cursor = "move"; return; }
      if (this.on && !this.panel && e.pointerType === "mouse" && this.board.addSameAt(e.clientX, e.clientY)) { board.el.style.cursor = "pointer"; return; }
      // (and a slide's card: its edge moves it, its corner resizes it)
      const card = !at && this.on && !this.panel && e.pointerType === "mouse" && !this.drawing.value && !this.erasing.value ? this.cardAt(e) : null;
      board.el.style.cursor = at || card === "corner" ? "nwse-resize" : card === "edge" ? "move" : "";
    });
    this.listen(window, "keydown", (e) => this.key(e));
    // (the page going, or out of sight: what is typed is kept at once)
    const now = (going: Going) => { for (const t of [...this.due]) t.now(going); };
    this.listen(window, "pagehide", () => now("gone"));
    this.listen(document, "visibilitychange", () => { if (document.visibilityState === "hidden") now("away"); });
    // copying, cutting and pasting items (the page's own clipboard events: no permission asked)
    this.listen(document, "copy", (e) => this.clip(e, false));
    this.listen(document, "cut", (e) => this.clip(e, true));
    this.listen(document, "paste", (e) => this.paste(e));
    this.effects.push(effect(() => {
      const on = this.editing.value;
      if (!on) { this.select(null); this.close(); this.connecting.value = false; }
      this.board.el.classList.toggle("editing", on);
      this.board.request(); // (an empty group says how to fill it only in Edit)
    }), effect(() => {
      this.board.el.classList.toggle("connecting", this.connecting.value);
      if (!this.connecting.value && this.connectFrom) { this.connectFrom = null; this.select(null); }
      if (this.connecting.value) { this.selecting.value = false; this.drawing.value = false; this.erasing.value = false; }
    }), effect(() => {
      this.board.el.classList.toggle("selecting", this.selecting.value);
      if (this.selecting.value) { this.connecting.value = false; this.drawing.value = false; this.erasing.value = false; }
    }), effect(() => {
      // (one tool at a time: drawing, nothing selected nor being written)
      this.board.el.classList.toggle("drawing", this.drawing.value);
      if (this.drawing.value) { this.connecting.value = false; this.selecting.value = false; this.erasing.value = false; this.select(null); this.close(); }
    }), effect(() => {
      this.board.el.classList.toggle("erasing", this.erasing.value);
      if (this.erasing.value) { this.connecting.value = false; this.selecting.value = false; this.drawing.value = false; this.select(null); this.close(); }
    }), effect(() => { if (!this.editing.value) { this.selecting.value = false; this.drawing.value = false; this.erasing.value = false; } }));
    // (Space held: a drag pans, whatever the tool)
    this.listen(window, "keydown", (e) => { if (e.key === " " && !this.typing() && this.isActive() && !menuKey(e)) this.space = true; });
    this.listen(window, "keyup", (e) => { if (e.key === " ") this.space = false; });
  }
  // (the page's events it listens to, and its effects, until destroy())
  private offs: (() => void)[] = [];
  private effects: (() => void)[] = [];
  private listen(t: EventTarget, type: string, f: (e: any) => void) {
    t.addEventListener(type, f);
    this.offs.push(() => t.removeEventListener(type, f));
  }
  /** Stop (the board is unmounted): a drag or resize under way is dropped,
   * nothing of it kept (CORR-1D9-1); what is being written is kept; then no
   * more listening to the page, and its effects disposed. */
  async destroy() {
    this.cancelGesture();
    await this.inplace?.end();
    this.close();
    for (const f of [...this.offs.splice(0), ...this.effects.splice(0)]) f();
  }

  /** whether Edit may be on, as the host says (a board its host doesn't let edit stays in View, whoever asks: the
   * Edit control, E, a remembered mode, a dropped picture, the page's API) */
  allowed = true;
  setOn(on: boolean) {
    if (on && !this.allowed) return;
    this.editing.value = on;
  }

  /** Apply a change made to a copy of the document; undoable (with `merge`,
   * one step with the change before it: a new note and its first text).
   * Whether there is now an undo step holding it (false: merged back to
   * where its step started, so none), or null if nothing changed.
   * View writes nothing (documents open in View, web/doc-mode.ts; William, Nov 4): outside Edit a change is refused
   * (null), whatever asks for it (a person's edit, slow code's output previews), unless `outside` says whose it is:
   * "page", the page's own (a document loaded or made, its file renamed, an agent's edit through the page's API under
   * its own grants); "inplace", what was typed in Edit, kept as Edit ends; "answer", a reader's answer to a question
   * and its checked attempt (answering is not editing the board's design). `by`: whose change it is, for the approval of
   * the board's code (capability.ts): the person's, or "elsewhere" (an agent's edit, a file opened as the board), whose
   * result is never approved by being made.
   * `visit`: what is being written, its steps one (`merge` is then whether it has one). */
  async commit(f: (d: BoardDoc) => void, merge = false, record = true, outside?: "page" | "inplace" | "answer", by: EditSource = "person", visit?: Visit): Promise<boolean | null> {
    if (this.leaving) return null;
    if (!this.on && !outside) return null;
    const cur = this.doc();
    if (!cur) return null;
    const before = JSON.stringify(cur), d = JSON.parse(before) as BoardDoc;
    f(d);
    // (an answer in View: the answer state of one question only, never its design, another item, or the pages)
    if (!this.on && outside === "answer" && !answerOnly(cur, d)) return null;
    const after = JSON.stringify(d);
    // (what was kept as it was typed is drawn now)
    const typed = this.undrawn;
    this.undrawn = false;
    if (after === before) { if (typed) { await this.change(d, by, true); this.selectEdge(this.edgeSel); } return null; }
    if (visit) merge = this.joins(visit);
    let stepped = record;
    // (not recorded: a setting kept in the document, the toolbar's tools, is no step to undo)
    if (!record) {}
    else stepped = this.step(before, after, merge, outside === "inplace", visit);
    this.redos = [];
    await this.change(d, by);
    this.selectEdge(this.edgeSel);
    this.gone();
    return stepped;
  }
  // (an undo step for a change, or the last one's: whether one holds it)
  private step(before: string, after: string, merge: boolean, inplace: boolean, visit?: Visit): boolean {
    let stepped = true;
    if (!merge || !this.undos.length) {
      // A note retained only for an edit in progress was absent before this step.
      let undo = before;
      if (inplace && this.inplace?.deleted) {
        const prior = JSON.parse(before);
        remove(this.pg(prior), this.inplace.id);
        undo = JSON.stringify(prior);
      }
      this.undos.push({ doc: undo, at: this.outsideNow });
      if (visit) visit.step = this.undos.at(-1);
    }
    // (merged back to where it started: no step at all)
    else if (this.undos.at(-1)!.doc === after) { this.undos.pop(); stepped = false; if (visit) visit.step = undefined; }
    if (this.undos.length > 200) this.undos.shift();
    return stepped;
  }
  private joins(visit: Visit) { return !!visit.step && this.undos.at(-1) === visit.step; }
  /** The board as the page opened it, and as its history has it since `there` first held (mount.ts). */
  first: BoardDoc | null = null;
  older: { ready(): void; at(there: (d: BoardDoc) => boolean): BoardDoc | null } | null = null;
  /** Whether something of a board, as it is now, was other than that then: some of it was written lately. */
  private fresh(of: (d: BoardDoc) => unknown) {
    const now = of(this.doc()!);
    this.older?.ready();
    return () => { const d = this.first && of(this.first) === now ? this.older?.at((d) => !!of(d)) ?? this.first : null; return !d || of(d) !== now; };
  }
  /** What is typed and not kept yet (typing.ts). */
  readonly due = new Set<Typing>();
  /** The document as it is typed, for the host to keep: nothing is drawn (mount.ts). `aside`: only given to the store. */
  onTyped: (d: BoardDoc, aside: boolean) => void = () => {};
  // (something kept as it was typed isn't drawn yet; the change being drawn)
  private undrawn = false;
  private making: BoardDoc | null = null;
  /** Code as it is typed, for the host to keep beside the board (typed-code.ts); null: none is. */
  onTypedCode: (t: TypedCode | null) => void = () => {};
  /** Keep a change as it is typed: in the document and the store at once, one undo step with the `visit`'s others,
   * nothing drawn again (the next commit does that). False: not now, a change being drawn or something dragged; if the
   * page is `going`, it is given to the store all the same, over that change ("aside"). */
  keepTyped(f: (d: BoardDoc) => void, visit: Visit, going: Going = false, inplace = false): boolean | "aside" {
    const cur = this.doc();
    if (this.leaving || !cur) return false;
    const aside = this.pending > 0 || this.moving;
    if (aside && !going) return false;
    const before = JSON.stringify((this.pending && this.making) || cur), d = JSON.parse(before) as BoardDoc;
    f(d);
    const after = JSON.stringify(d);
    if (after !== before) {
      if (!aside) { this.step(before, after, this.joins(visit), inplace, visit); this.redos = []; this.undrawn = true; this.failed = null; }
      this.onTyped(d, aside);
    }
    return aside ? "aside" : true;
  }
  /** What is being written where it is, kept in the document (writing it
   * ends), and every change made until now given to the host to keep: before
   * the board is downloaded, or left. */
  async keepWriting() {
    await this.inplace?.end();
    if (this.panelDone) this.close();
    await this.arriving();
    await this.changing;
  }
  /** Done once every picture on its way (pasted, dropped, chosen: read, then made smaller) is on the page shown, which
   *  stays until then: they are that page's; null: none is. */
  arriving(): Promise<unknown> | null { return this.coming ? this.came : null; }
  private coming = 0;
  private came: Promise<unknown> = Promise.resolve();
  private bringing<T>(p: Promise<T>): Promise<T> {
    this.coming++;
    this.came = Promise.all([this.came, p.then(() => {}, () => {}).finally(() => { this.coming--; })]);
    return p;
  }
  /** The same, for a page that goes: a change that couldn't be drawn, and so wasn't kept, is tried once more; throws if
   * it still can't be (or another version of the board has come since). */
  async keepAll() {
    await this.keepWriting();
    const f = this.failed;
    if (!f) return;
    if (this.doc() !== f.at) throw f.error;
    await this.change(f.d, f.by);
  }
  private changing: Promise<unknown> = Promise.resolve();
  private made = 0;
  private pending = 0;
  private failed: { n: number; d: BoardDoc; by?: EditSource; at: BoardDoc | null; error: unknown } | null = null;
  /** Whether a change is being drawn, or couldn't be: not kept yet. */
  get unkept() {
    return this.pending > 0 || !!this.failed;
  }
  /** Whether something is being written where it is. */
  get writing() {
    return !!this.inplace;
  }
  /** While the page is leaving (making where it goes, the correctness review's CORR-134-1): nothing starts being
   * written, and no change is made, so nothing can be written that the leaving would lose. */
  private leaving = false;
  holdForLeaving(on: boolean) {
    this.leaving = on;
  }
  // (the item being written is no longer there: undone, or removed by an agent)
  private gone() {
    if (this.inplace && !this.board.item(this.inplace.id)) this.inplace.abandon();
  }
  async undo() {
    // (not while the page is leaving: the correctness review's CORR-59D-1; nor in View, which writes nothing)
    if (this.leaving || !this.on) return;
    // (what is being written is kept first: it is what undo takes back; and View again after that wait, if the board
    // left Edit meanwhile: the correctness review's MODE658-UNDO-1)
    await this.inplace?.end();
    if (this.leaving || !this.on) return;
    await this.back(this.undos, this.redos);
  }
  async redo() {
    if (this.leaving || !this.on) return;
    await this.inplace?.end();
    if (this.leaving || !this.on) return;
    await this.back(this.redos, this.undos);
  }
  /** The last step of `steps` taken, the board as it is now a step of `other`. */
  private async back(steps: Step[], other: Step[]) {
    const cur = this.doc();
    while (cur && steps.length) {
      const d = this.withOutside(steps.pop()!);
      if (!d) return;
      const next = this.keep(cur, d);
      // (what it would take back was changed elsewhere since: the one before it)
      if (canon(next) === canon(cur)) continue;
      other.push({ doc: JSON.stringify(cur), at: this.outsideNow });
      this.selectEdge(null);
      await this.change(next, "history");
      this.gone();
      return;
    }
  }
  private withOutside(s: Step): BoardDoc | null {
    let d: BoardDoc | null = JSON.parse(s.doc);
    for (const o of this.outside.slice(s.at - this.outsideGone)) if (d) d = carry(d, JSON.parse(o.from), JSON.parse(o.to));
    return d;
  }
  /** Forget the undo and redo steps (another version is shown than the one they were made on: an undo would write that one back). */
  forget() { this.undos = []; this.redos = []; this.outside = []; this.outsideGone = 0; }
  /** The board went `was` → `now` elsewhere, and is shown: the steps stay, each to have that in it, and so does what is selected. */
  took(was: BoardDoc, now: BoardDoc, before = this.pg(was), base = was, incoming = now, retained = false) {
    // Carry only the outside change through Undo, without the local half of a conflict.
    if (retained && this.inplace) this.inplace.deleted = true;
    else if (this.inplace?.deleted) {
      const id = this.inplace.id, page = this.pg(incoming);
      // An unrelated write can echo the note kept for typing. Only a writer
      // who has taken it up again gives it a place of its own in the step.
      if (canon(find(page, id)?.node) !== canon(find(before, id)?.node) ||
          page.edges?.some(e => e.from === id || e.to === id)) this.inplace.deleted = false;
    }
    const from = JSON.stringify(base), to = JSON.stringify(incoming);
    if (from === to) return;
    const steps = [...this.undos, ...this.redos], last = this.outside.at(-1);
    if (!steps.length) { this.outsideGone = this.outsideNow; this.outside = []; }
    // (one after another with no step between them: one)
    else if (last?.to === from && steps.every((s) => s.at < this.outsideNow)) last.to = to;
    else this.outside.push({ from, to });
    if (this.outside.length > 200) {
      this.outside.shift();
      this.outsideGone++;
      this.undos = this.undos.filter((s) => s.at >= this.outsideGone);
      this.redos = this.redos.filter((s) => s.at >= this.outsideGone);
    }
    if (this.edgeSel !== null) this.followEdge(this.edgePage(was, before), this.edgePage(now), this.edgeSel, !!was.pages?.length !== !!now.pages?.length);
    if (this.selected.some((id) => !this.board.item(id))) this.select(this.selected.filter((id) => this.board.item(id)));
  }
  // The original canvas has the identity mount.pageAfter uses for the
  // first page, in both directions as pages are added and removed.
  private edgePage(d: BoardDoc, page = this.pg(d)) {
    return d.pages?.length ? page : paged({ ...d })[0];
  }
  // The writer adding the first extra page may have named the old canvas differently.
  pageWithEdge(before: BoardDoc, pages: BoardPage[]) {
    const edge = this.edgeSel === null ? null : before.edges?.[this.edgeSel];
    if (!edge) return -1;
    const candidates = pages.filter(p => p.edges?.some(e => e.from === edge.from && e.to === edge.to));
    if (candidates.length === 1) return pages.indexOf(candidates[0]);
    const exact = candidates.filter(p => p.edges?.some(e => canon(e) === canon(edge)));
    return exact.length === 1 ? pages.indexOf(exact[0]) : -1;
  }
  // A lone arrow can be renamed. For parallel arrows the match must be unique on both
  // sides: when one disappears, Delete mustn't take its neighbour too.
  private followEdge(before: BoardPage, after: BoardPage, selected: number, canvasChanged: boolean) {
    const old = before.edges ?? [], edges = after.edges ?? [], edge = old[selected];
    if (edge && (before.id === after.id || canvasChanged)) {
      const ends = (e: DocEdge) => e.from === edge.from && e.to === edge.to;
      const same = (e: DocEdge) => ends(e) && e.label === edge.label && e.arrow === edge.arrow && e.line === edge.line && e.hidden === edge.hidden;
      for (const matches of [ends, same]) {
        const found = edges.filter(matches);
        if (found.length === 1 && old.filter(matches).length === 1) return this.selectEdge(edges.indexOf(found[0]));
      }
    }
    this.selectEdge(null);
  }
  /** The arrow `i` of `before`, in `after`: the one between its ends; of several, the one like it, or the only one unlike the
   * others there were. -1: gone, or not to be told. */
  private edgeIn(before: BoardPage, after: BoardPage, i: number): number {
    const old = before.edges ?? [], e = old[i], edges = after.edges ?? [];
    if (!e) return -1;
    const ends = (x: DocEdge) => x.from === e.from && x.to === e.to, there = edges.filter(ends), was = old.filter(ends);
    if (there.length === 1 && was.length === 1) return edges.indexOf(there[0]);
    const like = there.filter((x) => canon(x) === canon(e));
    if (like.length === 1 && was.filter((x) => canon(x) === canon(e)).length === 1) return edges.indexOf(like[0]);
    const rest = [...there];
    for (const x of was) if (x !== e) { const k = rest.findIndex((y) => canon(y) === canon(x)); if (k >= 0) rest.splice(k, 1); }
    return rest.length === 1 ? edges.indexOf(rest[0]) : -1;
  }
  /** Once nothing is being drawn, dragged or resized. */
  async still() {
    while (this.pending || this.moving) await (this.pending ? this.changing : new Promise((r) => setTimeout(r, 30)));
  }
  /** Whether that is so now. */
  get isStill() { return !this.pending && !this.moving; }
  /** What is being written in an item that isn't on the incoming page (deleted elsewhere): the item as it was, to stay; null: none. */
  writingGone(page: BoardPage): DocNode | null {
    const w = this.inplace, cur = this.doc();
    if (!w?.active || !w.mine || !cur || find(page, w.id)) return null;
    return find(this.pg(cur), w.id)?.node ?? null;
  }
  /** The board's title being written (mount.ts). */
  title: Open | null = null;
  private edge: Open | null = null; // (an arrow's label)
  private get opens(): Open[] {
    return [...this.lately, this.inplace && this.itemOpen(this.inplace), this.edge, this.title].filter((o): o is Open => !!o);
  }
  private itemOpen(w: InPlace): Open {
    const of = (_: BoardDoc, p: BoardPage) => find(p, w.id)?.node ?? null;
    return { texts: w.texts, of, any: (d, p) => [of(d, p)].filter(Boolean) };
  }
  // (just left: what was typed there is this person's for whatever others had written by then, until that is taken in)
  private lately: Open[] = [];
  /** Once what others wrote until now is taken in (mount.ts: the store's). */
  caughtUp: () => Promise<unknown> = async () => {};
  /** Something open is left, with `kept` its last change. */
  async leave(o: Open, kept?: Promise<unknown>) {
    this.lately.push(o);
    try { await kept; if ([...o.texts.values()].some((t) => t.seenMine)) await this.caughtUp(); }
    finally { this.lately = this.lately.filter((x) => x !== o); }
  }
  /** Whether an arrow's label is open, or something was just left. */
  get labelling() { return !!this.edge || this.lately.length > 0; }
  /** …and its arrow, of the page shown, is on that one (the board has one canvas again). */
  labelIn(was: BoardPage, page: BoardPage) { return !!this.edge && !this.inplace && this.edgeSel !== null && this.edgeIn(was, page, this.edgeSel) >= 0; }
  /** Whether something of an item or an arrow open here is the person's. */
  get atStake() { return !!this.inplace?.active && this.inplace.mine || this.opens.some((o) => o !== this.title && [...o.texts.values()].some((t) => t.mine)); }
  /** What is typed here so far, in the document. */
  keepDue() { for (const t of [...this.due]) t.now(); }
  /** A document made without what is typed in what is open here, by what is known now. */
  without(page: (d: BoardDoc) => BoardPage, texts: Texts[] = this.opens.map((o) => o.texts)): (d: BoardDoc) => BoardDoc {
    const open = this.opens;
    return (d) => {
      const x = JSON.parse(JSON.stringify(d)) as BoardDoc;
      open.forEach((o, i) => { for (const n of o.any(x, page(x))) for (const [k, t] of texts[i]) put(n, k, t.bare(n[k])); });
      return x;
    };
  }
  /** The board comes from elsewhere, `base` → `theirs`, as `d` with what the page has of its own (`prev`, shown now) in it:
   * what is typed in what is open here is this person's, as if none of it had been kept yet. `d` with it, whether that is
   * more than they have, the documents without it (for Undo), and what is to be told once it is shown. Null: nothing open. */
  joinOpen(prev: BoardDoc, base: BoardDoc, theirs: BoardDoc, d: BoardDoc, page: (d: BoardDoc) => BoardPage) {
    const opens = this.opens;
    if (!opens.length) return null;
    const copies = opens.map((o) => new Map([...o.texts].map(([k, t]) => [k, t.copy()])) as Texts);
    let out = JSON.parse(JSON.stringify(d)) as BoardDoc, own = false;
    opens.forEach((o, i) => {
      const mine = [...copies[i].values()].some((t) => t.mine), b = o.of(base, page(base)), t = o.of(theirs, page(theirs));
      let n = o.of(out, page(out));
      if (!n && mine && o.back) {
        // (taken away there: as anything one side changed and the other took away)
        const r = takeIn(this.without(page)(prev), prev, out);
        if (r && o.of(r.doc, page(r.doc))) { out = r.doc; n = o.of(out, page(out)); } else n = o.back(out, page(out), page(prev));
        own ||= !!n;
      }
      if (!n) return;
      for (const [k, x] of copies[i]) {
        // (left just now, and opened again: as it is with the first in it)
        const now = t && (opens.some((y, j) => j < i && y.of(out, page(out)) === n) ? n : t)[k];
        const v = t ? x.take(b ? b[k] : x.now, now, o === this.title) : x.now;
        put(n, k, v);
        if (!t || (v ?? "") !== (t[k] ?? "")) own = true;
      }
    });
    const bare = this.without(page, copies);
    return { doc: out, own, bare, shown: () => opens.forEach((o, i) => { for (const [k, t] of copies[i]) o.texts.set(k, t); o.shown?.(this.doc()!); }) };
  }
  // (the settings undo leaves as they are: the toolbar's tools)
  private keep(cur: BoardDoc, d: BoardDoc): BoardDoc {
    if (cur.tools) d.tools = cur.tools;
    else delete d.tools;
    return d;
  }

  /** Nothing selected, no note open (another page is shown). */
  clear() { this.close(); this.select(null); this.selectEdge(null); }
  /** Another document is shown: what is being written belonged to the one
   * before, and is dropped, not kept in this one (CORR-A48-4); nothing
   * selected, no panel open. */
  drop() {
    this.inplace?.abandon();
    this.inplace = null;
    this.panelDone = null;
    this.edge = null;
    this.lately = [];
    this.undrawn = false;
    this.clear();
  }
  private select(ids: string | string[] | null) {
    this.selected = ids === null ? [] : typeof ids === "string" ? [ids] : [...new Set(ids)];
    this.board.select(this.selected);
    this.onSelect?.(this.selected);
    // (one note or sticker selected, in Edit: its corner resizes it)
    this.board.handle = this.on && !this.inplace && this.selected.length === 1 && sized(this.board.item(this.selected[0])) ? this.selected[0] : null;
    // (and its grip, at its top left, which drags it: also while it is being written, William's B2)
    this.board.grip = this.on && this.selected.length === 1 && this.board.item(this.selected[0]) ? this.selected[0] : null;
    // (and the control adding another of its kind below it, William's item 7)
    const d = this.board.grip ? this.doc() : null, n = d && find(this.pg(d), this.board.grip!)?.node, same = n ? sameKind(n, "") : null;
    this.board.addSame = same ? { id: this.board.grip!, label: same.label } : null;
    this.board.request();
    if (this.selected.length) this.selectEdge(null);
  }
  /** The selected items not inside another selected one (what moves, copies, deletes). */
  private topSelected(d: BoardDoc): string[] {
    const sel = new Set(this.selected);
    return this.selected.filter((id) => {
      for (let f = find(this.pg(d), id); f?.parent; f = find(this.pg(d), f.parent.id)) if (sel.has(f.parent.id)) return false;
      return true;
    });
  }

  // A press on the background: with shift, a rectangle selecting what it
  // holds; a click (not a drag, which pans) selects nothing.
  private backgroundDown(e: PointerEvent): boolean {
    if (!this.on || this.panel || this.connecting.value) return false;
    // (the grip, outside its item: drags it)
    const gripped = this.gripped(e);
    if (gripped) return this.down(gripped, e);
    // (the control adding another of the selected item's kind: on its release there)
    if (this.addSamePress(e)) return true;
    const card = this.cardAt(e);
    if (card) return this.moveCard(card, e);
    // (the resize handle reaches past its item's corner)
    const h = this.atHandle(e);
    if (h) return this.resize(h, e);
    const marquee = (e.shiftKey || this.selecting.value) && !this.space && e.button === 0;
    if (!marquee) {
      const x0 = e.clientX, y0 = e.clientY;
      addEventListener("pointerup", (u) => { if (Math.hypot(u.clientX - x0, u.clientY - y0) < 4) { this.select(null); this.selectEdge(null); } }, { once: true });
      return false;
    }
    const a = this.board.toWorld(e.clientX, e.clientY);
    const move = (m: PointerEvent) => {
      const b = this.board.toWorld(m.clientX, m.clientY);
      this.board.marquee = { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
      this.board.request();
    };
    const up = (u: PointerEvent) => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      const b = this.board.toWorld(u.clientX, u.clientY);
      this.board.marquee = null;
      const inside = this.board.itemsIn(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)).map((it) => it.id);
      this.select([...this.selected, ...inside]);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    return true;
  }
  // A slide's card, in Edit: a press on its edge (within a few pixels)
  // drags it, on its bottom right corner resizes it, keeping its shape.
  private cardAt(e: { clientX: number; clientY: number }): "edge" | "corner" | null {
    const s = this.board.backdrop?.slide;
    if (!s) return null;
    const w = this.board.toWorld(e.clientX, e.clientY), t = 7 / this.board.camera.z;
    if (Math.abs(w.x - s.x - s.w) <= 2 * t && Math.abs(w.y - s.y - s.h) <= 2 * t) return "corner";
    const inX = w.x >= s.x - t && w.x <= s.x + s.w + t, inY = w.y >= s.y - t && w.y <= s.y + s.h + t;
    const onX = Math.abs(w.x - s.x) <= t || Math.abs(w.x - s.x - s.w) <= t, onY = Math.abs(w.y - s.y) <= t || Math.abs(w.y - s.y - s.h) <= t;
    return (onX && inY) || (onY && inX) ? "edge" : null;
  }
  private moveCard(how: "edge" | "corner", e: PointerEvent): boolean {
    const s0 = { ...this.board.backdrop!.slide! }, a = this.board.toWorld(e.clientX, e.clientY);
    let now = s0;
    const move = (m: PointerEvent) => {
      const b = this.board.toWorld(m.clientX, m.clientY), dx = b.x - a.x, dy = b.y - a.y;
      if (how === "edge") now = { ...s0, x: s0.x + dx, y: s0.y + dy };
      else { const w = Math.max(160, s0.w + Math.max(dx, (dy * s0.w) / s0.h)); now = { ...s0, w, h: (w * s0.h) / s0.w }; }
      this.board.backdrop = { ...this.board.backdrop, slide: now };
      this.board.request();
    };
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      if (now === s0) return;
      const r = (v: number) => Math.round(v * 10) / 10;
      this.commit((d) => { this.pg(d).slide = { x: r(now.x), y: r(now.y), w: r(now.w), h: r(now.h) }; });
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    return true;
  }

  // (an edge is selected by its index in the document, and drawn so by its
  // id in the layout, found again after each layout)
  private selectEdge(src: number | null) {
    this.edgeSel = src;
    this.board.selectedEdge = src === null ? null : this.board.edgeList().find((e) => e.src === src)?.id ?? null;
    if (this.board.selectedEdge === null) this.edgeSel = null;
    this.board.request();
  }

  // Positions of a container's members as they are now on the board (in
  // its coordinates: a group's members from its inner origin, the top
  // level's in the world), written into the document.
  private freeze(_d: BoardDoc, parent: DocGroup | null, siblings: DocNode[]) {
    const o = parent ? this.board.item(parent.id)?.inner : { x: 0, y: 0 };
    if (!o) return;
    for (const s of siblings) {
      const it = this.board.item(s.id);
      if (it) { s.x = Math.round((it.x - o.x) * 10) / 10; s.y = Math.round((it.y - o.y) * 10) / 10; }
    }
  }

  // (the item whose grip is under the pointer, if any)
  private gripped(e: PointerEvent): Item | null {
    const id = this.connecting.value ? null : this.board.gripAt(e.clientX, e.clientY, e.pointerType === "touch");
    return id ? this.board.item(id) ?? null : null;
  }
  private down(it: Item, e: PointerEvent): boolean {
    if (!this.on || this.panel) return false;
    // (a press on the selected item's grip, over another item: that one is dragged)
    const gripped = this.gripped(e);
    if (gripped && gripped.id !== it.id) return this.down(gripped, e);
    // (and on its add-another control, over another item: that control's)
    if (this.addSamePress(e)) return true;
    // (in Edit a press on an item moves or selects it: no text selection, and
    // none left from before, which the browser would start dragging instead)
    e.preventDefault();
    getSelection()?.removeAllRanges();
    const z = () => this.board.camera.z;
    if (this.connecting.value) {
      if (it.kind !== "note") return false;
      const from = this.connectFrom;
      if (!from || from === it.id) {
        this.connectFrom = from === it.id ? null : it.id;
        this.select(this.connectFrom);
        return true;
      }
      this.connectFrom = null;
      this.select(null);
      this.commit((d) => {
        const p = this.pg(d);
        if (!(p.edges ?? []).some((x) => x.from === from && x.to === it.id)) (p.edges ??= []).push({ from, to: it.id });
      });
      return true;
    }
    // (shift-click: add to the selection, or take out of it)
    const toggle = () => this.select(this.selected.includes(it.id) ? this.selected.filter((x) => x !== it.id) : [...this.selected, it.id]);
    if (e.shiftKey && it.kind !== "note") { toggle(); return true; }
    if (e.shiftKey && it.kind === "note") {
      // connect: a dashed line to the pointer, an edge where it is let go
      const x0 = e.clientX, y0 = e.clientY;
      const move = (m: PointerEvent) => {
        const w = this.board.toWorld(m.clientX, m.clientY);
        this.board.pending = { from: it.id, x: w.x, y: w.y };
        this.board.request();
      };
      const up = (u: PointerEvent) => {
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", up);
        this.board.pending = null;
        this.board.request();
        const r = this.board.el.getBoundingClientRect(), to = this.board.itemAt(u.clientX - r.left, u.clientY - r.top);
        if (to && to.id !== it.id && to.kind === "note") {
          this.commit((d) => {
            const p = this.pg(d);
            if (!(p.edges ?? []).some((x) => x.from === it.id && x.to === to.id)) (p.edges ??= []).push({ from: it.id, to: to.id });
          });
        } else if (Math.hypot(u.clientX - x0, u.clientY - y0) < 4) toggle();
      };
      addEventListener("pointermove", move);
      addEventListener("pointerup", up);
      return true;
    }
    // the selected item's corner: resize it
    const h = this.atHandle(e);
    if (h) return this.resize(h, e);
    // drag (or, not moved, select): the selection, if this is one of several selected
    const d0 = this.doc(), f = d0 && find(this.pg(d0), it.id);
    if (!f) return false;
    const several = this.selected.length > 1 && this.selected.includes(it.id) ? this.topSelected(d0!) : null;
    const wasOnly = this.selected.length === 1 && this.selected[0] === it.id;
    const moving = several ? [...new Set(several.flatMap((id) => { const g = find(this.pg(d0!), id); return g ? ids(g.node) : []; }))] : ids(f.node), self = new Set(moving);
    const from = f.parent?.id ?? null;
    const snap = this.snapper(several ?? [it.id], self);
    // (where it would go if let go here: the innermost group under the
    // pointer, not itself or inside it; or the top level)
    const targetAt = (cx: number, cy: number) => { const w = this.board.toWorld(cx, cy); return this.board.groupsAt(w.x, w.y, self)[0]?.id ?? null; };
    let last = { x: e.clientX, y: e.clientY }, dist = 0;
    // (the pointer's offset since the press, and how far the items have moved: they differ by the snapping)
    const raw = { x: 0, y: 0 }, applied = { x: 0, y: 0 };
    this.hold(true);
    const move = (m: PointerEvent) => {
      raw.x += (m.clientX - last.x) / z();
      raw.y += (m.clientY - last.y) / z();
      dist += Math.abs(m.clientX - last.x) + Math.abs(m.clientY - last.y);
      last = { x: m.clientX, y: m.clientY };
      if (dist > 3) {
        const to = m.altKey ? { x: raw.x, y: raw.y, xs: [], ys: [] } : snap(raw.x, raw.y);
        this.board.translate(moving, to.x - applied.x, to.y - applied.y);
        applied.x = to.x;
        applied.y = to.y;
        this.board.guides = to.xs.length || to.ys.length ? { xs: to.xs, ys: to.ys } : null;
        if (!several) {
          const t = targetAt(m.clientX, m.clientY);
          this.board.dropTarget = t !== from ? t : null;
        }
      }
    };
    const up = (u: PointerEvent) => {
      this.gesture = null;
      // (where it was let go: the last move may not have come, coalesced away)
      if (u.type === "pointerup") move(u);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      this.hold(false);
      this.board.dropTarget = null;
      this.board.guides = null;
      this.board.request();
      if (several) {
        if (dist <= 3) return;
        // (each where it was let go, in its group; the others keep their places)
        this.commit((d) => {
          for (const id of several) {
            const g = find(this.pg(d), id);
            if (!g) continue;
            this.freezeUp(d, g);
            this.contain(g.parent, g.siblings, d);
          }
        });
        return;
      }
      // (on a touch screen, a tap on the one item selected opens it: there is no Enter)
      if (dist <= 3 && u.pointerType === "touch" && wasOnly && u.type !== "pointercancel") { this.open(it.id); return; }
      if (dist <= 3) { this.select(it.id); return; }
      this.select(it.id);
      const target = u.type === "pointercancel" ? from : targetAt(u.clientX, u.clientY);
      this.commit((d) => {
        const g = find(this.pg(d), it.id);
        if (!g) return;
        // (its group's members, and every enclosing group's, keep their
        // places: a group growing moves nothing else)
        this.freezeUp(d, g);
        if (target === from) { this.contain(g.parent, g.siblings, d); return; }
        // into another group, or out to the top level: where it was let go,
        // and that group's members, and every group around it, stay put
        const into = target ? find(this.pg(d), target) : null;
        if (target && (!into || into.node.kind !== "group")) return;
        if (into) { this.freezeUp(d, into); this.freeze(d, into.node as DocGroup, (into.node as DocGroup).children); }
        g.siblings.splice(g.siblings.indexOf(g.node), 1);
        this.compact(g.parent, g.siblings);
        const o = target ? this.board.item(target)?.inner : { x: 0, y: 0 }, now = this.board.item(it.id);
        if (!o || !now) return;
        g.node.x = Math.round((now.x - o.x) * 10) / 10;
        g.node.y = Math.round((now.y - o.y) * 10) / 10;
        const list = into ? (into.node as DocGroup).children : (this.pg(d).nodes ??= []);
        list.push(g.node);
        // (dropped on another of the group's items: moved to the nearest place clear of them, B3)
        if (into) this.clearOf(g.node, list);
        this.contain(into ? (into.node as DocGroup) : null, list, d);
      });
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    // (another document shown meanwhile: the gesture dropped, nothing kept, CORR-59E-1)
    this.gesture = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      this.board.dropTarget = null;
      this.board.guides = null;
      this.board.request();
      this.hold(false);
    };
    return true;
  }

  // A group: its corner sets its width and height, never less than its
  // items need (to their far edges, and its padding); what it was given is
  // kept, and it is that large from then on (William's B3).
  private resizeGroup(it: Item, e: PointerEvent): boolean {
    const d0 = this.doc(), f = d0 && find(this.pg(d0), it.id);
    if (!f || f.node.kind !== "group") return false;
    const z = this.board.camera.z, x0 = e.clientX, y0 = e.clientY, w0 = it.w, h0 = it.h;
    const kids = f.node.children.map((c) => this.board.item(c.id)).filter((k): k is Item => !!k);
    const needW = Math.max(200, ...kids.map((k) => k.x + k.w - it.x + GROUP_PAD));
    const needH = Math.max((it.inner ? it.inner.y - it.y : GROUP_PAD) + GROUP_PAD, ...kids.map((k) => k.y + k.h - it.y + GROUP_PAD));
    let w = w0, h = h0;
    this.hold(true);
    const move = (m: PointerEvent) => {
      w = Math.round(Math.max(needW, w0 + (m.clientX - x0) / z));
      h = Math.round(Math.max(needH, h0 + (m.clientY - y0) / z));
      this.board.resizeItem(it.id, w, h);
    };
    const up = (u: PointerEvent) => {
      this.gesture = null;
      if (u.type === "pointerup") move(u);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      this.hold(false);
      if (w === w0 && h === h0) return;
      this.commit((d) => {
        const g = find(this.pg(d), it.id);
        if (!g || g.node.kind !== "group") return;
        // (it, its items, and everything around it keep their places)
        this.freezeUp(d, g);
        this.freeze(d, g.node, g.node.children);
        g.node.w = w;
        g.node.h = h;
      });
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    this.gesture = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      this.hold(false);
    };
    return true;
  }

  // Resizing: one selected note (a picture, or any note) or sticker has a
  // handle at its bottom right corner (the board draws it): dragging it sets
  // the width; a picture keeps its shape, a sticker stays square, and a
  // note's height follows its text.
  private atHandle(e: PointerEvent): Item | null {
    if (this.selected.length !== 1) return null;
    const it = this.board.item(this.selected[0]), r = it && sized(it) ? this.board.clientRect(it.id) : null;
    if (!it || !r) return null;
    const reach = e.pointerType === "touch" ? 22 : 10;
    return Math.abs(e.clientX - (r.left + r.width)) <= reach && Math.abs(e.clientY - (r.top + r.height)) <= reach ? it : null;
  }
  private resize(it: Item, e: PointerEvent): boolean {
    e.preventDefault();
    if (it.kind === "group") return this.resizeGroup(it, e);
    const z = this.board.camera.z, x0 = e.clientX, w0 = it.w, ratio = it.kind === "sticker" ? 1 : it.image && !it.title && !it.text && it.code === undefined && !it.detail && !it.ref ? it.image.h / it.image.w : 0;
    let w = w0;
    this.hold(true);
    const move = (m: PointerEvent) => {
      w = Math.max(it.kind === "sticker" ? 16 : ratio ? 24 : 120, Math.round(w0 + (m.clientX - x0) / z));
      this.board.resizeItem(it.id, w, ratio ? Math.round(w * ratio) : undefined);
    };
    const up = (u: PointerEvent) => {
      this.gesture = null;
      // (where it was let go: the last move may not have come)
      if (u.type === "pointerup") move(u);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      this.hold(false);
      if (w === w0) return;
      this.commit((d) => {
        const g = find(this.pg(d), it.id);
        if (!g || g.node.kind === "group" || g.node.kind === "ink") return;
        this.freezeUp(d, g);
        if (g.node.kind === "sticker") { g.node.w = w; this.contain(g.parent, g.siblings, d); return; }
        const n = g.node as DocNote;
        n.w = w;
        // (its height follows: its text's, or its picture's shape; and it no longer fits its text)
        delete n.h;
        delete n.fit;
        this.contain(g.parent, g.siblings, d);
      });
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    // (another document shown meanwhile: the gesture dropped, nothing kept, CORR-59E-1)
    this.gesture = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      this.board.dropTarget = null;
      this.board.guides = null;
      this.board.request();
      this.hold(false);
    };
    return true;
  }

  /** Add pictures (files: pasted, dropped, chosen) at (x, y) in the world, each a note that is only the picture; `beside`:
   *  the first with its left edge and top there. */
  addImages(files: Iterable<Blob>, x: number, y: number, opts: { paste?: boolean; beside?: boolean } = {}) {
    return this.bringing(this.imagesIn(files, x, y, opts));
  }
  private async imagesIn(files: Iterable<Blob>, x: number, y: number, opts: { paste?: boolean; beside?: boolean }) {
    if (!this.images) return;
    let left = 0;
    const which = this.which();
    const added: { id: string; key: string; info: ImageInfo; w: number }[] = [];
    for (const f of files) {
      const p = await prepare(f, opts);
      if (!p) { left++; continue; }
      const key = await this.images.put(p.blob);
      // (at its natural size, in CSS pixels: a 2x screenshot at half its pixels)
      added.push({ id: "p" + Math.random().toString(36).slice(2, 8), key, info: { w: p.w, h: p.h }, w: Math.min(480, p.cssW) });
    }
    // (another document meanwhile: not one of its)
    if (which !== this.which()) return this.say(PICTURE_GONE);
    if (left) this.say(ONLY_PICTURES);
    if (!added.length) return;
    await this.commit((d) => {
      const p = this.pg(d), k = opts.beside ? 0 : 1;
      p.nodes ??= [];
      this.freeze(d, null, p.nodes);
      added.forEach((a, i) => {
        setOwn((d.images ??= {}), a.key, a.info);
        p.nodes!.push({ id: a.id, image: a.key, w: a.w, x: Math.round(x - (k * a.w) / 2 + 30 * i), y: Math.round(y - (k * a.w * a.info.h) / a.info.w / 2 + 30 * i) });
      });
    });
    if (!this.inplace) this.select(added.map((a) => a.id));
  }

  // Alignment while dragging: the moving items' box, its edges and middle,
  // snaps to those of the items in view (not moving, not around them) within
  // 6 pixels; returns the offset to apply, and the guides to draw.
  private snapper(top: string[], self: Set<string>) {
    const boxes = top.map((id) => this.board.item(id)).filter((b): b is Item => !!b);
    const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
    const x1 = Math.max(...boxes.map((b) => b.x + b.w)), y1 = Math.max(...boxes.map((b) => b.y + b.h));
    const v = this.board.view();
    const around = (o: Item) => o.x <= x0 && o.y <= y0 && o.x + o.w >= x1 && o.y + o.h >= y1;
    const others = this.board.near(v.x0, v.y0, v.x1, v.y1).filter((o) => !self.has(o.id) && !around(o));
    const xs = others.flatMap((o) => [o.x, o.x + o.w / 2, o.x + o.w]), ys = others.flatMap((o) => [o.y, o.y + o.h / 2, o.y + o.h]);
    const best = (lines: number[], edges: number[]) => {
      const tol = 6 / this.board.camera.z;
      let d = Infinity, at: number[] = [];
      for (const l of lines) for (const e of edges) {
        const k = l - e;
        if (Math.abs(k) > tol || Math.abs(k) > Math.abs(d) + 1e-6) continue;
        if (Math.abs(Math.abs(k) - Math.abs(d)) < 1e-6) at.push(l);
        else { d = k; at = [l]; }
      }
      return { d: Number.isFinite(d) ? d : 0, at: Number.isFinite(d) ? [...new Set(at)] : [] };
    };
    return (dx: number, dy: number) => {
      if (!boxes.length) return { x: dx, y: dy, xs: [] as number[], ys: [] as number[] };
      const bx = best(xs, [x0 + dx, (x0 + x1) / 2 + dx, x1 + dx]), by = best(ys, [y0 + dy, (y0 + y1) / 2 + dy, y1 + dy]);
      return { x: dx + bx.d, y: dy + by.d, xs: bx.at, ys: by.at };
    };
  }

  // The selection as a clipboard's text (and in it, its edges); pasted
  // back, with new ids, beside where it was (another board: in the middle
  // of the view).  Text that is not one is a new note.
  private copied(): string | null {
    const d = this.doc();
    if (!d || !this.selected.length) return null;
    const nodes = this.topSelected(d).map((id) => find(this.pg(d), id)?.node).filter((n): n is DocNode => !!n);
    const inside = new Set(nodes.flatMap(ids));
    const edges = (this.pg(d).edges ?? []).filter((e) => inside.has(e.from) && inside.has(e.to));
    // (positions in the world, to paste beside)
    const at = Object.fromEntries(nodes.map((n) => [n.id, this.board.item(n.id)]).filter(([, it]) => it).map(([id, it]) => [id, { x: (it as Item).x, y: (it as Item).y }]));
    // (and the sizes of their pictures, kept in this browser)
    const pics = new Set<string>();
    const walk = (ns: DocNode[]) => { for (const n of ns) { if (n.kind === "group") walk(n.children); else if (isNote(n) && n.image) pics.add(n.image); } };
    walk(nodes);
    const images = Object.fromEntries([...pics].filter((k) => getOwn(d.images, k)).map((k) => [k, getOwn(d.images, k)!]));
    return JSON.stringify({ "sagebrush-board": 1, nodes, edges, at, ...(pics.size ? { images } : {}) });
  }
  private clip(e: ClipboardEvent, cut: boolean) {
    if (!this.isActive() || this.inDrawer() || menuKey(e)) return;
    if (!this.on || this.panel || this.typing()) return;
    const text = this.copied();
    if (!text) return;
    e.preventDefault();
    e.clipboardData?.setData("text/plain", text);
    if (cut) this.deleteSelected();
  }
  private paste(e: ClipboardEvent) {
    // (as copy and cut: not with the focus, or the text selected, in the drawer, nor in an open menu)
    if (!this.isActive() || this.inDrawer() || menuKey(e)) return;
    if (!this.on || this.panel || this.typing()) return;
    // a picture (a screenshot, say): a note that is it, in the middle of the view
    const pics = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
    if (pics.length) {
      e.preventDefault();
      const v = this.board.view();
      this.addImages(pics, (v.x0 + v.x1) / 2, (v.y0 + v.y1) / 2, { paste: true });
      return;
    }
    const text = e.clipboardData?.getData("text/plain") ?? "";
    if (!text.trim()) return;
    e.preventDefault();
    this.insert(text);
  }
  private typing() {
    const a = document.activeElement;
    return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || (a as HTMLElement | null)?.isContentEditable;
  }
  private insert(text: string) {
    let data: { nodes: DocNode[]; edges: DocEdge[]; at?: Record<string, { x: number; y: number }>; images?: Record<string, ImageInfo> } | null = null;
    try {
      const j = JSON.parse(text);
      if (j?.["sagebrush-board"] && Array.isArray(j.nodes)) data = j;
    } catch {}
    const v = this.board.view(), cx = (v.x0 + v.x1) / 2, cy = (v.y0 + v.y1) / 2;
    if (!data) {
      // (plain text: a note holding it)
      const id = "n" + Math.random().toString(36).slice(2, 8);
      return this.commit((d) => { const p = this.pg(d); p.nodes ??= []; this.freeze(d, null, p.nodes); p.nodes.push({ id, text: text.trim(), x: Math.round(cx - 130), y: Math.round(cy - 30) }); }).then(() => this.select(id));
    }
    const fresh = new Map<string, string>();
    const renew = (n: DocNode): DocNode => {
      const id = (n.kind === "group" ? "g" : "n") + Math.random().toString(36).slice(2, 8);
      fresh.set(n.id, id);
      return n.kind === "group" ? { ...n, id, children: n.children.map(renew) } : { ...n, id };
    };
    const nodes = data.nodes.map(renew);
    nodes.forEach((n, i) => {
      const was = data!.at?.[data!.nodes[i].id];
      n.x = Math.round(was ? was.x + 24 : cx - 130 + 24 * i);
      n.y = Math.round(was ? was.y + 24 : cy - 30 + 24 * i);
    });
    const edges = data.edges.filter((e) => fresh.has(e.from) && fresh.has(e.to)).map((e) => ({ ...e, from: fresh.get(e.from)!, to: fresh.get(e.to)! }));
    return this.commit((d) => {
      const p = this.pg(d);
      p.nodes ??= [];
      this.freeze(d, null, p.nodes);
      p.nodes.push(...nodes);
      if (edges.length) (p.edges ??= []).push(...edges);
      for (const [k, v] of Object.entries(data!.images ?? {})) if (v && typeof v.w === "number" && typeof v.h === "number") { const im = (d.images ??= {}); if (!getOwn(im, k)) setOwn(im, k, { w: v.w, h: v.h }); }
    }).then(() => this.select(nodes.map((n) => n.id)));
  }
  private deleteSelected() {
    const d = this.doc();
    if (!d) return;
    const gone = this.topSelected(d);
    this.select(null);
    this.commit((d) => { for (const id of gone) remove(this.pg(d), id); });
  }
  // the selection moved by (dx, dy) world units, each in its group
  private nudge(dx: number, dy: number) {
    const d0 = this.doc();
    if (!d0) return;
    const top = this.topSelected(d0);
    this.board.translate([...new Set(top.flatMap((id) => { const g = find(this.pg(d0), id); return g ? ids(g.node) : []; }))], dx, dy);
    this.commit((d) => {
      for (const id of top) {
        const g = find(this.pg(d), id);
        if (!g) continue;
        this.freezeUp(d, g);
        this.contain(g.parent, g.siblings, d);
      }
    });
  }

  // A container's members, and every enclosing group's, keep their places.
  private freezeUp(d: BoardDoc, f: Found) {
    this.freeze(d, f.parent, f.siblings);
    for (let p = f.parent; p; ) {
      const pf = find(this.pg(d), p.id)!;
      this.freeze(d, pf.parent, pf.siblings);
      p = pf.parent;
    }
  }
  // A member moved above or left of its group's origin: the group moves out
  // that far, its members back by as much, so it still holds them; and the
  // group, moved out of the group around it, that one too, and so on up
  // (a group in a group, UI-FD2-1).
  private contain(parent: DocGroup | null, siblings: DocNode[], d: BoardDoc) {
    if (!parent) return;
    const minX = Math.min(0, ...siblings.map((s) => s.x ?? 0)), minY = Math.min(0, ...siblings.map((s) => s.y ?? 0));
    if (minX < 0 || minY < 0) {
      parent.x = (parent.x ?? 0) + minX;
      parent.y = (parent.y ?? 0) + minY;
      for (const s of siblings) { s.x = (s.x ?? 0) - minX; s.y = (s.y ?? 0) - minY; }
      const up = find(this.pg(d), parent.id);
      if (up) this.contain(up.parent, up.siblings, d);
    }
  }
  // An item dropped on another of its group's items: moved to the nearest
  // place clear of them all, beside or below one of them (William's B3).
  private clearOf(node: DocNode, siblings: DocNode[]) {
    const me = this.board.item(node.id);
    if (!me || node.x === undefined || node.y === undefined) return;
    const others = siblings.flatMap((s) => {
      const it = s !== node && s.kind !== "ink" ? this.board.item(s.id) : undefined;
      return it && s.x !== undefined && s.y !== undefined ? [{ x: s.x, y: s.y, w: it.w, h: it.h }] : [];
    });
    const hits = (x: number, y: number) => others.some((o) => x < o.x + o.w + CLEAR && x + me.w + CLEAR > o.x && y < o.y + o.h + CLEAR && y + me.h + CLEAR > o.y);
    if (!hits(node.x, node.y)) return;
    let best: { x: number; y: number } | null = null, far = Infinity;
    for (const o of others) {
      for (const p of [{ x: o.x + o.w + CLEAR, y: node.y }, { x: node.x, y: o.y + o.h + CLEAR }, { x: o.x + o.w + CLEAR, y: o.y }, { x: o.x, y: o.y + o.h + CLEAR }]) {
        const dist = Math.hypot(p.x - node.x, p.y - node.y);
        if (dist < far && !hits(p.x, p.y)) { far = dist; best = p; }
      }
    }
    if (best) { node.x = Math.round(best.x * 10) / 10; node.y = Math.round(best.y * 10) / 10; }
  }
  // A member taken out: the group closes up around the rest (its corner moves
  // in as far as they allow, the rest staying where they are).
  // (a group a person sized keeps its size and place: it does not shrink, B3)
  private compact(parent: DocGroup | null, siblings: DocNode[]) {
    if (!parent || !siblings.length || parent.w !== undefined || parent.h !== undefined) return;
    const minX = Math.min(...siblings.map((s) => s.x ?? 0)), minY = Math.min(...siblings.map((s) => s.y ?? 0));
    if (minX > 0 || minY > 0) {
      const dx = Math.max(0, minX), dy = Math.max(0, minY);
      parent.x = (parent.x ?? 0) + dx;
      parent.y = (parent.y ?? 0) + dy;
      for (const s of siblings) { s.x = (s.x ?? 0) - dx; s.y = (s.y ?? 0) - dy; }
    }
  }

  /** An edge's label, arrowheads and line, in a panel by its label (or middle). */
  openEdge(src: number) {
    this.close();
    const d = this.doc(), e = d && this.pg(d).edges?.[src], laid = this.board.edgeList().find((x) => x.src === src);
    const pts = laid && this.board.edgePoints(laid);
    if (!e || !laid || !pts) return;
    this.select(null);
    this.selectEdge(src);
    const wx = laid.lx ?? (pts[0] + pts[pts.length - 2]) / 2, wy = laid.ly ?? (pts[1] + pts[pts.length - 1]) / 2;
    const r = this.board.el.getBoundingClientRect(), c = this.board.camera;
    const cx = r.left + (wx - c.x) * c.z, cy = r.top + (wy - c.y) * c.z;
    const p = document.createElement("div");
    p.className = "board-editor board-edge-editor sbb-layer";
    p.innerHTML = `<input class="be-label" placeholder="Label">` +
      `<div class="be-row"><select class="be-arrow" title="Arrowheads"><option value="">→ at the end</option><option value="both">↔ both ends</option><option value="none">— none</option></select>` +
      `<select class="be-line" title="Line"><option value="">solid</option><option value="dotted">dotted</option><option value="thick">thick</option></select>` +
      `<button class="be-rev" title="Point it the other way">⇄</button></div>` +
      `<div class="be-row"><button class="be-del">Delete</button><span></span><button class="be-cancel">Cancel</button><button class="be-done">Done</button></div>`;
    const $ = <T extends HTMLElement>(s: string) => p.querySelector(s) as T;
    $<HTMLInputElement>(".be-label").value = e.label ?? "";
    $<HTMLSelectElement>(".be-arrow").value = e.arrow ?? "";
    $<HTMLSelectElement>(".be-line").value = e.line ?? "";
    let reversed = false;
    $(".be-rev").onclick = () => { reversed = !reversed; $(".be-rev").classList.toggle("on", reversed); };
    const w = Math.min(innerWidth - 16, 320);
    this.place(p, () => {
      p.style.width = w + "px";
      p.style.left = Math.max(8, Math.min(innerWidth - w - 8, cx - w / 2)) + "px";
      p.style.top = Math.max(52, Math.min(innerHeight - 140, cy + 14)) + "px";
    });
    document.body.append(p);
    this.panel = p;
    // (the arrow it is of, wherever it is in the list by now: joinOpen; -1: gone meanwhile, made again)
    const page = this.edgePage(d).id, wasPaged = !!d.pages?.length;
    let sel = src, next = src;
    // (its label is kept as it is typed (typing.ts), with what others make of it (shared-text.ts); Cancel takes that back)
    const visit: Visit = {}, field = $<HTMLInputElement>(".be-label"), typed = () => field.value.trim() || undefined;
    const its = (x: DocEdge) => x.from === e.from && x.to === e.to, like = (p: BoardPage) => (p.edges ?? []).filter(its);
    let text = new SharedText("label", e.label, typed(), this.fresh((d) => like(this.pg(d))[0]?.label));
    const texts: Texts = new Map([["label", text]]);
    const edgeOf = (d: BoardDoc) => { const x = this.pg(d).edges?.[sel]; return x && its(x) ? x : null; };
    // (made again: only for something changed in it, and between what is there)
    const again = (d: BoardDoc, x: DocEdge = e): DocEdge | null => {
      const pg = this.pg(d);
      if ((sel < 0 && this.edgePage(d).id !== page && !!d.pages?.length === wasPaged) || !find(pg, e.from) || !find(pg, e.to)) return null;
      const made = { ...x };
      (pg.edges ??= []).push(made);
      sel = pg.edges.length - 1;
      return made;
    };
    const label = (d: BoardDoc) => {
      text = texts.get("label")!;
      const there = edgeOf(d), x = there ?? (text.text(typed()) !== text.other ? again(d) : null);
      if (!x) return;
      if (there) text.take(text.now, x.label);
      put(x, "label", text.keep(typed()));
    };
    const typing = new Typing((going) => {
      const was = text.copy(), at = sel, r = this.keepTyped(label, visit, going);
      if (r !== true) { texts.set("label", was); sel = at; }
      return r === true;
    }, this.due);
    let composing = false;
    field.addEventListener("compositionstart", () => { typing.now(); typing.stop(); composing = true; });
    field.addEventListener("compositionend", () => { composing = false; typing.touch(); });
    field.addEventListener("input", () => { if (!composing) typing.touch(); });
    const open: Open = (this.edge = {
      texts,
      of: (_, p) => { const d = this.doc(); next = d ? this.edgeIn(this.pg(d), p, sel) : -1; return p.edges?.[next] ?? null; },
      any: (_, p) => like(p),
      back: (_, p, was) => {
        const x = was.edges?.[sel];
        if (!x || !find(p, x.from) || !find(p, x.to) || like(p).some((y) => (y.label ?? "").includes(x.label ?? ""))) return null;
        const made = { ...x };
        next = (p.edges ??= []).push(made) - 1;
        return made;
      },
      shown: () => { sel = next; if (sel >= 0 && this.edge === open) this.selectEdge(sel); },
    });
    const shut = () => { typing.stop(); this.panelDone = null; if (this.edge === open) this.edge = null; };
    const cancel = async () => {
      shut();
      this.close();
      const s = visit.step, other = texts.get("label")!.other;
      if (!s) return;
      // (as if nothing had been typed: its step taken back, what others did since staying; another step after it: its label)
      const d = this.undos.at(-1) === s ? this.withOutside(s) : null, cur = this.doc();
      if (!d || !cur) return void this.commit((d) => { const x = edgeOf(d); if (x) put(x, "label", other); }, false, true, "inplace");
      this.undos.pop();
      this.undrawn = false;
      await this.change(this.keep(cur, d));
    };
    const done = () => {
      shut();
      const arrow = $<HTMLSelectElement>(".be-arrow").value, line = $<HTMLSelectElement>(".be-line").value;
      const other = arrow !== (e.arrow ?? "") || line !== (e.line ?? "") || reversed;
      this.close();
      void this.leave(open, this.commit((d) => {
        label(d);
        const x = edgeOf(d) ?? (other ? again(d, { ...e, label: text.other as string | undefined }) : null);
        if (!x) return;
        const set = (k: "arrow" | "line", v: string) => put(x, k, v);
        if (arrow !== (e.arrow ?? "")) set("arrow", arrow);
        if (line !== (e.line ?? "")) set("line", line);
        if (reversed) [x.from, x.to] = [x.to, x.from];
      }, true, true, "inplace", "person", visit));
    };
    // (closed some other way, Edit left or the page about to be: what is typed stays)
    this.panelDone = done;
    const del = () => { const d = this.doc(), there = d && edgeOf(d); shut(); this.close(); if (there) this.deleteEdge(sel); };
    $(".be-done").onclick = done;
    $(".be-cancel").onclick = cancel;
    $(".be-del").onclick = del;
    p.addEventListener("keydown", (k) => {
      k.stopPropagation();
      if (k.key === "Escape") cancel();
      else if (k.key === "Enter" && !(k.target instanceof HTMLSelectElement)) { k.preventDefault(); done(); }
    });
    field.focus();
  }

  private deleteEdge(src: number) {
    this.selectEdge(null);
    this.commit((d) => { this.pg(d).edges?.splice(src, 1); });
  }

  private dblclick(it: Item | null, x: number, y: number): boolean {
    if (!this.on) return false;
    if (it) { this.open(it.id, false, { x, y }); return true; }
    // a new note where the double click was (at the top level)
    this.addNote(x, y);
    return true;
  }

  // Where a new item w by h goes, centred on (cx, cy) if that is clear of
  // what is shown, else the nearest place that is (the toolbar's additions,
  // in the middle of the view: not on top of what is there, B3); its top left.
  private clearSpot(cx: number, cy: number, w: number, h: number): { x: number; y: number } {
    const free = (x: number, y: number) => !this.board.near(x - CLEAR, y - CLEAR, x + w + CLEAR, y + h + CLEAR).some((it) => it.kind !== "ink");
    const x0 = cx - w / 2, y0 = cy - h / 2, step = 40;
    if (free(x0, y0)) return { x: Math.round(x0), y: Math.round(y0) };
    for (let r = 1; r <= 40; r++) {
      let best: { x: number; y: number } | null = null, far = Infinity;
      for (let i = -r; i <= r; i++) for (const [dx, dy] of [[i, -r], [i, r], [-r, i], [r, i]]) {
        const x = x0 + dx * step, y = y0 + dy * step, dist = Math.hypot(dx, dy);
        if (dist < far && free(x, y)) { far = dist; best = { x, y }; }
      }
      if (best) return { x: Math.round(best.x), y: Math.round(best.y) };
    }
    return { x: Math.round(x0), y: Math.round(y0) };
  }

  /** A new note where (x, y) is (the world; at the top level), being written
   * (`clear`: near there, clear of what is shown). */
  addNote(x: number, y: number, clear = false) {
    const id = "n" + Math.random().toString(36).slice(2, 8);
    const at = clear ? this.clearSpot(x, y, 260, 70) : { x: Math.round(x - 130), y: Math.round(y - 30) };
    // (the others at the top level keep their places)
    return this.commit((d) => { const p = this.pg(d); p.nodes ??= []; this.freeze(d, null, p.nodes); p.nodes.push({ id, title: "", text: "", ...at }); }).then(() => this.open(id, true));
  }

  /** A new empty group where (x, y) is (at the top level; `clear`: near
   * there, clear of what is shown): notes are dragged into it. */
  addGroup(x: number, y: number, clear = false) {
    const id = "g" + Math.random().toString(36).slice(2, 8);
    const at = clear ? this.clearSpot(x, y, GROUP_W, GROUP_H) : { x: Math.round(x - GROUP_W / 2), y: Math.round(y - GROUP_H / 2) };
    // (large enough to drop things in and move them about: a person resizes it by its corner, B3)
    return this.commit((d) => { const p = this.pg(d); p.nodes ??= []; this.freeze(d, null, p.nodes); p.nodes.push({ id, kind: "group", title: "", children: [], ...at, w: GROUP_W, h: GROUP_H }); }).then(() => this.open(id, true));
  }

  /** A new note with code where (x, y) is (the world; at the top level;
   * `clear`: near there, clear of what is shown), its code being written. */
  addCode(x: number, y: number, clear = false) {
    const id = "c" + Math.random().toString(36).slice(2, 8);
    const at = clear ? this.clearSpot(x, y, 440, 80) : { x: Math.round(x - 220), y: Math.round(y - 40) };
    return this.commit((d) => { const p = this.pg(d); p.nodes ??= []; this.freeze(d, null, p.nodes); p.nodes.push({ id, code: "", ...at }); }).then(() => this.open(id, true));
  }

  // A press on the add-another control: the new item when that pointer is
  // released there (one released off it, or cancelled, adds nothing; another
  // pointer's release is not its: the hardening review's INPUT-AS-1).
  private addSamePress(e: PointerEvent): boolean {
    const id = this.connecting.value ? null : this.board.addSameAt(e.clientX, e.clientY, e.pointerType === "touch");
    if (!id) return false;
    e.preventDefault();
    const touch = e.pointerType === "touch", pid = e.pointerId;
    const done = () => { removeEventListener("pointerup", up); removeEventListener("pointercancel", cancel); };
    const up = (u: PointerEvent) => {
      if (u.pointerId !== pid) return;
      done();
      if (this.board.addSameAt(u.clientX, u.clientY, touch) === id) void this.addSame(id);
    };
    const cancel = (c: PointerEvent) => { if (c.pointerId === pid) done(); };
    addEventListener("pointerup", up);
    addEventListener("pointercancel", cancel);
    return true;
  }
  // (an addition under way: no other starts until it is done, the hardening review's INPUT-AS-2)
  private adding = false;

  /**
   * Another item of the kind of item `id`, below it (William's item 7): a
   * code item in the same language, a note with the same color and shape,
   * a question answered the same way, a sticker with the same emoji, a group
   * laid out the same way; none of its content, and no edge to it.  It goes
   * at its x, as wide, the layouts' gap under it; that place taken, the next
   * free one below what is in the way, else to its right: over no other
   * item.  In its group, if it is in one.  It is selected and shown, and a
   * note or code item is being written.  One undo step.
   */
  async addSame(id: string) {
    if (!this.on || this.adding) return;
    this.adding = true;
    try { await this.addSameNow(id); } finally { this.adding = false; }
  }
  private async addSameNow(id: string) {
    // (the item being written: what is written in it kept first, as it is then laid out)
    this.close();
    await this.inplace?.end();
    const d0 = this.doc(), f0 = d0 && find(this.pg(d0), id), it = this.board.item(id);
    if (!f0 || !it) return;
    let same: ReturnType<typeof sameKind>;
    do same = sameKind(f0.node, Math.random().toString(36).slice(2, 8), it); while (same && find(this.pg(d0!), same.node.id));
    if (!same) return;
    const nid = same.node.id;
    const at = this.spotBelow(it, it.w, same.h);
    const parent = f0.parent, o = parent ? this.board.item(parent.id)?.inner : { x: 0, y: 0 };
    if (!o) return;
    const kept = await this.commit((d) => {
      const f = find(this.pg(d), id);
      if (!f) return;
      this.freezeUp(d, f);
      const node = { ...same.node, x: Math.round((at.x - o.x) * 10) / 10, y: Math.round((at.y - o.y) * 10) / 10 } as DocNode;
      // (after it in its container: a code item runs after it, in reading order)
      f.siblings.splice(f.siblings.indexOf(f.node) + 1, 0, node);
      this.contain(f.parent, f.siblings, d);
    });
    if (kept === null || !this.board.item(nid)) return;
    // (its size was a guess until laid out (a question's options, a note's
    // width): measured now, and if it is over another item there, moved to
    // the place that size finds, in the same undo step, the correctness review's CORR-2B8-1)
    const now = this.board.item(nid)!, src = this.board.item(id) ?? it;
    if (this.inWay(src, now.x, now.y, now.w, now.h, nid).length) {
      const to = this.spotBelow(src, now.w, now.h, nid);
      await this.commit((d) => {
        const f = find(this.pg(d), nid);
        if (f) { f.node.x = Math.round((to.x - o.x) * 10) / 10; f.node.y = Math.round((to.y - o.y) * 10) / 10; this.contain(f.parent, f.siblings, d); }
      }, true);
    }
    // (written in at once: its field shown as editing starts; else the board brought to it)
    if (same.write) this.open(nid, true);
    else { this.select(nid); this.board.bringIntoView(nid); }
  }

  // What is in the way of an item w by h at (x, y), clear by CLEAR: every
  // item but strokes, the groups `it` is in, and the item itself (`self`).
  private inWay(it: Item, x: number, y: number, w: number, h: number, self?: string): Item[] {
    const mine = new Set<string>(self ? [self] : []);
    for (let p = it.parent; p; p = this.board.item(p)?.parent) mine.add(p);
    return this.board.near(x - CLEAR, y - CLEAR, x + w + CLEAR, y + h + CLEAR).filter((o) => o.kind !== "ink" && !mine.has(o.id));
  }
  // Where an item w by h goes below `it` (the world): at its x, the
  // layouts' gap under it; else under what is in the way there, as far as
  // 12 things down; else to its right, past what is in the way.  Clear of
  // every item by CLEAR, but strokes and the groups it is in.
  private spotBelow(it: Item, w: number, h: number, self?: string): { x: number; y: number } {
    const inWay = (x: number, y: number) => this.inWay(it, x, y, w, h, self);
    let x = it.x, y = it.y + it.h + ITEM_GAP;
    for (const passed = new Set<string>(); passed.size <= 12; ) {
      const hit = inWay(x, y);
      if (!hit.length) return { x: Math.round(x), y: Math.round(y) };
      for (const o of hit) passed.add(o.id);
      y = Math.max(...hit.map((o) => o.y + o.h)) + ITEM_GAP;
    }
    x = it.x + it.w + ITEM_GAP;
    y = it.y;
    for (let k = 0; k < 50; k++) {
      const hit = inWay(x, y);
      if (!hit.length) return { x: Math.round(x), y: Math.round(y) };
      x = Math.max(...hit.map((o) => o.x + o.w)) + ITEM_GAP;
    }
    return this.clearSpot(it.x + w / 2, it.y + it.h + ITEM_GAP + h / 2, w, h);
  }

  /** A question's answer, or its note (the reader's own words), as the
   * reader gave it with its controls (null: removed); one step to undo, in
   * Edit or not: answering is not editing the board's design. */
  answer(id: string, patch: { answer?: AskAnswer | null; note?: string | null }, going = false) {
    const f = (d: BoardDoc) => {
      const n = find(this.pg(d), id)?.node;
      if (n?.kind !== "ask") return;
      // (only what the question takes: an answer it refuses, a note past the length an answer may have, not kept, HARD-448-1)
      if (patch.answer !== undefined && patch.answer !== null && answerProblem(n, patch.answer)) return;
      if (typeof patch.note === "string" && patch.note.length > ASK_LIMITS.text) return;
      // (another answer: the verdict was the last one's, so it goes; the attempts stay counted)
      if ("answer" in patch && JSON.stringify(patch.answer ?? null) !== JSON.stringify(n.answer ?? null)) delete n.result;
      for (const k of ["answer", "note"] as const) {
        if (!(k in patch)) continue;
        const v = patch[k];
        if (v === null || v === undefined) delete n[k];
        else (n as any)[k] = v;
      }
    };
    // (the page `going`: kept at once, its field left as it is)
    return going ? Promise.resolve(this.keepTyped(f, {}, "gone")) : this.commit(f, false, true, "answer");
  }

  /** A question's answer checked: the answer kept, with its attempt counted
   * and the verdict (an error, the check's own failure, is not the reader's
   * attempt: not counted); one step to undo. */
  attempt(id: string, answer: AskAnswer, result: "right" | "wrong" | "error", page?: number) {
    return this.commit((d) => {
      // (the question of the page it was asked on, `page` from 0: a question's id is its page's own)
      const n = find(page === undefined ? this.pg(d) : pageOf(d, page), id)?.node;
      if (n?.kind !== "ask" || answerProblem(n, answer)) return;
      n.answer = answer;
      if (result !== "error") n.attempts = (n.attempts ?? 0) + 1;
      if (result === "wrong") n.wrongAttempts = (n.wrongAttempts ?? 0) + 1;
      n.result = result;
    }, false, true, "answer");
  }

  /** Show or hide a code item's code (its output stays). */
  toggleCode(id: string) {
    return this.commit((d) => {
      const n = find(this.pg(d), id)?.node as DocNote | undefined;
      if (!n || n.code === undefined) return;
      if (n.hideCode) delete n.hideCode;
      else n.hideCode = true;
    });
  }

  /**
   * Write an item where it is (inplace.ts): its parts become fields in its
   * own element, with a small toolbar over it.  Leaving keeps what was
   * written, as one undo step (with `fresh`, one with adding it).
   */
  open(id: string, fresh = false, at?: { x: number; y: number }) {
    // (a sticker: its picker)
    if (this.board.item(id)?.kind === "sticker") return this.pickSticker({ id });
    // (a question: shown as a note saying it, not written in place as one)
    const d = this.doc();
    if (d && find(this.pg(d), id)?.node.kind === "ask") return;
    // (already being written: a touch's tap on it selected and its double tap both say so)
    if (this.inplace?.id === id && this.inplace.active) return;
    // (the page leaving: nothing new is written)
    if (this.leaving) return;
    this.close();
    const s: InPlace = new InPlace(this.hostFor(id, { step: fresh ? this.undos.at(-1) : undefined }), id, fresh, () => {
      if (this.inplace !== s) return;
      this.inplace = null;
      void this.leave(this.itemOpen(s));
      this.select(this.selected); // (its resize handle back)
    });
    if (!s.start(at)) return;
    this.inplace = s;
    this.select(id);
  }
  // what editing in place needs of the editor
  private hostFor(item: string, visit: Visit): InPlaceHost {
    const ed = this;
    return {
      board: this.board,
      doc: () => this.doc(),
      node: (d, id) => (find(this.pg(d), id)?.node as DocNote | DocGroup | undefined) ?? null,
      commit: (f, its) => this.commit(f, false, true, "inplace", "person", its ? visit : undefined),
      keep: (f, going) => this.keepTyped(f, visit, going, true),
      keepCode: (code) => {
        const d = this.doc(), n = code === null ? null : d && (find(this.pg(d), item)?.node as DocNote | undefined);
        if (code === null) this.onTypedCode(null);
        else if (n) this.onTypedCode({ page: pageId(d!, this.pg(d!)), item: { ...n, code }, was: n.code });
      },
      due: this.due,
      fresh: (id, k) => this.fresh((d) => (find(this.pg(d), id)?.node as Record<string, unknown> | undefined)?.[k]),
      remove: (d, id) => remove(this.pg(d), id),
      run: (id) => this.onRun?.(id),
      highlight: (id) => this.highlight?.(id) ?? null,
      complete: (mode, before) => this.complete?.(mode, before) ?? Promise.resolve(null),
      docs: this.docs ? (lang) => this.docs!(lang) : null,
      addSame: (id) => this.addSame(id),
      // (from its toolbar: the focus stays in what is being written)
      openDrawer: this.onOpenDrawer ? (id) => this.onOpenDrawer?.(id, false) : null,
      canOpenDrawer: (id) => !!this.onOpenDrawer && (this.canOpenDrawer?.(id) ?? false),
      get images() { return ed.images; },
      addBeside: (id, files) => { const it = this.board.item(id); if (!it) return this.say(PICTURE_GONE); void this.addImages(files, it.x + it.w + 24, it.y, { paste: true, beside: true }).catch((e) => this.say(String((e as Error)?.message ?? e))); },
      bringing: (p) => this.bringing(p),
      writing: (id) => (this.inplace?.id === id ? this.inplace : null),
      which: () => this.which(),
      say: (text) => this.say(text),
      mdEditor: this.mdEditor,
      typeset: this.typeset,
      picture: this.picture,
      remotePictures: this.remotePictures,
    };
  }

  /**
   * The sticker picker: the emoji to choose from, by the sticker `id` to
   * change it (an icon becomes the emoji chosen), or for a new one at `at`
   * (the world; the top level), below `under` (the toolbar), with "Picture…" too (a note that is only a
   * picture: the pictures chosen, as Image adds them).  Esc or a press
   * outside it closes it.
   */
  pickSticker(o: { id?: string; at?: { x: number; y: number }; under?: HTMLElement }) {
    this.close();
    const it = o.id ? this.board.item(o.id) : null;
    if (o.id ? !it : !o.at) return;
    const p = document.createElement("div");
    p.className = "board-editor board-sticker-picker sbb-layer";
    p.dataset.sbb = "stickers";
    p.setAttribute("role", "dialog");
    p.setAttribute("aria-label", it ? "Change the sticker" : "Add a sticker");
    const grid = document.createElement("div");
    grid.className = "bs-grid";
    const choose = (emoji: string) => {
      this.close();
      if (it) {
        this.commit((d) => {
          const g = find(this.pg(d), it.id);
          if (g?.node.kind !== "sticker") return;
          g.node.emoji = emoji;
          delete g.node.icon;
          delete g.node.color;
        });
        return;
      }
      const id = "k" + Math.random().toString(36).slice(2, 8), at = o.at!;
      this.commit((d) => { const pg = this.pg(d); pg.nodes ??= []; this.freeze(d, null, pg.nodes); pg.nodes.push({ id, kind: "sticker", emoji, x: Math.round(at.x - STICKER_SIZE / 2), y: Math.round(at.y - STICKER_SIZE / 2) }); })
        .then(() => this.select(id));
    };
    for (const e of EMOJI) {
      const b = document.createElement("button");
      b.className = "bs-emoji" + (it?.emoji === e ? " on" : "");
      b.textContent = e;
      b.setAttribute("aria-label", e);
      b.onclick = () => choose(e);
      grid.append(b);
    }
    const row = document.createElement("div");
    row.className = "be-row";
    if (!it) {
      const pic = Object.assign(document.createElement("button"), { className: "bs-picture", textContent: "Picture…", title: "Add pictures: each a note that is only the picture" });
      pic.onclick = () => { this.close(); this.onPickPicture?.(); };
      row.append(pic);
    }
    const cancel = Object.assign(document.createElement("button"), { className: "be-cancel", textContent: "Cancel" });
    cancel.onclick = () => this.close();
    row.append(document.createElement("span"), cancel);
    p.append(grid, row);
    // (by the sticker, below it; a new one's, below the toolbar, in the middle of the board)
    const w = Math.min(innerWidth - 16, 340), r = this.board.el.getBoundingClientRect(), at = it && this.board.clientRect(it.id), under = o.under?.getBoundingClientRect();
    this.place(p, () => {
      p.style.width = w + "px";
      p.style.left = Math.max(8, Math.min(innerWidth - w - 8, at ? at.left + at.width / 2 - w / 2 : r.left + r.width / 2 - w / 2)) + "px";
      p.style.top = Math.max(52, Math.min(innerHeight - 260, at ? at.top + at.height + 10 : (under?.height ? under.bottom : r.top) + 10)) + "px";
    });
    document.body.append(p);
    this.panel = p;
    // (a press outside it, or Esc: closed)
    const outside = (e: PointerEvent) => { if (!p.contains(e.target as Node)) this.close(); };
    setTimeout(() => { if (this.panel === p) addEventListener("pointerdown", outside, true); }, 0);
    const unplace = this.unplace;
    this.unplace = () => { unplace?.(); removeEventListener("pointerdown", outside, true); };
    p.addEventListener("keydown", (k) => { k.stopPropagation(); if (k.key === "Escape") this.close(); });
    (grid.querySelector<HTMLElement>(".on") ?? (grid.firstElementChild as HTMLElement | null))?.focus();
  }

  // On a small or touch screen a panel is a sheet: as wide as the screen, at
  // the top of what the keyboard leaves of it (the visual viewport: an
  // iPhone does not resize the page for its keyboard), its buttons first,
  // so that the keyboard never hides them.
  private unplace: (() => void) | null = null;
  private place(p: HTMLElement, desktop: () => void) {
    if (innerWidth >= 600 && !matchMedia("(pointer: coarse)").matches) return desktop();
    p.classList.add("be-sheet");
    const row = p.querySelector(".be-done")?.closest(".be-row");
    if (row) p.prepend(row);
    const vv = window.visualViewport;
    const fit = () => {
      p.style.top = (vv?.offsetTop ?? 0) + "px";
      p.style.maxHeight = (vv?.height ?? innerHeight) + "px";
    };
    fit();
    vv?.addEventListener("resize", fit);
    vv?.addEventListener("scroll", fit);
    this.unplace = () => { vv?.removeEventListener("resize", fit); vv?.removeEventListener("scroll", fit); };
  }

  private panelDone: (() => void) | null = null; // (an arrow's panel: what is typed in it, kept)
  private close() {
    this.panelDone?.();
    this.inplace?.end();
    this.unplace?.();
    this.unplace = null;
    this.panel?.remove();
    this.panel = null;
  }

  private key(e: KeyboardEvent) {
    if (!this.isActive()) return;
    if (this.panel || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    // (undo and redo: in Edit only, as undo() and redo() say: View writes nothing, web/doc-mode.ts)
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "z") { e.shiftKey ? this.redo() : this.undo(); }
    else if (mod && e.key.toLowerCase() === "y") this.redo();
    // (the rest are the selection's: not with the focus, or the text selected, in the drawer, whose keys they aren't;
    // nor a menu's (menuKey: the focus in an open menu, or Enter on its button); undo and redo, above, are the
    // board's wherever the focus is)
    else if (!this.on || this.inDrawer() || menuKey(e) || controlKey(e)) return;
    else if ((e.key === "Delete" || e.key === "Backspace") && this.edgeSel !== null) this.deleteEdge(this.edgeSel);
    else if (e.key === "Enter" && this.edgeSel !== null) this.openEdge(this.edgeSel);
    else if (e.key === "Escape" && this.edgeSel !== null) this.selectEdge(null);
    else if ((e.key === "Delete" || e.key === "Backspace") && this.selected.length) this.deleteSelected();
    // (another of the selected item's kind below it: Alt+Enter, as the notebook's "run, insert a cell below"; B, as its "insert a cell below")
    // (a key held down adds one: its repeats are not more, INPUT-AS-2)
    else if (this.selected.length === 1 && ((e.key === "Enter" && e.altKey && !mod && !e.shiftKey) || (e.key.toLowerCase() === "b" && !mod && !e.altKey && !e.shiftKey))) { if (!e.repeat) void this.addSame(this.selected[0]); }
    else if (e.key === "Enter" && this.selected.length === 1) this.open(this.selected[0]);
    // (O: the selected note's drawer, its whole content beside the board)
    else if (e.key.toLowerCase() === "o" && !mod && !e.altKey && !e.shiftKey && this.selected.length === 1 && this.onOpenDrawer) this.onOpenDrawer(this.selected[0], true);
    else if (mod && e.key.toLowerCase() === "d" && this.selected.length) { const t = this.copied(); if (t) this.insert(t); }
    else if (mod && e.key.toLowerCase() === "a") this.select(this.board.itemsIn(-1e9, -1e9, 1e9, 1e9).filter((it) => !it.parent).map((it) => it.id));
    else if (e.key.startsWith("Arrow") && this.selected.length) { const k = e.shiftKey ? 10 : 1; this.nudge(e.key === "ArrowLeft" ? -k : e.key === "ArrowRight" ? k : 0, e.key === "ArrowUp" ? -k : e.key === "ArrowDown" ? k : 0); }
    else if (e.key === "Escape" && (this.drawing.value || this.erasing.value)) { this.drawing.value = false; this.erasing.value = false; }
    else if (e.key === "Escape" && this.connecting.value) this.connecting.value = false;
    else if (e.key === "Escape" && this.selecting.value && !this.selected.length) this.selecting.value = false;
    else if (e.key === "Escape" && this.selected.length) this.select(null);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
}

// Another of a node's kind, empty (William's item 7): its look, none of
// its content; with its kind's name for the control, its height until it
// is laid out (to find it a place), and whether it is written in at once.
// None for a stroke or a picture on its own (Image adds pictures).
export function sameKind(n: DocNode, id: string, shown?: { w: number; h: number }): { node: DocNode; label: string; h: number; write: boolean } | null {
  const pick = <T extends object>(o: T, keys: string[]) => Object.fromEntries(keys.filter((k) => (o as any)[k] !== undefined).map((k) => [k, structuredClone((o as any)[k])]));
  if (n.kind === "ink") return null;
  // (a group: as large as it shows, its items' room included, the correctness review's CORR-2B8-2)
  if (n.kind === "group") { const w = Math.round(shown?.w ?? n.w ?? GROUP_W), h = Math.round(shown?.h ?? n.h ?? GROUP_H); return { node: { id: "g" + id, kind: "group", title: "", children: [], ...pick(n, ["layout", "columns", "direction", "color"]), w, h }, label: "Group", h, write: true }; }
  if (n.kind === "sticker") return { node: { id: "k" + id, kind: "sticker", ...pick(n, ["emoji", "icon", "color", "w"]) }, label: "Sticker", h: n.w ?? STICKER_SIZE, write: false };
  if (n.kind === "ask") return { node: { id: "q" + id, kind: "ask", text: "", ...pick(n, ["input", "options", "min", "max", "step", "low", "high", "lines", "color", "w"]) } as DocNode, label: "Question", h: 110, write: false };
  const note = n as DocNote;
  if (note.code !== undefined) return { node: { id: "c" + id, code: "", ...pick(note, ["mode", "w", "color"]) }, label: "Code", h: 90, write: true };
  if (note.image && !note.text && !note.title) return null;
  return { node: { id: "n" + id, title: "", text: "", ...pick(note, ["color", "shape", "fit", "w"]) }, label: "Note", h: 70, write: true };
}

// (an item resized by its corner: a note, a sticker, or a group, B3)
const sized = (it: Item | null | undefined) => it?.kind === "note" || it?.kind === "sticker" || it?.kind === "group";
// (a new group's size: room to drop things in and move them about, B3)
const GROUP_W = 480, GROUP_H = 320;
// (the gap kept between an item dropped into a group and its other items)
const CLEAR = 16;

/** Remove a node (a group with its members) and the edges to and from it. */
export function remove(d: BoardDoc | BoardPage, id: string) {
  const f = find(d, id);
  if (!f) return;
  const gone = new Set(ids(f.node));
  f.siblings.splice(f.siblings.indexOf(f.node), 1);
  d.edges = (d.edges ?? []).filter((e) => !gone.has(e.from) && !gone.has(e.to));
  d.steps = d.steps?.map((s) => ({ ...s, focus: typeof s.focus === "string" ? s.focus : s.focus.filter((x) => !gone.has(x)) })).filter((s) => typeof s.focus !== "string" || !gone.has(s.focus));
}
