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
import type { Places } from "../workspace/text-place";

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

const BLANK = /^[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const MATH = /^ {0,3}(\$\$|\\\[)/;
const HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:[ \t]+|(?=\n)|$)/;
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
const splitOne = (text: string): Block[] => { const b = splitBlocks(text); return b.length ? b : [{ src: "", sep: "" }]; };

export function joinBlocks(bs: Block[]): string {
  return bs.map((b, i) => b.src + (i < bs.length - 1 ? b.sep : "")).join("");
}

// A text as blocks that are all of it: what's before the first is an empty one's, and after the last is its space.
function cut(text: string): Block[] {
  const bs = splitBlocks(text), lead = bs.length ? /^(?:[ \t]*\n)*/.exec(text)![0] : text;
  if (bs.length) bs[bs.length - 1].sep = text.slice(lead.length + joinBlocks(bs).length);
  return lead ? [{ src: "", sep: lead }, ...bs] : bs;
}
const whole = (bs: Block[]) => bs.map((b) => b.src + b.sep).join("");
// Blocks (the space after the last one counts) with `gone` characters taken out at `at` and `words` put there. Those it
// isn't in stay the same ones; only where it isn't between two of them is anything cut anew.
function changed(bs: Block[], at: number, gone: number, words: string): Block[] {
  const from: number[] = [], end: number[] = [], to = at + gone;
  let k = 0;
  for (const b of bs) { from.push(k); end.push(k + b.src.length); k += b.src.length + b.sep.length; }
  from.push(k);
  if (gone && !words) {
    const i = from.indexOf(at), j = from.indexOf(to), e = end.indexOf(at), z = end.indexOf(to);
    if (i >= 0 && j > i) return [...bs.slice(0, i), ...bs.slice(j)];
    if (e >= 0 && z > e) { bs[e].sep = bs[z].sep; return [...bs.slice(0, e + 1), ...bs.slice(z + 1)]; }
  } else if (!gone && words.trim()) {
    const i = from.indexOf(at), e = end.indexOf(at), now = cut(words);
    if (i >= 0 && words.endsWith("\n") && now[0].src) return [...bs.slice(0, i), ...now, ...bs.slice(i)];
    if (e >= 0 && words.startsWith("\n")) {
      const sep = bs[e].sep;
      bs[e].sep = now.shift()!.sep;
      now[now.length - 1].sep += sep;
      return [...bs.slice(0, e + 1), ...now, ...bs.slice(e + 1)];
    }
  }
  let i = bs.findIndex((b, x) => at <= from[x + 1]), j = bs.findIndex((b, x) => to <= from[x + 1]);
  if (i < 0) i = 0;
  const t = whole(bs.slice(i, j + 1)), now = cut(t.slice(0, at - (from[i] ?? 0)) + words + t.slice(to - (from[i] ?? 0)));
  if (i && now[0] && !now[0].src) bs[i - 1].sep += now.shift()!.sep;
  return [...bs.slice(0, i), ...now, ...bs.slice(j + 1)];
}
// (with a blank line in it, so that what's on its two sides are blocks of their own)
function apart(sep: string) {
  if (!sep.endsWith("\n")) sep += "\n";
  return /\n[ \t]*\n/.test(sep) ? sep : `${sep}\n`;
}

// how much of a text is after its last line that isn't blank
const ends = (t: string) => { let i = t.length; while (i && "\n\t ".includes(t[i - 1])) i--; const j = t.indexOf("\n", i); return j < 0 ? 0 : t.length - j; };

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
   *  where space between parts of a message is wanted while writing it (William, Dec 15). The line breaks its text ends
   *  with stay too: what comes next goes on a new line. */
  keepEmpty?: boolean;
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
  private over: ReturnType<typeof setTimeout> | undefined; // …let go
  private press: { v: HTMLElement | null; x: number; y: number; in: number } | null = null; // …which one, and where

  constructor(value: string, private o: BlockEditorOptions) {
    addStyle();
    this.el.className = "mb";
    this.blocks = splitOne(value);
    this.box.className = "be-md mb-edit";
    this.pre.setAttribute("aria-hidden", "true");
    this.ta.rows = 1;
    this.ta.spellcheck = true;
    this.box.append(this.pre, this.ta);
    // (its width changed, as with a pane opened beside it; in the next frame, as this changes the size observed)
    let wide = 0;
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => { const w = this.el.clientWidth; if (w && w !== wide) { wide = w; requestAnimationFrame(() => this.refit()); } }).observe(this.el);
    this.ta.addEventListener("input", () => this.input());
    this.ta.addEventListener("keydown", (e) => this.key(e));
    this.ta.addEventListener("paste", (e) => this.paste(e));
    // (focus gone elsewhere: the block is shown again)
    this.ta.addEventListener("blur", (e) => { if (!this.pressed && !this.el.contains(e.relatedTarget as Node | null)) this.deactivate(); });
    // A click on a block writes in it, the caret where it was (a link in it
    // is not followed).  The press takes the focus from the block being
    // written; it is shown again only once the click is done, so that nothing
    // moves under the pointer between the press and the click.
    this.el.addEventListener("pointerdown", (e) => {
      const v = (e.target as Element).closest?.(".mb-block") as HTMLElement | null;
      this.press = this.o.keepEmpty ? { v, x: e.clientX, y: e.clientY, in: v ? e.clientY - v.getBoundingClientRect().top : 0 } : null;
      if (!v && this.press && this.box.contains(e.target as Node)) this.press.v = this.box;
      if (!v && !(this.press && e.target === this.el)) return;
      this.pressed = true;
      clearTimeout(this.over); // (the one before's: it would end this one)
      // (no click came: shown again if the focus went elsewhere; a touch's
      // mouse events, and its click, come a little after it ends)
      addEventListener("pointerup", () => this.over = setTimeout(() => {
        if (this.pressed && !this.el.contains(document.activeElement)) this.deactivate();
        this.pressed = false;
      }, 400), { once: true });
    });
    this.el.addEventListener("click", (e) => {
      this.pressed = false;
      if ((e.target as Element).closest?.("a")) e.preventDefault();
      let v = (e.target as Element).closest?.(".mb-block") as HTMLElement | null, y = e.clientY;
      // (in a message box: the block pressed, though words that came have moved it from under the pointer; between two,
      //  the nearer one. Not as text is selected across them)
      const p = this.press;
      this.press = null;
      if (p?.v === this.box) return; // (in the field: it's the field's own)
      if (p && Math.hypot(p.x - e.clientX, p.y - e.clientY) < 4) {
        if (!p.v && !v) return this.focus({ x: e.clientX, y });
        if (p.v && p.v !== v && this.views.includes(p.v)) { v = p.v; y = v.getBoundingClientRect().top + p.in; }
      }
      const i = v ? this.views.indexOf(v) : -1;
      if (i >= 0) this.activate(i, { x: e.clientX, y });
    });
    this.renderAll();
  }

  /** The Markdown (without the empty block that putBeside keeps to write in, while it's empty). */
  get value() {
    const e = this.empty, i = e && !e.own.src ? this.blocks.indexOf(e.own) : -1;
    return i < 0 ? joinBlocks(this.blocks) : joinBlocks(this.blocks.slice(0, i)) + e!.sep + joinBlocks(this.blocks.slice(i + 1));
  }
  set value(v: string) {
    this.active = -1;
    this.empty = null;
    this.kept = false;
    this.blocks = splitOne(v);
    this.keepEnd(this.blocks, v);
    this.renderAll();
  }
  // the line breaks at a text's end, kept in its last block (keepEmpty)
  private keepEnd(blocks: Block[], text: string) {
    const last = blocks.at(-1), end = /(?:\n[ \t]*)+$/.exec(text)?.[0];
    if (this.o.keepEmpty && end && last?.src.trim() && !last.src.endsWith(end)) last.src += end;
  }
  /** The textarea of the block being written, if any. */
  get field(): HTMLTextAreaElement | null { return this.active >= 0 ? this.ta : null; }

  /** The empty block kept to write in, no part of the text while it's empty: where it is in that, and whether it's the one written in. */
  get room(): { at: number; on: boolean } | null {
    const e = this.empty, i = e && !e.own.src ? this.blocks.indexOf(e.own) : -1;
    return i < 0 || this.blocks.length < 2 ? null : { at: joinBlocks(this.blocks.slice(0, i)).length, on: this.active === i };
  }

  /** Start of the active field in the whole Markdown source. */
  private offset?: number;
  get fieldOffset() {
    const e = this.empty, k = e && !e.own.src ? this.blocks.indexOf(e.own) : -1;
    // (the empty one kept to write in is no part of it)
    if (k >= 0 && k <= this.active) return joinBlocks(this.blocks.slice(0, k)).length + e!.sep.length + (k < this.active ? this.blocks.slice(k + 1, this.active).reduce((n, b) => n + b.src.length + b.sep.length, 0) : 0);
    if (this.offset === undefined) {
      this.offset = 0;
      for (let i = 0; i < this.active; i++) this.offset += this.blocks[i].src.length + this.blocks[i].sep.length;
    }
    return this.offset;
  }

  /** The caret or selection of the block being written, in `text` (the whole text, which may begin with the blank lines
   *  `value` leaves out), its line ends counted as one character: anchor and focus. */
  caretIn(text: string): { a: number; f: number } | null {
    const t = this.field;
    if (!t) return null;
    const n = text.slice(0, Math.max(0, text.indexOf(this.value)) + this.fieldOffset).replace(/\r\n?/g, "\n").length, back = t.selectionDirection === "backward";
    return { a: n + (back ? t.selectionEnd : t.selectionStart), f: n + (back ? t.selectionStart : t.selectionEnd) };
  }

  /** Its text changed elsewhere (`v`: all of it), told to nobody: the block being written stays, with its focus, and its
   *  caret at the same words, whatever changed around it or in it.  `to`: where a place in the text as it was is in `v`. */
  follow(v: string, to: Places) {
    if (this.active < 0) { this.value = v; return; }
    this.empty = null;
    this.kept = false;
    const ta = this.ta, from = this.fieldOffset, was = ta.value;
    let s = to.near(from), z = Math.max(s, to.near(from + was.length));
    const caret = to.range(from + ta.selectionStart, from + ta.selectionEnd);
    // (the word it's in went to another block: that one is written in)
    if (caret[0] < s || caret[1] > z) {
      let k = /^(?:[ \t]*\n)*/.exec(v)![0].length;
      for (const b of splitBlocks(v)) {
        const e = k + b.src.length;
        if (caret[0] <= e) { s = k; z = Math.max(e, caret[1]); break; }
        k = e + b.sep.length;
      }
    }
    // (whole lines; all of it taken out there: an empty block where it was)
    if (z > s || (s > 0 && v[s - 1] !== "\n")) {
      s = s && v.lastIndexOf("\n", s - 1) + 1;
      z = v.indexOf("\n", z);
      if (z < 0) z = v.length;
      // (blank lines at its ends, where it had none, are between the blocks)
      const now = v.slice(s, z), blank = now.trim() ? [/^(?:[ \t]*\n)*/.exec(now)![0].length, ends(now)] : [0, 0];
      if (!ends(was)) z -= blank[1];
      if (!/^[ \t]*\n/.test(was)) s += blank[0];
    }
    const src = v.slice(s, z), up = v.slice(0, s), down = v.slice(z);
    const above = splitBlocks(up), below = splitBlocks(down);
    // (an empty one has a blank line on both sides, so that what is typed in it is a block of its own)
    const apart = (sep: string) => (src.trim() || /\n[ \t]*\n/.test(sep) ? sep : "\n\n");
    const gap = [up.slice(/^(?:[ \t]*\n)*/.exec(up)![0].length + joinBlocks(above).length), /^(?:[ \t]*\n)*/.exec(down)![0]];
    if (above.length) above[above.length - 1].sep = apart(gap[0]);
    const own: Block = { src, sep: below.length ? apart(gap[1]) : "" };
    this.came = true;
    // (left empty, it goes, and the text is the one that came: what's between the two around it then)
    this.hole = src.trim() ? null : { own, sep: above.length && below.length ? gap[0] + src + gap[1] : "" };
    // (a block that says what one said is that one, as it's drawn; the box never leaves the page, which would end its focus)
    const drawn = new Map<string, HTMLElement[]>();
    this.blocks.forEach((b, i) => { if (i !== this.active) drawn.set(b.src, [...(drawn.get(b.src) ?? []), this.views[i]]); });
    this.active = above.length;
    this.offset = undefined;
    this.blocks = [...above, own, ...below];
    const view = (b: Block) => drawn.get(b.src)?.shift() ?? this.view(b), before = above.map(view), after = below.map(view);
    for (const x of [...this.el.children]) if (x !== this.box) x.remove();
    this.box.before(...before);
    this.box.after(...after);
    this.views = [...before, this.box, ...after];
    ta.placeholder = this.blocks.length === 1 ? this.o.placeholder ?? "" : "";
    if (src === was) return;
    // (a selection that isn't all in this block is none)
    const [a, b] = caret.map((k) => Math.max(0, Math.min(k - s, src.length))), way = ta.selectionDirection;
    ta.value = src;
    ta.setSelectionRange(b - a === caret[1] - caret[0] ? a : b, b, way);
    this.paint();
  }

  /** The page takes `gone` characters out of the text (`value`) at `at`, or puts `words` there, while the person may be
   *  writing in it: told to nobody. The block they write in is told by its place alone, never by what it says, and its
   *  field isn't touched unless it's in what goes: it keeps its focus, its caret or selection, its blanks, its undo and
   *  what an input method is composing. Words that would land inside it are put above it. In a box with nothing in it, and
   *  where the block that goes was, there is an empty one to write in, so what's typed next is in nobody else's words:
   *  it stays, so nothing moves under a press, and is no part of the text while it's empty. */
  putBeside(at: number, gone: number, words: string) {
    const v = this.value, ta = this.ta, views = new Map(this.blocks.map((b, i) => [b, this.views[i]])), written = this.blocks[this.active] ?? null;
    let e = this.empty && !this.empty.own.src && this.blocks.includes(this.empty.own) ? this.empty : null, bs = [...this.blocks];
    // (another empty one than the block written in is out of the way meanwhile; it stands below what comes)
    let back: { own: Block; over?: Block; last: boolean } | null = null;
    if (e && written && e.own !== written) {
      const i = bs.indexOf(e.own), over = bs[i - 1];
      back = { own: e.own, over, last: i === bs.length - 1 };
      if (over) over.sep = e.sep;
      bs.splice(i, 1, ...(!over && e.sep ? [{ src: "", sep: e.sep }] : []));
      e = null;
    }
    const own = written ?? e?.own ?? null, i = own ? bs.indexOf(own) : bs.length;
    let above = bs.slice(0, i), below = bs.slice(i + 1), left = !!e;
    // (the space around an empty one is that above it)
    if (e) { if (above.length) above[above.length - 1].sep = e.sep; else if (e.sep) above = [{ src: "", sep: e.sep }]; own!.sep = ""; }
    if (!own) above = changed(above, at, gone, words);
    else {
      const from = whole(above).length, end = from + own.src.length;
      const under = (k: number, n: number, w: string) => {
        if (k >= own.sep.length && below.length) { below = changed(below, k - own.sep.length, n, w); return; }
        below = changed([{ src: "", sep: own.sep }, ...below], k, n, w);
        own.sep = below[0] && !below[0].src ? below.shift()!.sep : "";
      };
      if (gone) {
        const to = at + gone, a = Math.max(at, from) - from, z = Math.min(to, end) - from;
        if (to > end) under(Math.max(0, at - end), to - Math.max(at, end), "");
        if (at < from) above = changed(above, at, Math.min(to, from) - at, "");
        if (z > a) {
          if (z - a === own.src.length) { ta.value = ""; left = true; } else ta.setRangeText("", a, z, "preserve");
          own.src = ta.value;
          this.paint();
        }
      } else if (at > from && at < end) above = [...above, ...cut(`${words.replace(/^\n+|\n+$/g, "")}\n\n`)];
      else if (at < from || !v || (at === from && (left || at < end || words.endsWith("\n")))) { above = changed(above, at, 0, words); left ||= !v; }
      else under(at - end, 0, words);
    }
    // (what's written in was taken out whole: that is the empty one now, and one is enough)
    if (back && !(left && own && !own.src)) {
      // (what's written in is one of those above it, or below)
      const all = own ? [...above, own, ...below] : above, k = back.last ? all.length : back.over ? all.indexOf(back.over) + 1 : 0, w = own ? all.indexOf(own) : -1;
      if (k || !back.over) {
        if (k > w) below.splice(k - w - 1, 0, back.own); else above.splice(k, 0, back.own);
        const over = k ? all[k - 1] : undefined;
        this.empty = { own: back.own, sep: over?.sep ?? "" };
        if (over) over.sep = apart(over.sep);
        back.own.sep = k < all.length ? "\n\n" : "";
      } else this.empty = null;
    } else {
      // (line breaks that begin the text)
      if (left && !above.length && own!.sep && below.length) { above = [{ src: "", sep: own!.sep }]; own!.sep = ""; }
      const over = above.at(-1);
      this.empty = left ? { own: own!, sep: (over?.sep ?? "") + own!.sep } : null;
      if (left) { if (over) over.sep = apart(over.sep); own!.sep = below.length ? apart(own!.sep) : ""; }
    }
    this.blocks = own ? [...above, own, ...below] : above;
    // (nothing is after the last one: its line breaks are its own)
    const last = this.blocks.at(-1);
    if (last && last.sep && last !== own) { last.src += last.sep; last.sep = ""; }
    else if (!last || last.sep) this.blocks.push({ src: "", sep: "" });
    this.active = written ? this.blocks.indexOf(written) : -1;
    this.kept = !!written;
    this.offset = undefined;
    for (let k = 1; k < this.blocks.length; k++) this.part(k - 1);
    // (only what came or went is drawn: the box never leaves the page, which would end its focus)
    this.views = this.blocks.map((b) => views.get(b) ?? this.view(b));
    const here = new Set<Element>(this.views);
    for (const x of [...this.el.children]) if (!here.has(x)) x.remove();
    // (nor does any other that stays: one pressed would get no click)
    const k = this.active >= 0 ? this.active : Math.max(0, this.views.findIndex((v) => v.parentNode === this.el));
    if (!this.views[k].parentNode) this.el.append(this.views[k]);
    for (let i = k - 1; i >= 0; i--) if (this.views[i + 1].previousElementSibling !== this.views[i]) this.views[i + 1].before(this.views[i]);
    for (let i = k + 1; i < this.views.length; i++) if (this.views[i - 1].nextElementSibling !== this.views[i]) this.views[i - 1].after(this.views[i]);
    this.setPlaceholder(this.o.placeholder ?? "");
    if (this.blocks.length > 1) ta.placeholder = "";
  }
  /** The empty block there to write in, and the space that is in its place in the text. */
  private empty: { own: Block; sep: string } | null = null;
  private wrote = false; // the block being written has been changed by the person
  private kept = false; // words came or went beside the block being written: every blank of it stays as it's shown again

  /** An empty block made where the one being written was taken out elsewhere, and the space there without it. */
  private hole: { own: Block; sep: string } | null = null;
  private came = false; // its text came from elsewhere, and nothing was typed in it since
  private closeHole() {
    const h = this.hole, i = h ? this.blocks.indexOf(h.own) : -1;
    this.hole = null;
    if (!h || i < 1 || h.own.src.trim()) return;
    this.blocks[i - 1].sep = h.sep;
    h.own.sep = h.sep;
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
  /** Write in it, the caret at a place of the whole Markdown source. */
  focusAt(k: number) {
    let i = 0, from = 0;
    for (; i < this.blocks.length - 1 && k > from + this.blocks[i].src.length; i++) from += this.blocks[i].src.length + this.blocks[i].sep.length;
    this.activate(i, Math.max(0, k - from));
  }

  // ---- showing

  private renderAll() {
    this.views = this.blocks.map((b) => this.view(b));
    this.el.replaceChildren(...this.views);
  }
  /** A new placeholder (the chat names its agent, "Message Codex…"): kept for later renders, and shown now on the empty
   *  block and in the box being written in. */
  setPlaceholder(text: string) {
    this.o.placeholder = text;
    const one = this.blocks.length <= 1;
    for (const v of this.views) if (v !== this.box && v.dataset.placeholder !== undefined) v.dataset.placeholder = one ? text : "";
    if (this.blocks.length === 1 && this.ta.placeholder !== text) { this.ta.placeholder = text; this.refit(); }
  }
  /** The pictures in its text drawn again (one has come, or changed), where they are; the block being written in is, once
   *  it's shown. */
  redraw() {
    this.blocks.forEach((b, i) => {
      if (i === this.active || !/!\[|<img\b/i.test(b.src)) return;
      const v = this.views[i], html = this.o.render(b.src);
      if (html !== this.drawn.get(v)) this.draw(v, html); // (its element stays: one pressed is still the one clicked)
    });
  }
  private drawn = new WeakMap<HTMLElement, string>();
  private draw(v: HTMLElement, html: string) {
    this.drawn.set(v, html);
    v.innerHTML = html;
    if (this.o.typeset && v.querySelector(".math")) this.o.typeset(v);
  }

  /** The box being written in as tall as what it shows, which changed without a key (its width, its placeholder). */
  private refit() { if (this.active >= 0 && this.ta.isConnected) fitHeight(this.ta); }
  private view(b: Block): HTMLElement {
    const v = document.createElement("div");
    v.className = "mb-block mb-" + kindOf(b.src);
    if (!b.src.trim()) {
      v.classList.add("mb-empty");
      v.dataset.placeholder = this.blocks.length <= 1 ? this.o.placeholder ?? "" : "";
    } else {
      this.draw(v, this.o.render(b.src));
    }
    return v;
  }

  // ---- writing in a block

  private activate(i: number, caret: number | { x: number; y: number }) {
    if (this.active !== i) {
      i = Math.max(0, Math.min(this.deactivate(i), this.blocks.length - 1));
      this.active = i;
      this.wrote = false;
      this.offset = undefined;
      this.ta.value = this.blocks[i].src;
      this.views[i].replaceWith(this.box);
      this.views[i] = this.box;
      this.ta.placeholder = this.blocks.length === 1 ? this.o.placeholder ?? "" : "";
      this.paint();
    }
    this.ta.focus({ preventScroll: true });
    const k = typeof caret === "number" ? Math.min(caret, this.ta.value.length) : this.caretAt(caret.x, caret.y) ?? this.ta.value.length;
    this.ta.setSelectionRange(k, k);
  }

  // The block written in is shown again (cut again into blocks: a paste or
  // blank lines may have made several, and an empty one goes); `keep`: the
  // index of a block about to be written in, as it will be after that.
  private deactivate(keep = -1): number {
    const i = this.active;
    if (i < 0) return keep;
    this.active = -1;
    const e = this.empty;
    if (this.kept || (e && (e.own === this.blocks[i] || e.own === this.blocks[i + 1]))) return this.shut(i, keep);
    if (!this.o.keepEmpty) this.closeHole();
    const b = this.blocks[i], parts = splitBlocks(b.src);
    if (parts.length) parts[parts.length - 1].sep = b.sep;
    // (nothing typed since a change elsewhere: the text is that one, the blank lines at this block's ends too)
    if (parts.length && this.came) {
      const lead = /^(?:[ \t]*\n)*/.exec(b.src)![0];
      if (b.sep) parts[parts.length - 1].sep = b.src.slice(lead.length + joinBlocks(parts).length) + b.sep;
      if (i) this.blocks[i - 1].sep += lead;
    }
    this.came = false;
    if (!b.sep) this.keepEnd(parts, b.src);
    // (an empty block goes, unless it is the only one)
    const now = parts.length || this.blocks.length === 1 || this.o.keepEmpty ? (parts.length ? parts : [{ src: "", sep: b.sep }]) : [];
    this.blocks.splice(i, 1, ...now);
    const views = now.map((p) => this.view(p));
    this.views[i].replaceWith(...views);
    this.views.splice(i, 1, ...views);
    // (blank lines at its ends may have been all there was between them; only looked at, it changes nothing)
    if (this.wrote) { this.part(i - 1); this.part(i + now.length - 1); }
    if (now.length !== 1) this.o.onChange?.(this.value);
    return keep > i ? keep + now.length - 1 : keep;
  }
  // …after words came or went beside it (putBeside): the text stays as it is, to the last blank
  private shut(i: number, keep: number): number {
    const b = this.blocks[i], e = this.empty;
    this.kept = false;
    let now = [b];
    if (b.src.trim()) {
      now = cut(b.src);
      if (i && !now[0].src) { const { sep } = now.shift()!; this.blocks[i - 1].sep += sep; if (e?.own === this.blocks[i - 1]) e.sep += sep; }
      const last = now[now.length - 1];
      if (e && e.own === this.blocks[i + 1]) last.sep = apart((e.sep = last.sep + e.sep));
      else if (i < this.blocks.length - 1 || b.sep) last.sep += b.sep; // (Enter: the new one isn't there yet)
      else { last.src += last.sep; last.sep = ""; }
    }
    this.blocks.splice(i, 1, ...now);
    const views = now.map((p) => this.view(p));
    this.views[i].replaceWith(...views);
    this.views.splice(i, 1, ...views);
    return keep > i ? keep + now.length - 1 : keep;
  }

  private paint() {
    this.pre.innerHTML = (this.o.highlight ?? ((s: string) => highlightMarkdown(s, false)))(this.ta.value);
    // (its kind as it is typed: "# " makes it a heading; first, so the field is measured in the heading's font)
    const k = kindOf(this.ta.value), h = /^ {0,3}(#{1,6})/.exec(this.ta.value);
    this.box.className = `be-md mb-edit mb-${k}` + (k === "heading" ? ` mb-h${h![1].length}` : "");
    fitHeight(this.ta);
  }

  // The words above and below where blocks k and k+1 meet show as two blocks, so they are two in the text as well: a
  // paragraph written right under a list item, say, is no part of it. (Only in a message box: a file's lines stay as they
  // are, and follow() shows one paragraph as two where only some of its lines are written in.)
  private part(k: number) {
    if (!this.o.keepEmpty) return;
    const bs = this.blocks, e = this.empty, r = e && !e.own.src ? bs.indexOf(e.own) : -1;
    let i = k, j = k + 1;
    while (i >= 0 && !bs[i].src.trim()) i--;
    while (j < bs.length && !bs[j].src.trim()) j++;
    if (i < 0 || j >= bs.length) return;
    // (the empty one to write in is no part of the text)
    let gap = /\s*$/.exec(bs[i].src)![0];
    for (let m = i; m < j; m++) gap += (m > i ? bs[m].src : "") + (m === r ? "" : m + 1 === r ? e!.sep : bs[m].sep);
    gap += /^\s*/.exec(bs[j].src)![0];
    if (/\n[ \t]*\n/.test(gap) || (gap.includes("\n") && (kindOf(bs[j].src.trimStart()) !== "paragraph" || /code|math|heading/.test(kindOf(splitBlocks(bs[i].src).at(-1)!.src))))) return;
    const at = i + 1 === r ? e! : bs[i];
    at.sep = apart(at.sep);
    this.offset = undefined;
  }
  private input() {
    const i = this.active;
    this.blocks[i].src = this.ta.value;
    this.wrote = true;
    this.part(i - 1);
    this.part(i);
    this.came = false;
    this.paint();
    this.o.onChange?.(this.value);
  }

  private paste(e: ClipboardEvent) {
    e.preventDefault();
    const t = (e.clipboardData?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n");
    this.ta.setRangeText(t, this.ta.selectionStart, this.ta.selectionEnd, "end");
    this.input();
  }

  private key(e: KeyboardEvent) {
    if (e.isComposing || this.o.onKey?.(e) || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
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

  private blockKey(e: KeyboardEvent, change: () => void) {
    e.preventDefault();
    const from = this.value;
    change();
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
    this.hole = null;
    if (this.empty?.own === this.blocks[this.active]) this.empty = null;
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
    const n0 = this.blocks.length, e = this.empty;
    this.empty = null; // (the new one is between this and an empty one below, see putBeside)
    this.deactivate();
    this.empty = e;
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
    this.closeHole();
    if (this.empty && [this.blocks[j], this.blocks[j + 1]].includes(this.empty.own)) this.empty = null;
    this.kept = false;
    this.blocks[this.active].src = this.ta.value;
    const a = this.blocks[j], b = this.blocks[j + 1];
    const into = kindOf(a.src);
    if (into === "code" || into === "math") {
      if (b.src.trim()) return this.activate(this.active === j ? j + 1 : j, this.active === j ? 0 : Infinity);
      // (an empty block after one: it goes)
      a.sep = b.sep;
      this.blocks.splice(j + 1, 1);
      this.active = -1;
      this.part(j);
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
    this.part(j - 1);
    this.part(j);
    this.renderAll();
    this.activate(j, at);
    this.wrote = true;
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
