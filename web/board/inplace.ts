// Editing an item where it is (Edit mode: a double-click on it, Enter, or a
// new note).  It stays at its place, its size and its look, and its parts
// become editable there, in the order it shows them:
// - the title, as a title;
// - the picture (✕ takes it off);
// - the text, as blocks: each shown rendered until it is clicked, then its
//   Markdown, highlighted (blocks.ts);
// - the code, in the same box, highlighted; Shift+Enter runs it;
// - the detail and the link, when it has them.
// A small toolbar floats above it (on a phone, above the keyboard): run,
// { } (hide the code), + image, + code, + detail, + link, color, delete.
// There is no Cancel: leaving (a click outside, Esc) keeps what was written,
// and a whole visit is one undo step.  A part left empty is taken off.
// What is typed is kept meanwhile too (typing.ts), with nothing of it drawn;
// its code beside the board, which has it when the item is left or run
// (typed-code.ts).

import type { Board } from "./board";
import { LANGUAGE_NAMES as LANGUAGES, getOwn, type BoardDoc, type DocGroup, type DocNote } from "./doc";
import { docHead, entryExamples, searchIndex, type DocEntry } from "../docsearch";
import { ONLY_PICTURES, PICTURE_GONE, prepare, type ImageStore, type ImageInfo } from "./images";
import { highlight as highlightPython, highlightMarkdown } from "../notebook/highlight.js";
import { icon } from "./icons";
import { BlockEditor, fitHeight } from "./blocks";
import { COLORS } from "./colors";
import { mdWanted } from "../mdedit/option";
import { SharedText, type Texts } from "./shared-text";
import { atStake } from "./open";
import { Typing, type Due, type Going } from "./typing";
import { placesIn } from "../workspace/text-place";

/** What a note uses of the new Markdown editor (web/notebook/md-editor.ts). By itself: that file's own types would bring
 *  the whole editor into the board's stricter type check. */
interface MdText {
  readonly el: HTMLElement;
  readonly editor: {
    readonly c: HTMLElement; readonly ta?: HTMLTextAreaElement | null; readonly focused: boolean; select(): void;
    readonly m: { readonly T: string; readonly a: number; readonly f: number; readonly lo: number; readonly hi: number; set(a: number, f?: number): void };
  };
  value: string;
  focus(where?: "start" | "end" | { x: number; y: number; spot?: MdSpot | null } | { a: number; f: number }): void;
  /** where the caret is on the page, while it is in the text */
  caret(): { top: number; height: number } | null;
  settle(): void;
  /** in its place on the page: its Markdown itself is shown, if that's how the person has it */
  settled(): void;
  destroy(): void;
}
type MdSpot = { text: string; i: number; before: boolean; more: number };
/** The new Markdown editor's file (sagebrush-mdeditor.js, web/notebook/md-editor.ts), as the notebook's cells use it. */
export interface MdModule {
  open(o: {
    value: string; past?: string[]; placeholder: string; label?: string; remote: boolean;
    onChange(text: string): void; onCaret(): void; onKey(e: KeyboardEvent): boolean; onEdge(up: boolean): boolean;
    picture(src: string): string | null; typeset(el: Element): void;
  }): MdText;
  spotIn(shown: Element, x: number, y: number): MdSpot | null;
}
let mdModule: MdModule | null = null; // (once it is there)

export interface InPlaceHost {
  board: Board;
  doc(): BoardDoc | null;
  /** the item's node, in the page shown of a document */
  node(d: BoardDoc, id: string): DocNote | DocGroup | null;
  /** apply a change (one undo step; with `visit`, one step with what this writing of the item kept before, or with adding it) */
  commit(f: (d: BoardDoc) => void, visit: boolean): Promise<boolean | null>;
  /** keep a change as it is typed, one undo step with the visit's, nothing drawn (edit.ts `keepTyped`): false: not now;
   * "aside": in the store only, the board being drawn (the page is `going`) */
  keep(f: (d: BoardDoc) => void, going: Going): boolean | "aside";
  /** keep the item's code as it is typed, beside the board (typed-code.ts); null: there is none but what the board has */
  keepCode(code: string | null): void;
  /** those with something typed and not kept yet */
  due: Due;
  remove(d: BoardDoc, id: string): void;
  /** whether some of the item's `field`, as it is now, was written lately (edit.ts `fresh`) */
  fresh(id: string, field: string): () => boolean;
  /** run a code item (as its code is in the document) */
  run(id: string): void;
  /** the board's code highlighter (its language), once the notebook is loaded */
  highlight(id: string): ((src: string) => string) | null;
  /** Tab's completions of the code before the caret, in a language (none: Tab indents) */
  complete(mode: string, before: string): Promise<{ matches: string[]; prefix: string } | null>;
  /** the function search's index of a language; none: no search box */
  docs: ((lang: string) => Promise<DocEntry[] | null>) | null;
  /** another item of this one's kind below it, being written (Alt+Enter, William's item 7) */
  addSame(id: string): Promise<void>;
  /** the item's drawer (its whole content beside the board): the toolbar's button; null: none */
  openDrawer: ((id: string) => void) | null;
  /** whether this item has one (a note) */
  canOpenDrawer(id: string): boolean;
  images: ImageStore | null;
  /** pictures that don't go in the item: each a note of its own, beside it */
  addBeside(id: string, files: File[]): void;
  /** a picture on its way into the item: the page shown stays until it's there */
  bringing<T>(p: Promise<T>): Promise<T>;
  /** this item being written where it is, by whoever (also as that ends: not `active` then) */
  writing(id: string): InPlace | null;
  /** which document is on the board, by number */
  which(): number;
  /** said on the board */
  say(text: string): void;
  /** the new Markdown editor's file, for whoever has turned it on (mdedit/option.ts); null: not on this page */
  mdEditor: (() => Promise<MdModule>) | null;
  /** typeset the math in an element, KaTeX loaded for it if it isn't yet */
  typeset(el: HTMLElement): void;
  /** a picture's address as the shown item has it, never another site's; null: not shown */
  picture(src: string): string | null;
  /** another site's pictures shown at once, as in the shown item, not when clicked */
  remotePictures(): boolean;
}

// a small or touch screen: the toolbar docks above the keyboard
const phone = () => innerWidth < 600 || matchMedia("(pointer: coarse)").matches;

// (what is written here of an item)
const FIELDS = ["title", "text", "color", "image", "code", "hideCode", "detail", "ref"];

export class InPlace {
  el!: HTMLElement;
  private bar = document.createElement("div");
  private colors: HTMLElement | null = null;
  private group = false;
  private title!: HTMLTextAreaElement;
  private text!: BlockEditor | MdText;
  private composing = false; // (an input method at work in it)
  private past: string[] = []; // (what its text was in the blocks, as it was typed while the new editor's file came: for its Undo)
  private passed: KeyboardEvent | null = null; // (the last key the new editor left to the item)
  private code: HTMLTextAreaElement | null = null;
  private codePart: HTMLElement | null = null;
  private detail: HTMLTextAreaElement | null = null;
  private ref: HTMLInputElement | null = null;
  private pic: { key: string; info: ImageInfo } | null = null;
  private picEl: HTMLElement | null = null;
  private hasCode = false;
  // (a new code item, made as one (Code, or another of a code item's kind):
  // left with no code, it stays a code item, to be written later, the correctness review's
  // note on William's item 7; code added to a note and left empty goes)
  private bornCode = false;
  private headHeight = 0; // (an untitled code item's head, as shown)
  private hideCode = false;
  private color: string | undefined;
  // (each field of its item in the document, while others write it too: what is typed here is this person's until it is
  // left, kept meanwhile or not)
  texts: Texts = new Map();
  deleted = false; // retained for typing after a deletion elsewhere
  private typing: Typing;
  private before: any = null; // (what the fields said as an input method began: what is kept while it is at work)
  private ended = false;
  private ending: Promise<void> | null = null;
  private off: (() => void)[] = [];

  constructor(private host: InPlaceHost, readonly id: string, private fresh: boolean, private onEnd: () => void) {
    this.typing = new Typing((going) => this.keep(going), host.due);
  }

  /** Still being edited (not left). */
  get active() { return !this.ended; }

  /** Start editing (`at`: where it was double-clicked, in the world: that part gets the caret); false if the item is not there. */
  start(at?: { x: number; y: number }): boolean {
    const { board } = this.host, d = this.host.doc(), n = d && this.host.node(d, this.id);
    if (!d || !n || !board.item(this.id)) return false;
    // close enough to read and write in (far out, there are no elements at all)
    if (board.camera.z < 0.75) {
      const b = board.bounds([this.id])!, c = board.cameraFor(b.x0, b.y0, b.x1, b.y1, 1);
      board.setCamera(c.z >= 0.75 ? c : { z: 0.9, x: b.x0 - 24 / 0.9, y: b.y0 - (board.insets.top + 24) / 0.9 });
    }
    board.render();
    // (an earlier visit's element, its fields not yet kept: built again from the document)
    if (board.editing === this.id) board.editElement(null);
    const el = board.editElement(this.id);
    if (!el) return false;
    this.el = el;
    // (the caret where it was double-clicked: in its title or code as shown, before they become fields)
    const p = at && this.toClient(at), shown = p ? caretIn(el, p.x, p.y) : null;
    // (in its text too, for the new editor, which may lay it out otherwise)
    const words = p && !shown && mdModule && el.querySelector(":scope > .board-text"), spot = words ? mdModule!.spotIn(words, p.x, p.y) : null;
    this.group = n.kind === "group";
    const note = n as DocNote;
    this.color = n.color;
    this.hasCode = !this.group && note.code !== undefined;
    this.bornCode = this.fresh && this.hasCode;
    this.hideCode = !!note.hideCode;
    const pic = note.image ? getOwn(d.images, note.image) : undefined;
    if (!this.group && note.image && pic) this.pic = { key: note.image, info: pic };
    this.build(note);
    this.toolbar();
    this.listen();
    this.fit();
    if (!(this.text instanceof BlockEditor)) this.text.settled();
    const now = n as any, said = this.fields();
    for (const k of FIELDS) this.texts.set(k, new SharedText(k, now[k], said[k], this.host.fresh(this.id, k)));
    // the field to write in: the one double-clicked, where it was; else a
    // code item's code, a new or untitled note's title, or the end of its text
    let first: HTMLElement;
    const hit = shown?.part === "title" ? this.title : shown?.part === "code" ? this.code : spot && !(this.text instanceof BlockEditor) ? "text" : p ? this.fieldAt(p.x, p.y) : null;
    if (hit === "text" || (!hit && !(this.hasCode && !this.hideCode) && !this.fresh && note.text)) {
      if (hit !== "text" || !p) this.text.focus("end"); else if (this.text instanceof BlockEditor) this.text.focus(p); else this.text.focus({ ...p, spot });
      first = this.writing()!;
    } else {
      let f = (hit as HTMLTextAreaElement | HTMLInputElement | null) ?? (this.hasCode && !this.hideCode ? this.code! : this.title);
      // (not a field it doesn't show: an untitled item's first that it does, its detail or link)
      if (f.hidden) f = this.detail ?? this.ref ?? (this.title.hidden = false, this.title);
      const k = shown ? Math.min(shown.offset, f.value.length) : (hit && p && caretAt(f, p.x, p.y)) ?? f.value.length;
      f.focus({ preventScroll: true });
      f.setSelectionRange(k, k);
      first = f;
    }
    // (a double tap is followed by its mouse events, whose press takes the
    // focus to where the tap was: given back, in the click, so that a phone's keyboard opens)
    const back = () => { if (!this.ended && !this.el.contains(document.activeElement)) (first.isConnected ? first : this.writing() ?? first).focus({ preventScroll: true }); };
    document.addEventListener("click", back, true);
    const unback = () => document.removeEventListener("click", back, true);
    setTimeout(unback, 700);
    this.off.push(unback);
    requestAnimationFrame(() => { this.fit(); this.room(); this.place(); this.reveal(); });
    return true;
  }

  private toClient(w: { x: number; y: number }) {
    const { board } = this.host, r = board.el.getBoundingClientRect(), c = board.camera;
    return { x: r.left + (w.x - c.x) * c.z, y: r.top + (w.y - c.y) * c.z };
  }
  // the field at a point of the page, if any ("text": the blocks)
  private fieldAt(x: number, y: number): HTMLTextAreaElement | HTMLInputElement | "text" | null {
    for (const f of [this.title, this.text.el, this.code, this.detail, this.ref]) {
      const r = f && !f.closest("[hidden]") && f.getBoundingClientRect();
      if (r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return f === this.text.el ? "text" : (f as HTMLTextAreaElement | HTMLInputElement);
    }
    return null;
  }

  // Its element, its parts made fields: what it keeps (a code item's head,
  // its picture, its output) and fields for the rest, in the order it shows them.
  private build(n: DocNote) {
    const el = this.el;
    el.classList.add("board-editing");
    el.classList.remove("board-picture");
    const head = el.querySelector<HTMLElement>(":scope > .board-code-head");
    const out = el.querySelector<HTMLElement>(":scope > .board-code-out");
    this.title = area("be-title", n.title ?? "", "Title");
    this.title.rows = 1;
    if (head) {
      if (!head.querySelector(":scope > b")) this.headHeight = parseFloat(getComputedStyle(head).height) || 0;
      head.querySelector(":scope > b")?.remove();
      head.insertBefore(this.title, head.querySelector(".board-code-toggle"));
      // (▶ and { } stay where they are, so the title and the code do not
      // move: here they run and hide the code as it is written)
      const run = head.querySelector<HTMLElement>(".board-code-run"), toggle = head.querySelector<HTMLElement>(".board-code-toggle");
      if (run) this.runs(run);
      if (toggle) toggle.onclick = (e) => { e.stopPropagation(); this.toggleCode(); };
      toggle?.addEventListener("mousedown", (e) => e.preventDefault());
    } else if (!n.title && !this.fresh && (n.text || n.detail || n.ref || this.pic)) {
      // (an item with no title shows none: its field only once + Title asks
      // for it, what it shows staying where it was: its text, picture,
      // detail or link, CORR-9E1-1)
      this.title.hidden = true;
    }
    this.text = this.textEditor(n.text ?? "");
    const text = this.text.el;
    // (no text: none shown where its field would push down what the item
    // shows under it, its code, detail or link, until Enter in its title or
    // + Text asks for it; a new item's shown, to write in, CORR-9E1-1)
    text.hidden = !n.text && (n.code !== undefined || (!this.fresh && !!(n.detail || n.ref)));
    const parts: (HTMLElement | null)[] = [head ?? this.title, this.pic ? this.picture() : null, text];
    if (!this.group) {
      parts.push(this.codeField(n.code ?? ""), out);
      if (n.detail) parts.push(this.detailField(n.detail));
      if (n.ref) parts.push(this.refField(n.ref));
    }
    el.replaceChildren(...parts.filter((p): p is HTMLElement => !!p));
    if (this.codePart) this.codePart.hidden = !this.hasCode || this.hideCode;
  }

  // Its text's editor: the blocks, or, with the option on (mdedit/option.ts), the new Markdown editor, once its file is
  // there: it is fetched when an item is first written in, and takes over what is being written in the blocks meanwhile.
  private textEditor(value: string, past?: string[]): BlockEditor | MdText {
    const { board } = this.host, placeholder = this.group ? "Text (Markdown)" : "Text: Markdown, with math: $x^2$";
    const wanted = !!this.host.mdEditor && mdWanted(), changed = () => { this.fit(); this.place(); this.typing.touch(); };
    if (wanted && !mdModule) this.host.mdEditor!().then((m) => { mdModule = m; this.takeOver(); }, () => {}); // (offline: the blocks stay)
    this.past = [value];
    let t: BlockEditor | MdText;
    if (wanted && mdModule) {
      t = mdModule.open({
        value, past, placeholder, label: "Text",
        onChange: changed,
        onCaret() {},
        // (the keys that leave the item, or make another: listen()'s, which has them next)
        onKey: (e) => { const its = !e.isComposing && (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey || (e.altKey && !e.shiftKey)))); if (its) this.passed = e; return its; },
        onEdge: () => false,
        picture: (src) => this.host.picture(src), remote: this.host.remotePictures(),
        typeset: (el) => this.host.typeset(el as HTMLElement),
      });
    } else t = new BlockEditor(value, { render: (s) => board.markdown?.(s) ?? esc(s), typeset: board.typeset, placeholder, onChange: (v) => { if (wanted && !mdModule) { this.past.push(v); if (this.past.length > 200) this.past.shift(); } changed(); } });
    t.el.classList.add("be-text");
    return t;
  }
  // (what is being written goes on in the new editor, the caret and the focus too; never under an input method's work)
  private takeOver() {
    const was = this.text;
    if (this.ended || this.composing || !mdModule || !mdWanted() || !(was instanceof BlockEditor)) return;
    const f = was.field, text = was.value, at = f && document.activeElement === f && was.caretIn(text);
    const now = this.textEditor(text, this.past) as MdText;
    now.el.hidden = was.el.hidden;
    this.text = now;
    was.el.replaceWith(now.el);
    now.settled();
    if (at) now.focus(at);
    this.fit();
    this.place();
  }
  /** What has the caret as its text is written. */
  private writing(): HTMLElement | null { return this.text instanceof BlockEditor ? this.text.field : this.text.editor.ta ?? this.text.editor.c; }

  // its head's ▶: runs the code as it is written, the focus staying in it
  private runButton: HTMLElement | null = null;
  private runs(run: HTMLElement) {
    if (run === this.runButton) return;
    this.runButton = run;
    run.onclick = (e) => { e.stopPropagation(); this.run(); };
    run.addEventListener("mousedown", (e) => e.preventDefault());
  }
  // (the board shows something new beside the fields: ▶ once there is an engine, the code's language and colors)
  private shown(engine: boolean) {
    const run = this.el.querySelector<HTMLElement>(":scope > .board-code-head > .board-code-run");
    if (run) this.runs(run);
    this.relabel?.(engine);
  }

  private picture(): HTMLElement {
    const box = document.createElement("div");
    box.className = "be-pic";
    const img = document.createElement("img");
    img.className = "board-img";
    img.alt = "";
    img.draggable = false;
    img.style.aspectRatio = `${this.pic!.info.w} / ${this.pic!.info.h}`;
    img.src = this.pic!.info.src ?? this.host.images?.url(this.pic!.key) ?? "";
    const x = button("be-unpic", "Remove the picture");
    x.textContent = "✕";
    x.onclick = () => { this.pic = null; this.picEl?.remove(); this.picEl = null; this.save(); };
    box.append(img, x);
    return (this.picEl = box);
  }

  /** The language of its code: its own (item 16), else the board's. */
  private language(): string {
    const d = this.host.doc(), n = d && (this.host.node(d, this.id) as DocNote | null);
    return n?.mode ?? d?.mode ?? "python";
  }

  // the code: highlighted under a clear textarea (the board's language once the notebook is loaded)
  private relabel: ((engine: boolean) => void) | null = null;
  private codeField(src: string): HTMLElement {
    const part = document.createElement("div");
    part.className = "be-codepart";
    const box = document.createElement("div");
    box.className = "be-codebox";
    const pre = document.createElement("pre");
    pre.setAttribute("aria-hidden", "true");
    // (its language: the item's own, else the board's; named in the placeholder)
    let lang = this.language();
    const says = () => `${LANGUAGES[lang] ?? "Python"} (Shift+Enter runs it, and what depends on it)`;
    const ta = area("be-code", src, says());
    ta.spellcheck = false;
    ta.setAttribute("autocapitalize", "off");
    ta.setAttribute("autocomplete", "off");
    // (until its language's interpreter is loaded: Python's and Sage's own highlighting; Magma's and MATLAB's text as it is, not as Python)
    const fallback = (s: string) => (lang === "python" || lang === "cpython" || lang === "sage" ? highlightPython(s, lang === "sage") : esc(s));
    const paint = () => { pre.innerHTML = (this.host.highlight(this.id) ?? fallback)(ta.value); };
    ta.addEventListener("input", paint);
    ta.addEventListener("input", () => { this.refilter(); this.typing.touch(); });
    ta.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== ta) this.closeCompleter(); }, 150));
    ta.addEventListener("keydown", (e) => {
      // (the completions listed: ↑/↓ choose, Tab or Enter take one, Esc closes the list, not the item)
      if (this.comp && this.completerKey(e)) return;
      if (e.key === "Tab" && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        // (after a name or obj.: its completions, as the notebook's Tab; else indent)
        const s0 = ta.selectionStart, before = ta.value.slice(ta.value.lastIndexOf("\n", s0 - 1) + 1, s0);
        if (ta.selectionEnd === s0 && /[\w.]$/.test(before)) { void this.tabComplete(ta, before); return; }
        ta.setRangeText("    ", ta.selectionStart, ta.selectionEnd, "end");
        ta.dispatchEvent(new Event("input"));
      } else if (e.key === "Enter" && e.shiftKey) {
        e.preventDefault();
        this.run();
      }
    });
    paint();
    // (its language changed meanwhile, by an agent say, or its interpreter ready: named and colored as it is now)
    // (not at every layout: long code is not colored again for nothing)
    this.relabel = (engine) => {
      const now = this.language();
      if (!engine && now === lang) return;
      lang = now;
      ta.placeholder = says();
      paint();
    };
    box.append(pre, ta);
    part.append(box);
    this.code = ta;
    return (this.codePart = part);
  }
  // ---- Tab completion, as the notebook's (web/notebook/notebook.js): the
  // interpreter of the code's language completes the name before the caret;
  // one match, or a longer common prefix, is inserted; several are listed at
  // the caret, filtered as one types.
  // (`matches`: the ones listed, at most SHOWN of those that fit what is
  // typed, `more` the rest: what ↑/↓, Enter and a press choose among is
  // what is shown, the correctness review's UI-7A6-1)
  private comp: { ta: HTMLTextAreaElement; start: number; all: string[]; matches: string[]; more: number; sel: number; dot: number } | null = null;
  private completer: HTMLUListElement | null = null;
  private async tabComplete(ta: HTMLTextAreaElement, before: string) {
    const value = ta.value, pos = ta.selectionStart;
    const m = await this.host.complete(this.language(), before);
    // (stale: the code or the caret moved meanwhile, or the item was left)
    if (this.ended || ta.value !== value || ta.selectionStart !== pos || document.activeElement !== ta || !m?.matches.length) return;
    let common = m.matches[0];
    for (const x of m.matches) while (!x.startsWith(common)) common = common.slice(0, -1);
    if (common.length > m.prefix.length) insertText(ta, common.slice(m.prefix.length));
    if (m.matches.length > 1) {
      this.comp = { ta, start: pos - m.prefix.length, all: m.matches, matches: m.matches.slice(0, SHOWN), more: Math.max(0, m.matches.length - SHOWN), sel: 0, dot: m.prefix.lastIndexOf(".") };
      this.showCompleter();
    }
  }
  private showCompleter() {
    const c = this.comp!;
    const word = c.ta.value.slice(c.start, c.ta.selectionStart), dot = word.lastIndexOf(".") + 1;
    let ul = this.completer;
    if (!ul) {
      ul = this.completer = document.createElement("ul");
      ul.className = "be-completer sbb-layer";
      ul.setAttribute("role", "listbox");
      ul.setAttribute("aria-label", "Completions");
      // (a press on one takes it; the focus stays in the code)
      ul.addEventListener("mousedown", (e) => {
        const li = (e.target as Element).closest("li");
        e.preventDefault();
        if (li?.getAttribute("role") === "option") this.acceptCompletion([...ul!.children].indexOf(li));
      });
      document.body.append(ul);
    }
    ul.replaceChildren(...c.matches.map((m, i) => {
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.id = `be-comp-${i}`;
      li.setAttribute("aria-selected", String(i === c.sel));
      li.textContent = m.slice(dot);
      return li;
    }));
    if (c.more) {
      const li = document.createElement("li");
      li.className = "be-comp-more";
      li.setAttribute("role", "presentation");
      li.textContent = `${c.more} more: type to narrow`;
      ul.append(li);
    }
    ul.hidden = false;
    c.ta.setAttribute("aria-activedescendant", `be-comp-${c.sel}`);
    const r = caretRect(c.ta);
    ul.style.left = `${Math.max(4, Math.min(r.left, innerWidth - ul.offsetWidth - 4))}px`;
    ul.style.top = `${r.bottom + 2}px`;
    ul.children[c.sel]?.scrollIntoView({ block: "nearest" });
  }
  private closeCompleter() {
    this.comp?.ta.removeAttribute("aria-activedescendant");
    this.comp = null;
    if (this.completer) this.completer.hidden = true;
  }
  private acceptCompletion(i = this.comp?.sel ?? 0) {
    const c = this.comp;
    if (!c) return;
    const word = c.ta.value.slice(c.start, c.ta.selectionStart), m = c.matches[i];
    this.closeCompleter();
    if (m?.startsWith(word)) insertText(c.ta, m.slice(word.length));
  }
  // (the list as the word before the caret changes)
  private refilter() {
    const c = this.comp;
    if (!c) return;
    const word = c.ta.value.slice(c.start, c.ta.selectionStart);
    if (c.ta.selectionStart < c.start || !/^[\w.]*$/.test(word) || word.lastIndexOf(".") !== c.dot) return this.closeCompleter();
    const fit = c.all.filter((m) => m.startsWith(word));
    if (!fit.length) return this.closeCompleter();
    c.matches = fit.slice(0, SHOWN);
    c.more = fit.length - c.matches.length;
    c.sel = Math.min(c.sel, c.matches.length - 1);
    this.showCompleter();
  }
  // (a key while the list shows: true if it was the list's)
  private completerKey(e: KeyboardEvent): boolean {
    const c = this.comp!;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      c.sel = (c.sel + (e.key === "ArrowDown" ? 1 : c.matches.length - 1)) % c.matches.length;
      this.showCompleter();
    } else if ((e.key === "Tab" || e.key === "Enter") && !e.shiftKey) this.acceptCompletion();
    else if (e.key === "Escape") this.closeCompleter();
    else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  }

  private detailField(src: string): HTMLElement {
    this.detail = area("be-detail", src, "Detail, shown when zoomed in (Markdown)");
    const f = markdownField(this.detail);
    f.classList.add("board-detail");
    return f;
  }
  private refField(src: string): HTMLElement {
    const r = document.createElement("input");
    r.className = "be-ref";
    r.value = src;
    r.placeholder = "Link (https://…)";
    r.spellcheck = false;
    this.ref = r;
    return r;
  }

  // The toolbar over the item.
  private toolbar() {
    const b = this.bar;
    b.className = "ip-bar sbb-layer";
    b.setAttribute("role", "toolbar");
    b.setAttribute("aria-label", "This item");
    const tool = (cls: string, label: string, ic: string, f: () => void, plus = false) => {
      const t = button(cls, label);
      if (plus) t.append(Object.assign(document.createElement("span"), { className: "ip-plus", textContent: "+" }));
      t.append(icon(ic)!);
      t.onclick = f;
      return t;
    };
    const sw = button("ip-color", "Color");
    sw.append(Object.assign(document.createElement("span"), { className: "ip-swatch" }));
    sw.onclick = () => this.palette();
    b.append(tool("ip-title", "Add a title", "title", () => this.addPart("title"), true), tool("ip-text", "Add text", "text", () => this.addPart("text"), true));
    if (!this.group) {
      b.append(
        tool("ip-run", "Run (Shift+Enter), and what depends on it", "run", () => this.run()),
        tool("ip-hide", "Hide the code: show only its output", "code", () => this.toggleCode()),
        tool("ip-image", this.pic ? "Another picture" : "Add a picture", "image", () => this.choosePicture(), true),
        tool("ip-code", "Add code", "code", () => this.addPart("code"), true),
        tool("ip-detail", "Add a detail, shown when zoomed in", "detail", () => this.addPart("detail"), true),
        tool("ip-link", "Add a link", "link", () => this.addPart("ref"), true),
      );
    }
    if (!this.group && this.host.openDrawer && this.host.canOpenDrawer(this.id)) { const open = this.host.openDrawer; b.append(tool("ip-drawer", "Open in the panel on the right: all of it, at full size", "drawer", () => open(this.id))); }
    b.append(sw, tool("ip-delete", "Delete", "trash", () => this.del()));
    if (!this.group && this.host.docs) b.append(this.docSearch(this.host.docs));
    // (a press on the toolbar leaves the focus, and the keyboard, where they are)
    b.addEventListener("mousedown", (e) => { if ((e.target as Element).closest("button")) e.preventDefault(); });
    document.body.append(b);
    this.refresh();
  }

  // What the toolbar offers now.
  private refresh() {
    const q = (s: string) => this.bar.querySelector<HTMLElement>(s);
    q(".ip-title")!.hidden = !this.title.hidden;
    // (+ Text for a note whose text isn't shown; a code item's comes with Enter in its title, as before)
    q(".ip-text")!.hidden = !this.text.el.hidden || this.hasCode;
    // (the head's { }: its state, and its tooltip the action it now takes; its
    // name stays "Show the code", pressed while the code shows, as a toggle's
    // name should, WAI-ARIA APG, A11Y-9E1-2)
    const toggle = this.el.querySelector<HTMLElement>(":scope > .board-code-head > .board-code-toggle");
    toggle?.classList.toggle("off", this.hideCode);
    toggle?.setAttribute("aria-pressed", String(!this.hideCode));
    if (toggle) toggle.title = this.hideCode ? "Show the code" : "Hide the code (its output stays)";
    if (!this.group) {
      q(".ip-run")!.hidden = !this.hasCode;
      q(".ip-hide")!.hidden = !this.hasCode;
      q(".ip-hide")!.setAttribute("aria-pressed", String(this.hideCode));
      q(".ip-hide")!.title = this.hideCode ? "Show the code" : "Hide the code: show only its output";
      q(".ip-code")!.hidden = this.hasCode;
      q(".ip-detail")!.hidden = !!this.detail;
      q(".ip-link")!.hidden = !!this.ref;
      q(".ip-image")!.title = this.pic ? "Another picture" : "Add a picture";
      const ds = q(".ip-docs");
      if (ds) ds.hidden = !this.hasCode;
    }
    const s = q(".ip-swatch")!;
    s.style.background = this.color ?? "";
    s.classList.toggle("none", !this.color);
    if (this.color) this.el.style.setProperty("--c", this.color);
    else this.el.style.removeProperty("--c");
  }

  // The function search, as the notebook's (William: while a code item is
  // edited): the functions of its language, by name or what they do; one
  // chosen shows its documentation, and its examples can go into the code.
  private docPanel: HTMLElement | null = null;
  private docSearch(docs: (lang: string) => Promise<DocEntry[] | null>): HTMLElement {
    const box = document.createElement("span");
    box.className = "ip-docs";
    const input = document.createElement("input");
    input.type = "search";
    input.className = "ip-docs-q";
    input.placeholder = "Search functions";
    input.setAttribute("aria-label", "Search the functions of the code's language");
    input.setAttribute("autocomplete", "off");
    input.spellcheck = false;
    const list = document.createElement("ul");
    list.className = "ip-docs-list";
    list.setAttribute("role", "listbox");
    list.hidden = true;
    input.maxLength = 200;
    let found: DocEntry[] = [], sel = 0, loading = false;
    const mark = () => [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === sel)));
    const note = (s: string) => { found = []; list.replaceChildren(Object.assign(document.createElement("li"), { className: "ip-docs-note", textContent: s })); list.hidden = false; };
    // (one index load waited on at a time, whatever is typed meanwhile; when
    // it comes, what the box holds then is searched, if the box is still
    // being used: nothing typed meanwhile is kept, and a search that Esc
    // emptied, or whose box was left, shows nothing; the correctness review's CORR-7A6-2,
    // the hardening review's HARD-BEC-1)
    const search = async () => {
      if (!input.value.trim()) { list.hidden = true; found = []; return; }
      if (loading) return;
      loading = true;
      // (how many index loads it has waited on, said for its tests)
      box.dataset.loads = String(Number(box.dataset.loads ?? 0) + 1);
      let idx: DocEntry[] | null = null;
      try { idx = await docs(this.language()); } catch { idx = null; } finally { loading = false; }
      const q = input.value.trim();
      if (this.ended || !q || document.activeElement !== input) return;
      if (!idx) return note(`No function search for ${LANGUAGES[this.language()] ?? this.language()} here`);
      found = searchIndex(idx, q, 12);
      if (!found.length) return note("No function matches");
      sel = 0;
      list.replaceChildren(...found.map((e) => {
        const li = document.createElement("li");
        li.setAttribute("role", "option");
        const h = document.createElement("code");
        h.textContent = docHead(e);
        const s = document.createElement("span");
        s.textContent = e.summary ?? "";
        li.append(h, s);
        return li;
      }));
      mark();
      list.hidden = false;
    };
    input.addEventListener("input", () => void search());
    input.addEventListener("keydown", (e) => {
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && found.length) {
        e.preventDefault();
        sel = (sel + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length;
        mark();
        list.children[sel]?.scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter" && found[sel]) {
        e.preventDefault();
        this.openDoc(found[sel]);
      } else if (e.key === "Escape" && (!list.hidden || input.value)) {
        // (Esc empties the search first; again, it leaves the item)
        e.preventDefault();
        e.stopPropagation();
        input.value = "";
        list.hidden = true;
        found = [];
      }
    });
    input.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== input) list.hidden = true; }, 150));
    input.addEventListener("focus", () => { if (found.length) list.hidden = false; else if (input.value.trim()) void search(); });
    list.addEventListener("mousedown", (e) => {
      const li = (e.target as Element).closest("li");
      const i = li ? [...list.children].indexOf(li) : -1;
      e.preventDefault();
      if (found[i]) this.openDoc(found[i]);
    });
    box.append(input, list);
    return box;
  }
  // A function's documentation, under the toolbar.
  private openDoc(e: DocEntry) {
    this.docPanel?.remove();
    const p = (this.docPanel = document.createElement("div"));
    p.className = "ip-doc";
    p.setAttribute("role", "dialog");
    p.setAttribute("aria-label", docHead(e));
    const h = document.createElement("code");
    h.className = "ip-doc-head";
    h.textContent = docHead(e);
    const body = document.createElement("pre");
    body.className = "ip-doc-body";
    body.textContent = e.doc || e.summary || "";
    const ex = entryExamples(e), row = document.createElement("div");
    row.className = "ip-doc-row";
    if (ex) {
      const ins = document.createElement("button");
      ins.type = "button";
      ins.className = "ip-doc-insert";
      ins.textContent = "Insert its examples";
      ins.onclick = () => this.insertCode(ex);
      row.append(ins);
    }
    const x = document.createElement("button");
    x.type = "button";
    x.className = "ip-doc-close";
    x.textContent = "Close";
    x.onclick = () => this.closeDoc();
    row.append(x);
    p.append(h, body, row);
    p.addEventListener("keydown", (k) => { if (k.key === "Escape") { k.preventDefault(); k.stopPropagation(); this.closeDoc(); } });
    this.bar.querySelector<HTMLElement>(".ip-docs-list")!.hidden = true;
    this.bar.append(p);
    this.placeDoc();
  }
  // (beside the item, where there is room, so that the code stays in view; else under the toolbar)
  private placeDoc() {
    const p = this.docPanel;
    if (!p) return;
    p.style.width = "";
    const r = this.el.getBoundingClientRect(), b = this.bar.getBoundingClientRect();
    // (on the side with more room, narrower if it must be, down to 300 px)
    const right = innerWidth - r.right - 20, left = r.left - 20, w = Math.min(p.offsetWidth, Math.max(right, left));
    const x = w < 300 ? null : right >= left ? r.right + 12 : r.left - 12 - w;
    if (x === null) { p.style.left = p.style.top = ""; p.style.right = "0"; return; }
    p.style.width = `${w}px`;
    p.style.right = "auto";
    p.style.left = `${x - b.left}px`;
    p.style.top = `${Math.max(clearTop(), Math.min(r.top, innerHeight - p.offsetHeight - 8)) - b.top}px`;
  }
  private closeDoc() {
    this.docPanel?.remove();
    this.docPanel = null;
    if (!this.ended) this.code?.focus({ preventScroll: true });
  }
  // (code put in at the caret, on lines of its own: one undo step of the field)
  private insertCode(src: string) {
    const ta = this.code;
    if (!ta || this.ended) return;
    if (this.hideCode) this.toggleCode();
    ta.focus({ preventScroll: true });
    const k = ta.selectionStart, v = ta.value;
    const pre = k > 0 && v[k - 1] !== "\n" ? "\n" : "", post = k < v.length && v[k] !== "\n" ? "\n" : "";
    insertText(ta, pre + src.replace(/\s+$/, "") + post);
    this.closeDoc();
  }

  private addPart(k: "title" | "text" | "code" | "detail" | "ref") {
    let f: HTMLTextAreaElement | HTMLInputElement;
    if (k === "text") {
      this.text.el.hidden = false;
      this.text.focus("end");
      this.refresh();
      this.fit();
      this.place();
      return;
    }
    if (k === "title") {
      this.title.hidden = false;
      f = this.title;
    } else if (k === "code") {
      this.hasCode = true;
      // (a code item now: its state and output show in it once it runs, board.ts codeStates)
      this.el.dataset.code = this.id;
      this.hideCode = false;
      this.codePart!.hidden = false;
      f = this.code!;
    } else if (k === "detail") {
      if (!this.detail) {
        const f = this.detailField(""), r = this.el.querySelector(":scope > .be-ref");
        if (r) r.before(f);
        else this.el.append(f);
      }
      f = this.detail!;
    } else {
      if (!this.ref) this.el.append(this.refField(""));
      f = this.ref!;
    }
    this.refresh();
    f.focus();
    this.fit();
    this.place();
  }

  private toggleCode() {
    this.hideCode = !this.hideCode;
    this.codePart!.hidden = this.hideCode;
    this.refresh();
    // (shown again: as tall as its code; it could not be measured hidden)
    this.fit();
    this.place();
    this.save();
  }

  private palette() {
    if (this.colors) { this.colors.remove(); this.colors = null; return; }
    const p = document.createElement("div");
    p.className = "ip-colors";
    p.setAttribute("role", "group");
    p.setAttribute("aria-label", "Color");
    for (const [name, c] of [["None", ""], ...COLORS] as [string, string][]) {
      const s = button("ip-c" + (c ? "" : " none"), name);
      if (c) s.style.background = c;
      s.setAttribute("aria-pressed", String((this.color ?? "") === c));
      s.onclick = () => {
        this.color = c || undefined;
        p.remove();
        this.colors = null;
        this.refresh();
        this.save();
      };
      p.append(s);
    }
    this.bar.append(p);
    this.colors = p;
  }

  private choosePicture() {
    const input = Object.assign(document.createElement("input"), { type: "file", accept: "image/png,image/jpeg,image/gif,image/webp,image/svg+xml" });
    input.className = "sb-fileinput";
    input.style.cssText = "position:fixed;left:-9999px";
    input.onchange = async () => {
      input.remove();
      if (input.files?.[0]) void this.takePicture(input.files[0]).catch(this.failed);
    };
    // (one at most: a chooser cancelled earlier left its input behind)
    for (const old of document.querySelectorAll("input.sb-fileinput")) old.remove();
    document.body.append(input);
    input.click();
  }
  private failed = (e: unknown) => this.host.say(String((e as Error)?.message ?? e));
  private takePicture(f: File, paste = false) { return this.host.bringing(this.pictureIn(f, paste)); }
  private async pictureIn(f: File, paste: boolean) {
    const { images } = this.host, which = this.host.which(), ready = images && await prepare(f, { paste });
    if (!ready) return this.host.say(ONLY_PICTURES);
    const pic = { key: await images.put(ready.blob), info: { w: ready.w, h: ready.h } };
    // (left meanwhile, and open again by now: into what is written there, which keeps the picture it knows of)
    let on: InPlace | null = this;
    while (on && !on.active) { await on.end(); on = this.host.writing(this.id); }
    // (another document meanwhile: an item of its may have this one's id)
    if (which !== this.host.which()) return this.host.say(PICTURE_GONE);
    if (on && on !== this) return on.bring(pic, f);
    // (left: into the item all the same, or beside it if it has another by now)
    if (!on) {
      let there: boolean | null = true; // (null: the item is gone)
      await this.host.commit((d) => {
        const n = this.host.node(d, this.id) as DocNote | null;
        if (!n || n.image) { there = n ? false : null; return; }
        n.image = pic.key;
        (d.images ??= {})[pic.key] ??= pic.info;
      }, false);
      if (there === null) this.host.say(PICTURE_GONE);
      else if (!there) this.host.addBeside(this.id, [f]);
      return;
    }
    this.show(pic);
  }
  /** A picture of this item's, pasted before it was left and opened again: in it, or beside it where it has one. */
  private bring(pic: { key: string; info: ImageInfo }, f: File) {
    if (this.group || this.pic || this.taking) this.host.addBeside(this.id, [f]);
    else this.show(pic);
  }
  private show(pic: { key: string; info: ImageInfo }) {
    this.pic = pic;
    const old = this.picEl;
    const box = this.picture();
    if (old) old.replaceWith(box);
    else this.text.el.before(box);
    this.refresh();
    this.save();
    this.place();
  }
  // A picture pasted, whichever of its fields has the caret: the item's, as the toolbar's; where it has one already, or is a
  // group, and any more of them: beside it. (With words too, the words are what's pasted.)
  private paste(e: ClipboardEvent) {
    const files = [...(e.clipboardData?.files ?? [])];
    if (!files.length || e.clipboardData!.getData("text/plain")) return;
    e.preventDefault();
    e.stopPropagation();
    const mine = this.group || this.pic || this.taking ? null : files.shift()!;
    if (mine) { this.taking = true; void this.takePicture(mine, true).catch(this.failed).finally(() => { this.taking = false; }); }
    if (files.length) this.host.addBeside(this.id, files);
  }
  private taking = false; // (a pasted picture is on its way in)

  private listen() {
    const on = <K extends keyof DocumentEventMap>(t: EventTarget, type: K | string, f: (e: any) => void, capture = false) => {
      t.addEventListener(type, f, capture);
      this.off.push(() => t.removeEventListener(type, f, capture));
    };
    const { board } = this.host, shown = (engine: boolean) => this.shown(engine);
    board.onEditedShown = shown;
    this.off.push(() => { if (board.onEditedShown === shown) board.onEditedShown = null; });
    // leaving: a press anywhere else (or Esc)
    on(document, "pointerdown", (e: PointerEvent) => {
      const t = e.target as Element;
      if (this.el.contains(t) || this.bar.contains(t) || this.completer?.contains(t) || t.closest?.(".sb-fileinput, .me-menu, .me-colors")) return;
      // (its grip drags it, still being written, William's B2)
      if (this.host.board.gripAt(e.clientX, e.clientY, e.pointerType === "touch") === this.id) return;
      this.end();
    }, true);
    const keys = (e: KeyboardEvent) => {
      // (the board's and the page's keys are not for these fields)
      e.stopPropagation();
      // (the new editor's own: its input method's, or one that closed the bar under a paste)
      if (e.key === "Escape" && e !== this.passed && (e.target as Element).closest?.(".me")) return;
      if (e.key === "Escape") { e.preventDefault(); this.end(); }
      else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); this.end(); }
      // (Alt+Enter: a code item run, then another item of its kind below it, written in; as the notebook's "run, insert a cell below")
      else if (e.key === "Enter" && e.altKey && !e.shiftKey) {
        e.preventDefault();
        if (e.repeat) return;
        void (async () => { if (this.hasCode) await this.run(); await this.host.addSame(this.id); })();
      }
      else if (e.key === "Enter" && e.target === this.title && !e.shiftKey) {
        e.preventDefault();
        this.text.el.hidden = false;
        this.text.focus("start");
        this.fit();
      }
    };
    on(this.el, "paste", (e: ClipboardEvent) => this.paste(e), true);
    on(this.el, "keydown", keys);
    on(this.bar, "keydown", keys);
    on(this.el, "input", () => { this.fit(); this.place(); this.typing.touch(); });
    // (the new editor puts its caret just after it has the focus)
    on(this.el, "focusin", (e: FocusEvent) => { if ((e.target as Element).closest(".me")) requestAnimationFrame(() => this.reveal()); else this.reveal(); });
    for (const t of ["compositionstart", "compositionend"]) on(this.el, t, () => {
      this.composing = t === "compositionstart";
      this.before = this.composing ? this.fields() : null;
      if (this.composing) this.typing.key();
      else { this.typing.touch(); setTimeout(() => this.takeOver(), 0); }
    }, t === "compositionstart");
    const vv = window.visualViewport;
    if (vv) for (const t of ["resize", "scroll"]) on(vv, t, () => { this.place(); this.reveal(); });
    on(window, "resize", () => this.place());
  }

  /** Fields as tall as what they hold. */
  private fit() {
    for (const ta of this.el.querySelectorAll<HTMLTextAreaElement>("textarea")) {
      // (a hidden field has no height to measure: measured when it shows)
      if (!ta.offsetParent || ta.closest(".me")) continue; // (nor the new editor's, which sizes its own)
      fitHeight(ta);
    }
    // (an untitled code item's head as tall as it was while its title is empty: the code below stays where it was)
    if (this.headHeight) this.title.style.maxHeight = this.title.value ? "" : this.headHeight + "px";
  }

  /** The toolbar above the item (below it if there is no room), or, on a
   * phone, a thin row right under the Edit toolbar (William: the keyboard and
   * the toolbars filled the screen), within what the keyboard leaves. */
  place() {
    if (this.ended) return;
    const b = this.bar, vv = window.visualViewport;
    if (phone()) {
      b.classList.add("ip-dock");
      const tb = document.querySelector(".board-toolbar:not([hidden])")?.getBoundingClientRect();
      const L = vv?.offsetLeft ?? 0, W = vv?.width ?? innerWidth, bw = b.offsetWidth;
      const mid = tb ? tb.left + tb.width / 2 : L + W / 2;
      b.style.top = Math.round(Math.max(tb ? tb.bottom : 48, vv?.offsetTop ?? 0)) + "px";
      b.style.left = Math.round(Math.max(L, Math.min(L + W - bw, mid - bw / 2))) + "px";
      return;
    }
    const r = this.el.getBoundingClientRect(), bw = b.offsetWidth, bh = b.offsetHeight, top0 = clearTop();
    let top = r.top - bh - 8;
    if (top < top0) top = r.bottom + 8 + bh <= innerHeight ? r.bottom + 8 : top0;
    b.style.top = Math.round(Math.min(top, innerHeight - bh - 8)) + "px";
    b.style.left = Math.round(Math.max(8, Math.min(innerWidth - bw - 8, r.left))) + "px";
    this.placeDoc();
  }

  // Room for the toolbar above the item or below it, so that it covers
  // nothing of it (on a phone it is under the Edit toolbar): the board moves
  // down only if there is room for it in neither place (William: the text
  // being written stays where it was as editing starts, if it can).
  private room() {
    if (phone()) return;
    const r = this.el.getBoundingClientRect(), bh = this.bar.offsetHeight, need = clearTop() + bh + 8;
    if (r.top < need && r.bottom + 8 + bh > innerHeight) this.host.board.panBy(0, r.top - need);
    this.host.board.render();
  }

  // The field being written in, in view: below the top bar, the Edit
  // toolbar (and on a phone the item's), above the keyboard, within the sides.
  private reveal() {
    const a = document.activeElement;
    if (this.ended || !(a instanceof HTMLElement) || !this.el.contains(a)) return;
    // (on a phone, below the item's toolbar, under the Edit toolbar)
    const vv = window.visualViewport, top = Math.max((vv?.offsetTop ?? 0) + 48, clearTop(), phone() ? this.bar.getBoundingClientRect().bottom + 6 : 0);
    const bottom = (vv ? vv.offsetTop + vv.height : innerHeight) - 8;
    const left = (vv?.offsetLeft ?? 0) + 8, right = (vv ? vv.offsetLeft + vv.width : innerWidth) - 8;
    // (the new editor is one field, as tall as the whole text: its caret, up and down)
    const f = a.getBoundingClientRect(), c = this.text instanceof BlockEditor || !this.text.el.contains(a) ? null : this.text.caret(), r = c ? new DOMRect(f.left, c.top, f.width, c.height) : f, need = Math.min(r.height, 48);
    const dy = r.top < top ? r.top - top : r.top + need > bottom ? r.top + need - bottom : 0;
    const dx = r.left < left ? r.left - left : r.right > right && r.width <= right - left ? r.right - right : 0;
    if (dx || dy) this.host.board.panBy(dx, dy);
  }

  // What the fields say, written into its node, with what others made of it meanwhile (shared-text.ts).
  private apply(d: BoardDoc, n: any, code: boolean) {
    const typed: any = {};
    this.fill(d, typed);
    for (const [k, t] of this.texts) {
      t.take(t.now, n[k]);
      if (!code && (k === "code" || (k === "hideCode" && n.code === undefined))) continue;
      const v = t.keep(typed[k]);
      if (v === undefined) delete n[k]; else n[k] = v;
    }
  }
  private fields() { const o: any = {}; this.fill({} as BoardDoc, o); return o; }
  /** Whether something was typed or changed in it that isn't kept yet, or is being composed. */
  get typed() { const f = this.fields(); return this.composing || [...this.texts].some(([k, t]) => (f[k] ?? "") !== (t.said ?? "")); }
  /** Whether something of it, kept or not, is this person's. */
  get mine() { return this.typed || [...this.texts.values()].some((t) => t.mine); }
  /** …still, for a change made elsewhere of `base`, the item then (open.ts). */
  atStake(base: any) { return this.typed || atStake({ texts: this.texts, busy: (k) => this.busy(k) }, base); }
  /** Whether a field is being written, or can't show what others make of it (open.ts). */
  busy(k: string): boolean {
    if (this.ended) return false;
    const there: Record<string, unknown> = { title: true, text: true, color: true, code: this.hasCode, detail: this.detail, ref: this.ref };
    return this.composing || !there[k] || ((this.fields()[k] ?? "") !== (this.texts.get(k)?.said ?? ""));
  }
  /** What others made of a field that is a text as any by now is in the board: here too, the caret at the same words. */
  came() {
    const its = [...this.texts].filter(([, t]) => t.stood);
    if (this.ended || !its.length) return;
    for (const [k, t] of its) {
      const v = String(t.now ?? "");
      if (k === "text") this.sayText(v);
      else if (k === "color") { this.color = v || undefined; this.refresh(); }
      else sayNow({ title: this.title, code: this.code!, detail: this.detail!, ref: this.ref! }[k]!, v);
      if (v && k === "title") this.title.hidden = false;
      if (k === "code") this.relabel?.(true);
    }
    const said = this.fields();
    for (const [k, t] of its) this.texts.set(k, t.shown(said[k]));
    this.fit();
    this.place();
  }
  private sayText(v: string) {
    const t = this.text;
    if (v) t.el.hidden = false;
    if (t.value === v) return;
    if (t instanceof BlockEditor) return t.follow(v, placesIn(t.value, v));
    const { a, f, lo, hi, T } = t.editor.m, to = placesIn(T, v.replace(/\r\n?/g, "\n"));
    t.value = v;
    const [s, e] = to.range(lo, hi);
    t.editor.m.set(f < a ? e : s, f < a ? s : e);
    if (t.editor.ta) t.editor.ta.setSelectionRange(s, e, f < a ? "backward" : "forward"); else if (t.editor.focused) t.editor.select();
  }
  private fill(d: BoardDoc, n: any) {
    const v = (el: HTMLInputElement | HTMLTextAreaElement | null) => (el?.value ?? "").trim();
    const set = (k: string, val: string | boolean | undefined) => { if (val) n[k] = val; else delete n[k]; };
    if (this.before) {
      for (const k of FIELDS) if (k in this.before) n[k] = this.before[k]; else delete n[k];
      if (this.pic) (d.images ??= {})[this.pic.key] ??= { w: this.pic.info.w, h: this.pic.info.h };
      return;
    }
    set("title", v(this.title));
    set("text", this.text.value.trim());
    set("color", this.color);
    if (this.group) return;
    set("image", this.pic?.key);
    if (this.pic) (d.images ??= {})[this.pic.key] ??= { w: this.pic.info.w, h: this.pic.info.h };
    const c = this.codeNow();
    set("code", c || undefined);
    if (!c && this.bornCode && this.hasCode) n.code = "";
    set("hideCode", !!c && this.hideCode);
    set("detail", v(this.detail));
    set("ref", v(this.ref));
  }
  // (code left empty: no code)
  private codeNow() { return this.hasCode ? this.code!.value.replace(/\s+$/, "") : ""; }

  /** Keep what is written: the visit's undo step, or part of it (`code`: its code too, which then runs). */
  private async save(code = false) {
    this.typing.stop();
    await this.host.commit((d) => {
      const n = this.host.node(d, this.id);
      if (n) this.apply(d, n, code);
    }, true);
    this.keepCode();
  }
  /** What is typed so far, kept while it is being written (typing.ts): the fields, the caret and an input method's work are
   * left alone, and nothing is drawn or run. Its code goes to the board only as the page does. */
  private keep(going: Going): boolean {
    if (this.ended) return true;
    const texts = new Map([...this.texts].map(([k, t]) => [k, t.copy()]));
    const r = this.host.keep((d) => {
      const n = this.host.node(d, this.id);
      if (n) this.apply(d, n, going === "gone");
    }, going);
    if (r !== "aside" || going !== "gone") this.keepCode(); else this.host.keepCode(null);
    // (not in the document: what is known of it is as before)
    if (r !== true && going !== "gone") this.texts = texts;
    return r === true;
  }
  private keepCode() {
    const t = this.texts.get("code")!, typed = this.fields().code as string | undefined;
    if ((typed ?? "") === (t.said ?? "")) return this.host.keepCode(null);
    this.host.keepCode(String(t.text(typed) ?? ""));
    if (!this.ended) this.typing.wait();
  }

  /** Run its code as it is written (Shift+Enter, ▶): kept, then run. */
  async run() {
    if (!this.hasCode) return;
    const d = this.host.doc(), before = d && (this.host.node(d, this.id) as DocNote | null)?.code, c = this.codeNow();
    await this.save(true);
    // (changed code runs as the board is laid out again; unchanged, it is run here)
    if (c && c === before) this.host.run(this.id);
  }

  private del() {
    this.close();
    this.ending = (async () => {
      await this.host.commit((d) => this.host.remove(d, this.id), true);
      this.finish();
    })();
  }

  /** Leave, keeping what is written (a new item left empty is kept too, to
   * be moved and written in later: William's B2); done when it is kept. */
  end(): Promise<void> {
    if (this.ending) return this.ending;
    if (this.ended) return Promise.resolve();
    this.close();
    return (this.ending = (async () => {
      await this.save(true);
      this.finish();
    })());
  }

  /** Leave without keeping anything (the item is gone: undone, or removed by someone else). */
  abandon() {
    if (this.ended) return;
    this.close();
    this.host.keepCode(null);
    this.texts = new Map();
    this.finish();
  }

  private close() {
    this.before = null;
    if (!(this.text instanceof BlockEditor)) { this.text.settle(); this.text.el.inert = true; } // (what an input method has goes in; no more is taken)
    this.typing.stop();
    this.ended = true;
    for (const f of this.off) f();
    this.off = [];
    this.bar.remove();
    this.completer?.remove();
    for (const ta of this.el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea, input")) ta.readOnly = true;
  }
  // (its element is built again from the document)
  private finish() {
    if (this.host.board.editingElement === this.el) this.host.board.editElement(null);
    if (!(this.text instanceof BlockEditor)) this.text.destroy();
    this.onEnd();
  }
}

// Where the board is clear of the top bar and the Edit toolbar (page coordinates).
const clearTop = () => Math.max(48, document.querySelector(".board-toolbar:not([hidden])")?.getBoundingClientRect().bottom ?? 0) + 6;

// (the completions listed at most: the notebook's 500)
const SHOWN = 500;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** A field says what others made of it, its caret or selection at the same words. */
export function sayNow(e: HTMLInputElement | HTMLTextAreaElement, v: string) {
  if (e.value === v) return;
  const [s, z] = placesIn(e.value, v).range(e.selectionStart ?? 0, e.selectionEnd ?? 0), way = e.selectionDirection ?? undefined;
  e.value = v;
  e.setSelectionRange(s, z, way);
}
function area(cls: string, value: string, placeholder: string) {
  const ta = document.createElement("textarea");
  ta.className = cls;
  ta.rows = 1; // (then as tall as what it holds: fit())
  ta.value = value;
  ta.placeholder = placeholder;
  return ta;
}

// Text put in a field as typed (the field's own undo keeps it).
function insertText(ta: HTMLTextAreaElement, s: string) {
  ta.focus({ preventScroll: true });
  if (!document.execCommand("insertText", false, s)) {
    ta.setRangeText(s, ta.selectionStart, ta.selectionEnd, "end");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

// The caret of a highlighted field, on the page: in its highlighted copy, laid out as its text is.
function caretRect(ta: HTMLTextAreaElement): { left: number; bottom: number } {
  const pre = ta.previousElementSibling, k = ta.selectionStart;
  const fall = ta.getBoundingClientRect();
  if (!(pre instanceof HTMLPreElement)) return { left: fall.left, bottom: fall.bottom };
  const walk = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
  let n = 0;
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    const len = t.textContent!.length;
    if (n + len >= k) {
      const r = document.createRange();
      r.setStart(t, k - n);
      r.collapse(true);
      const b = r.getClientRects()[0] ?? r.getBoundingClientRect();
      if (b && (b.left || b.bottom)) return { left: b.left, bottom: b.bottom };
      break;
    }
    n += len;
  }
  return { left: fall.left, bottom: fall.bottom };
}

function button(cls: string, label: string) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cls;
  b.title = label;
  b.setAttribute("aria-label", label);
  return b;
}

// The text position under a point of the page, and its place in the text
// of `within` (null if the point is not on its text).
function caretPoint(within: Element, x: number, y: number): number | null {
  const doc = document as any;
  const at: { node: Node; offset: number } | null = doc.caretPositionFromPoint
    ? (({ offsetNode, offset }: any = doc.caretPositionFromPoint(x, y) ?? {}) => (offsetNode ? { node: offsetNode, offset } : null))()
    : (({ startContainer, startOffset }: any = doc.caretRangeFromPoint?.(x, y) ?? {}) => (startContainer ? { node: startContainer, offset: startOffset } : null))();
  if (!at || !within.contains(at.node) || at.node.nodeType !== Node.TEXT_NODE) return null;
  let k = 0;
  const walk = document.createTreeWalker(within, NodeFilter.SHOW_TEXT);
  for (let t = walk.nextNode(); t && t !== at.node; t = walk.nextNode()) k += t.textContent!.length;
  return k + at.offset;
}
// ...in an item as shown: its title's or its code's (their text is the field's)
function caretIn(el: HTMLElement, x: number, y: number): { part: "title" | "code"; offset: number } | null {
  for (const [part, sel] of [["title", ":scope > b, :scope > .board-code-head > b"], ["code", ":scope > .board-code-src"]] as const) {
    // (a title with math typeset is not its source's text: no place in it)
    const e = el.querySelector(sel), k = e && !e.querySelector(".math") ? caretPoint(e, x, y) : null;
    if (k !== null) return { part, offset: k };
  }
  return null;
}
// ...in a highlighted field, from its highlighted copy, laid out as its text is
function caretAt(f: HTMLTextAreaElement | HTMLInputElement, x: number, y: number): number | null {
  const pre = f.previousElementSibling;
  if (!(pre instanceof HTMLPreElement)) return null;
  pre.style.pointerEvents = "auto";
  f.style.pointerEvents = "none";
  const k = caretPoint(pre, x, y);
  pre.style.pointerEvents = "";
  f.style.pointerEvents = "";
  return k === null ? null : Math.min(f.value.length, k);
}

// A Markdown field, highlighted: its text, coloured, under the textarea,
// whose own text is clear (only its caret and selection show).  Colours only,
// so the two keep the same widths.
export function markdownField(ta: HTMLTextAreaElement): HTMLElement {
  const box = document.createElement("div");
  box.className = "be-md";
  const pre = document.createElement("pre");
  pre.setAttribute("aria-hidden", "true");
  box.append(pre, ta);
  const paint = () => {
    pre.innerHTML = highlightMarkdown(ta.value, false);
    pre.scrollTop = ta.scrollTop;
  };
  ta.addEventListener("input", paint);
  ta.addEventListener("scroll", () => { pre.scrollTop = ta.scrollTop; });
  paint();
  return box;
}
