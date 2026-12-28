// The rich view of a Model. One direction only: the page is drawn from the text, and never read back. A key or a paste
// changes the text; the blocks whose text changed are drawn again; the caret, an offset in the text, is put where it
// belongs. The browser's own editing is always prevented, except while an input method composes (then the page is
// drawn again from the text, with what was composed put in it).
import { Model } from "./model.ts";
import { inline, type Block } from "./parse.ts";
import { colours } from "./colour.ts";
import { withEnds } from "../workspace/line-ends.ts";

const MAC = /Mac|iPhone|iPad/.test(navigator.platform), ZW = "\u200b", FOLD = 20;
const h = (tag: string, cls?: string, ...kids: any[]): any => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
const ui = (e) => { e.contentEditable = "false"; e.dataset.ui = ""; return e; };
const btn = (text, title, f) => { const b = h("button", "", text); b.type = "button"; b.title = title; b.tabIndex = -1; b.onmousedown = (e) => e.preventDefault(); b.onclick = (e) => { e.stopPropagation(); f(e); }; return b; };
const TAG = { strong: "strong", em: "em", del: "del", code: "code", a: "a", u: "u", sub: "sub", sup: "sup", kbd: "kbd", color: "span", mark: "mark", small: "small", mention: "span" };
// (an address as the browser itself will read it: it drops tabs, line ends and control characters, "java\tscript:" too)
const clean = (u) => u.replace(/[\t\n\r]/g, "").replace(/^[\0- ]+|[\0- ]+$/g, "");
// (the site of a whole web address, "" if it has none; null: another kind of address)
const site = (u) => { if (!/^(https?:|[\\/]{2})/i.test(u)) return null; try { return new URL(u, document.baseURI).host; } catch { return ""; } };
const safe = (u) => { u = clean(u); try { return /^(https?|mailto):$/.test(new URL(u, "https://page.invalid/").protocol) ? u : null; } catch { return null; } };
// (the name in "attachment:name": as it is written, or with its %20 and the like read)
const namesIn = (src) => { const n = src.slice(11); try { return [n, decodeURIComponent(n)]; } catch { return [n, n]; } };

/** What the page gives the editor. Only `math` is needed for formulas to be drawn, and `addFile` for files. */
export interface Options {
  value?: string;
  /** an earlier `state()`: the text, the caret, the history */
  state?: State | null;
  /** a plain textarea used until now: its text, selection and focus are taken over (the page removes it) */
  from?: HTMLTextAreaElement;
  placeholder?: string; label?: string; spellcheck?: boolean;
  /** false: a line's end in a paragraph is a space, as in a notebook's cell, not a line break, as in a chat */
  breaks?: boolean;
  onChange?(text: string): void;
  /** the caret or the selection moved, or the text changed */
  onSelect?(editor: Editor): void;
  onFocus?(editor: Editor): void;
  onMode?(source: boolean): void;
  /** each key first; true: the page has handled it (Enter that sends, a menu's arrows) */
  onKey?(e: KeyboardEvent, editor: Editor): boolean | void;
  /** an arrow at the text's start (-1) or end (1); true: the caret has gone elsewhere */
  onEdge?(direction: -1 | 1): boolean | void;
  /** keeps a picture, a file or a long paste, and says what to write in the text for it, which goes where it was put
   *  though one types on meanwhile; null, or an error: nothing (the page says why). `width`: how wide a copied piece of
   *  the screen was there, if not as many pixels as it has. While it takes its time: `editor.adding` */
  addFile?(blob: Blob, about: { language?: string; width?: number; batch?: Batch }): string | null | Promise<string | null>;
  /** `addFile` gave `md` once the editor was gone: it's in no text */
  late?(md: string): void;
  /** files pasted or dropped, `n` at once, before anything of them is read: what `addFile` is given with each; null: not
   *  taken (the page says why) */
  batch?(n: number): Batch | null;
  /** whether a text may be put in a file now; without it, wherever there is `addFile` */
  asFile?(): boolean;
  file?(name: string): { url?: string | null; info?: string } | undefined;
  /** shown in a page that is read: its source and back leave what is around it where it is */
  still?: boolean;
  /** Pictures from other sites: true shows them at once; else each has a button that does, so its server doesn't learn that
   *  the text was opened. */
  remote?: boolean;
  /** what to show for a picture with any other address, "data:…" or one like "plots/a.png" (never another site's: it is fetched at once);
   *  null: nothing is known of it */
  picture?(src: string): string | null;
  openFile?(name: string, at: HTMLElement, back: (text: string) => void): void;
  /** draws a formula into an element; false: it can't be read, and is shown as it was typed */
  math?(tex: string, display: boolean, into: HTMLElement): boolean | void;
  /** a page's HTML as Markdown, for pastes: from-html.ts */
  fromHtml?(html: string): string;
  /** asks for a link's address (null: not now) */
  ask?(question: string, value: string): string | null | Promise<string | null>;
  /** names to complete after an @, and to show as mentions; without them there is no such menu here */
  names?: Iterable<string>;
  /** what scrolls around the editor, so the caret stays in view there too */
  scroller?: Element;
}
export interface Batch {
  /** what to write for a file whose place is gone (another text is here by now) */
  stray(md: string): void;
  /** all of them are done */
  end(): void;
}
export interface State { v: number; text: string; a: number; f: number; raw?: boolean; undo?: Change[] }
interface Change { s: number; del: string; ins: string; a: number; f: number; a1: number; f1: number; kind: string; t: number; was?: any }
/** A block as drawn: its element, the box its kids are in, and which text node is which part of the source. */
interface View { el: any; box: any; kids: View[]; n: Block | null; key?: string; map?: any[]; [more: string]: any }

export class Editor {
  o: Options; m: Model; doc: any = null;
  el: HTMLElement; c: HTMLElement; gap: HTMLElement; root: View;
  undos: Change[]; redos: Change[];
  stats: { last: number; max: number; n: number; drawn: number }; log: any[];
  focused = false;
  ta: HTMLTextAreaElement | null = null; hl: any = null; w: HTMLElement | null = null; // (the source view)
  was: { v?: string; T?: string; all: string | null } | null = null; // (the text as it came, where its line ends aren't all \n; `all`: what each of them is, if they're alike)
  out: { w: any; T: string; v: string } | null = null; // (…and as it is given back)
  comp: { a: number; f: number; pend: any; data?: string; key?: string } | null = null; // (an input method at work: what it has so far, and the letter pressed since)
  down = false; leave = false; plainPaste = false;
  goal: number | null = null; // (where up and down aim)
  put: any[] | null = null;   // (the selection as last set or read)
  shown = new Set<string>(); // (pictures of other sites asked for here)
  last: any = null; sel: any[] = []; refs = ""; refsAt = 0; drawn = 0;
  bar: HTMLElement | null = null; pop: any = null; shut: number | null = null;
  later: string | null = null; // (the text as changed elsewhere while an input method was at work)
  held: [number, number, string][] = []; // (what the page takes out or puts in meanwhile: beside)
  room: { T: string; g: number } | null = null; // (an empty paragraph to write in that is no part of the text while `T` is all there is: its two line ends, at `g`)
  adding = 0; row: HTMLElement | null = null; spots = new Set<{ p: number }>(); // (files on their way, and where they go)
  gone: AbortController; sized: ResizeObserver;
  constructor(parent: Element, o: Options = {}) {
    this.o = o;
    this.m = new Model("");
    const names = o.names as any;
    this.m.names = !names || names.has ? names ?? null : new Set(names); // (a Set is kept, so the page can add to it)
    this.undos = []; this.redos = [];
    this.stats = { last: 0, max: 0, n: 0, drawn: 0 };
    this.log = [];
    this.el = h("div", "me");
    this.c = h("div", "me-c");
    this.c.contentEditable = "true"; this.c.spellcheck = o.spellcheck ?? true;
    this.c.setAttribute("role", "textbox"); this.c.setAttribute("aria-multiline", "true");
    if (o.label) this.c.setAttribute("aria-label", o.label);
    this.root = { el: this.c, box: this.c, kids: [], n: null };
    this.gap = h("div", "me-gapc"); this.gap.hidden = true; // (the caret between two blocks)
    this.el.append(this.c, this.gap);
    parent.append(this.el);
    this.focused = false;
    this.listen();
    const t = o.from; // (a plain textarea used until now: its text, its selection, and the focus)
    if (o.state) this.restore(o.state); else if (t) { this.load(t.value); const b = t.selectionDirection === "backward"; this.m.set(b ? t.selectionEnd : t.selectionStart, b ? t.selectionStart : t.selectionEnd); this.draw(); } else this.load(o.value ?? "");
    if (t && document.activeElement === t) this.focus();
  }

  /* ---- the text, from outside ---- */
  // (inside, a line ends with \n. A text that came with other ends is given back with them: each line that wasn't changed
  // with its own, a new one with the end most of the others have)
  get value() {
    const T = this.bare(), w = this.was;
    if (!w) return T;
    if (T === w.T) return w.v!;
    if (w.all) return T.replaceAll("\n", w.all);
    if (this.out?.w !== w || this.out.T !== T) this.out = { w, T, v: withEnds(w.v!, T) };
    return this.out.v;
  }
  set value(v) {
    if (v === this.value) { this.later = null; this.held = []; } // (nothing changes: what is being composed goes on)
    else { this.stop(); this.whole("set", v); }
  }
  // (another text is put here while an input method is at work: what it has so far goes with the old one)
  stop() {
    this.later = null; this.held = [];
    if (!this.comp) return;
    this.comp = null;
    const on = this.ta ?? this.c;
    if (document.activeElement === on) { on.blur(); on.focus({ preventScroll: true }); } // (the browser's own part of it ends too)
    this.fresh(); this.draw();
  }
  /** All of the text another; `stay`: the caret stays about where it was, and the page isn't told. */
  whole(kind, v, stay = false) {
    const was = this.was, T0 = this.m.T, T = this.ends(v), now = this.was, p = this.undos.at(-1), [s, x, y] = span(T0, T), { lo, hi } = this.m;
    // (text put right before what is selected isn't selected with it)
    const at = (p) => (!stay ? T.length : p < s || (p === s && !(s === x && p === lo && lo < hi)) ? p : p >= x ? p + y - x : y);
    if (!stay) this.spots.clear();
    this.edit(kind, (m) => { m.T = T; m.a = at(m.a); m.f = at(m.f); m.pend = m.slot = m.born = m.rule = null; }, stay);
    if ((was || now) && this.undos.at(-1) !== p) this.undos.at(-1)!.was = [was, now].map((w) => w?.T !== undefined && w.all ? { all: w.all } : w); // (its line ends come back with it)
  }
  ends(v) {
    if (!v.includes("\r")) { this.was = null; return v; }
    const T = v.replace(/\r\n?/g, "\n");
    this.was = { v, T, all: ["\r\n", "\r"].find((e) => T.replaceAll("\n", e) === v) ?? null };
    return T;
  }
  load(v: string) { this.stop(); this.listPlace = undefined; this.room = null; this.spots.clear(); this.pasteBar(null); this.undos = []; this.redos = []; v = this.ends(v); this.m.T = v; this.m.a = this.m.f = v.length; this.m.pend = this.m.slot = this.m.born = this.m.rule = null; this.m.norm(); this.draw(); this.menu(null); }
  /** Puts Markdown in place of the selection, as a paste does; `own`: in a paragraph of its own (a picture, never in a
   *  heading, nor after a backslash that would undo it). */
  insert(text: string, own = false) {
    if (!this.ta) return this.edit("paste", (m) => m.paste(text, own));
    const { lo, hi, T } = this.m, s = T.slice(0, lo), e = T.slice(hi);
    this.rawCut(lo, hi, own ? (!s || s.endsWith("\n\n") ? "" : s.endsWith("\n") ? "\n" : "\n\n") + text + (!e || e.startsWith("\n\n") ? "" : e.startsWith("\n") ? "\n" : "\n\n") : text);
  }
  /** The whole text as it was changed elsewhere (an agent, the file on disk): one step, which can be undone here like any
   *  other. Never into an input method's work: when that is done. */
  setFromOutside(v: string) { if (this.comp) { this.later = v; this.held = []; } else if (v !== this.value) this.whole("outside", v, true); }
  /** The text as it is once an input method is done. */
  get next(): string { return this.held.reduce((v, [at, gone, words]) => v.slice(0, at) + words + v.slice(at + gone), this.later ?? this.value); }
  bare() { const { T } = this.m, r = this.room; return r && r.T === T ? T.slice(0, r.g) + T.slice(r.g + 2) : T; }
  /** An empty paragraph at `g` (the end of a block, or 0): what's typed there is a paragraph of its own. `on`: the caret in it. */
  makeRoom(g: number, on: boolean) {
    const m = this.m, T = this.bare(), at = (p) => (p > g || !g ? p + 2 : p);
    if (!T) return;
    m.T = T.slice(0, g) + "\n\n" + T.slice(g); m.a = at(m.a); m.f = at(m.f);
    this.room = { T: m.T, g };
    if (on) m.a = m.f = g && g + 2;
    if (!this.ta) m.norm();
    this.draw();
    if (this.ta) this.ta.setSelectionRange(m.lo, m.hi); else if (this.focused) this.select();
  }
  /** Takes `gone` characters out of the text (`value`) at `at`, or puts `words` there, while the person may be writing: not
   *  theirs to undo, and the page isn't told. The caret or selection is told by its place alone, never by what the text
   *  says: words that come where it begins or ends aren't in it, and those that would be within it are put above it. In an
   *  empty text, and where the paragraph with the caret is taken out, there's an empty one to write in, no part of the text. */
  beside(at: number, gone: number, words: string) {
    if (this.comp) { this.held.push([at, gone, words]); return; }
    const lf = (t) => t.replace(/\r\n?/g, "\n"), m = this.m, T0 = m.T, was = this.value;
    if (was.includes("\r")) { const a = lf(was.slice(0, at)).length; gone = lf(was.slice(0, at + gone)).length - a; at = a; }
    words = lf(words);
    const v = this.bare(), old = v === T0 ? null : this.room!.g, blank = (k) => !v.slice(0, k).replace(/^\n+/, "") || !v.slice(k).replace(/^\n+/, "") || v.startsWith("\n\n", k) || v.endsWith("\n\n", k);
    // (the caret between two blocks is in such a place too)
    let g: number | null = old, on = !v || (old !== null && m.a === m.f && (old ? m.f === old + 1 || m.f === old + 2 : !m.f));
    const steps: [number, number, string][] = [], real = (p) => (old === null || (old && p <= old) ? p : Math.max(old, p - 2));
    let a = real(m.a), f = real(m.f);
    const swap = (g1: number | null) => { if (old !== null) steps.push([old, 2, ""]); g = g1; };
    if (!on && m.slot && !this.ta && v) {
      const n = m.top(m.slot.n), k = m.slot.d > 0 ? n.e : n.s, p = real(k);
      swap(m.slot.d < 0 && v.endsWith("\n\n", p) ? p - 2 : p);
      steps.push([g!, 0, "\n\n"]);
      on = true;
    }
    const to = at + gone, lo = Math.min(a, f), hi = Math.max(a, f);
    let v1: string;
    if (gone) {
      const x = v.slice(at, to), s = at + /^\n*/.exec(x)![0].length, e = Math.max(s, to - /\n*$/.exec(x)![0].length);
      v1 = v.slice(0, at) + v.slice(to);
      const end = (k) => (k >= 2 && v1.endsWith("\n\n", k) ? k - 2 : k);
      // (the blank lines at the text's two ends are of the paragraph there)
      if (!on && s < e && lo >= (at ? s : 0) && hi <= (to < v.length ? e : to) && (!s || v[s - 1] === "\n") && (e === v.length || v[e] === "\n")) {
        swap(end(at));
        on = true;
        steps.push([at, gone, v1 && "\n\n"]);
      } else if (g !== null) {
        if (to > g) steps.push([Math.max(at, g) + 2, to - Math.max(at, g), ""]);
        if (at < g) steps.push([at, Math.min(to, g) - at, ""]);
        g = to <= g ? g - gone : at <= g ? end(at) : g;
        if (!v1) steps.push([0, 2, ""]);
      } else steps.push([at, gone, ""]);
      const move = (p) => (p <= at ? p : p >= to ? p - gone : at);
      a = move(a); f = move(f);
    } else {
      if (!blank(at) || (!on && lo < at && at < hi)) {
        const k = blank(at) ? lo : at, i = v.lastIndexOf("\n\n", k - 2);
        at = k < 2 || i < 0 ? 0 : i + 2;
        words = words.replace(/^\n+|\n+$/g, "") + "\n\n";
      }
      v1 = v.slice(0, at) + words + v.slice(at);
      const up = words.startsWith("\n"), n = words.length;
      if (!v) { steps.push([0, 0, `${words}\n\n`]); g = n; }
      else if (g === null) steps.push([at, 0, words]);
      else if (at <= g || (at === g + 2 && !up && v.startsWith("\n\n", g))) { steps.push([at, 0, words]); g += n; if (g >= 2 && !up && v1.endsWith("\n\n", g)) g -= 2; }
      else steps.push([at + 2, 0, words]);
      // (a selection's ends don't take in what comes right there)
      const move = (p) => (p < at || (p === at && (lo < hi ? p === hi : up)) ? p : p + n);
      a = move(a); f = move(f);
    }
    if (!v1) g = null;
    const T = g === null ? v1 : v1.slice(0, g) + "\n\n" + v1.slice(g), shown = (p) => (g === null || (g && p <= g) ? p : p + 2);
    if (on) a = f = g === null ? v1.length : g && g + 2; else { a = shown(a); f = shown(f); }
    // (what can be undone, and where files on their way go, are at the places they had)
    const undos = [...this.undos], redos = [...this.redos], spots = [...this.spots].map((o) => ({ o, p: o.p }));
    for (const [k, n, w] of steps) {
      shift(undos, k, n, w, false); shift(redos, k, n, w, true);
      for (const x of spots) x.p = x.p < k || (x.p === k && !n && w.startsWith("\n")) ? x.p : Math.max(k, x.p - n) + w.length;
    }
    const pend = m.pend && m.pend.at === m.f ? { ...m.pend, at: f } : null;
    this.room = g === null ? null : { T, g };
    this.edit("outside", () => { m.T = T; m.a = a; m.f = f; m.slot = m.born = m.rule = null; m.pend = pend; }, true);
    this.undos = undos; this.redos = redos;
    for (const x of spots) x.o.p = x.p;
  }
  /** Draws all of it again: what `picture`, `file` or `math` give has changed (a picture's file was read). */
  refresh() { if (!this.comp && !this.ta) { this.fresh(); this.draw(); } }
  /** The caret, for a menu of the page's own: where it is, its line's text before and after it, and its rectangle; or
   *  null (a selection, an input method at work, or the caret in code or a formula). */
  caret(): { at: number; before: string; after: string; rect: ReturnType<Editor["rect"]> } | null {
    const m = this.m, L = m.leafAt(m.f), T = m.T;
    if (m.a !== m.f || this.comp || !(this.ta ? document.activeElement === this.ta : this.focused && !m.slot && /^(p|h|cell)$/.test(L.type))) return null;
    let [s, e] = this.ta ? [m.lineStart(m.f), T.indexOf("\n", m.f)] : m.segOf(L, m.f);
    if (e < 0) e = T.length;
    return { at: m.f, before: T.slice(s, m.f), after: T.slice(m.f, e), rect: this.rect() };
  }
  /** Other text in place of a range (counted as `caret().at` is), as one step to undo; the caret after it. */
  replace(s: number, e: number, text: string) {
    text = text.replace(/\r\n?/g, "\n");
    if (this.ta) this.rawCut(s, e, text); else this.edit("fix", (m) => { m.a = s; m.f = e; m.erase(); m.insert(text); });
  }
  rawCut(s, e, text) { text = text.replace(/\r\n?/g, "\n"); this.edit("fix", (m) => { m.T = m.T.slice(0, s) + text + m.T.slice(e); m.a = m.f = s + text.length; }); this.ta.setSelectionRange(this.m.f, this.m.f); }
  /** Takes the editor off the page, with everything it listens to. */
  destroy() { this.gone.abort(); this.sized.disconnect(); this.spots.clear(); this.pasteBar(null); this.row?.remove(); this.pop?.remove(); this.pop = null; this.root.kids.forEach((k) => this.drop(k)); if (this.hl) colours({ map: [], hl: this.hl._hl }, null); this.el.remove(); }
  clear() { this.stop(); this.whole("clear", ""); }
  /** Everything to come back to later: the text, the caret, the history. */
  state() { let n = 0; return { v: 1, text: this.value, a: this.m.a, f: this.m.f, raw: !!this.ta, undo: this.undos.slice(-200).reverse().filter((u) => (n += u.del.length + u.ins.length + (u.was ?? []).reduce((n, w) => n + (w?.v ? w.v.length + w.T.length : 0), 0)) < 5e5).reverse().map((u) => ({ ...u })) }; }
  restore(s) { this.load(String(s.text ?? "")); this.m.set(s.a ?? 0, s.f ?? s.a ?? 0); this.undos = Array.isArray(s.undo) ? s.undo.map((u) => ({ ...u })) : []; this.draw(); this.setRaw(!!s.raw); if (this.ta) { const at = (p) => Math.max(0, Math.min(this.m.T.length, p ?? 0)); this.m.a = at(s.a); this.m.f = at(s.f ?? s.a); this.ta.setSelectionRange(this.m.lo, this.m.hi, this.m.f < this.m.a ? "backward" : "forward"); } }
  focus(at?: "start" | "end") {
    if (at === "end") this.m.set(this.m.T.length); else if (at === "start") this.m.set(0);
    if (this.ta) { this.ta.focus({ preventScroll: true }); this.ta.setSelectionRange(this.m.lo, this.m.hi, this.m.f < this.m.a ? "backward" : "forward"); }
    else { this.c.focus({ preventScroll: true }); this.opens(); this.select(); this.show(); this.o.onSelect?.(this); }
  }

  /* ---- every change goes through here ---- */
  edit(kind, op, quiet = false) {
    const t0 = performance.now(), m = this.m, T = m.T, a = m.a, f = m.f;
    const r = op(m);
    if (!this.ta) m.norm(); // (in the source the caret can be anywhere)
    if (m.T !== T) {
      this.listPlace = undefined;
      m.slot = null;
      const [s, e0, e1] = span(T, m.T);
      const u = { s, del: T.slice(s, e0), ins: m.T.slice(s, e1), a, f, a1: m.a, f1: m.f, kind, t: Date.now() }, p = this.undos[this.undos.length - 1];
      // (letters typed one after another undo together, a word or so at a time)
      if (p && kind === "type" && p.kind === "type" && !this.redos.length && !u.del && u.s === p.s + p.ins.length && u.t - p.t < 1500 && !(/\s$/.test(p.ins) && /^\S/.test(u.ins)) && p.ins.length < 40 && !u.ins.includes("\n")) { p.ins += u.ins; p.a1 = u.a1; p.f1 = u.f1; p.t = u.t; }
      else if (p && kind === "back" && p.kind === "back" && !this.redos.length && !u.ins && !p.ins && u.s + u.del.length === p.s && u.t - p.t < 1500 && p.del.length < 40) { p.s = u.s; p.del = u.del + p.del; p.a1 = u.a1; p.f1 = u.f1; p.t = u.t; }
      else this.undos.push(u);
      if (this.undos.length > 1000) this.undos.shift();
      this.redos = [];
      this.moved(s, e0 - s, e1 - s);
      if (this.bar && kind !== "paste") this.pasteBar(null);
      this.draw();
      if (!quiet) { this.show(); this.o.onChange?.(this.value); }
    } else { if (m.doc !== this.doc) this.draw(); /* (changed, and back) */ else { this.opens(); this.select(); } this.show(); }
    this.time(performance.now() - t0);
    this.o.onSelect?.(this);
    this.menu();
    return r;
  }
  moved(s, del, ins) { for (const o of this.spots) if (o.p > s) o.p = o.p >= s + del ? o.p + ins - del : s + ins; }
  time(ms) { const s = this.stats; s.last = ms; s.max = Math.max(s.max, ms); s.n++; }
  back(from, to, undo, quiet = false) { // (`quiet`: another change follows at once, and the page is told of the two as one)
    const u = from.pop();
    if (!u) return;
    const m = this.m, [x, y] = undo ? [u.ins, u.del] : [u.del, u.ins];
    if (m.T.slice(u.s, u.s + x.length) !== x) { from.length = 0; return; } // (never: but a wrong undo must not spoil the text)
    m.T = m.T.slice(0, u.s) + y + m.T.slice(u.s + x.length);
    m.a = undo ? u.a : u.a1; m.f = undo ? u.f : u.f1; m.pend = m.slot = m.born = m.rule = null;
    if (!this.ta) m.norm(); // (in the source the caret can be anywhere)
    if (u.was) this.was = u.was[undo ? 0 : 1];
    to.push(u);
    this.moved(u.s, x.length, y.length);
    this.pasteBar(null);
    this.draw();
    if (quiet) return;
    this.show();
    this.o.onChange?.(this.value); this.o.onSelect?.(this); this.menu();
  }
  /** Does what the menu's item or the key `k` says (Model.act), as one step; in the source too. */
  act(k: string, c: string | null = null) {
    if (this.comp) return;
    if (k === "link" && c === null) return this.askLink();
    const kind = /^(strong|em|u|del|code)$/.test(k) ? "mark" : /^(color|space|math|link)$/.test(k) ? k : "block";
    if (!this.ta) return this.edit(kind, (m) => (k === "link" ? m.link(c) : m.act(k, c)));
    this.readRaw();
    this.edit(kind, (m) => m.actRaw(k, c));
    this.focus();
  }
  undo() { this.back(this.undos, this.redos, true); }
  redo() { this.back(this.redos, this.undos, false); }

  /* ---- drawing ---- */
  draw() {
    const m = this.m, doc = this.doc = m.doc;
    this.drawn = 0;
    if (this.ta) { this.fillRaw(); return; }
    const refs = [...doc.refs].join(); if (refs !== this.refs) { this.refs = refs; this.refsAt++; }
    this.sync(this.root, doc.kids);
    this.c.classList.toggle("me-empty", m.T === "");
    this.c.dataset.ph = this.o.placeholder ?? "";
    this.opens();
    this.stats.drawn = this.drawn;
    this.select();
  }
  key(n) { return n.type + (n.loose ? "+" : "") + (n.head ? "h" : "") + (n.type === "list" ? "" : n.type === "item" ? n.marker : "") + (n.type === "table" ? n.align : n.type === "row" ? n.parent.align : n.type === "cell" ? n.parent.parent.align[n.index] : "") + "\n" + this.refsAt + "\n" + this.m.T.slice(n.s, n.e); }
  sync(v, ns) {
    const old = v.kids, keys = ns.map((n) => this.key(n)), kids = new Array(ns.length);
    let i = 0, x = old.length, y = ns.length;
    while (i < x && i < y && old[i].key === keys[i] && this.bind(old[i], ns[i])) { kids[i] = old[i]; i++; }
    while (x > i && y > i && old[x - 1].key === keys[y - 1] && this.bind(old[x - 1], ns[y - 1])) { kids[y - 1] = old[x - 1]; x--; y--; }
    const after = y < ns.length ? kids[y].el : null;
    for (let k = i; k < y; k++) {
      const o = k < x ? old[k] : null, n = ns[k];
      if (o && o.n.type === n.type && !(n.type === "h" && n.level !== o.n.level) && !(n.type === "list" && n.ordered !== o.n.ordered)) { o.key = keys[k]; this.update(o, n); kids[k] = o; }
      else { const w = this.make(n); w.key = keys[k]; if (o) { o.el.replaceWith(w.el); this.drop(o); } else v.box.insertBefore(w.el, after); kids[k] = w; }
    }
    for (let k = Math.max(i, y); k < x; k++) { old[k].el.remove(); this.drop(old[k]); }
    v.kids = kids;
  }
  drop(v) { clearTimeout(v.wait); if (v.hl) colours(v, null); for (const k of v.kids) this.drop(k); }
  // (the same text at another place: only the positions are new)
  bind(v, n) {
    const ns = n.kids ?? [];
    if (ns.length !== v.kids.length) return false;
    for (let i = 0; i < ns.length; i++) if (!this.bind(v.kids[i], ns[i])) return false;
    v.n = n; n.view = v; v.el._v = v;
    if (n.type === "list" && n.ordered) v.el.start = n.start;
    return true;
  }
  make(n) {
    const T = n.type;
    let el, box;
    if (T === "code") {
      box = h("code"); box.spellcheck = false;
      el = h("div", "me-cb", this.codeHead(() => el._v), h("pre", "", box));
      if (n.segs.length > FOLD) el.classList.add("me-fold");
    } else if (T === "math") el = box = h("div", "me-mb");
    else if (T === "html" || T === "def") { el = box = h("pre", "me-raw"); el.spellcheck = false; }
    else if (T === "hr") el = box = h("div", "me-hr");
    else if (T === "table") { box = h("tbody"); el = h("div", "me-tb", h("table", "", box)); }
    else if (T === "item") { box = h("div", "me-li"); el = h("li", "", box); }
    else el = box = h({ p: "p", h: "h" + n.level, quote: "blockquote", list: n.ordered ? "ol" : "ul", row: "tr", cell: n.head ? "th" : "td" }[T]);
    if (T !== "code") el.dir = "auto";
    const v = { el, box, kids: [], n, key: "", map: [] };
    el._v = v;
    this.update(v, n);
    return v;
  }
  update(v, n) {
    v.n = n; n.view = v;
    this.drawn++;
    if (n.type === "list") { if (n.ordered) v.el.start = n.start; v.el.classList.toggle("me-loose", n.loose); }
    if (n.type === "cell") v.el.style.textAlign = n.parent.parent.align[n.index] ?? "";
    if (n.type === "item") {
      const has = n.task !== undefined;
      if (has && !v.check) {
        v.check = ui(h("input", "me-ck")); v.check.type = "checkbox"; v.check.tabIndex = -1;
        v.check.onmousedown = (e) => e.preventDefault();
        v.check.onclick = (e) => { e.preventDefault(); const at = v.n.task; setTimeout(() => this.edit("check", (m) => m.check(at))); };
        v.el.prepend(v.check);
      } else if (!has && v.check) { v.check.remove(); v.check = null; }
      if (has) v.check.checked = n.done;
      v.el.classList.toggle("me-task", has); v.el.classList.toggle("me-done", has && n.done);
    }
    if (n.kids) this.sync(v, n.kids); else this.leaf(v);
  }
  /** A leaf's content, and `map`: which text node is which part of the source (from the leaf's start). */
  leaf(v) {
    const n = v.n, m = this.m, T = m.T, at = n.s;
    if (n.type === "code" && this.code(v)) return;
    v.open = this.openAt(n);
    const map = (v.map = []), out = document.createDocumentFragment();
    const put = (to, d, s, e, k) => { to.append(d); map.push({ d, s: s - at, e: e - at, k }); };
    const zw = (to, p) => put(to, document.createTextNode(ZW), p, p, "z");
    // (next to a picture or a formula the caret needs text to be in)
    const isText = (x) => x && (x.t === "text" || x.t === "tag" || x.t === "mark" || (x.t === "nl" && !x.hard));
    const walk = (to, ns, s, e) => {
      ns.forEach((x, i) => {
        if (x.t === "text") put(to, document.createTextNode(x.text ?? T.slice(x.s, x.e)), x.s, x.e, x.text === undefined ? "t" : "x");
        else if (x.t === "tag") { const t = h("span", "me-tag"); put(t, document.createTextNode(T.slice(x.s, x.e)), x.s, x.e, "t"); to.append(t); }
        else if (x.t === "nl") put(to, document.createTextNode(x.hard || this.o.breaks !== false ? "\n" : " "), x.s, x.e, "x");
        else if (x.t === "mark") {
          const t = h(TAG[x.tag] ?? "span", x.tag === "mention" ? "me-mention" : "");
          if (x.tag === "a") { const u = safe(x.href); if (u !== null) { t.href = u; t.rel = "noopener noreferrer"; } t.title = u === null ? x.href : `${x.href}\n${MAC ? "⌘" : "Ctrl+"}click opens it`; }
          if (x.color) { t.classList.add("me-clr"); t.style.setProperty("--c", x.color); }
          if (x.bg) t.style.backgroundColor = x.bg;
          if (x.tag === "code") t.spellcheck = false;
          t._m = [x.s - at, x.e - at];
          to.append(t);
          walk(t, x.kids, x.os, x.cs);
          if (!x.kids.length) zw(t, x.os);
        } else {
          if (!isText(ns[i - 1])) zw(to, x.s);
          if (x.t === "math" && v.open === x.s - at) this.source(to, x, put);
          else put(to, this.atom(v, x), x.s, x.e, "a");
          if (!isText(ns[i + 1])) zw(to, x.e);
        }
      });
    };
    if (n.type === "math") {
      if (v.open >= 0) {
        const pre = h("span", "me-src"); pre.spellcheck = false;
        for (const x of m.inl(n)) put(pre, document.createTextNode(x.t === "nl" ? "\n" : T.slice(x.s, x.e)), x.s, x.e, x.t === "nl" ? "x" : "t");
        zw(pre, n.segs[n.segs.length - 1][1]);
        out.append(pre, ui(h("div", "me-pv", this.tex(this.texOf(n), true))));
      } else { zw(out, n.segs[0][0]); put(out, this.atom(v, { t: "math", s: n.s, e: n.e, tex: this.texOf(n), display: true, block: true }), n.s, n.e, "a"); }
      v.el.classList.toggle("me-on", v.open >= 0);
    } else if (n.type === "hr") { out.append(ui(h("hr"))); zw(out, n.segs[0][0]); }
    else {
      const ns = m.inl(n), last = ns[ns.length - 1];
      walk(out, ns, 0, 0);
      if (!ns.length) zw(out, m.cs(n));
      else if (last.t === "nl" || (n.type === "code" && T[last.e - 1] === "\n")) zw(out, last.e);
    }
    v.box.replaceChildren(out);
    if (n.type === "code") this.codeDone(v);
  }
  texOf(n) { const t = n.segs.map(([s, e]) => this.m.T.slice(s, e)).join("\n").trim(); return t.slice(2, -2).trim(); }
  // (typing in a code block: its one text node changed in place, whatever its length)
  code(v) {
    const n = v.n, T = this.m.T, ns = this.m.inl(n), x = ns[0], o = v.map[0];
    if (ns.length !== 1 || x.t !== "text" || !o || o.k !== "t" || v.map.length > 2 || (v.map[1] && v.map[1].k !== "z")) return false;
    const s = T.slice(x.s, x.e), d = o.d, was = d.data;
    let i = 0, a = was.length, b = s.length;
    while (i < a && i < b && was.charCodeAt(i) === s.charCodeAt(i)) i++;
    while (a > i && b > i && was.charCodeAt(a - 1) === s.charCodeAt(b - 1)) { a--; b--; }
    if (a > i || b > i) d.replaceData(i, a - i, s.slice(i, b));
    o.s = x.s - n.s; o.e = x.e - n.s;
    const need = s.endsWith("\n"), z = v.map[1];
    if (need && !z) { const t = document.createTextNode(ZW); v.box.append(t); v.map.push({ d: t, s: o.e, e: o.e, k: "z" }); }
    else if (!need && z) { z.d.remove(); v.map.length = 1; } else if (z) z.s = z.e = o.e;
    this.codeDone(v);
    return true;
  }
  codeDone(v) {
    const n = v.n, [lang, info] = v.el.querySelectorAll(".me-lang, .me-info");
    if (document.activeElement !== lang) lang.value = n.lang ?? "";
    lang.disabled = !n.fence;
    const N = n.segs.length;
    info.textContent = N > FOLD ? `${N.toLocaleString("en")} lines` : "";
    v.el.classList.toggle("me-long", N > FOLD);
    const paint = () => colours(v, n.lang, this.m.T.slice(v.n.s, v.n.e).length < 2e5);
    // (a long block's colours a moment after the letters, so typing never waits for them)
    if (N < 300) paint(); else { clearTimeout(v.wait); v.wait = setTimeout(paint, 120); }
  }
  codeHead(view) {
    const lang = h("input", "me-lang"); lang.placeholder = "text"; lang.title = "Language"; lang.setAttribute("aria-label", "Language"); lang.size = 9; lang.spellcheck = false; lang.tabIndex = -1;
    lang.onchange = () => { const v = view(), n = v.n, t = lang.value.replace(/[`\s]/g, ""), [s] = n.infoAt; if (t !== n.lang) this.edit("lang", (m) => m.cut([[s, s + n.lang.length, t]])); }; // (what else the line says stays)
    lang.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); if (e.key === "Escape") lang.value = view().n.lang; else lang.onchange(); this.m.set(this.m.cs(view().n)); this.focus(); } };
    const fold = btn("", "Show all or a few lines", () => { view().el.classList.toggle("me-fold"); this.show(); });
    fold.className = "me-foldb";
    const text = () => { const n = view().n; return n.segs.map(([s, e]) => this.m.T.slice(s, e)).join("\n") + "\n"; };
    const head = ui(h("div", "me-ch", lang, h("span", "me-info"), h("span", "me-sp")));
    if (this.o.addFile && this.o.asFile?.() !== false) head.append(btn("Make it a file", "Put this text in a file, and a link to it here", () => this.toFile(view().n, text())));
    head.append(btn("Copy", "Copy this code", () => navigator.clipboard?.writeText(text())), fold);
    return head;
  }
  async toFile(n, text) {
    const s = n.s, was = this.m.T, spot = this.spot(), md = await this.stored(new Blob([text], { type: "text/plain" }), { language: n.lang });
    if (!this.spots.delete(spot) || md === null || this.m.T !== was) return; // (typed on meanwhile, or another text here that reads the same: left as it is)
    this.edit("file", (m) => { m.replaceBlock(m.leafAt(s), md); });
    this.focus();
  }
  /** What to write for a file, once the page has it; null: nothing. A line under the text says that it is on its way. */
  async stored(blob, about): Promise<string | null> {
    const say = () => {
      this.row?.remove(); this.row = null;
      if (this.adding) this.el.after(this.row = h("div", "me-bar", h("span", "", this.adding > 1 ? `Adding ${this.adding} files…` : `Adding ${blob.name || "a file"}…`)));
      this.row?.setAttribute("role", "status");
    };
    this.adding++;
    const slow = setTimeout(say, 200);
    let md: string | null = null;
    try { md = (await this.o.addFile(blob, about)) ?? null; } catch {}
    clearTimeout(slow);
    this.adding--;
    if (this.gone.signal.aborted) { if (md) this.o.late?.(md); return null; }
    if (this.row) say();
    while (this.comp) await new Promise((r) => setTimeout(r, 50)); // (never into an input method's work)
    return md;
  }
  /** Done once every file on its way is in the text (or isn't coming); null: none is. */
  added(): Promise<void> | null { return this.spots.size ? (async () => { while (this.spots.size) await new Promise((r) => setTimeout(r, 30)); })() : null; }
  // where a file will go: in place of what is selected, if that is still so once the file is there
  spot() { const s = { p: this.m.lo, s: this.m.lo, e: this.m.hi, T: this.m.T }; this.spots.add(s); return s; }
  // Markdown at a place marked earlier; the caret stays where it is now, or goes after it if it is still there
  putAt(spot, md) {
    if (!this.spots.has(spot)) return; // (sent, or another text by now)
    const same = spot.T === this.m.T, p = same ? spot.s : spot.p, q = same ? spot.e : p, { a, f, lo, hi } = this.m, n = this.m.T.length, here = lo === p && hi === q;
    spot.T = null;
    if (this.ta) this.edit("file", (m) => { m.T = m.T.slice(0, p) + md + m.T.slice(q); });
    else this.edit("file", (m) => { m.a = p; m.f = q; m.paste(md); });
    const end = q + this.m.T.length - n, to = (x) => (here ? end : x > p ? Math.max(p, x + end - q) : x);
    spot.p = end;
    if (this.ta) { this.m.a = to(a); this.m.f = to(f); this.fillRaw(); if (document.activeElement === this.ta) this.ta.setSelectionRange(this.m.lo, this.m.hi); } else if (!here) { this.m.set(to(a), to(f)); this.opens(); this.select(); }
  }
  tex(t, display) {
    const s = h("span", display ? "me-tex me-d" : "me-tex");
    if (t && (!this.o.math || this.o.math(t, display, s) === false)) { s.textContent = t; s.classList.add("me-bad"); }
    return s;
  }
  source(to, x, put) {
    const s = h("span", "me-src"); s.spellcheck = false;
    // (how it looks, below it. Nothing positioned may have a background here: it would be painted over the caret)
    s.append(ui(h("span", "me-pva", h("span", "me-pv", this.tex((x.tex ?? "").trim(), x.display)))));
    put(s, document.createTextNode(this.m.T.slice(x.s, x.e)), x.s, x.e, "t");
    to.append(s);
  }
  atom(v, x) {
    const el = h("span", "me-atom"), at = x.s - v.n.s;
    el.contentEditable = "false"; el._v = v;
    const now = () => ({ ...x, s: v.n.s + at, e: v.n.s + at + (x.e - x.s) });
    if (x.t === "math") {
      el.classList.add("me-m"); if (x.display) el.classList.add("me-d");
      el.append(this.tex((x.tex ?? "").trim(), x.display));
      el.onmousedown = (e) => { if (e.button) return; e.preventDefault(); const n = now(), m = this.m; this.go(x.block ? m.ce(v.n) : n.e - (/^\$[^$]/.test(m.T.slice(n.s, n.e)) ? 1 : 2)); };
    } else if (x.t === "file") {
      el.classList.add("me-file");
      const [raw, name] = namesIn(x.src), at0 = this.o.file?.(raw), f = at0 ?? this.o.file?.(name), id = at0 ? raw : name;
      el.append(h("b", "", x.name), h("i", "", f ? f.info : "file"));
      el.title = "Click to look at it";
      el.onmousedown = (e) => { e.preventDefault(); const n = now(); this.go(n.e); };
      el.onclick = () => {
        // (the answer may come much later: only into this link, wherever it is by then, and only while it is as it was)
        const n = now(), md = this.m.T.slice(n.s, n.e), spot = { p: n.s + 1 };
        this.spots.add(spot);
        this.o.openFile?.(id, el, (text) => {
          const s = spot.p - 1;
          if (this.gone.signal.aborted || !this.spots.delete(spot) || this.m.T.slice(s, s + md.length) !== md) return;
          const op = (m) => { m.a = s; m.f = s + md.length; m.erase(); m.pasteCode(text); };
          this.edit("file", op);
          this.ta?.setSelectionRange(this.m.f, this.m.f);
        });
      };
    } else {
      el.classList.add("me-im");
      const img = h("img"), to = clean(x.src), at = site(to), src = /^attachment:/.test(x.src) ? namesIn(x.src).map((n) => this.o.file?.(n)?.url).find(Boolean) : at !== null ? at && to : /^data:image\//i.test(to) ? (this.o.picture ? this.o.picture(to) : to) : this.o.picture?.(x.src) ?? null;
      const held = at && !this.o.remote && !this.shown.has(x.src);
      img.alt = x.alt; img.draggable = false;
      // (from a site: it isn't told which page this is; at an address the page gave, no cookies go along either)
      if (/^https?:/i.test(src ?? "")) { img.referrerPolicy = "no-referrer"; if (at === null) img.crossOrigin = "anonymous"; }
      if (held) {
        el.classList.add("me-held");
        const show = btn(`Show the picture from ${at}`, x.src, () => { this.shown.add(x.src); img.src = src; el.classList.remove("me-held"); show.remove(); });
        el.append(ui(show));
      } else if (src) img.src = src; else el.classList.add("me-lost");
      if (x.width) img.style.width = /^\d+$/.test(x.width) ? x.width + "px" : x.width;
      img.onload = () => this.show(true);
      const grip = h("i", "me-grip"), size = h("em", "me-size");
      el.append(img, grip, size);
      el.onmousedown = (e) => { if (e.button || e.target === grip || e.target.closest("button")) return; e.preventDefault(); const n = now(); this.go(n.s, n.e); };
      grip.onpointerdown = (e) => {
        e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId);
        const z = this.zoom(), x0 = e.clientX, w0 = img.offsetWidth, max = this.c.clientWidth - 28;
        let w = w0;
        el.classList.add("me-drag");
        grip.onpointermove = (e) => { w = Math.round(Math.max(24, Math.min(max, w0 + (e.clientX - x0) / z))); img.style.width = w + "px"; size.textContent = `${w} × ${img.offsetHeight}`; };
        const end = (e) => {
          grip.onpointermove = grip.onpointerup = grip.onpointercancel = null; el.classList.remove("me-drag");
          if (e.type === "pointerup" && Math.round(w) !== Math.round(w0)) { const n = now(); this.edit("size", (m) => { m.resize(n, Math.round(w)); m.a = m.f = n.s + 1; }); }
          else img.style.width = x.width ? (/^\d+$/.test(x.width) ? x.width + "px" : x.width) : "";
        };
        grip.onpointerup = grip.onpointercancel = end;
      };
    }
    return el;
  }
  // a formula with the caret in it shows its source (from the leaf's start; -1: none)
  openAt(n) {
    if (!this.focused || this.m.slot) return -1;
    const { lo, hi } = this.m;
    if (n.type === "math") return lo >= n.s && hi <= n.e ? 0 : -1;
    if (n.type !== "p" && n.type !== "h" && n.type !== "cell" || lo < n.s || hi > n.e) return -1;
    for (const r of this.m.runs(n)) if (r.k === "math" && lo > r.s && hi < r.e) return r.s - n.s;
    return -1;
  }
  opens() { // (true: something was drawn anew, so the caret must be put again)
    if (this.ta) return false;
    const v = this.m.leafAt(this.m.f).view, was = this.last;
    let drew = false;
    if (was && was !== v && was.el.isConnected && was.open >= 0) { this.leaf(was); drew = true; }
    if (v && (v.open ?? -1) !== this.openAt(v.n)) { this.leaf(v); drew = true; }
    this.last = v;
    return drew;
  }

  /* ---- the caret: text to page, and page to text ---- */
  point(p) {
    const L = this.m.leafAt(p), v = L.view, r = p - L.s;
    let best = null, d = 1e9;
    for (const e of v.map) {
      if (e.k === "a") continue;
      if (r >= e.s && r <= e.e) { best = e; d = 0; if (r > e.s || e.k === "z") break; }
      else { const q = r < e.s ? e.s - r : r - e.e; if (q < d || (q === d && best && r > best.e)) { best = e; d = q; } }
    }
    if (!best) return [v.box, 0];
    // (outside a mark it is at the edge of: after the mark's element)
    if (d > 0) {
      for (let x = best.d.parentNode; x && x !== v.box; x = x.parentNode) {
        const i = [...x.parentNode.childNodes].indexOf(x);
        if (x._m && r === x._m[1]) return [x.parentNode, i + 1];
        if (x._m && r === x._m[0]) return [x.parentNode, i];
      }
    }
    return [best.d, best.k === "t" ? Math.max(0, Math.min(r - best.s, best.d.length)) : best.k === "z" ? 1 : r <= best.s ? 0 : best.d.length];
  }
  select() {
    if (!this.focused || this.ta || this.comp) return;
    const { a, f } = this.m, A = this.point(a), F = a === f ? A : this.point(f), s = getSelection();
    this.put = [A[0], A[1], F[0], F[1]];
    if (!(s.anchorNode === A[0] && s.anchorOffset === A[1] && s.focusNode === F[0] && s.focusOffset === F[1])) s.setBaseAndExtent(A[0], A[1], F[0], F[1]);
    this.marked();
  }
  // (how large a pixel of the editor is on the screen, on a board that is zoomed)
  zoom() { return this.el.offsetWidth ? this.el.getBoundingClientRect().width / this.el.offsetWidth || 1 : 1; }
  // the caret in a place between blocks: a line across, and the browser's own not shown
  slotLine() {
    const g = this.focused ? this.m.slot : null;
    this.c.classList.toggle("me-gapped", !!g);
    this.gap.hidden = !g;
    if (!g) return;
    const o = this.el.getBoundingClientRect(), r = g.n.view.el.getBoundingClientRect(), n = g.d > 0 && g.n.parent.kids[g.n.index + 1], q = n && n.view.el.getBoundingClientRect();
    const y = g.d < 0 ? r.top - 4 : q ? (r.bottom + q.top) / 2 - 1 : r.bottom + 2, st = this.gap.style;
    const z = this.zoom();
    st.top = (y - o.top) / z + this.el.scrollTop - this.el.clientTop + "px"; st.left = (r.left - o.left) / z - this.el.clientLeft + "px"; st.width = r.width / z + "px";
    this.gap.classList.remove("me-blink"); void this.gap.offsetWidth; this.gap.classList.add("me-blink");
  }
  // an open formula's look: under it if there is room in the editor, or else over it
  preview() {
    const p = this.last?.open >= 0 && this.last.el.querySelector(".me-pva > .me-pv");
    if (!p) return;
    const r = p.parentNode.parentNode.getClientRects()[0], o = this.el.getBoundingClientRect();
    if (!r) return;
    // (on a board, "fixed" is within what is zoomed: placed by where it turns out to be)
    p.style.left = p.style.top = "0px";
    const q = p.getBoundingClientRect(), z = q.width / p.offsetWidth || 1;
    p.style.left = (Math.max(4, Math.min(r.left, innerWidth - q.width - 8)) - q.left) / z + "px";
    p.style.top = ((r.bottom + 5 + q.height <= o.bottom || r.top - q.height - 5 < 0 ? r.bottom + 5 : r.top - q.height - 5) - q.top) / z + "px";
    p.style.visibility = r.bottom < o.top || r.top > o.bottom ? "hidden" : "";
  }
  toSlot(g) { this.m.setSlot(g); if (!this.focused) this.c.focus({ preventScroll: true }); this.opens(); this.select(); this.show(); this.o.onSelect?.(this); this.menu(); }
  // out of such a place, by an arrow
  fromSlot(d) {
    const m = this.m, { n, d: side } = m.slot, L = m.leafAt(m.a);
    if (side !== d) return this.go(d < 0 ? m.ce(L) : m.cs(L));
    const N = m.leaves[L.leaf + d];
    if (N) return this.go(d > 0 ? m.cs(N) : m.ce(N));
    this.o.onEdge?.(d);
  }
  marked() { // pictures and formulas inside the selection, drawn as selected
    // Once the rich selection moves, going back to the same word should
    // put us at that word, not in a previously selected list marker.
    const place = this.listPlace;
    if (place && (place.anchor !== this.m.a || place.focus !== this.m.f)) this.listPlace = undefined;
    const { lo, hi } = this.m, was = this.sel ?? [], now = [];
    if (lo !== hi) for (let i = this.m.leafAt(lo).leaf; i <= this.m.leafAt(hi).leaf; i++) {
      const L = this.m.leaves[i];
      for (const e of L.view?.map ?? []) if (e.k === "a" && L.s + e.s >= lo && L.s + e.e <= hi) now.push(e.d);
    }
    for (const x of was) if (!now.includes(x)) x.classList.remove("me-sel");
    for (const x of now) x.classList.add("me-sel");
    this.sel = now;
    this.slotLine(); this.preview();
  }
  place(node, off) { // a point of the page, as an offset of the text
    let v = null;
    for (let x = node; x && x !== this.c; x = x.parentNode) if (x._v) { v = x._v; break; }
    if (v && !v.n.kids) {
      const at = v.n.s;
      for (const e of v.map) if (e.d === node && e.k !== "a") return at + (e.k === "t" ? e.s + Math.min(off, e.e - e.s) : off > 0 ? e.e : e.s);
      for (const e of v.map) if (e.k === "a" && (e.d === node || e.d.contains(node))) return at + e.e;
      const child = node.nodeType === 1 ? node.childNodes[off] : node, prev = node.nodeType === 1 ? node.childNodes[off - 1] : null;
      if (prev?._m) return at + prev._m[1];
      let last = null;
      for (const e of v.map) { if (child && (child === e.d || child.contains(e.d) || child.compareDocumentPosition(e.d) & 4)) return at + (last ? last.e : e.s); last = e; }
      return last ? at + last.e : this.m.ce(v.n);
    }
    // (between blocks: the first after the point, or the last)
    const box = v ? v.box : this.c, kids = v ? v.kids : this.root.kids;
    if (!kids.length) return 0;
    let k = node === box || node === this.c ? kids[off] : null;
    if (!k) for (const c of kids) if (node.compareDocumentPosition(c.el) & 4) { k = c; break; }
    if (k) { while (k.kids.length) k = k.kids[0]; return this.m.cs(k.n); }
    k = kids[kids.length - 1];
    while (k.kids.length) k = k.kids[k.kids.length - 1];
    return this.m.ce(k.n);
  }
  read() { // the browser moved the caret (a click, a key we leave to it)
    if (this.comp || this.ta || !this.focused) return;
    const s = getSelection(), p = this.put;
    if (document.activeElement !== this.c) return;
    // (somewhere nobody can type, like a formula's preview: back to where it was)
    const lost = (n) => !n || !this.c.contains(n) || (n.nodeType === 1 ? n : n.parentElement).closest(".me-pv, .me-ch");
    if (lost(s.anchorNode) || lost(s.focusNode)) { if (!this.down) { this.put = null; this.select(); } return; }
    if (p && p[0] === s.anchorNode && p[1] === s.anchorOffset && p[2] === s.focusNode && p[3] === s.focusOffset) return;
    this.put = [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset];
    const m = this.m;
    let a = this.place(s.anchorNode, s.anchorOffset), f = s.isCollapsed ? a : this.place(s.focusNode, s.focusOffset);
    if (a === f) { // (at a bold word's start, after other text: before it, so what is typed is like what is before it)
      const L = m.leafAt(a);
      for (const k of m.marksAt(a, L)) if (a === k.os && !k.auto && k.s > m.cs(L)) { a = f = k.s; break; }
    }
    m.set(a, f);
    if (!this.down) { if (this.opens()) this.select(); }
    this.marked();
    this.o.onSelect?.(this); this.menu();
  }
  go(a, f = a) { this.m.set(a, f); if (!this.focused) this.c.focus({ preventScroll: true }); this.opens(); this.select(); this.show(); this.o.onSelect?.(this); this.menu(); }
  rect(): { left: number; right: number; top: number; bottom: number; height: number } | null {
    if (this.m.slot) return this.gap.getBoundingClientRect();
    if (this.ta) { const r = document.createRange(); r.setStart(this.hl.firstChild, this.m.f); r.collapse(true); return r.getClientRects()[0] ?? null; }
    const s = getSelection();
    if (!s.rangeCount || !this.c.contains(s.focusNode)) return null;
    const r = document.createRange();
    r.setStart(s.focusNode, s.focusOffset); r.collapse(true);
    let b: ReturnType<Editor["rect"]> = r.getClientRects()[0];
    if (!b || (!b.height && !b.top)) {
      const n = s.focusNode, k = n.nodeType === 1 ? n.childNodes[s.focusOffset - 1] ?? n.childNodes[s.focusOffset] ?? n : n.parentNode;
      const rs = ((k.nodeType === 1 ? k : k.parentNode) as Element).getClientRects();
      const q = rs[rs.length - 1];
      b = q && { left: s.focusOffset ? q.right : q.left, right: q.right, top: q.top, bottom: q.bottom, height: q.height };
    }
    return b;
  }
  show(quiet?: boolean) { // the caret, scrolled into view
    if (!this.focused || this.ta) return;
    const b = this.rect();
    if (!b) return;
    const v = this.m.leafAt(this.m.f).view;
    for (const box of [v?.el.classList.contains("me-fold") && v.el.querySelector("pre"), this.el, quiet ? null : this.o.scroller]) {
      if (!box) continue;
      const r = box.getBoundingClientRect();
      if (b.bottom > r.bottom - 4) { box.scrollTop += b.bottom - r.bottom + 12; } else if (b.top < r.top + 4) box.scrollTop -= r.top - b.top + 12;
    }
  }

  /* ---- keys and the like ---- */
  listen() {
    const c = this.c, own = (e) => e.target !== c && e.target.closest?.("[data-ui]");
    const on = (n, f) => c.addEventListener(n, (e) => { if (!own(e)) f(e); });
    this.el.addEventListener("scroll", () => this.preview(), { passive: true });
    c.addEventListener("focus", () => { this.focused = true; this.el.classList.add("me-on"); if (!this.down) { this.opens(); this.select(); } this.o.onFocus?.(this); });
    c.addEventListener("blur", () => { this.focused = this.leave = false; this.el.classList.remove("me-on"); this.over(); this.menu(null); this.m.pend = null; this.slotLine(); if (this.last?.open >= 0 && this.last.el.isConnected) this.leaf(this.last); this.marked(); });
    const signal = (this.gone = new AbortController()).signal;
    document.addEventListener("selectionchange", () => this.read(), { signal });
    c.addEventListener("mousedown", (e) => { if ((e.target as Element).closest?.(".me-pv")) e.preventDefault(); });
    // (another width, or a picture that has come: what is placed by measure moves along)
    this.sized = new ResizeObserver(() => { if (this.ta) return; if (this.m.slot) this.slotLine(); this.preview(); });
    this.sized.observe(c);
    on("mousedown", (e) => { this.down = true; this.goal = null; if (e.target === c && !this.m.T) { /* the browser puts it */ } });
    document.addEventListener("mouseup", (e) => {
      if (!this.down) return;
      this.down = false;
      setTimeout(() => {
        if (signal.aborted) return;
        this.read();
        if (e.detail >= 3 && this.m.a !== this.m.f) { const L = this.m.leafAt(this.m.lo); this.go(this.m.cs(L), this.m.ce(L)); }
        this.opens(); this.select();
      });
    }, { signal });
    on("click", (e) => {
      const a = e.target.closest?.("a[href]");
      if (a) { e.preventDefault(); if (e.ctrlKey || e.metaKey) window.open(a.href, "_blank", "noopener,noreferrer"); }
      else if (e.target === c) { // (below the last block: its end, or a new paragraph after code and the like)
        // (between two blocks like code, or beside one at an end: the place there; else below all: the end)
        const ks = this.root.kids, m = this.m, i = ks.findLastIndex((k) => k.el.getBoundingClientRect().bottom <= e.clientY), ls = m.leaves;
        const g = i >= 0 ? m.slotAt(ls.findLast((L) => m.top(L) === ks[i].n), 1) : ks.length && e.clientY < ks[0].el.getBoundingClientRect().top ? m.slotAt(ls[0], -1) : null;
        if (g) this.toSlot(g); else if (i === ks.length - 1) this.go(m.T.length);
      }
    });
    on("keydown", (e) => this.keydown(e));
    on("beforeinput", (e) => this.before(e));
    // an input method: the browser shows it; then the text gets it, and the page is drawn again
    on("compositionstart", () => { this.read(); if (this.m.slot) this.edit("para", (m) => m.fill()); this.comp = { a: this.m.a, f: this.m.f, pend: this.m.pend }; });
    on("compositionupdate", (e) => { if (this.comp) this.comp.data = e.data; });
    on("compositionend", (e) => {
      const k = this.comp;
      this.comp = null;
      if (!k) { this.fresh(); this.draw(); return; }
      this.m.a = k.a; this.m.f = k.f; this.m.pend = k.pend;
      this.fresh();
      const late = this.later, held = this.held;
      this.later = null; this.held = [];
      // (what was composed isn't in the text yet: it goes to the caret's place; and never over a selection changed elsewhere)
      if (late !== null && late !== this.value) { this.m.a = this.m.f; this.setFromOutside(late); }
      for (const x of held) this.beside(...x);
      if (e.data) this.edit("type", (m) => m.insert(e.data)); else { this.draw(); }
    });
    on("input", (e) => { if (this.ended(e)) this.over(this.given(e)); else if (!this.comp && !e.isComposing) { this.fresh(); this.draw(); } }); // (nothing should get here; if it does, the text is right)
    on("paste", (e) => { e.preventDefault(); this.pasted(e.clipboardData, this.plainPaste); this.plainPaste = false; });
    const copy = (e) => {
      if (this.m.a === this.m.f) return;
      e.preventDefault();
      const d = h("div"), r = getSelection().getRangeAt(0);
      d.append(r.cloneContents());
      d.querySelectorAll("[data-ui], .me-grip, .me-size").forEach((x) => x.remove());
      d.querySelectorAll(".me-clr").forEach((x) => { x.style.color = x.style.getPropertyValue("--c"); x.style.removeProperty("--c"); });
      e.clipboardData.setData("text/plain", this.m.copied());
      e.clipboardData.setData("text/html", d.innerHTML.replaceAll(ZW, ""));
      e.clipboardData.setData("text/x-sagebrush-markdown", this.m.copied());
      if (e.type === "cut") this.edit("cut", (m) => { m.erase(); m.keepLine(); });
    };
    on("copy", copy); on("cut", copy);
    on("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); });
    on("dragstart", (e) => { if (e.target.closest?.(".me-atom")) e.preventDefault(); });
    on("drop", (e) => {
      e.preventDefault();
      const p = document.caretPositionFromPoint?.(e.clientX, e.clientY), r = !p && document.caretRangeFromPoint?.(e.clientX, e.clientY);
      const own = this.m.a !== this.m.f && !e.dataTransfer.files.length && e.dataTransfer.types.includes("text/x-sagebrush-markdown");
      const at = p ? this.place(p.offsetNode, p.offset) : r ? this.place(r.startContainer, r.startOffset) : this.m.T.length;
      if (own) return;
      this.c.focus(); this.go(at); this.pasted(e.dataTransfer);
    });
  }
  // (the page rebuilt from nothing: what an input method or an extension did to it is gone)
  fresh() { this.root.kids.forEach((k) => this.drop(k)); this.root.kids = []; this.c.replaceChildren(); this.last = null; this.put = null; this.sync(this.root, this.m.doc.kids); }

  // An input method that is done, but nobody was told (Chrome, with one that starts a block of code): said for it, so that
  // it's over for the page too. What it gave is what it had, or, with no key pressed since, the letters that come now.
  ended(e) { return !!this.comp && !e.isComposing && !/Composition/.test(e.inputType); }
  given(e) { return e.inputType === "insertText" && e.data !== this.comp.key ? e.data : null; }
  over(data: string | null = null) { if (this.comp) (this.ta ?? this.c).dispatchEvent(new CompositionEvent("compositionend", { data: data ?? this.comp.data ?? "", bubbles: true })); }

  before(e) {
    const t = e.inputType;
    this.note(t, e.data);
    if (this.ended(e)) {
      const now = this.given(e);
      this.over(now);
      if (now !== null) return e.preventDefault();
    }
    if (this.comp || e.isComposing || t === "insertCompositionText") return;
    e.preventDefault();
    this.read();
    const range = () => { const r = e.getTargetRanges?.()[0]; return r?.startContainer.isConnected && r.endContainer.isConnected ? [this.place(r.startContainer, r.startOffset), this.place(r.endContainer, r.endOffset)] : null; };
    if (t === "insertText" || t === "insertReplacementText" || t === "insertFromYank") {
      const text = e.data ?? e.dataTransfer?.getData("text/plain") ?? "", r = range();
      this.edit(t === "insertText" ? "type" : "fix", (m) => { if (r && r[0] !== r[1] && (m.a === m.f || t !== "insertText")) { m.a = r[0]; m.f = r[1]; } m.insert(text); });
    } else if (t === "insertParagraph") this.edit("enter", (m) => m.enter());
    else if (t === "insertLineBreak") this.edit("enter", (m) => m.lineBreak());
    else if (t === "historyUndo") this.undo();
    else if (t === "historyRedo") this.redo();
    else if (t.startsWith("format")) { const k = { formatBold: "strong", formatItalic: "em", formatStrikeThrough: "del", formatUnderline: "u" }[t]; if (k) this.edit("mark", (m) => m.toggle(k)); }
    else if (t.startsWith("delete") && t !== "deleteByDrag") {
      const r = range(), one = /^deleteContent(Backward|Forward)$/.test(t);
      this.edit("back", (m) => {
        if (m.a !== m.f) return m.erase(), m.keepLine();
        if (!one && r && r[0] !== r[1]) { // (a word, a line: the browser says how far)
          const L = m.leafAt(m.a), s = Math.max(Math.min(...r), m.cs(L)), x = Math.min(Math.max(...r), m.ce(L));
          if (x > s) { m.a = s; m.f = x; m.erase(); m.keepLine(); return; }
        }
        t.includes("Forward") ? m.del() : m.back();
      });
    }
  }
  note(...x) { this.log.push([Math.round(performance.now()), ...x.map((y) => (typeof y === "string" ? y.slice(0, 200) : y))]); if (this.log.length > 400) this.log.splice(0, 100); }

  keydown(e) {
    if (e.keyCode === 229 && this.m.slot && !this.comp) this.edit("para", (m) => m.fill());
    if (this.comp && !e.isComposing && e.keyCode !== 229 && !/^(Shift|Control|Alt|AltGraph|Meta|CapsLock|Dead|Process|Unidentified)$/.test(e.key)) {
      if (e.key.length === 1 && (e.altKey || (!e.ctrlKey && !e.metaKey))) this.comp.key = e.key; else this.over();
    }
    if (e.isComposing || this.comp || e.keyCode === 229) return;
    this.read();
    const m = this.m, mod = MAC ? e.metaKey : e.ctrlKey, k = e.key, lk = k.toLowerCase(), L = m.leafAt(m.f);
    this.note("key", (e.ctrlKey ? "C-" : "") + (e.metaKey ? "M-" : "") + (e.altKey ? "A-" : "") + (e.shiftKey ? "S-" : "") + k, m.a, m.f);
    const done = () => e.preventDefault(), run = (kind, f) => { done(); this.edit(kind, f); }, to = command(e);
    if (k !== "ArrowUp" && k !== "ArrowDown") this.goal = null;
    if (this.pop && this.menuKey(e)) return done();
    if (this.o.onKey?.(e, this)) return done();
    if (mod && !e.altKey) {
      if (lk === "z") { done(); return e.shiftKey ? this.redo() : this.undo(); }
      if (lk === "y" && !MAC) { done(); return this.redo(); }
      if (to) { done(); return this.act(to); }
      if (lk === "v" && e.shiftKey) this.plainPaste = true;
      if (lk === "a" && !e.shiftKey) { // (in code: the code first, then everything)
        done();
        const one = ["code", "math", "cell"].includes(L.type) && !(m.lo === m.cs(L) && m.hi === m.ce(L)) && m.leafAt(m.a) === L;
        return one ? this.go(m.cs(L), m.ce(L)) : this.go(0, m.T.length);
      }
      if (L.type === "code" && k === "/") return run("code", (m) => this.lines(m, L, comment(L.lang)));
      if (L.type === "code" && (k === "]" || k === "[")) return run("code", (m) => this.lines(m, L, k === "]" ? right : left));
      if (lk === "m" && e.shiftKey) { done(); return this.setRaw(!this.ta); }
    }
    if (to) { done(); return this.act(to); }
    // CoCalc's keys for moving a list item (and Alt, as in code editors)
    if ((k === "ArrowUp" || k === "ArrowDown") && (MAC ? e.ctrlKey && e.metaKey : e.ctrlKey && e.shiftKey && !e.altKey) || ((k === "ArrowUp" || k === "ArrowDown") && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)) return run("move", (m) => m.move(k === "ArrowUp" ? -1 : 1));
    if (k === "Enter" && !mod) return run("enter", (m) => (e.altKey ? m.lineBreak() : m.enter()));
    if (k === "Backspace" && !mod && !e.altKey && !e.ctrlKey) return run("back", (m) => m.back());
    if (k === "Delete" && !mod && !e.altKey && !e.ctrlKey && !e.shiftKey) return run("back", (m) => m.del());
    if (k === "Tab" && !mod && !e.altKey && !e.ctrlKey) {
      if (this.leave) return; // (Escape, then Tab: out of the editor)
      if (L.type === "code") return run("code", (m) => (e.shiftKey ? this.lines(m, L, left) : m.a !== m.f && m.T.slice(m.lo, m.hi).includes("\n") ? this.lines(m, L, right) : m.insertCode((m.a !== m.f && m.erase(), m.leafAt(m.a)), " ".repeat(4 - ((m.a - m.segOf(m.leafAt(m.a), m.a)?.[0] || 0) % 4)))));
      if (L.type !== "cell" && !m.items().length) return; // (nothing to indent: out of the editor, as from any field)
      if (L.type === "cell") { done(); const row = L.parent, n = m.leaves[L.leaf + (e.shiftKey ? -1 : 1)]; if (n?.type === "cell") return this.go(m.cs(n), m.ce(n)); if (!e.shiftKey) return this.edit("row", (m) => { const p = row.e; m.cut([[p, p, "\n" + m.prefix(row.parent) + "|" + "  |".repeat(row.kids.length)]]); m.a = m.f = m.cs(m.leaves[L.leaf + 1]); }); return; }
      return run("indent", (m) => (e.shiftKey ? m.outdent() : m.indent()));
    }
    this.leave = false;
    if (k === "Escape") {
      if (this.bar) { done(); return this.pasteBar(null); }
      this.leave = true;
      const r = m.runs(L).find((r) => r.k === "math" && m.f > r.s && m.f < r.e);
      if (r) { done(); return this.go(r.e); }
      if (L.type === "math") { done(); const n = m.leaves[L.leaf + 1]; return n ? this.go(m.cs(n)) : this.edit("para", (m) => m.paragraphAfter(L)); }
      return;
    }
    if (m.slot && /^Arrow/.test(k)) {
      if (!e.shiftKey) { done(); return this.fromSlot(k === "ArrowRight" || k === "ArrowDown" ? 1 : -1); }
      m.slot = null; this.slotLine();
    }
    if ((k === "ArrowLeft" || k === "ArrowRight") && !mod && !e.altKey && !e.ctrlKey) {
      done();
      let d: 1 | -1 = k === "ArrowRight" ? 1 : -1;
      if (L.view && getComputedStyle(L.view.box).direction === "rtl") d = d > 0 ? -1 : 1; // (as the browser: by the block)
      if (!e.shiftKey && m.a !== m.f) return this.go(d > 0 ? m.hi : m.lo);
      const g = !e.shiftKey && m.f === (d > 0 ? m.ce(L) : m.cs(L)) && (L.type !== "cell" || m.leaves[L.leaf + d]?.type !== "cell") && m.slotAt(L, d);
      if (g) return this.toSlot(g);
      const p = m.step(m.f, d), at = p === m.f;
      if (at && !e.shiftKey && this.o.onEdge?.(d)) return;
      return e.shiftKey ? this.go(m.a, p) : this.go(p);
    }
    if ((k === "ArrowUp" || k === "ArrowDown") && !mod && !e.altKey && !e.ctrlKey) return this.vertical(e, k === "ArrowDown" ? 1 : -1);
  }
  // up and down: the browser inside a block; from one block to the next, here (so none is skipped, and the column kept)
  vertical(e, d) {
    const m = this.m, L = m.leafAt(m.f), b = this.rect(), v = L.view;
    if (!b || !v) return;
    this.goal ??= b.left;
    const box = (v.box === v.el && L.type === "math" ? v.box.querySelector(".me-src") ?? v.box : v.box).getBoundingClientRect(), cs = getComputedStyle(v.box), half = b.height * 0.6;
    const edge = d > 0 ? b.bottom + half > box.bottom - parseFloat(cs.paddingBottom) : b.top - half < box.top + parseFloat(cs.paddingTop);
    if (!edge) { e.preventDefault(); const y = d > 0 ? b.bottom + b.height / 2 : b.top - b.height / 2, p = this.at(this.goal, y, L); if (p !== null && p !== m.f) return e.shiftKey ? this.go(m.a, p) : this.keep(() => this.go(p)); this.goal = b.left; const s = getSelection(); s.modify(e.shiftKey ? "extend" : "move", d > 0 ? "forward" : "backward", "line"); return; }
    e.preventDefault();
    let N = m.leaves[L.leaf + d];
    if (L.type === "cell") { const row = L.parent, t = row.parent, r = t.kids[row.index + d]; N = r ? r.kids[Math.min(L.index, r.kids.length - 1)] : m.leaves[d > 0 ? t.kids[t.kids.length - 1].kids.at(-1).leaf + 1 : t.kids[0].kids[0].leaf - 1]; }
    else if (N?.type === "cell") N = N.parent.kids.find((c) => { const r = c.view.el.getBoundingClientRect(); return this.goal < r.right; }) ?? N;
    const g = !e.shiftKey && !(L.type === "cell" && N?.parent.parent === L.parent.parent) && m.slotAt(L, d);
    if (g) return this.toSlot(g);
    if (!N) {
      if (!e.shiftKey && this.o.onEdge?.(d)) return;
      return e.shiftKey ? this.go(m.a, d > 0 ? m.ce(L) : m.cs(L)) : this.go(d > 0 ? m.ce(L) : m.cs(L));
    }
    const w = N.view, scr = w.el.classList.contains("me-fold") && w.el.querySelector("pre");
    if (scr) scr.scrollTop = d > 0 ? 0 : 1e9;
    w.box.scrollIntoView({ block: "nearest" });
    const r = w.box.getBoundingClientRect(), lh = parseFloat(getComputedStyle(w.box).lineHeight) || 20;
    let p = N.type === "math" || N.type === "hr" ? null : this.at(this.goal, d > 0 ? r.top + Math.min(lh, r.height) / 2 : r.bottom - Math.min(lh, r.height) / 2, N);
    if (p === null) p = d > 0 ? m.cs(N) : m.ce(N);
    if (e.shiftKey) this.go(m.a, p); else this.keep(() => this.go(p));
  }
  keep(f) { const g = this.goal; f(); this.goal = g; }
  at(x, y, L) {
    const r = L.view.box.getBoundingClientRect();
    x = Math.max(r.left + 1, Math.min(x, r.right - 1));
    const p = document.caretPositionFromPoint?.(x, y), q = !p && document.caretRangeFromPoint?.(x, y);
    const n = p ? p.offsetNode : q?.startContainer, o = p ? p.offset : q?.startOffset;
    if (!n || !L.view.el.contains(n)) return null;
    return Math.max(this.m.cs(L), Math.min(this.place(n, o), this.m.ce(L)));
  }
  lines(m, L, f) { // the code lines the selection touches, changed
    const g = L.segs.filter(([s, e]) => e >= m.lo && (s < m.hi || s <= m.lo));
    if (!g.length) return;
    const old = g.map(([s, e]) => m.T.slice(s, e)), now = f(old);
    m.cut([...m.grow(L, now.join("\n")), ...g.flatMap(([s, e], i) => { let a = 0, x = old[i], y = now[i], z = 0; while (a < x.length && a < y.length && x[a] === y[a]) a++; while (z < x.length - a && z < y.length - a && x[x.length - 1 - z] === y[y.length - 1 - z]) z++; return x === y ? [] : [[s + a, e - z, y.slice(a, y.length - z)]]; })]);
  }

  /* ---- pasting ---- */
  async pasted(d, plain?: boolean) {
    const files = [...d.files];
    if (files.length && this.o.addFile && !d.getData("text/plain")) {
      const batch = this.o.batch?.(files.length);
      if (batch === null) return;
      const spot = this.spot(), shot = d.getData("text/html");
      this.adding += files.length; // (all of them from now on; each is handed to stored(), which counts its own)
      try {
        for (const f of files) {
          const width = (/^image\//.test(f.type) && !shot && (await shotWidth(f))) || undefined;
          this.adding--;
          const md = await this.stored(f, { width, batch });
          if (md === null) continue;
          if (this.spots.has(spot)) this.putAt(spot, md); else batch?.stray(md);
        }
      } finally { this.spots.delete(spot); batch?.end(); }
      return;
    }
    const own = d.getData("text/x-sagebrush-markdown"), text = (own || d.getData("text/plain")).replace(/\r\n?/g, "\n"), html = d.getData("text/html");
    if (!text && !html) return; // (nothing the editor can take: what is selected stays)
    if (own || plain) { if (own || text) this.edit("paste", (m) => m.paste(own || text)); return; }
    let lang = "";
    try { lang = JSON.parse(d.getData("vscode-editor-data") || "{}").mode ?? ""; } catch {}
    const L = this.m.leafAt(this.m.lo), n = text.split("\n").length;
    if (L.type === "code" || L.type === "cell") { if (text) this.edit("paste", (m) => m.paste(text)); return; }
    let md = "";
    try { if (!lang && html) md = this.o.fromHtml?.(html) ?? ""; } catch {} // (a page that can't be read: its plain text)
    if (!text && !md) return;
    const as = lang && n > 1 ? "code" : md && md !== text.trim() ? "rich" : guess(text);
    this.pasteAs(as, { text, md, lang, n });
  }
  async pasteAs(as, p, redo?: boolean) {
    if (as === "file") {
      const was = this.m.T, spot = this.spot();
      const md = await this.stored(new Blob([p.text], { type: "text/plain" }), { language: p.lang });
      if (redo) { // (what was pasted stays until the file is there, and if it was edited meanwhile)
        if (md !== null && this.m.T === was && this.undos.at(-1) === p.step) { this.back(this.undos, this.redos, true, true); this.putIn(as, p, (m) => m.paste(md), true); this.focus(); }
      } else if (md !== null) this.putAt(spot, md);
      else if (this.spots.has(spot)) this.putAt(spot, p.text); // (no file: the text itself, not nothing)
      this.spots.delete(spot);
      return;
    }
    if (redo) { if (this.undos.at(-1) !== p.step) return this.pasteBar(null); this.back(this.undos, this.redos, true, true); }
    this.putIn(as, p, (m) => (as === "code" ? m.pasteCode(p.text, p.lang) : m.paste(as === "rich" ? p.md : p.text)), redo);
    if (redo) this.focus();
  }
  // (with the step that takes it back: nothing else may be undone to put it in another way)
  putIn(as, p, op, redo = false) {
    const last = this.undos.at(-1);
    this.edit("paste", op);
    if (redo && this.undos.at(-1) === last) this.o.onChange?.(this.value); // (nothing put in: but what was there is gone)
    p.step = this.undos.at(-1);
    this.pasteBar(p.step !== last && (p.n > 1 || as === "rich" || as === "file" || p.text.length > 400) ? as : null, p);
  }
  // what was pasted, and the other ways it could be put in
  pasteBar(as, p?: any) {
    this.bar?.remove(); this.bar = null;
    if (!as) return;
    const kb = p.text.length < 1000 ? `${p.text.length} characters` : `${(p.text.length / 1000).toFixed(p.text.length < 1e4 ? 1 : 0)} kB`;
    const b = (this.bar = h("div", "me-bar", h("span", "", `Pasted ${p.n > 1 ? p.n.toLocaleString("en") + " lines, " : ""}${kb}, as`)));
    for (const [k, t] of [["rich", "Formatted"], ["text", "Text"], ["code", "Code block"], ["file", "File"]]) {
      if ((k === "rich" && !p.md) || (k === "file" && (!this.o.addFile || this.o.asFile?.() === false))) continue;
      const x = btn(t, "", () => k !== as && this.pasteAs(k, p, true));
      x.classList.toggle("me-on", k === as);
      b.append(x);
    }
    b.append(btn("×", "Close", () => this.pasteBar(null)));
    this.el.after(b);
  }

  /* ---- @names ---- */
  menu(off?: null) {
    const m = this.m, L = off === null ? null : m.leafAt(m.f);
    let q = null;
    if (L && this.focused && m.a === m.f && this.o.names && (L.type === "p" || L.type === "h" || L.type === "cell")) q = /(?:^|[\s(])@([\w-]*)$/.exec(m.T.slice(m.segOf(L, m.f)[0], m.f));
    const hits = q ? [...this.o.names].filter((n) => n.toLowerCase().includes(q[1].toLowerCase()) && n !== q[1]).slice(0, 8) : [];
    if (!hits.length || this.shut === m.f) { this.pop?.remove(); this.pop = null; if (!q) this.shut = null; return; }
    const same = this.pop?.q === q[1];
    if (same) return;
    this.pop?.remove();
    const p = (this.pop = h("div", "me-pop"));
    p.q = q[1]; p.i = 0; p.hits = hits;
    hits.forEach((n, i) => { const b = btn("@" + n, "", () => this.pick(i)); p.append(b); });
    p.children[0].classList.add("me-on");
    const r = this.rect();
    document.body.append(p);
    if (r) { p.style.left = Math.min(r.left, innerWidth - p.offsetWidth - 8) + "px"; p.style.top = (r.top > p.offsetHeight + 8 ? r.top - p.offsetHeight - 4 : r.bottom + 4) + "px"; }
  }
  pick(i) { const p = this.pop; this.edit("mention", (m) => { m.a = m.f - p.q.length; m.erase(); m.insert(p.hits[i] + " "); }); }
  menuKey(e) {
    const p = this.pop;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { p.children[p.i].classList.remove("me-on"); p.i = (p.i + (e.key === "ArrowDown" ? 1 : p.hits.length - 1)) % p.hits.length; p.children[p.i].classList.add("me-on"); return true; }
    if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey) { this.pick(p.i); return true; }
    if (e.key === "Escape") { this.shut = this.m.f; p.remove(); this.pop = null; return true; }
    return false;
  }
  askLink() {
    const a = this.m.marksAt(this.m.f).find((x) => x.tag === "a");
    const { a: x, f: y, T } = this.m, u = (this.o.ask ?? ((t, v) => Promise.resolve(prompt(t, v))))("Link address", a?.href ?? "https://");
    Promise.resolve(u).then((v) => { if (this.gone.signal.aborted) return; if (v !== null && v !== undefined && this.m.T === T) { this.m.a = x; this.m.f = y; if (this.ta) this.ta.setSelectionRange(Math.min(x, y), Math.max(x, y), y < x ? "backward" : "forward"); this.act("link", v.trim() === "https://" ? "" : v.trim()); } this.focus(); });
  }

  /* ---- the source itself ---- */
  setRaw(on) {
    if (on === !!this.ta) return;
    if (!this.o.still || !this.el.isConnected) return this.turn(on);
    // (the page around it stays where it is: as tall as the text was drawn, if its source is shorter; and with its start out
    //  of sight, above what scrolls it, the caret's line, or the first one in sight, stays at its height)
    let box: Element | null = this.el.parentElement;
    while (box && !(/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement;
    box ??= document.scrollingElement!;
    const edge = Math.max(0, box.getBoundingClientRect().top), was = this.el.getBoundingClientRect(), around = this.el.parentElement!, room = around.getBoundingClientRect().height, up = was.top < edge - 1, c = up && this.rect();
    const caret = c && c.top >= edge && c.bottom <= innerHeight ? c.top : null, first = up && caret === null ? this.first(edge) : null;
    this.turn(on);
    // (a board may show it larger or smaller: `k`)
    if (on) {
      // (`less`: by how much, the margins at its ends too, which reach out of it)
      const now = this.el.getBoundingClientRect().height, r = now / (this.el.offsetHeight || 1), k = Math.abs(r - 1) < 0.02 ? 1 : r;
      const less = Math.max(was.height - now, room - around.getBoundingClientRect().height);
      if (less > 0) this.w.style.minHeight = `${(this.w.getBoundingClientRect().height + less) / k}px`;
    }
    const y = caret !== null ? this.rect()?.top : first && (first[2] ? this.lineTop(first[0]) : this.top(first[0]));
    if (y != null) box.scrollTop += y - (caret ?? first[1]);
  }
  /** Where a place of the text is on the page: the top of its block, or in the source, of its line. */
  top(p): number | null {
    if (this.ta) { const r = document.createRange(), t = this.hl.firstChild; r.setStart(t, p); r.setEnd(t, p + 1); return r.getClientRects()[0]?.top ?? null; }
    const k = this.root.kids.findLast((k) => k.n.s <= p) ?? this.root.kids[0];
    return k ? k.el.getBoundingClientRect().top : null;
  }
  /** …and the top of its own line, wherever in its block that is. */
  lineTop(p): number | null {
    if (this.ta) return this.top(p);
    const [n, o] = this.point(p), r = document.createRange();
    r.setStart(n, o); r.collapse(true);
    return r.getClientRects()[0]?.top ?? null;
  }
  /** What begins first at `y` of the page or below it: its place in the text, where it is, and whether that is a line within
   *  a long block, which begins above and ends far below. */
  first(y): [number, number, boolean] | null {
    const at = this.ta ? [...this.m.T.matchAll(/^/gm)].map((x) => x.index) : this.root.kids.map((k) => k.n.s);
    let lo = 0, hi = at.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if ((this.top(at[mid]) ?? y) >= y) hi = mid; else lo = mid + 1; }
    const t = at.length ? this.top(at[lo]) : null;
    if (t === null || (t >= y && t < y + 60) || (t >= y && !lo)) return t === null ? null : [at[lo], t, false];
    // (none near: the first of its lines from there on, if it has text there)
    const k = t >= y ? lo - 1 : lo, end = at[k + 1] ?? this.m.T.length;
    lo = at[k]; hi = end;
    while (lo < hi) { const mid = (lo + hi) >> 1; if ((this.lineTop(mid) ?? y) >= y) hi = mid; else lo = mid + 1; }
    const line = lo < end ? this.lineTop(lo) : null;
    return line !== null && line >= y ? [lo, line, true] : t >= y ? [end, t, false] : [end, this.lineTop(end) ?? t, true];
  }
  // A list marker has no caret of its own in the rich view. Remember the exact
  // source offsets for a round trip without a change of text or selection.
  private listPlace?: { text: string; a: number; f: number; anchor: number; focus: number };
  turn(on) {
    const m = this.m, had = this.focused || document.activeElement === this.ta;
    if (this.comp) { (this.ta ?? this.c).blur(); this.stop(); } // (what an input method has so far goes into the text first)
    m.slot = null; this.menu(null);
    if (on) {
      const place = this.listPlace;
      this.listPlace = undefined;
      if (place && place.text === m.T && place.anchor === m.a && place.focus === m.f) {
        m.a = place.a; m.f = place.f;
      }
      const ta = (this.ta = h("textarea", "me-rawt")), hl = (this.hl = h("pre", "me-rawh")), w = (this.w = h("div", "me-raww", hl, ta));
      ta.spellcheck = false; ta.rows = 1; ta.setAttribute("aria-label", "Markdown source"); ta.placeholder = this.o.placeholder ?? "";
      const keep = () => this.readRaw();
      ta.onselect = ta.onkeyup = ta.onmouseup = keep;
      ta.onfocus = () => { this.el.classList.add("me-on"); this.o.onFocus?.(this); }; ta.onblur = () => { this.over(); this.el.classList.remove("me-on"); };
      let a = m.a, f = m.f;
      ta.addEventListener("beforeinput", (e) => { keep(); a = m.a; f = m.f; if (e.inputType === "historyUndo") { e.preventDefault(); this.undo(); } if (e.inputType === "historyRedo") { e.preventDefault(); this.redo(); } });
      ta.oninput = (e) => {
        if (this.ended(e)) return this.over();
        if (this.comp) return this.paintRaw(ta.value); // (shown; in the text when it is done)
        const v = ta.value, p = ta.selectionEnd;
        m.a = a; m.f = f;
        this.edit("type", (m) => { m.T = v; m.a = m.f = p; });
      };
      ta.addEventListener("compositionstart", () => { keep(); this.comp = { a: m.a, f: m.f, pend: null }; });
      // (as in the page itself: a change made elsewhere meanwhile first, then what was composed, at the caret's place)
      ta.addEventListener("compositionend", () => {
        const k = this.comp, late = this.later, held = this.held, v = ta.value, p = ta.selectionEnd;
        this.comp = this.later = null; this.held = [];
        if (!k) return this.fillRaw();
        const [s, , y] = span(m.T, v);
        m.a = k.a; m.f = k.f;
        if (held.length) {
          // (what it wrote stands in the place of what was selected)
          const said = v.slice(m.lo, v.length - (m.T.length - m.hi));
          if (late !== null && late !== this.value) { m.a = m.f; this.setFromOutside(late); }
          for (const x of held) this.beside(...x);
          this.edit("type", (m) => { const at = m.lo; m.T = m.T.slice(0, at) + said + m.T.slice(m.hi); m.a = m.f = at + said.length; });
        }
        else if (late === null || late === this.value) this.edit("type", (m) => { m.T = v; m.a = m.f = p; });
        else { m.a = m.f; this.setFromOutside(late); this.edit("type", (m) => { const at = m.f; m.T = m.T.slice(0, at) + v.slice(s, y) + m.T.slice(at); m.a = m.f = at + y - s; }); }
        if (document.activeElement === ta) ta.setSelectionRange(m.f, m.f);
      });
      ta.onkeydown = (e) => {
        if (e.isComposing) return;
        const mod = MAC ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase();
        this.note("raw", e.key);
        if (mod && k === "z") { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); }
        else if (mod && k === "y" && !MAC) { e.preventDefault(); this.redo(); }
        else if (mod && e.shiftKey && k === "m") { e.preventDefault(); this.setRaw(false); }
        else if (this.o.onKey?.(e, this)) e.preventDefault();
        else if (e.key === "Escape" && this.bar) { e.preventDefault(); this.pasteBar(null); }
        else { const to = command(e), d = to ? 0 : this.rawEdge(e); if (to) { e.preventDefault(); this.act(to); } else if (d && this.o.onEdge?.(d)) e.preventDefault(); }
      };
      const files = (e, d) => { if (d?.files.length && !d.getData("text/plain")) { e.preventDefault(); keep(); this.pasted(d); } };
      ta.onpaste = (e) => files(e, e.clipboardData);
      ta.ondrop = (e) => files(e, e.dataTransfer);
      ta.ondragover = (e) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); };
      this.el.replaceChildren(w);
      this.focused = false;
      this.fillRaw();
      if (had) { ta.focus({ preventScroll: true }); ta.setSelectionRange(m.lo, m.hi, m.f < m.a ? "backward" : "forward"); }
    } else {
      colours({ map: [], hl: this.hl._hl }, null);
      this.ta = this.hl = null;
      this.el.replaceChildren(this.c, this.gap);
      // From a bullet, number or checkbox go to the words on that line,
      // even when the end of the preceding item is nearer in the source.
      const item = (p: number) => {
        const end = m.lineEnd(p), leaf = m.leafAt(end);
        if (m.item(leaf)) for (const [start] of leaf.segs) if (p < start && start <= end) return start;
        return p;
      };
      const { a, f } = m;
      m.a = item(a); m.f = a === f ? m.a : item(f);
      const moved = a !== m.a || f !== m.f;
      m.norm();
      if (moved) this.listPlace = { text: m.T, a, f, anchor: m.a, focus: m.f };
      this.fresh(); this.draw(); // (a picture may have come meanwhile)
      if (had) this.focus();
    }
    this.o.onMode?.(on);
  }
  // (an arrow that has nowhere to go in the source: before its start, after its end, above its first line or below its last)
  rawEdge(e): -1 | 0 | 1 {
    const { ta, m } = this, d = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key] as -1 | 1 | undefined, p = ta.selectionStart;
    if (!d || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || p !== ta.selectionEnd) return 0;
    const end = d > 0 ? m.T.length : 0;
    if (p === end) return d;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || m.T.slice(Math.min(p, end), Math.max(p, end)).includes("\n")) return 0;
    const at = (k) => { const r = document.createRange(); r.setStart(this.hl.firstChild, k); r.collapse(true); return r.getClientRects()[0]; }, x = at(p), y = at(end);
    return x && y && Math.abs(x.top - y.top) < x.height / 2 ? d : 0;
  }
  readRaw() {
    const { ta, m } = this;
    if (document.activeElement !== ta || this.comp) return;
    const b = ta.selectionDirection === "backward";
    m.a = b ? ta.selectionEnd : ta.selectionStart; m.f = b ? ta.selectionStart : ta.selectionEnd;
  }
  fillRaw() {
    const { ta, m } = this;
    if (ta.value !== m.T) { ta.value = m.T; if (document.activeElement === ta) ta.setSelectionRange(m.lo, m.hi); }
    this.paintRaw(m.T);
  }
  paintRaw(T) {
    const hl = this.hl;
    hl.textContent = T + "\n";
    const v = { map: [{ k: "t", d: hl.firstChild }], hl: hl._hl };
    colours(v, "\0source", T.length < 2e5); hl._hl = v.hl;
  }
}

// What a key does to the text, by the names Model.act knows (and "link"); null: nothing here.
function command(e): string | null {
  const mod = MAC ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase();
  if (e.ctrlKey && e.altKey && /^[0-6]$/.test(k)) return k === "0" ? "p" : "h" + k;
  if (!mod || e.altKey) return null;
  return (e.shiftKey ? { x: "del", l: "space" }[k] ?? { Digit7: "number", Digit8: "bullet", Digit9: "task", Period: "quote" }[e.code] : { b: "strong", i: "em", e: "code", u: "u", k: "link" }[k]) ?? null;
}

// Changes that can be undone (or done again: `redo`), once `n` characters at `k` of the text are `w`: each at the place it
// has now. One that is in what changed, and those before it, can't be.
function shift(l: Change[], k: number, n: number, w: string, redo: boolean) {
  for (let i = l.length - 1; i >= 0; i--) {
    const u = l[i], here = (redo ? u.del : u.ins).length, there = (redo ? u.ins : u.del).length, end = u.s + here, down = w.startsWith("\n");
    const over = k + n <= u.s && !(!n && !here && k === u.s && down), under = !over && k >= end;
    if (!over && !under) { l.splice(0, i + 1); return; }
    const far = over ? k : k - here + there, move = (p, k) => (p < k || (p === k && (n || down)) ? p : Math.max(k, p - n) + w.length);
    const [near, other] = redo ? [k, far] : [far, k];
    u.a = move(u.a, near); u.f = move(u.f, near); u.a1 = move(u.a1, other); u.f1 = move(u.f1, other);
    if (over) u.s += w.length - n;
    k = far;
  }
}
// Where two texts differ: from s, up to x in the first and y in the second.
function span(a: string, b: string) {
  let s = 0, x = a.length, y = b.length;
  while (s < x && s < y && a.charCodeAt(s) === b.charCodeAt(s)) s++;
  while (x > s && y > s && a.charCodeAt(x - 1) === b.charCodeAt(y - 1)) { x--; y--; }
  return [s, x, y];
}

// A copied piece of a screen with small pixels has two of them (or so) for each of the page's: its width here is what it
// was on the screen. (0: as it is. A tall one is shown small anyway; see .im img in editor.css)
async function shotWidth(f) {
  const k = window.devicePixelRatio || 1;
  if (k <= 1 || f.name !== "image.png") return 0;
  try { const b = await createImageBitmap(f), w = b.width / k, tall = b.height / k > 225; b.close(); return tall ? 0 : Math.max(1, Math.round(w)); } catch { return 0; }
}
const right = (ls) => ls.map((l) => (l.trim() ? "    " + l : l)), left = (ls) => ls.map((l) => l.replace(/^( {1,4}|\t)/, ""));
const comment = (lang) => (ls) => { // (the notebook's: web/notebook/notebook.js commentLines)
  const cm = /^(js|ts|javascript|typescript|c|cpp|java|rust|go|magma)$/i.test(lang) ? "//" : /^(matlab|tex|latex|octave)$/i.test(lang) ? "%" : /^sql$/i.test(lang) ? "--" : "#", full = ls.filter((l) => l.trim());
  if (!full.length) return ls;
  if (full.every((l) => l.trimStart().startsWith(cm))) return ls.map((l) => l.replace(new RegExp(`^(\\s*)${cm} ?`), "$1"));
  const ind = Math.min(...full.map((l) => /^\s*/.exec(l)[0].length));
  return ls.map((l) => (l.trim() ? l.slice(0, ind) + cm + " " + l.slice(ind) : l));
};
/** How plain text is best put in: as text (Markdown), or as a code block (code, logs, tables of numbers). */
export function guess(t) {
  const ls = t.slice(0, 2e5).split("\n").map((l) => l.slice(0, 400)).filter((l) => l.trim());
  if (ls.length < 2) return t.length > 3000 && !/ \w+ \w+ /.test(t) ? "code" : "text";
  const n = ls.length, c = (re) => ls.filter((l) => re.test(l)).length / n;
  if (/^(```|~~~|\$\$)/m.test(t)) return "text";
  const md = c(/^\s*([-*+] |\d+[.)] |#{1,6} |> |\|.*\|\s*$)/), prose = c(/^[A-Z"'(*_[].*[a-z,.] .*[a-z]/) * (t.includes("\n\n") ? 1.2 : 1), long = c(/^\S.{70,}/);
  const code = c(/[;{}]\s*$|^\s*(def|class|import|from|return|if|for|while|function|const|let|var|public|private|static|#include|elif|else|try|except|fn|use|pub|export)\b.*|^\s*(\/\/|#!|#\s|<\/?\w)|[=(]\s*\S*\)?;?$|=>|::|\)\s*:?\s*$/), ind = c(/^(\t| {2,})\S/), log = c(/^\S*\d{2}:\d{2}|^\[?\d{4}-\d{2}|^\s*at \S+|^\S+Error\b|^Traceback|^(INFO|WARN|ERROR|DEBUG)\b|^\s+File "/);
  if (md > 0.5) return "text";
  if (log > 0.2 || code + ind > 0.55) return "code";
  if (prose > 0.4 || long > 0.4) return "text";
  return n > 12 ? "code" : ind > 0.3 ? "code" : "text";
}
