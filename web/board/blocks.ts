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
/** A change of the text being written: at `at`, `del` went and `ins` came; the caret or selection before it. */
/** `cuts`: the blocks before and after, and the caret after, where a key made or joined them (or all was one field): what
 *  the text alone doesn't tell. */
type Step = { /** line breaks `ins` begins with, that came with what was typed (grown) */ lead?: number; /** what follows `ins`, before and after: up to the line breaks that came below with what was typed (grown) */ tail?: { was: string; now: string }; at: number; del: string; ins: string; s: number; e: number; cuts?: { was: Cut; now?: Cut; c?: number } };
/** Blocks as they were, and which of them was the empty one kept to write in, with the space in its place (see putBeside). */
type Cut = { bs: Block[]; room?: { i: number; sep: string } };
type Steps = { done: Step[]; undone: Step[] };
/** What a step takes out and puts there as it's undone (or redone); `tail`: with what follows it. */
const both = (p: Step, redo: boolean): [string, string] => (redo ? [p.del, p.ins] : [p.ins, p.del]);
const tail = (p: Step, redo: boolean): [string, string] => (!p.tail ? ["", ""] : redo ? [p.tail.was, p.tail.now] : [p.tail.now, p.tail.was]);
/** The part of such a tail that's in the space after a block, of which `r` characters come after the step's own. False: it isn't there. */
function tailed(b: Block, r: number, p: Step, redo: boolean): boolean {
  const [go, come] = tail(p, redo);
  if (r > go.length || !b.sep.startsWith(go.slice(r)) || go.slice(0, r) !== come.slice(0, r)) return false;
  b.sep = come.slice(r) + b.sep.slice(go.length - r);
  return true;
}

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

// A text as blocks that are all of it: what's before the first is an empty one's, and after the last is its space.
function cutAll(text: string): Block[] {
  const bs = splitBlocks(text), lead = bs.length ? /^(?:[ \t]*\n)*/.exec(text)![0] : text;
  if (bs.length) bs[bs.length - 1].sep = text.slice(lead.length + joinBlocks(bs).length);
  return lead ? [{ src: "", sep: lead }, ...bs] : bs;
}
const textOf = (bs: Block[]) => bs.map((b) => b.src + b.sep).join("");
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
    const i = from.indexOf(at), e = end.indexOf(at), now = cutAll(words);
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
  const t = textOf(bs.slice(i, j + 1)), now = cutAll(t.slice(0, at - (from[i] ?? 0)) + words + t.slice(to - (from[i] ?? 0)));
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
  const copy = ta.previousElementSibling instanceof HTMLPreElement ? ta.previousElementSibling : null, drawn = copy ? [copy, ta] : [ta];
  for (const e of drawn) if (e.style.transform) for (const k of ENLARGED) e.style.removeProperty(k);
  const cs = getComputedStyle(ta), size = parseFloat(cs.fontSize), by = size / LEAST;
  if (!(size > 0 && by < 1 && parseFloat(cs.width) > 0 && matchMedia("(pointer: coarse)").matches)) { ta.style.height = tall(ta) + "px"; return; }
  const above = parseFloat(cs.marginTop), was = copy && lettersAt(copy);
  for (const e of drawn) enlarge(e, by);
  const h = tall(ta), less = h * (1 - by);
  ta.style.height = h + "px";
  // (as tall as its own letters: it may have a space of its own above them, as a note's detail does)
  if (copy) copy.style.height = "auto";
  // (its room is its height as it's seen. Taken off above it: a margin below would be one with the next thing's)
  ta.style.marginTop = above - less + "px";
  ta.style.transform = `translateY(${less}px) scale(${by})`;
  // (letters of another size stand up to a pixel higher or lower in their line, by how the browser rounds)
  const now = was === null || !copy ? null : lettersAt(copy);
  if (was === null || now === null || !copy) return;
  copy.style.transform = `translateY(${was - now}px) scale(${by})`;
  ta.style.transform = `translateY(${less + was - now}px) scale(${by})`;
}
/** How far below its box's top the middle of a text's first letter is, in the box's own pixels. */
function lettersAt(copy: HTMLElement): number | null {
  const walk = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT), box = copy.parentElement!, r = document.createRange();
  for (let t = walk.nextNode() as Text | null; t; t = walk.nextNode() as Text | null) {
    const i = t.data.search(/\S/);
    if (i < 0) continue;
    r.setStart(t, i); r.setEnd(t, i + 1);
    const l = r.getBoundingClientRect(), b = box.getBoundingClientRect();
    return l.height && b.width ? ((l.top + l.bottom) / 2 - b.top) * (box.offsetWidth / b.width) : null;
  }
  return null;
}
function tall(ta: HTMLTextAreaElement): number {
  ta.style.height = "auto";
  const cs = getComputedStyle(ta), lh = parseFloat(cs.lineHeight), h = ta.scrollHeight;
  const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const border = cs.boxSizing === "border-box" ? parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth) : 0;
  return lh > 0 ? Math.max(1, Math.round((h - pad) / lh)) * lh + pad + border : h;
}

// An iPhone enlarges the whole page at a tap on a field whose letters are under 16 pixels. So under a finger smaller ones
// are laid out at 16, the field's and its highlighted copy's alike, and drawn as small as they are read: the page stays as
// it is, the caret is where the letters are, and nothing moves as writing starts.
const LEAST = 16;
const ENLARGED = ["transform", "transform-origin", "font-size", "line-height", "width", "flex", "inset", "padding-top", "padding-right", "padding-bottom", "padding-left", "margin-right", "margin-top", "height"];
function enlarge(e: HTMLElement, by: number) {
  const cs = getComputedStyle(e), px = (v: string) => `${(parseFloat(v) || 0) / by}px`, wide = parseFloat(cs.width);
  const now: Record<string, string> = {
    "line-height": px(cs.lineHeight), width: `${wide / by}px`, "margin-right": `${wide - wide / by}px`, flex: "none",
    ...Object.fromEntries(["top", "right", "bottom", "left"].map((k) => [`padding-${k}`, px(cs.getPropertyValue(`padding-${k}`))])),
    ...(cs.position === "absolute" ? { inset: "0 auto auto 0" } : {}),
    "font-size": `${LEAST}px`, "transform-origin": "0 0", transform: `scale(${by})`,
  };
  for (const [k, v] of Object.entries(now)) e.style.setProperty(k, v);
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
  /** Ctrl/Cmd+A selects the whole text, not the block's alone: all of it is one field, as its Markdown, while some of it
   *  is selected. Undo and Redo are the whole text's then too, over all its blocks. (With keepEmpty; not with `follow`) */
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
    if (o.label) this.ta.setAttribute("aria-label", o.label);
    this.box.append(this.pre, this.ta);
    // (its width changed, as with a pane opened beside it; in the next frame, as this changes the size observed)
    let wide = 0;
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => { const w = this.el.clientWidth; if (w && w !== wide) { wide = w; requestAnimationFrame(() => this.refit()); } }).observe(this.el);
    this.ta.addEventListener("input", (e) => { this.input(!this.typed((e as InputEvent).inputType ?? "")); });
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
      const v = (e.target as Element).closest?.(".mb-block") as HTMLElement | null;
      this.press = this.o.keepEmpty ? { v, x: e.clientX, y: e.clientY, in: v ? e.clientY - v.getBoundingClientRect().top : 0 } : null;
      if (!v && this.press && this.box.contains(e.target as Node)) this.press.v = this.box;
      if (!v && !(this.press && e.target === this.el)) return;
      this.pressed = true;
      clearTimeout(this.over); // (the one before's: it would end this one)
      // (no click came: shown again if the focus went elsewhere; a touch's
      // mouse events, and its click, come a little after it ends)
      // (a touch that scrolls ends in a pointercancel, and no click comes)
      const up = () => {
        removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
        this.over = setTimeout(() => {
          if (this.pressed && !this.el.contains(document.activeElement)) this.deactivate();
          this.pressed = false;
        }, 400);
      };
      addEventListener("pointerup", up); addEventListener("pointercancel", up);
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

  /** The Markdown (without the empty block that putBeside keeps to write in, while it's empty). */
  get value() {
    // (all of it one field: its blocks' text, as it was before that, till something of it is changed)
    const bs = this.whole && joinBlocks(this.whole) === this.blocks[0].src ? this.whole : this.blocks, i = this.spareAt(bs);
    return i < 0 ? joinBlocks(bs) : joinBlocks(bs.slice(0, i)) + this.empty!.sep + joinBlocks(bs.slice(i + 1));
  }
  private spareAt(bs: Block[]) { const e = this.empty; return e && !e.own.src ? bs.indexOf(e.own) : -1; }
  /** …where it is in the text, and how much longer the blocks' own text is for it. */
  private spare(bs: Block[]) {
    const i = this.spareAt(bs), e = this.empty;
    if (i < 0) return null;
    const up = joinBlocks(bs.slice(0, i)).length, long = (i ? bs[i - 1].sep.length : 0) + (i < bs.length - 1 ? bs[i].sep.length : 0);
    return { at: up + e!.sep.length, more: long - e!.sep.length, last: i === bs.length - 1 };
  }
  /** A place in the blocks' own text as one in `value`, and the other way. */
  private placed(k: number, bs = this.blocks) { const s = this.spare(bs); return !s || k <= s.at ? k : Math.max(s.at, k - s.more); }
  private placeOf(k: number) { const s = this.spare(this.blocks); return !s || k < s.at || (k === s.at && s.last) ? k : k + s.more; } // (the text's end is that of its last words)
  set value(v: string) {
    this.active = -1;
    this.whole = undefined;
    if (this.o.selectsAll) this.steps = { done: [], undone: [] };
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
  /** Its text with words added at the end (`v`: all of it): the block being written stays as it is, its caret too.
   *  A `block` of its own goes above one where nothing is written yet, so that what is typed next comes after it. */
  add(v: string, block = false) {
    if (!this.o.selectsAll || this.active < 0) return this.addTo(v, block);
    // (an empty block kept to write in: it stays so; all of it one field: that stays, and its selection)
    const old = this.value;
    if ((this.whole || this.spareAt(this.blocks) >= 0) && v.startsWith(old)) return this.putBeside(old.length, 0, v.slice(old.length));
    const at = this.place, n = this.ta.value.length;
    this.addTo(v, block);
    if (this.active >= 0) this.keepSteps(at, n);
  }
  /** What came from elsewhere is no step: of those there are the last ones stay that are of the block being written
   *  alone (it was at `at`, `n` long). */
  private keepSteps(at: number, n: number) {
    const by = this.place - at, mine = (l: Step[], redo: boolean, at: number) => {
      l = [...l];
      let i = l.length;
      for (let k = n; i > 0; i--) {
        // (the line breaks that came above it stay; one to be redone brings them, if the block is still where it was)
        const q = l[i - 1], a = redo ? q.at : q.at + (q.lead ?? 0), p = l[i - 1] = q.lead && a === at && !(redo && !by) ? { ...q, at, ins: q.ins.slice(q.lead), lead: 0, s: Math.max(q.s, at), e: Math.max(q.e, at) } : q, [go, come] = redo ? [p.del, p.ins] : [p.ins, p.del];
        if (p.at < at || p.at + go.length > at + k) break;
        k += come.length - go.length;
        if (p.s < at || p.e > at + (redo ? k + go.length - come.length : k)) break;
        if (redo && p.lead) { at += p.lead; k -= p.lead; }
      }
      return l.slice(i).map((p) => ({ ...p, cuts: undefined, at: p.at + by, s: p.s + by, e: p.e + by }));
    };
    this.steps = { done: mine(this.steps.done, false, at), undone: mine(this.steps.undone, true, at) };
    this.open = false;
  }
  private addTo(v: string, block: boolean) {
    const old = this.value, i = this.active, b = this.blocks[i], n = this.blocks.length - 1;
    if (i < 0 || !v.startsWith(old)) { this.value = v; return; }
    const extra = v.slice(old.length), more = splitBlocks(extra);
    if (!extra) return;
    this.keepEnd(more, extra);
    if (more.length && block && i === n && !b.src.trim()) {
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
    } else if (more.length && (block || /^\n[ \t]*\n/.test(extra))) {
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
      // (its last may be the empty one after a line break: the ones added stay as well)
      const last = (this.o.selectsAll ? cut : splitOne)(this.blocks[n].src + extra);
      this.keepEnd(last, extra);
      const views = last.map((x) => this.view(x));
      this.views[n].replaceWith(...views);
      this.blocks.splice(n, 1, ...last);
      this.views.splice(n, 1, ...views);
    }
    // (what came above it moves it down: it stays in sight)
    if (document.activeElement === this.ta) this.ta.scrollIntoView({ block: "nearest" });
  }
  /** The textarea of the block being written, if any. */
  get field(): HTMLTextAreaElement | null { return this.active >= 0 ? this.ta : null; }

  /** The empty block kept to write in, no part of the text while it's empty: where it is in that, and whether it's the one written in. */
  get room(): { at: number; on: boolean } | null {
    const e = this.empty, i = e && !e.own.src ? this.blocks.indexOf(e.own) : -1;
    return i < 0 || this.blocks.length < 2 ? null : { at: joinBlocks(this.blocks.slice(0, i)).length, on: this.active === i };
  }

  /** Start of the active field in the whole Markdown source. */
  get fieldOffset() { return this.placed(this.place); }
  // (…and in the blocks' own text, where the steps of Undo are)
  private offset?: number;
  private get place() {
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
    const all = this.o.selectsAll, ta = this.ta;
    if (!all || this.active < 0) { this.beside(at, gone, words); if (all) this.steps = { done: [], undone: [] }; return; }
    if (this.whole && !gone && at > 0 && at < this.value.length && !this.composing && !this.held) {
      // (between two of those selected: it goes there, in its order, and as nobody selected it, only what's selected of the
      //  block written in stays so)
      const [s, e] = [ta.selectionStart, ta.selectionEnd], way = ta.selectionDirection, k = way === "backward" ? s : e;
      this.arrange(this.cutAgain(), k, k);
      const o = this.place;
      ta.setSelectionRange(Math.max(s - o, 0), Math.min(e - o, ta.value.length), way);
    }
    if (this.whole) {
      // (all of it one field: it goes on as that one, its selection too, and what comes is a block beside it)
      const text = this.value, [s, e] = [ta.selectionStart, ta.selectionEnd].map((k) => this.placed(k, this.whole!)), way = ta.selectionDirection;
      document.removeEventListener("selectionchange", this.moved);
      this.whole = undefined;
      this.empty = null;
      if (ta.value !== text) {
        ta.value = this.known = this.blocks[0].src = text;
        ta.setSelectionRange(s, e, way);
        this.steps = { done: [], undone: [] };
        this.paint();
      }
    }
    const from = this.place, was = ta.value, open = this.open;
    this.still = true;
    try { this.beside(at, gone, words); } finally { this.still = false; }
    if (ta.value === was) { this.keepSteps(from, was.length); this.open = open && this.steps.done.length > 0; }
    else { this.steps = { done: [], undone: [] }; this.open = false; }
  }
  private beside(at: number, gone: number, words: string) {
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
      const from = textOf(above).length, end = from + own.src.length;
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
  /** Write in it, the caret at a place of the whole Markdown source; `to`: selected up to there, within its block. */
  focusAt(k: number, to = k) {
    const n = to - k;
    k = this.placeOf(k);
    to = k + n;
    let i = 0, from = 0;
    for (; i < this.blocks.length - 1 && k > from + this.blocks[i].src.length; i++) from += this.blocks[i].src.length + this.blocks[i].sep.length;
    this.activate(i, Math.max(0, k - from));
    const a = this.ta.selectionStart;
    if (to > k) this.ta.setSelectionRange(a, Math.min(this.ta.value.length, a + to - k));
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
    const e = this.empty;
    if (this.kept || (e && (e.own === this.blocks[i] || e.own === this.blocks[i + 1]))) return this.shut(i, keep);
    if (!this.o.keepEmpty) this.closeHole();
    const b = this.blocks[i], parts = (this.o.selectsAll ? cut : splitBlocks)(b.src);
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
    this.left = now.length === 1 && now[0].src === this.known ? { b: now[0], src: now[0].src, steps: this.steps } : undefined;
    this.blocks.splice(i, 1, ...now);
    const views = now.map((p) => this.view(p));
    this.views[i].replaceWith(...views);
    this.views.splice(i, 1, ...views);
    // (blank lines at its ends may have been all there was between them; only looked at, it changes nothing)
    if (this.wrote) { this.part(i - 1); this.part(i + now.length - 1); }
    this.atRest(true);
    if (now.length !== 1) this.o.onChange?.(this.value);
    return keep > i ? keep + now.length - 1 : keep;
  }
  // …after words came or went beside it (putBeside): the text stays as it is, to the last blank
  private shut(i: number, keep: number): number {
    const b = this.blocks[i], e = this.empty, was = joinBlocks(this.blocks);
    this.kept = this.came = false;
    this.left = undefined;
    let now = [b];
    if (b.src.trim()) {
      now = cutAll(b.src);
      if (i && !now[0].src) { const { sep } = now.shift()!; this.blocks[i - 1].sep += sep; if (e?.own === this.blocks[i - 1]) e.sep += sep; }
      const last = now[now.length - 1];
      if (e && e.own === this.blocks[i + 1]) last.sep = apart((e.sep = last.sep + e.sep));
      else if (i < this.blocks.length - 1 || b.sep) last.sep += b.sep; // (Enter: the new one isn't there yet)
      else { last.src += last.sep; last.sep = ""; }
    }
    this.blocks.splice(i, 1, ...now);
    if (this.o.selectsAll && joinBlocks(this.blocks) !== was) this.steps = { done: [], undone: [] };
    const views = now.map((p) => this.view(p));
    this.views[i].replaceWith(...views);
    this.views.splice(i, 1, ...views);
    this.atRest(true);
    return keep > i ? keep + now.length - 1 : keep;
  }

  private paint() {
    if (this.ta.value !== this.known) { if (!this.o.selectsAll) this.steps = { done: [], undone: [] }; this.known = this.ta.value; this.open = false; }
    this.pre.innerHTML = (this.o.highlight ?? ((s: string) => highlightMarkdown(s, false)))(this.ta.value);
    // (its kind as it is typed: "# " makes it a heading; first, so the field is measured in the heading's font)
    const k = kindOf(this.ta.value), h = /^ {0,3}(#{1,6})/.exec(this.ta.value);
    this.box.className = `be-md mb-edit mb-${k}` + (k === "heading" ? ` mb-h${h![1].length}` : /^ {0,3}(```|~~~)/.test(this.ta.value) ? " mb-fenced" : "");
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
    const at = i + 1 === r ? e! : bs[i], was = at.sep.length;
    at.sep = apart(at.sep);
    this.offset = undefined;
    if (at !== e) this.grown(joinBlocks(bs.slice(0, i + 1)).length + was, at.sep.slice(was));
  }
  /** Line breaks (`t`) came into the text at `at` with what was typed: they are of that step, so Undo takes them out with
   *  it; the other steps go on meaning the same words. (Not in a key's step, which has them in it, nor beside words of the
   *  page's, see keepSteps.) */
  private grown(at: number, t: string) {
    if (!this.o.selectsAll || this.still || !t) return;
    const n = t.length, up = this.active >= 0 && this.place === at + n ? this.blocks[this.active].src : "", blanks = this.typing ? up.length : /^\s*/.exec(up)![0].length, go = (l: Step[], redo: boolean) => {
      let k = at;
      for (let i = l.length; i-- > 0; ) {
        const p = l[i], [here, then] = both(p, redo), [t0, t1] = tail(p, redo), all = here.length + t0.length, d = k - p.at, top = !redo && i === l.length - 1;
        // (typed at the start of the block below them, or after blanks there, or what made that a block of another kind:
        //  what is before it there is of that step then)
        if ((!d || (d < 0 && blanks >= -d)) && top && !p.lead) { const b = d ? this.blocks[this.active].src.slice(0, -d) : ""; l[i] = { ...p, at: k, del: b + p.del, ins: t + b + p.ins, lead: n, cuts: undefined }; return; }
        if (d <= 0) l[i] = { ...p, at: p.at + n, s: p.s + n, e: p.e + n, cuts: undefined };
        else if (d < here.length) { l[i] = { ...p, [redo ? "del" : "ins"]: here.slice(0, d) + t + here.slice(d), cuts: undefined }; return; }
        else if (d < all) { l[i] = { ...p, tail: { ...p.tail!, [redo ? "was" : "now"]: t0.slice(0, d - here.length) + t + t0.slice(d - here.length) }, cuts: undefined }; return; }
        // (below what's being typed: they are of that step, with what is between)
        else if (this.under && top) { const x = joinBlocks(this.blocks).slice(p.at + all, k); l[i] = { ...p, tail: { was: t1 + x, now: t0 + x + t }, cuts: p.cuts && { was: p.cuts.was } }; return; }
        else { l[i] = { ...p, cuts: undefined }; k += then.length + t1.length - all; }
      }
    };
    go(this.steps.done, false);
    go(this.steps.undone, true);
  }
  private still = false;
  private typing = false; // (what's looked at is what the last step changed)
  private under = false; // (…or what is below it)
  private input(typed = true) {
    const i = this.active;
    this.blocks[i].src = this.ta.value;
    this.wrote = true;
    this.typing = typed;
    this.part(i - 1);
    this.typing = false;
    this.under = typed;
    this.part(i);
    this.under = false;
    this.came = false;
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
    // (over several blocks: they're one with it, as they are after a paste into one, and what was pasted can be found there)
    if (this.whole) {
      document.removeEventListener("selectionchange", this.moved);
      this.whole = undefined;
      this.blocks[0].src = ta.value;
      const p = this.steps.done.at(-1)!;
      if (p.cuts) p.cuts.now = this.cutOf(this.blocks);
    }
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
  private cutOf(bs: Block[]): Cut { const i = this.spareAt(bs); return { bs: copies(bs), ...(i < 0 ? {} : { room: { i, sep: this.empty!.sep } }) }; }
  private step(x: Step, open: boolean, own = false) {
    const o = this.o.selectsAll ? this.place : 0;
    this.record({ ...x, at: x.at + o, s: x.s + o, e: x.e + o, ...(this.whole ? { cuts: { was: this.cutOf(this.whole) } } : {}) }, open, own);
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
    else if (p && !p.ins && !x.ins && x.at === p.at && (!p.tail || p.tail.was.startsWith(x.del) && p.tail.now.startsWith(x.del))) { p.del += x.del; if (p.tail) p.tail = { was: p.tail.was.slice(x.del.length), now: p.tail.now.slice(x.del.length) }; }
    else done.push(x);
    let n = done.reduce((k, y) => k + y.del.length + y.ins.length, 0);
    while (done.length > 1 && (done.length > 500 || n > 4e6)) { const y = done.shift()!; n -= y.del.length + y.ins.length; }
  }
  /** The browser changed the text: what it changed, found by the caret after it. Whether that was its Undo or Redo of a step. */
  private typed(how: string): boolean {
    const was = this.known, now = this.ta.value, c = this.ta.selectionEnd, sel = this.sel;
    this.sel = undefined;
    if (was === now) return false;
    const x = change(was, now, c), a = x.at;
    this.known = now;
    // (its own Undo or Redo of what was typed, by a command no key or menu gave: the same step)
    if (/^history/.test(how)) {
      const redo = how === "historyRedo", [from, to] = redo ? [this.steps.undone, this.steps.done] : [this.steps.done, this.steps.undone], p = from.at(-1);
      if (p) {
        // (the line breaks above it, and below, aren't in this field: they go and come with it)
        const lead = p.lead ?? 0, own = { ...p, ins: p.ins.slice(lead) }, [go, come] = both(own, redo), at = p.at + (redo ? 0 : lead) - (this.o.selectsAll ? this.place : 0), up = lead ? this.blocks[this.active - 1] : null, its = this.blocks[this.active];
        if (at >= 0 && now === was.slice(0, at) + come + was.slice(at + go.length) && (!lead || (up && !at && (redo || up.sep.endsWith(p.ins.slice(0, lead))))) && (!p.tail || tailed(its, was.length - at - go.length, p, redo))) {
          if (up) up.sep = redo ? up.sep + p.ins.slice(0, lead) : up.sep.slice(0, -lead);
          to.push(from.pop()!);
          this.offset = undefined;
          this.open = false;
          return true;
        }
      }
    }
    const [s, e] = sel ?? [a, a + x.del.length];
    // (over words that were selected: a step of its own)
    if (this.o.selectsAll && sel && s !== e) this.open = false;
    this.step({ ...x, s, e }, /^(insertText|insertLineBreak|insertCompositionText|insertFromComposition|deleteContent|deleteComposition)/.test(how), /Composition/.test(how));
    return false;
  }
  private history(redo: boolean): boolean {
    const from = redo ? this.steps.undone : this.steps.done, p = from.pop();
    // (nothing left: the browser's own Undo would put back what these steps know as gone)
    if (!p) return true;
    const all = this.o.selectsAll, ta = this.ta, v = all ? joinBlocks(this.blocks) : ta.value, [go, come] = both(p, redo), [t0, t1] = tail(p, redo), end = p.at + go.length + t0.length;
    // (not what it was made in: nothing here is of that text)
    if (v.slice(p.at, end) !== go + t0) { this.steps = { done: [], undone: [] }; return true; }
    (redo ? this.steps.done : this.steps.undone).push(p);
    const now = v.slice(0, p.at) + come + t1 + v.slice(end), to = redo ? p.cuts?.now : p.cuts?.was;
    const k = p.at + come.length, [s, e] = redo ? [k, k] : [p.s, p.e];
    this.open = false;
    // (blocks a key made or joined: those there were, the caret where it was)
    if (to && joinBlocks(to.bs) === now) {
      const c = p.cuts!.c ?? k, bs = copies(to.bs);
      this.empty = to.room ? { own: bs[to.room.i], sep: to.room.sep } : null;
      this.arrange(bs, redo ? c : s, redo ? c : e, !!to.room && !to.bs[to.room.i].src);
      this.o.onChange?.(this.value);
      return true;
    }
    const o = all ? this.place : 0, n = o + ta.value.length;
    if (all && (this.whole || p.lead || p.at < o || p.at + go.length > n || s < o || e > n + come.length - go.length || (p.tail && !tailed(this.blocks[this.active], n - p.at - go.length, p, redo)))) {
      this.arrange(this.put(p, redo) ?? cut(now), s, e, !!p.lead && !redo);
      this.o.onChange?.(this.value);
      return true;
    }
    this.offset = undefined;
    ta.value = this.known = ta.value.slice(0, p.at - o) + come + ta.value.slice(p.at - o + go.length);
    ta.setSelectionRange(s - o, e - o);
    this.input(false);
    return true;
  }

  /** Copies of the blocks there; the empty one kept to write in is its copy from now on. */
  private twins(bs: Block[]) { const { bs: all, room } = this.cutOf(bs); if (room) this.empty = { own: all[room.i], sep: room.sep }; return all; }
  /** The blocks with a step undone (or redone) in one of them, the others as they are, but for the line breaks around it
   *  that go or come with it; null: it isn't in one alone. */
  private put(p: Step, redo: boolean): Block[] | null {
    const at = p.at, [{ length: n }, come] = both(p, redo), lead = p.lead ?? 0;
    if (this.whole) return null;
    let from = 0;
    for (const [i, b] of this.blocks.entries()) {
      if (lead && i && from === (redo ? at : at + lead) && (redo ? n : n - lead) <= b.src.length) {
        // (what was written stays one block, as it was while it was written)
        const all = this.twins(this.blocks), up = all[i - 1];
        all[i].src = (redo ? come.slice(lead) : come) + b.src.slice(redo ? n : n - lead);
        up.sep = redo ? up.sep + come.slice(0, lead) : up.sep.slice(0, -lead);
        return !p.tail || tailed(all[i], b.src.length - (redo ? n : n - lead), p, redo) ? all : null;
      }
      const k = at - from;
      if (k >= 0 && k + n <= b.src.length) {
        const its = cut(b.src.slice(0, k) + come + b.src.slice(k + n));
        its[its.length - 1].sep = b.sep;
        if (p.tail && !tailed(its[its.length - 1], b.src.length - k - n, p, redo)) return null;
        const all = this.twins(this.blocks);
        return [...all.slice(0, i), ...its, ...all.slice(i + 1)];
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
    if (this.blocks.length > 1) this.arrange(this.blocks, 0, joinBlocks(this.blocks).length);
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
   *  where it is on the page, so its focus isn't lost. `below`: of two that meet at `s`, the lower one. */
  private arrange(bs: Block[], s: number, e: number, below = false) {
    if (this.whole) document.removeEventListener("selectionchange", this.moved);
    this.whole = undefined;
    this.kept = false;
    let i = 0, at = 0;
    for (; i < bs.length - 1; i++) {
      const b = bs[i], end = at + b.src.length, next = end + b.sep.length;
      if (s <= end && !(below && s === next)) break;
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
    if (this.empty && !(this.whole ?? bs).includes(this.empty.own)) this.empty = null;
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
    const all = this.o.selectsAll, from = this.value, at = this.place + this.ta.selectionStart, was = this.cutOf(all ? this.blocks : []), own = joinBlocks(this.blocks);
    this.still = true;
    try { act(); } finally { this.still = false; }
    const now = joinBlocks(this.blocks);
    if (all && now !== own) this.record({ ...change(own, now), s: at, e: at, cuts: { was, now: this.cutOf(this.blocks), c: this.place + this.ta.selectionStart } }, false);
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
    this.part(at + 1);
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
