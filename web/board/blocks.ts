// A Markdown text edited as blocks, as in Notion, without contenteditable:
// the text is a list of blocks (paragraphs, headings, list items, quotes,
// display math, fenced code), each shown rendered (the host's safe Markdown
// renderer, and KaTeX) until it is clicked.  Then it is its own Markdown, in
// a clear textarea over its highlighted copy, sized to fit, where it was.
// - Enter at the end of a block starts another (a list item, the next item;
//   an empty item ends the list); Shift+Enter is a new line in the block.
// - Backspace at the start joins a block to the one before (the first loses
//   its marker: a heading, an item or a quote becomes a paragraph); Delete
//   at the end joins the next one to it.
// - The arrows cross from block to block, keeping the caret's column.
// - What a block is follows its Markdown: "# " or "- " at its start makes it
//   a heading or a list item as it is typed.
// - A paste is text (Markdown or plain), never HTML.
// The Markdown stays the document: blocks are cut from it, with the space
// between them, and joined back exactly; there is no model to convert back.
// Nothing here is the board's: the notebook's Markdown cells can use it.

import { highlightMarkdown } from "../notebook/highlight.js";
import css from "./blocks.css" with { type: "text" };

// (its stylesheet, once a page, first: the page's own rules win)
function addStyle() {
  if (document.querySelector("style[data-mb]")) return;
  const s = document.createElement("style");
  s.dataset.mb = "";
  s.textContent = css;
  document.head.prepend(s);
}

export type BlockKind = "paragraph" | "heading" | "item" | "quote" | "math" | "code";

/** A block's Markdown, and the space after it (before the next block; "" for the last). */
export interface Block { src: string; sep: string }
/** A change of the text being written: at `at`, `del` went and `ins` came; the caret or selection before it. */
/** `cuts`: the blocks before and after, and the caret after, where a key made or joined them (or all was one field): what
 *  the text alone doesn't tell. */
type Step = { at: number; del: string; ins: string; s: number; e: number; cuts?: { was: Block[]; now?: Block[]; c?: number } };
type Steps = { done: Step[]; undone: Step[] };

const BLANK = /^[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const MATH = /^ {0,3}(\$\$|\\\[)/;
const HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:[ \t]+|$)/;
const QUOTE = /^ {0,3}>/;
const starts = (l: string) => FENCE.test(l) || MATH.test(l) || HEADING.test(l) || ITEM.test(l) || QUOTE.test(l);

/** What a block is, from its first line. */
export function kindOf(src: string): BlockKind {
  const l = src.split("\n", 1)[0];
  return FENCE.test(l) ? "code" : MATH.test(l) ? "math" : HEADING.test(l) ? "heading" : ITEM.test(l) ? "item" : QUOTE.test(l) ? "quote" : "paragraph";
}

/** A Markdown text as blocks (blank lines before the first and after the last are left out). */
export function splitBlocks(text: string): Block[] {
  const lines = text.split("\n"), out: Block[] = [];
  let i = 0;
  while (i < lines.length && BLANK.test(lines[i])) i++;
  while (i < lines.length) {
    const l = lines[i];
    let j = i; // the block's last line
    const fence = FENCE.exec(l);
    if (fence) {
      const close = new RegExp(`^ {0,3}${fence[1][0] === "`" ? "`" : "~"}{${fence[1].length},}[ \\t]*$`);
      for (j = i + 1; j < lines.length && !close.test(lines[j]); j++);
      j = Math.min(j, lines.length - 1);
    } else if (MATH.test(l)) {
      const open = MATH.exec(l)!, rest = l.slice(open[0].length), end = open[1] === "$$" ? "$$" : "\\]";
      if (!rest.includes(end)) for (j = i + 1; j < lines.length && !lines[j].includes(end); j++);
      j = Math.min(j, lines.length - 1);
    } else if (HEADING.test(l)) {
      j = i;
    } else if (ITEM.test(l)) {
      // Its continuation lines, including list items nested under it, up to
      // a blank line or the next block at this item's level.  Keeping the
      // children with their parent gives the Markdown renderer the context
      // it needs: four leading spaces on their own mean a code block.
      const indent = ITEM.exec(l)![1].length;
      while (j + 1 < lines.length && !BLANK.test(lines[j + 1])) {
        const item = ITEM.exec(lines[j + 1]);
        if (starts(lines[j + 1]) && !(item && item[1].length > indent)) break;
        j++;
      }
    } else if (QUOTE.test(l)) {
      while (j + 1 < lines.length && QUOTE.test(lines[j + 1])) j++;
    } else {
      while (j + 1 < lines.length && !BLANK.test(lines[j + 1]) && !starts(lines[j + 1])) j++;
    }
    let k = j + 1;
    while (k < lines.length && BLANK.test(lines[k])) k++;
    // (the space between: its newlines, and what blank lines hold)
    out.push({ src: lines.slice(i, j + 1).join("\n"), sep: k < lines.length ? "\n" + lines.slice(j + 1, k).map((b) => b + "\n").join("") : "" });
    i = k;
  }
  return out;
}

// (at least one block: an empty text is one empty block)
const copies = (bs: Block[]) => bs.map((b) => ({ ...b }));
const splitOne = (text: string): Block[] => { const b = splitBlocks(text); return b.length ? b : [{ src: "", sep: "" }]; };

/** …and all of it: blank lines at its ends are empty blocks there, so joined again it's the same text. */
function cut(text: string): Block[] {
  const bs = splitBlocks(text);
  if (!bs.length) return [{ src: text, sep: "" }];
  const body = joinBlocks(bs), at = text.indexOf(body), end = text.slice(at + body.length);
  if (end) { bs[bs.length - 1].sep = end; bs.push({ src: "", sep: "" }); }
  if (at) bs.unshift({ src: "", sep: text.slice(0, at) });
  return bs;
}

export function joinBlocks(bs: Block[]): string {
  return bs.map((b, i) => b.src + (i < bs.length - 1 ? b.sep : "")).join("");
}

// a block's marker: "# ", "- ", "1. ", "> " (null if it has none)
function marker(src: string): string | null {
  const m = /^ {0,3}#{1,6}[ \t]*/.exec(src) ?? ITEM.exec(src) ?? /^ {0,3}>[ \t]?/.exec(src);
  return m ? m[0] : null;
}
// the marker of the item after this one: "- " again, or the next number
function nextItem(src: string): string {
  const m = ITEM.exec(src)!, n = /^(\d+)([.)])$/.exec(m[2]);
  return m[1] + (n ? `${+n[1] + 1}${n[2]}` : m[2]) + " ";
}

/** What makes one text the other: at `at`, `del` goes and `ins` comes (`c`: not after it, where the caret is known). */
function change(was: string, now: string, c = now.length) {
  let z = 0, a = 0;
  for (const m = Math.min(was.length, now.length - c); z < m && was[was.length - 1 - z] === now[now.length - 1 - z]; ) z++;
  for (const m = Math.min(was.length, now.length) - z; a < m && was[a] === now[a]; ) a++;
  return { at: a, del: was.slice(a, was.length - z), ins: now.slice(a, now.length - z) };
}

// A field as tall as its lines, exactly: scrollHeight is a whole number of
// pixels, and what is below the field would move by its rounding as editing starts.
export function fitHeight(ta: HTMLTextAreaElement) {
  ta.style.height = "auto";
  const cs = getComputedStyle(ta), lh = parseFloat(cs.lineHeight), h = ta.scrollHeight;
  const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const border = cs.boxSizing === "border-box" ? parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth) : 0;
  ta.style.height = (lh > 0 ? Math.max(1, Math.round((h - pad) / lh)) * lh + pad + border : h) + "px";
}

export interface BlockEditorOptions {
  /** Markdown to HTML: the host's safe renderer (this never renders markup itself) */
  render: (src: string) => string;
  /** math in rendered blocks (KaTeX), if any */
  typeset?: ((el: HTMLElement) => void) | null;
  /** the source's highlighting (HTML of escaped text); Markdown's by default */
  highlight?: (src: string) => string;
  placeholder?: string;
  /** Keep empty blocks (blank lines) where Enter makes them, rather than dropping them: the agents page's composer,
   *  where space between parts of a message is wanted while writing it (William, Dec 15) */
  keepEmpty?: boolean;
  /** Ctrl/Cmd+A selects the whole text, not the block's alone: all of it is one field, as its Markdown, while some of it
   *  is selected. Undo and Redo are the whole text's then too, over all its blocks. (With keepEmpty) */
  selectsAll?: boolean;
  /** Its name: then it's a named text field, reached with Tab, also while nothing of it is being written in (its
   *  textarea is there only then) */
  label?: string;
  /** after every change of the text */
  onChange?: (value: string) => void;
  /** a key in the block being written, before the editor's own: true if the host took it (a notebook's Shift+Enter) */
  onKey?: (e: KeyboardEvent) => boolean;
  /** a key that split, joined or unmarked a block, so changed the text with no input event: the text before and after */
  onBlockKey?: (e: KeyboardEvent, from: string, to: string) => void;
  /** Tab/Shift+Tab indent/outdent the touched lines (a notebook text cell). */
  tabIndents?: boolean;
  /** ↑ on the first line of the first block, ↓ on the last of the last: true if the host moved on (to another cell) */
  onEdge?: (up: boolean) => boolean;
}

export class BlockEditor {
  readonly el = document.createElement("div");
  private blocks: Block[];
  private views: HTMLElement[] = [];
  private active = -1;
  private box = document.createElement("div");
  private pre = document.createElement("pre");
  private ta = document.createElement("textarea");
  private pressed = false; // a block pressed, its click to come

  constructor(value: string, private o: BlockEditorOptions) {
    addStyle();
    this.el.className = "mb";
    this.blocks = splitOne(value);
    this.box.className = "be-md mb-edit";
    this.pre.setAttribute("aria-hidden", "true");
    this.ta.rows = 1;
    this.ta.spellcheck = true;
    if (o.label) this.ta.setAttribute("aria-label", o.label);
    this.box.append(this.pre, this.ta);
    this.ta.addEventListener("input", (e) => { this.typed((e as InputEvent).inputType ?? ""); this.input(); });
    // (Undo from the browser's own menu)
    this.ta.addEventListener("beforeinput", (e) => {
      if (/^history/.test(e.inputType)) { if (this.history(e.inputType === "historyRedo")) e.preventDefault(); }
      else if (!e.isComposing) this.sel = [this.ta.selectionStart, this.ta.selectionEnd];
    });
    // (what an input method composes is a step of its own, from here on)
    this.ta.addEventListener("compositionstart", () => { this.open = false; });
    if (o.selectsAll) {
      this.ta.addEventListener("compositionstart", () => { this.composing = true; });
      this.ta.addEventListener("compositionend", () => { this.composing = false; queueMicrotask(() => this.settle()); });
      // (nothing is moved under a press: words may be selected with it)
      this.ta.addEventListener("pointerdown", () => {
        const up = () => { removeEventListener("pointerup", up); removeEventListener("pointercancel", up); this.held = false; setTimeout(() => this.settle()); };
        this.held = true;
        addEventListener("pointerup", up); addEventListener("pointercancel", up);
      });
    }
    this.ta.addEventListener("keydown", (e) => this.key(e));
    this.ta.addEventListener("paste", (e) => this.paste(e));
    // (focus gone elsewhere: the block is shown again)
    this.ta.addEventListener("blur", (e) => { if (!this.pressed && !this.el.contains(e.relatedTarget as Node | null)) this.deactivate(); });
    // A click on a block writes in it, the caret where it was (a link in it
    // is not followed).  The press takes the focus from the block being
    // written; it is shown again only once the click is done, so that nothing
    // moves under the pointer between the press and the click.
    this.el.addEventListener("pointerdown", (e) => {
      if (!(e.target as Element).closest?.(".mb-block")) return;
      this.pressed = true;
      // (no click came: shown again if the focus went elsewhere; a touch's
      // mouse events, and its click, come a little after it ends)
      // (a touch that scrolls ends in a pointercancel, and no click comes)
      const up = () => {
        removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
        setTimeout(() => {
          if (this.pressed && !this.el.contains(document.activeElement)) this.deactivate();
          this.pressed = false;
        }, 400);
      };
      addEventListener("pointerup", up); addEventListener("pointercancel", up);
    });
    this.el.addEventListener("click", (e) => {
      this.pressed = false;
      if ((e.target as Element).closest?.("a")) e.preventDefault();
      const v = (e.target as Element).closest?.(".mb-block") as HTMLElement | null, i = v ? this.views.indexOf(v) : -1;
      if (i >= 0) this.activate(i, { x: e.clientX, y: e.clientY });
    });
    // (with a name: reached with the keyboard, itself or something shown in it, it's written in, the caret at its end and in
    //  sight; a press goes on to its click, which puts the caret there)
    if (o.label) {
      this.el.addEventListener("focusin", (e) => {
        if (this.pressed || e.target === this.ta || this.el.contains(e.relatedTarget as Node | null)) return;
        this.focus();
        const end = document.createElement("div");
        this.box.after(end); end.scrollIntoView({ block: "nearest" }); end.remove();
      });
      // (and Tab leaves it: what's shown before and after the block being written is no stop of its own, a link, or a wide
      //  table or formula, which can be scrolled)
      this.ta.addEventListener("keydown", (e) => {
        if (e.key === "Tab") for (const v of this.views) if (v !== this.box) for (const x of [v, ...v.querySelectorAll<HTMLElement>("*")]) if (x.tabIndex >= 0 || x.scrollWidth > x.clientWidth || x.scrollHeight > x.clientHeight) x.setAttribute("tabindex", "-1");
      });
    }
    this.renderAll();
  }

  /** With a name, the whole is the text field while none of it is written in; then its textarea is (and Shift+Tab leaves it). */
  private atRest(on: boolean) {
    if (!this.o.label) return;
    for (const [k, v] of [["tabindex", "0"], ["role", "textbox"], ["aria-multiline", "true"], ["aria-label", this.o.label]]) if (on) this.el.setAttribute(k, v); else this.el.removeAttribute(k);
  }

  /** The Markdown. */
  get value() { return joinBlocks(this.blocks); }
  set value(v: string) {
    this.active = -1;
    this.whole = undefined;
    if (this.o.selectsAll) this.steps = { done: [], undone: [] };
    this.blocks = splitOne(v);
    this.renderAll();
  }
  /** Its text with words added at the end (`v`: all of it): the block being written stays as it is, its caret too.
   *  A `block` of its own goes above one where nothing is written yet, so that what is typed next comes after it. */
  add(v: string, block = false) {
    if (!this.o.selectsAll || this.active < 0) return this.addTo(v, block);
    // (all of it one field: added to its blocks, then selected as it was)
    const sel = this.whole && [this.ta.selectionStart, this.ta.selectionEnd];
    if (this.whole) this.settle(this.value.length);
    const at = this.fieldOffset, n = this.ta.value.length;
    this.addTo(v, block);
    if (this.active >= 0) this.keepSteps(at, n);
    if (sel) { this.selectAll(); this.ta.setSelectionRange(sel[0], sel[1]); }
  }
  /** What came from elsewhere is no step: of those there are the last ones stay that are of the block being written
   *  alone (it was at `at`, `n` long). */
  private keepSteps(at: number, n: number) {
    const by = this.fieldOffset - at, mine = (l: Step[], redo: boolean) => {
      let i = l.length;
      for (let k = n; i > 0; i--) {
        const p = l[i - 1], [go, come] = redo ? [p.del, p.ins] : [p.ins, p.del];
        if (p.at < at || p.at + go.length > at + k) break;
        k += come.length - go.length;
        if (p.s < at || p.e > at + (redo ? k + go.length - come.length : k)) break;
      }
      return l.slice(i).map((p) => ({ ...p, cuts: undefined, at: p.at + by, s: p.s + by, e: p.e + by }));
    };
    this.steps = { done: mine(this.steps.done, false), undone: mine(this.steps.undone, true) };
    this.open = false;
  }
  private addTo(v: string, block: boolean) {
    const old = this.value, i = this.active, b = this.blocks[i], n = this.blocks.length - 1;
    if (i < 0 || !v.startsWith(old)) { this.value = v; return; }
    const extra = v.slice(old.length), more = splitBlocks(extra);
    if (!more.length) return;
    if (block && i === n && !b.src.trim()) {
      // (apart from both: from a list just left above it, too)
      more[more.length - 1].sep = "\n\n";
      if (i > 0 && !/\n[ \t]*\n/.test(this.blocks[i - 1].sep)) this.blocks[i - 1].sep = "\n\n";
      const views = more.map((x) => this.view(x));
      this.box.before(...views);
      this.blocks.splice(i, 0, ...more);
      this.views.splice(i, 0, ...views);
      this.active += more.length;
      this.offset = undefined;
      this.ta.placeholder = "";
    } else if (block || /^\n[ \t]*\n/.test(extra)) {
      const views = more.map((x) => this.view(x));
      this.views[n].after(...views);
      // (a blank line between them, whatever ends the text before)
      this.blocks[n].sep = /^\n[ \t]*\n(?:[ \t]*\n)*/.exec(extra)?.[0] ?? "\n\n";
      this.blocks.push(...more);
      this.views.push(...views);
    } else if (i === n) {
      // (words that go on in the block being written: the caret after them if it was at its end)
      const s = this.ta.selectionStart, e = this.ta.selectionEnd, len = this.ta.value.length;
      this.ta.value = b.src = b.src + extra;
      if (s === len) this.ta.setSelectionRange(this.ta.value.length, this.ta.value.length); else this.ta.setSelectionRange(s, e);
      this.paint();
    } else {
      const last = splitOne(this.blocks[n].src + extra), views = last.map((x) => this.view(x));
      this.views[n].replaceWith(...views);
      this.blocks.splice(n, 1, ...last);
      this.views.splice(n, 1, ...views);
    }
    // (what came above it moves it down: it stays in sight)
    if (document.activeElement === this.ta) this.ta.scrollIntoView({ block: "nearest" });
  }
  /** The textarea of the block being written, if any. */
  get field(): HTMLTextAreaElement | null { return this.active >= 0 ? this.ta : null; }

  /** Start of the active field in the whole Markdown source. */
  private offset?: number;
  get fieldOffset() {
    if (this.offset === undefined) {
      this.offset = 0;
      for (let i = 0; i < this.active; i++) this.offset += this.blocks[i].src.length + this.blocks[i].sep.length;
    }
    return this.offset;
  }

  /** Write in it: at the start, the end, or the block at a point of the page (the caret there). */
  focus(at: "start" | "end" | { x: number; y: number } = "end") {
    if (at === "start") return this.activate(0, 0);
    if (at === "end") return this.activate(this.blocks.length - 1, Infinity);
    // (the block there, or the nearest above or below it)
    let i = this.views.findIndex((v) => v.getBoundingClientRect().bottom >= at.y);
    if (i < 0) i = this.views.length - 1;
    this.activate(i, at);
  }

  // ---- showing

  private renderAll() {
    this.views = this.blocks.map((b) => this.view(b));
    this.el.replaceChildren(...this.views);
    this.atRest(true);
  }
  /** A new placeholder (the chat names its agent, "Message Codex…"): kept for later renders, and shown now on the empty
   *  block and in the box being written in. */
  setPlaceholder(text: string) {
    this.o.placeholder = text;
    const one = this.blocks.length <= 1;
    for (const v of this.views) if (v !== this.box && v.dataset.placeholder !== undefined) v.dataset.placeholder = one ? text : "";
    if (this.blocks.length === 1) this.ta.placeholder = text;
  }
  private view(b: Block): HTMLElement {
    const v = document.createElement("div");
    v.className = "mb-block mb-" + kindOf(b.src);
    if (!b.src.trim()) {
      v.classList.add("mb-empty");
      v.dataset.placeholder = this.blocks.length <= 1 ? this.o.placeholder ?? "" : "";
    } else {
      v.innerHTML = this.o.render(b.src);
      if (this.o.typeset && v.querySelector(".math")) this.o.typeset(v);
    }
    return v;
  }

  // ---- writing in a block

  private activate(i: number, caret: number | { x: number; y: number }) {
    if (this.active !== i) {
      i = Math.max(0, Math.min(this.deactivate(i), this.blocks.length - 1));
      this.active = i;
      this.offset = undefined;
      const b = this.blocks[i], again = this.left?.b === b && this.left.src === b.src;
      this.ta.value = this.known = b.src;
      if (!this.o.selectsAll) this.steps = again ? this.left!.steps : { done: [], undone: [] };
      this.open = false;
      this.views[i].replaceWith(this.box);
      this.views[i] = this.box;
      this.ta.placeholder = this.blocks.length === 1 ? this.o.placeholder ?? "" : "";
      this.paint();
      this.atRest(false);
    }
    this.ta.focus({ preventScroll: true });
    const k = typeof caret === "number" ? Math.min(caret, this.ta.value.length) : this.caretAt(caret.x, caret.y) ?? this.ta.value.length;
    this.ta.setSelectionRange(k, k);
    this.settle();
  }

  // The block written in is shown again (cut again into blocks: a paste or
  // blank lines may have made several, and an empty one goes); `keep`: the
  // index of a block about to be written in, as it will be after that.
  private deactivate(keep = -1): number {
    const i = this.active;
    if (i < 0) return keep;
    this.active = -1;
    if (this.whole) {
      this.blocks = this.cutAgain();
      this.renderAll();
      return keep;
    }
    const b = this.blocks[i], parts = (this.o.selectsAll ? cut : splitBlocks)(b.src);
    if (parts.length) parts[parts.length - 1].sep = b.sep;
    // (an empty block goes, unless it is the only one)
    const now = parts.length || this.blocks.length === 1 || this.o.keepEmpty ? (parts.length ? parts : [{ src: "", sep: b.sep }]) : [];
    this.left = now.length === 1 && now[0].src === this.known ? { b: now[0], src: now[0].src, steps: this.steps } : undefined;
    this.blocks.splice(i, 1, ...now);
    const views = now.map((p) => this.view(p));
    this.views[i].replaceWith(...views);
    this.views.splice(i, 1, ...views);
    this.atRest(true);
    if (now.length !== 1) this.o.onChange?.(this.value);
    return keep > i ? keep + now.length - 1 : keep;
  }

  private paint() {
    if (this.ta.value !== this.known) { if (!this.o.selectsAll) this.steps = { done: [], undone: [] }; this.known = this.ta.value; this.open = false; }
    this.pre.innerHTML = (this.o.highlight ?? ((s: string) => highlightMarkdown(s, false)))(this.ta.value);
    // (its kind as it is typed: "# " makes it a heading; first, so the field is measured in the heading's font)
    const k = kindOf(this.ta.value), h = /^ {0,3}(#{1,6})/.exec(this.ta.value);
    this.box.className = `be-md mb-edit mb-${k}` + (k === "heading" ? ` mb-h${h![1].length}` : "");
    fitHeight(this.ta);
  }

  private input() {
    this.blocks[this.active].src = this.ta.value;
    this.paint();
    this.o.onChange?.(this.value);
    if (this.whole) queueMicrotask(() => this.settle());
  }

  private paste(e: ClipboardEvent) {
    e.preventDefault();
    const t = (e.clipboardData?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n");
    // (an empty paste over words takes them out)
    const ta = this.ta, s = ta.selectionStart, end = ta.selectionEnd, was = ta.value;
    if (s === end && !t) return;
    ta.setRangeText(t, s, end, "end");
    this.step({ at: s, del: was.slice(s, end), ins: t, s, e: end }, false);
    this.known = ta.value;
    this.input();
  }

  /** Undo and Redo of the block being written, its own: a paste is put in all at once (the browser's way of doing that
   *  draws a long text again for each of its lines), which the browser's Undo doesn't know, and its Redo doesn't outlive.
   *  (selectsAll: the whole text's, each at its place in all of it) */
  private steps: Steps = { done: [], undone: [] };
  /** the text those steps lead to: with another put there (paint), they're no longer of it */
  private known = "";
  /** what's typed next goes on in the last step */
  private open = false;
  private sel?: [number, number];
  /** the block left last, with its steps */
  private left?: { b: Block; src: string; steps: Steps };
  /** `own`: a change an input method makes to what it's composing, which is no text of its own yet. */
  private step(x: Step, open: boolean, own = false) {
    const o = this.o.selectsAll ? this.fieldOffset : 0;
    this.record({ ...x, at: x.at + o, s: x.s + o, e: x.e + o, ...(this.whole ? { cuts: { was: copies(this.whole) } } : {}) }, open, own);
  }
  private record(x: Step, open: boolean, own = false) {
    const { done } = this.steps, p = this.open && open ? done.at(-1) : undefined, end = x.at + x.del.length;
    this.steps.undone = [];
    this.open = open;
    // (as in the browser's own fields: typed text that goes, by Backspace or typed over, begins a step of its own, and
    //  what's typed next where it was goes on in it; only the first of that where nothing else is left)
    if (p && !p.ins && !x.del && this.known === x.ins && (!this.o.selectsAll || this.blocks.length === 1)) this.open = false;
    if (p && (own || !x.del) && x.at >= p.at && end === p.at + p.ins.length) p.ins = p.ins.slice(0, x.at - p.at) + x.ins;
    else if (p && !p.ins && !x.ins && end === p.at) { p.at = x.at; p.del = x.del + p.del; }
    else if (p && !p.ins && !x.ins && x.at === p.at) p.del += x.del;
    else done.push(x);
    let n = done.reduce((k, y) => k + y.del.length + y.ins.length, 0);
    while (done.length > 1 && (done.length > 500 || n > 4e6)) { const y = done.shift()!; n -= y.del.length + y.ins.length; }
  }
  /** The browser changed the text: what it changed, found by the caret after it. */
  private typed(how: string) {
    const was = this.known, now = this.ta.value, c = this.ta.selectionEnd, sel = this.sel;
    this.sel = undefined;
    if (was === now) return;
    const x = change(was, now, c), a = x.at;
    this.known = now;
    // (its own Undo or Redo of what was typed, by a command no key or menu gave: the same step)
    if (/^history/.test(how)) {
      const redo = how === "historyRedo", from = redo ? this.steps.undone : this.steps.done, p = from.at(-1), at = p ? p.at - (this.o.selectsAll ? this.fieldOffset : 0) : 0;
      if (p && at >= 0 && now === (redo ? was.slice(0, at) + p.ins + was.slice(at + p.del.length) : was.slice(0, at) + p.del + was.slice(at + p.ins.length))) {
        (redo ? this.steps.done : this.steps.undone).push(from.pop()!);
        this.open = false;
        return;
      }
    }
    const [s, e] = sel ?? [a, a + x.del.length];
    // (over words that were selected: a step of its own)
    if (this.o.selectsAll && sel && s !== e) this.open = false;
    this.step({ ...x, s, e }, /^(insertText|insertLineBreak|insertCompositionText|insertFromComposition|deleteContent|deleteComposition)/.test(how), /Composition/.test(how));
  }
  private history(redo: boolean): boolean {
    const from = redo ? this.steps.undone : this.steps.done, p = from.pop();
    // (nothing left: the browser's own Undo would put back what these steps know as gone)
    if (!p) return true;
    const all = this.o.selectsAll, ta = this.ta, v = all ? this.value : ta.value, [go, come] = redo ? [p.del, p.ins] : [p.ins, p.del];
    // (not what it was made in: nothing here is of that text)
    if (v.slice(p.at, p.at + go.length) !== go) { this.steps = { done: [], undone: [] }; return true; }
    (redo ? this.steps.done : this.steps.undone).push(p);
    const now = v.slice(0, p.at) + come + v.slice(p.at + go.length), to = redo ? p.cuts?.now : p.cuts?.was;
    const k = p.at + come.length, [s, e] = redo ? [k, k] : [p.s, p.e];
    this.open = false;
    // (blocks a key made or joined: those there were, the caret where it was)
    if (to && joinBlocks(to) === now) {
      const c = p.cuts!.c ?? k;
      this.arrange(copies(to), redo ? c : s, redo ? c : e);
      this.o.onChange?.(this.value);
      return true;
    }
    const o = all ? this.fieldOffset : 0, n = o + ta.value.length;
    if (all && (this.whole || p.at < o || p.at + go.length > n || s < o || e > n + come.length - go.length)) {
      this.arrange(this.put(p.at, go.length, come) ?? cut(now), s, e);
      this.o.onChange?.(this.value);
      return true;
    }
    ta.value = this.known = now.slice(o, n + come.length - go.length);
    ta.setSelectionRange(s - o, e - o);
    this.input();
    return true;
  }

  /** The blocks with a change made in one of them, the others as they are; null: it isn't in one alone. */
  private put(at: number, n: number, come: string): Block[] | null {
    if (this.whole) return null;
    let from = 0;
    for (const [i, b] of this.blocks.entries()) {
      const k = at - from;
      if (k >= 0 && k + n <= b.src.length) {
        const its = cut(b.src.slice(0, k) + come + b.src.slice(k + n));
        its[its.length - 1].sep = b.sep;
        return [...copies(this.blocks.slice(0, i)), ...its, ...copies(this.blocks.slice(i + 1))];
      }
      from += b.src.length + b.sep.length;
    }
    return null;
  }

  // ---- the whole text selected (selectsAll): one field, while some of it is

  /** the blocks there were as it became one */
  private whole?: Block[];
  private composing = false;
  private held = false;
  private moved = () => this.settle();
  private selectAll() {
    if (this.blocks.length > 1) this.arrange(this.blocks, 0, this.value.length);
    else { this.ta.select(); this.open = false; }
  }
  /** Its blocks again: as they were, if nothing of it was changed. */
  private cutAgain(): Block[] {
    const was = this.whole!, v = this.ta.value;
    this.whole = undefined;
    document.removeEventListener("selectionchange", this.moved);
    return joinBlocks(was) === v ? was : cut(v);
  }
  /** Nothing selected any more: blocks again, the caret (`at`: put there) in its own. */
  private settle(at?: number) {
    if (!this.whole || this.active < 0 || (at === undefined && (this.held || this.composing || this.ta.selectionStart !== this.ta.selectionEnd))) return;
    const k = at ?? this.ta.selectionStart;
    // (what's typed goes on in the step that took the selection's place)
    const open = this.open;
    this.arrange(this.cutAgain(), k, k);
    this.open = open;
  }
  /** These blocks, writing at `s` to `e` of their text: in the block with both, or in all of it as one. The field stays
   *  where it is on the page, so its focus isn't lost. */
  private arrange(bs: Block[], s: number, e: number) {
    if (this.whole) document.removeEventListener("selectionchange", this.moved);
    this.whole = undefined;
    let i = 0, at = 0;
    for (; i < bs.length - 1; i++) {
      const b = bs[i], end = at + b.src.length, next = end + b.sep.length;
      if (s <= end) break;
      if (s < next) {
        // (between two blocks: an empty one there)
        bs = [...bs.slice(0, i), { src: b.src, sep: b.sep.slice(0, s - end) }, { src: "", sep: b.sep.slice(s - end) }, ...bs.slice(i + 1)];
        i++;
        at = s;
        break;
      }
      at = next;
    }
    if (e > at + bs[i].src.length) {
      this.whole = bs;
      document.addEventListener("selectionchange", this.moved);
      bs = [{ src: joinBlocks(bs), sep: "" }];
      i = at = 0;
    }
    for (const x of this.views) if (x !== this.box) x.remove();
    this.blocks = bs;
    this.active = i;
    this.offset = undefined;
    this.views = bs.map((b, j) => (j === i ? this.box : this.view(b)));
    this.box.before(...this.views.slice(0, i));
    this.box.after(...this.views.slice(i + 1));
    this.ta.value = this.known = bs[i].src;
    this.ta.placeholder = bs.length === 1 ? this.o.placeholder ?? "" : "";
    this.open = false;
    this.paint();
    this.ta.setSelectionRange(s - at, e - at);
  }

  private key(e: KeyboardEvent) {
    // (the letter of the key: on a keyboard of other letters, the one a Latin one has there)
    const all = this.o.selectsAll, letter = all && /^[^\x00-\x7f]$/.test(e.key) ? e.code.replace(/^Key/, "") : e.key;
    if (all && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && !e.isComposing && /^a$/i.test(letter)) { e.preventDefault(); this.selectAll(); return; }
    if (!e.isComposing) this.settle();
    if (e.isComposing || this.o.onKey?.(e) || e.defaultPrevented) return;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && /^[zy]$/i.test(letter) && this.history(e.shiftKey || /y/i.test(letter))) e.preventDefault();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const ta = this.ta, s = ta.selectionStart, end = ta.selectionEnd, n = ta.value.length, i = this.active;
    const none = s === end;
    const go = (j: number, caret: number | { x: number; y: number }) => { e.preventDefault(); this.activate(j, caret); };
    if (e.key === "Tab" && this.o.tabIndents) {
      // A Markdown field is a real textarea, so Tab would otherwise leave it.
      // Match the notebook's code editor: indent every touched nonblank line,
      // and remove one indentation level with Shift+Tab.
      e.preventDefault();
      const a = ta.value.lastIndexOf("\n", s - 1) + 1;
      let z = ta.value.indexOf("\n", end > s && ta.value[end - 1] === "\n" ? end - 1 : end);
      if (z < 0) z = ta.value.length;
      const old = ta.value.slice(a, z);
      const next = old.split("\n").map((line) => e.shiftKey ? line.replace(/^( {1,4}|\t)/, "") : (line.trim() ? "    " + line : line)).join("\n");
      if (next !== old) {
        ta.setSelectionRange(a, z);
        document.execCommand(next ? "insertText" : "delete", false, next);
        if (s === end || !old.includes("\n")) {
          const p = Math.max(a, s + next.length - old.length);
          ta.setSelectionRange(p, p);
        } else ta.setSelectionRange(a, a + next.length);
      }
    } else if (e.key === "Enter" && !e.shiftKey && none && s === n && this.closed()) {
      this.blockKey(e, () => this.split());
    } else if (e.key === "Backspace" && none && s === 0) {
      if (i > 0) this.blockKey(e, () => this.join(i - 1));
      else if (marker(ta.value)) this.blockKey(e, () => { ta.setRangeText("", 0, marker(ta.value)!.length, "start"); this.input(); });
    } else if (e.key === "Delete" && none && s === n && i < this.blocks.length - 1) {
      this.blockKey(e, () => this.join(i));
    } else if (e.key === "ArrowLeft" && !e.shiftKey && none && s === 0 && i > 0) go(i - 1, Infinity);
    else if (e.key === "ArrowRight" && !e.shiftKey && none && s === n && i < this.blocks.length - 1) go(i + 1, 0);
    else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.shiftKey && none) {
      const up = e.key === "ArrowUp", j = up ? i - 1 : i + 1;
      const r = this.caretRect(s), edge = this.caretRect(up ? 0 : n);
      if (!r || !edge || Math.abs(r.top - edge.top) > r.height / 2) return; // (not its first or last line: the textarea's own)
      // (the first block's first line, the last's last: the host's, if it goes on from there)
      if (j < 0 || j >= this.blocks.length) { if (this.o.onEdge?.(up)) e.preventDefault(); return; }
      e.preventDefault();
      const x = r.left;
      this.activate(j, up ? Infinity : 0);
      // (the same column, on the line next to where it was)
      const t = this.caretRect(up ? this.ta.value.length : 0);
      if (t) { const k = this.caretAt(x, t.top + t.height / 2); if (k !== null) this.ta.setSelectionRange(k, k); }
    }
  }

  private blockKey(e: KeyboardEvent, act: () => void) {
    e.preventDefault();
    const all = this.o.selectsAll, from = this.value, at = this.fieldOffset + this.ta.selectionStart, was = all ? copies(this.blocks) : [];
    act();
    if (all && this.value !== from) this.record({ ...change(from, this.value), s: at, e: at, cuts: { was, now: copies(this.blocks), c: this.fieldOffset + this.ta.selectionStart } }, false);
    this.o.onBlockKey?.(e, from, this.value);
  }

  // whether Enter at the end ends the block (fenced code and display math: only once closed)
  private closed(): boolean {
    const src = this.ta.value, k = kindOf(src);
    if (k === "code") {
      const lines = src.split("\n"), f = FENCE.exec(lines[0])!;
      return lines.length > 1 && new RegExp(`^ {0,3}${f[1][0] === "`" ? "`" : "~"}{${f[1].length},}[ \\t]*$`).test(lines[lines.length - 1]);
    }
    if (k === "math") {
      const open = MATH.exec(src)!, close = open[1] === "$$" ? "$$" : "\\]";
      return src.slice(open[0].length).includes(close);
    }
    return true;
  }

  // Enter at the end: the next block (the next list item; an empty item ends the list)
  private split() {
    const i = this.active, b = this.blocks[i];
    if (kindOf(b.src) === "item" && b.src.trim() === marker(b.src)!.trim()) {
      this.ta.value = "";
      this.input();
      return;
    }
    const item = kindOf(b.src) === "item";
    const nb: Block = { src: item ? nextItem(b.src) : "", sep: b.sep };
    b.sep = item ? "\n" : "\n\n";
    // (the block it was may now be several, or none)
    const n0 = this.blocks.length;
    this.deactivate();
    const at = i + this.blocks.length - n0;
    this.blocks.splice(at + 1, 0, nb);
    const v = this.view(nb);
    if (at >= 0) this.views[at].after(v);
    else this.el.prepend(v);
    this.views.splice(at + 1, 0, v);
    this.activate(at + 1, Infinity);
    this.o.onChange?.(this.value);
  }

  // Block j+1 joined to block j, the caret where they meet: written in block j.
  // (Into fenced code or display math nothing is joined: the caret only goes there.)
  private join(j: number) {
    this.blocks[this.active].src = this.ta.value;
    const a = this.blocks[j], b = this.blocks[j + 1];
    const into = kindOf(a.src);
    if (into === "code" || into === "math") {
      if (b.src.trim()) return this.activate(this.active === j ? j + 1 : j, this.active === j ? 0 : Infinity);
      // (an empty block after one: it goes)
      a.sep = b.sep;
      this.blocks.splice(j + 1, 1);
      this.active = -1;
      this.renderAll();
      this.activate(j, Infinity);
      this.o.onChange?.(this.value);
      return;
    }
    const body = b.src.slice(marker(b.src)?.length ?? 0), at = a.src.length;
    a.src += body;
    a.sep = b.sep;
    this.blocks.splice(j + 1, 1);
    this.active = -1;
    this.renderAll();
    this.activate(j, at);
    this.o.onChange?.(this.value);
  }

  // ---- where the caret is, from the highlighted copy (laid out as the text is)

  private caretRect(k: number): DOMRect | null {
    const walk = document.createTreeWalker(this.pre, NodeFilter.SHOW_TEXT), texts: Text[] = [];
    for (let t = walk.nextNode(); t; t = walk.nextNode()) texts.push(t as Text);
    let left = k;
    for (const [i, t] of texts.entries()) {
      const len = t.data.length;
      if (left < len || (left === len && i === texts.length - 1)) {
        const r = document.createRange();
        if (left < len) { r.setStart(t, left); r.setEnd(t, left + 1); }
        else { r.setStart(t, Math.max(0, left - 1)); r.setEnd(t, left); }
        return r.getClientRects()[0] ?? null;
      }
      left -= len;
    }
    return null;
  }
  private caretAt(x: number, y: number): number | null {
    this.pre.style.pointerEvents = "auto";
    this.ta.style.pointerEvents = "none";
    const doc = document as any;
    const at: { node: Node; offset: number } | null = doc.caretPositionFromPoint
      ? (({ offsetNode, offset }: any = doc.caretPositionFromPoint(x, y) ?? {}) => (offsetNode ? { node: offsetNode, offset } : null))()
      : (({ startContainer, startOffset }: any = doc.caretRangeFromPoint?.(x, y) ?? {}) => (startContainer ? { node: startContainer, offset: startOffset } : null))();
    this.pre.style.pointerEvents = "";
    this.ta.style.pointerEvents = "";
    if (!at || !this.pre.contains(at.node) || at.node.nodeType !== Node.TEXT_NODE) return null;
    let k = 0;
    const walk = document.createTreeWalker(this.pre, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t && t !== at.node; t = walk.nextNode()) k += t.textContent!.length;
    return Math.min(this.ta.value.length, k + at.offset);
  }
}
