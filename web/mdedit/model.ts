// Editing Markdown as text: a string, a selection (two offsets), and the operations a rich editor needs, each a change
// of the string. No DOM. After every operation the text is read again (parse.js); there is no second document.
import { parse, inline, attr, FENCE, type Block } from "./parse.ts";

const SEG = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const BLOCK = /^[ \t]*(?:#{1,6}[ \t]|>|[-*+][ \t]|\d{1,9}[.)][ \t]|`{3}|~{3}|\$\$|\|)/;
const TAGS = { strong: "**", em: "*", del: "~~", code: "`", u: "<u>" };
const shut = (o) => (o[0] === "<" ? `</${/\w+/.exec(o)[0]}>` : o); // (what ends a mark that starts so)
const SOLID = new Set(["code", "math", "html", "def", "cell"]);
const LANGS = new Set("python py python3 sage sagemath r julia jl javascript js typescript ts jsx tsx json bash sh shell zsh console html css scss sql c cpp c++ csharp java kotlin swift go rust rs ruby rb php perl lua haskell hs ocaml scala tex latex matlab octave magma gap pari gp maple mathematica yaml yml toml ini xml markdown md diff text txt plaintext makefile dockerfile lean coq fortran".split(" "));
const texty = (L) => L.type === "p" || L.type === "h" || L.type === "cell";
const flows = (L) => L.type === "p" || L.type === "h";

export class Model {
  read?: string; tree?: { kids: Block[]; leaves: Block[]; [more: string]: any }; // (what `T` was read as, and for which text)
  T = ""; a = 0; f = 0; // the text; the selection's anchor and focus
  pend: any = null;          // the style of what is typed next, when the text can't say it yet
  slot: { n: Block; d: 1 | -1 } | null = null;          // the caret between two blocks where no text is: { n: a block, d: 1 after it, -1 before it }
  rule: number | null = null;          // a rule just typed: where it ends
  born: number | null = null;          // a code block ``` has just made: where its text starts
  names: Iterable<string> | null = null;         // the @names to show as mentions
  constructor(text = "") { this.T = text; this.a = this.f = text.length; }

  get doc() { if (this.read !== this.T) { this.read = this.T; this.tree = parse(this.T); } return this.tree; }
  get leaves() { return this.doc.leaves; }
  get lo() { return Math.min(this.a, this.f); }
  get hi() { return Math.max(this.a, this.f); }
  inl(L) { return inline(this.T, L, this.doc.refs, this.names); }

  /** A leaf's text in pieces: t text, x a piece shown as something else (an escape), nl a line's end, math, img. */
  runs(L) {
    if (L.runs) return L.runs;
    const o = [];
    const walk = (ns, marks) => { for (const n of ns) {
      if (n.t === "mark") walk(n.kids, [...marks, n]);
      else o.push({ s: n.s, e: n.e, k: n.t === "text" ? (n.text === undefined ? "t" : "x") : n.t === "tag" ? "t" : n.t, marks, n });
    } };
    walk(this.inl(L), []);
    return (L.runs = o);
  }
  cs(L) { return L.segs.length ? L.segs[0][0] : L.closeAt; }
  ce(L) { return L.segs.length ? L.segs[L.segs.length - 1][1] : L.closeAt; }
  leafAt(p) {
    const ls = this.leaves;
    let lo = 0, hi = ls.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ls[m].s <= p) lo = m; else hi = m - 1; }
    // (between two blocks: the nearer)
    if (p > ls[lo].e && ls[lo + 1] && ls[lo + 1].s - p < p - ls[lo].e) lo++;
    return ls[lo];
  }
  marksAt(p, L = this.leafAt(p)) { // the marks around a position (their content's two ends included)
    const o = [], walk = (ns) => { for (const n of ns) if (n.t === "mark" && p >= n.os && p <= n.cs) { o.push(n); walk(n.kids); } };
    if (texty(L)) walk(this.inl(L));
    return o;
  }
  /** The nearest place a caret can be: never inside a marker, a prefix or a picture. */
  snap(p) {
    const L = this.leafAt(Math.max(0, Math.min(p, this.T.length)));
    p = Math.max(this.cs(L), Math.min(p, this.ce(L)));
    let best = -1;
    const near = (q) => { if (best < 0 || Math.abs(q - p) < Math.abs(best - p)) best = q; };
    for (const r of this.runs(L)) {
      if (p >= r.s && p <= r.e && (r.k === "t" || r.k === "math")) {
        if (p > r.s && p < r.e && this.T.charCodeAt(p) >= 0xdc00 && this.T.charCodeAt(p) < 0xe000 && this.T.charCodeAt(p - 1) >= 0xd800 && this.T.charCodeAt(p - 1) < 0xdc00) return p - 1;
        return p;
      }
      near(r.s); near(r.e);
    }
    if (best === p) return p;
    const walk = (ns) => { for (const n of ns) if (n.t === "mark") { near(n.s); near(n.e); near(n.os); near(n.cs); walk(n.kids); } };
    walk(this.inl(L));
    if (best < 0) best = this.cs(L);
    return best;
  }
  // From a bullet, number or checkbox go to the words on that line,
  // even when the end of the preceding item is nearer in the source.
  afterListPrefix(p: number) {
    const end = this.lineEnd(p), last = this.leafAt(end);
    // A list marker can precede only the first cell of a table row.
    const leaf = last.type === "cell" ? last.parent.kids[0] : last;
    if (this.item(leaf)) for (const [start] of leaf.segs) if (p < start && start <= end) return start;
    return p;
  }
  set(a, f = a) { this.a = this.snap(a); this.f = a === f ? this.a : this.snap(f); this.pend = this.slot = this.born = this.rule = null; }

  // a line deletion has emptied, in the middle or at the end of a paragraph: Markdown has no such line, so it becomes an
  // empty paragraph (blank lines around it), the caret in it
  keepLine() {
    const T = this.T, p = this.a, s = this.lineStart(p), e = this.lineEnd(p), pre = T.slice(s, e);
    if (this.a !== this.f || !/^[ \t>]*$/.test(pre)) return;
    const L = this.leafAt(p);
    if (!L.empty && L.type === "p" && L.segs.some(([x, y]) => p >= x && p <= y)) return;
    if (L.type !== "p" ? p >= this.cs(L) && p <= this.ce(L) : L.empty && this.cs(L) === e) return;
    const blank = (l) => /^[ \t>]*$/.test(l), up = s > 0 ? T.slice(this.lineStart(s - 1), s - 1) : null, down = e < T.length ? T.slice(e + 1, this.lineEnd(e + 1)) : null;
    const t = pre.trimEnd();
    const bs = up !== null && /(^|[^\\])(\\\\)*\\$/.test(up) ? [[s - 2, s - 1, ""]] : []; // (a break before it has nothing to break)
    this.cut([...bs, [s, s, up !== null && !blank(up) ? t + "\n" : ""], [e, e, down !== null && !blank(down) ? "\n" + t : ""]]);
    this.a = this.f = Math.min(this.T.length, this.lineEnd(this.a));
  }
  /** After an operation: the caret at a place a caret can be. */
  norm() {
    const at = this.pend?.at === this.a && this.a === this.f;
    const one = this.a === this.f;
    this.a = this.snap(this.a); this.f = one ? this.a : this.snap(this.f);
    if (this.pend) { if (at) this.pend.at = this.a; else this.pend = null; }
  }

  // changes: [s, e, text] of the text now, not overlapping; the caret is moved with them (or put at `caret`, an offset
  // in the new text)
  cut(list, caret?: any) {
    this.slot = null;
    list = list.filter(([s, e, t]) => s !== e || t).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    let out = "", at = 0;
    const move = (p) => { let d = 0; for (const [s, e, t] of list) { if (e <= p) d += t.length - (e - s); else if (s < p) return s + d + t.length; else break; } return p + d; };
    const a = move(this.a), f = move(this.f);
    for (const [s, e, t] of list) { out += this.T.slice(at, s) + t; at = e; }
    this.T = out + this.T.slice(at);
    if (caret === undefined) { this.a = a; this.f = f; } else this.a = this.f = caret;
  }

  /* what a new line inside a block starts with: its quotes' "> " and its items' indents */
  prefix(n) {
    let o = "";
    if (n.type === "code") o = n.indented ? "    " : " ".repeat(n.pad ?? 0);
    for (let p = n.parent; p; p = p.parent) o = (p.type === "quote" ? "> " : p.type === "item" ? " ".repeat(p.w) : "") + o;
    return o;
  }
  item(L) { let n = L; while (n && n.type !== "item") n = n.parent; return n; }
  lineStart(p) { return p > 0 ? this.T.lastIndexOf("\n", p - 1) + 1 : 0; }
  lineEnd(p) { const i = this.T.indexOf("\n", p); return i < 0 ? this.T.length : i; }
  top(n) { while (n.parent.type !== "doc") n = n.parent; return n; }

  /* ---- between blocks ---- */

  // beside a leaf (d = 1 below, -1 above), a place with no text where one may want some and Enter makes no room for it:
  // below something like code, unless a paragraph or a heading follows; and at the text's two ends
  slotAt(L, d) {
    const beside = (n) => n.parent.kids[n.index + d];
    let B = L.type === "cell" ? L.parent.parent : L;
    while (B.parent.type !== "doc" && !beside(B)) B = B.parent;
    const N = beside(B);
    if (!N) return SOLID.has(L.type) || L.type === "hr" || B.type === "quote" ? { n: B, d } : null;
    const [up, down] = d > 0 ? [B, N] : [N, B];
    let x = up;
    while (x.kids) x = x.kids[x.kids.length - 1];
    return SOLID.has(x.type) && !flows(down) ? { n: up, d: 1 } : null;
  }
  setSlot(g) {
    let x = g.n;
    while (x.kids) x = x.kids[g.d > 0 ? x.kids.length - 1 : 0];
    this.set(g.d > 0 ? this.ce(x) : this.cs(x));
    this.slot = g;
    return x;
  }
  // (something is put there: a paragraph for it)
  fill() {
    const g = this.slot;
    this.slot = null;
    if (g) g.d > 0 ? this.paragraphAfter(g.n) : this.paragraphBefore(g.n);
    return !!g;
  }

  /* ---- typing ---- */

  insert(text) { // typed text, as it is: Markdown typed is Markdown
    this.fill();
    // (*** is a rule, but typed it may well be on its way to ***bold italic***)
    const p = this.a, r = p === this.f && p === this.rule && this.leafAt(p).type === "hr" && this.T[p - 1];
    this.rule = null;
    if (r && (text === r || ((r === "*" || r === "_") && /^\S/.test(text)))) this.cut([[p, p, text]], p + text.length);
    else this.insert1(text);
    if (this.a === this.f && this.leafAt(this.a).type === "hr") this.rule = this.a;
  }
  insert1(text) {
    // (a space in place of all of a line: an empty line first, or it would end the paragraph and the caret go elsewhere)
    if (this.a !== this.f) { this.erase(); if (/^[ \t]+$/.test(text)) this.keepLine(); }
    let p = this.a, L = this.leafAt(p);
    const T = this.T;
    if (L.type === "hr") { this.paragraphAfter(L); p = this.a; L = this.leafAt(p); }
    if (L.type === "code") return this.insertCode(L, text);
    if (L.type === "cell") { // (each "|" with a backslash, unless it has one: those before the caret count too)
      const odd = /^\\*/.exec([...T.slice(Math.max(L.s, p - 64), p)].reverse().join(""))[0].length % 2, line = text.replace(/\n/g, " "), one = odd ? line.slice(0, 1) : "";
      text = one + line.slice(one.length).replace(/\\[^]|\|/g, (m) => (m === "|" ? "\\|" : m));
      // (a backslash put before one that is there would take that one's meaning)
      if (T[p] === "\\" && (/\\*$/.exec(text)[0].length + (/^\\*$/.test(text) ? odd : 0)) % 2) text += "\\";
    }
    else if (text.includes("\n")) text = text.replace(/\n/g, "\n" + this.prefix(L));
    if (!texty(L)) return this.cut([[p, p, text]], p + text.length);
    const pend = this.pend?.at === p ? this.pend : null;
    this.pend = null;
    if ((text === "`" || text === "~") && L.type === "p" && this.openFence(L, p, text)) return;
    // ("- " typed in an item that Enter has just made: it has its marker already)
    if (text === " " && L.type === "p" && L.parent.type === "item" && L.index === 0 && L.segs.length === 1 && p === this.ce(L) && /^([-*+]|1[.)])$/.test(T.slice(this.cs(L), p)))
      return this.cut([[this.cs(L), p, ""]]);
    if (/^[ \t]+$/.test(text)) {
      // (a space at a block's very start has no meaning in Markdown, except the one after ">")
      if (p === this.cs(L) && L.type === "cell" || p === this.cs(L) && T[p - 1] !== ">" && !(L.type === "p" && L.segs.length > 1 && p > L.s)) return;
      // a space where bold ends: Markdown wants it outside, and what is typed next is bold still
      const m = this.marksAt(p, L).filter((x) => !x.auto && p === x.cs && x.tag !== "code" && x.tag !== "a" && !x.html);
      if (m.length && m[0].cs > m[0].os) {
        const end = m[0].e, close = T.slice(p, end);
        this.cut([[end, end, text]], end + text.length);
        this.pend = { at: this.a, close, from: end - close.length };
        return;
      }
      if (pend) { this.cut([[p, p, text]], p + text.length); this.pend = { ...pend, at: this.a }; return; }
    } else if (pend?.close) { // on after that space: the end of the bold moves here
      const { close, from } = pend, gap = T.slice(from + close.length, p);
      return this.cut([[from, p, gap + text + close]], from + gap.length + text.length);
    } else if (pend?.wrap) {
      const o = pend.wrap.join(""), c = pend.wrap.map(shut).reverse().join("");
      return this.cut([[p, p, o + text + c]], p + o.length + text.length);
    }
    // (a link's end is outside it)
    for (const m of this.marksAt(p, L)) if (p === m.cs && m.tag === "a" && !m.auto) { p = m.e; break; }
    let q = p;
    if (L.type === "cell" && p === this.ce(L)) { while (T[q] === " ") q++; return this.cut([[p, q, text + " "]], p + text.length); }
    this.cut([[p, p, text]], p + text.length);
  }
  // The third ` of a line: the code block at once, closed. (Left open until Enter, it would take in everything down to
  // the next fence, here and in any other reader of the text.)
  openFence(L, p, c) {
    const T = this.T, k = L.segs.findLastIndex(([s]) => s <= p), pre = this.prefix(L);
    if (k < 0) return false;
    const s = L.segs[k][0];
    if (T.slice(s, p) !== c + c || T.slice(p, L.segs[k][1]).includes(c)) return false;
    const rest = [[p, L.segs[k][1]], ...L.segs.slice(k + 1)].map(([x, y]) => T.slice(x, y)).join("\n" + pre), at = s + 4 + pre.length;
    // (a line break before it has nothing to break now)
    const bs = k && /(^|[^\\])(\\\\)*\\$/.test(T.slice(...L.segs[k - 1])) ? 1 : 0, x = L.segs[k - 1]?.[1];
    this.cut([...(bs ? [[x - 1, x, ""]] : []), [s, this.ce(L), c.repeat(3) + "\n" + pre + rest + "\n" + pre + c.repeat(3)]], at - bs);
    this.born = rest ? null : at - bs;
    return true;
  }
  insertCode(L, text) {
    // (``` and a space, as in other editors)
    if (text === " " && this.born === this.a && this.cs(L) === this.ce(L)) return void (this.born = -1);
    const pre = this.prefix(L);
    let p = this.a;
    text = text.replace(/\n/g, "\n" + pre);
    // (a fence longer than any in the code)
    if (!L.segs.length) return this.codeCut(L, L.closeAt, L.closeAt, pre + text + "\n", -1);
    const k = L.segs.length - 1, [s, e] = L.segs[k];
    // (the fence typed under the code: its end, which is there already)
    if (L.fence && k && p === e && text.length === 1 && this.T.slice(s, e) + text === L.fence) { this.cut([[L.segs[k - 1][1], e, ""]]); return this.paragraphAfter(this.leafAt(L.s)); }
    this.codeCut(L, p, p, text);
  }
  // other text in a code block, the caret after it; and no line of the code may end the block, so the fence grows with it
  codeCut(L, s, e, text, d = 0) {
    const T = this.T, more = this.grow(L, L.segs.length ? T.slice(this.lineStart(s), s) + text + T.slice(e, this.lineEnd(e)) : text);
    this.cut([[s, e, text], ...more], s + (more.length ? more[0][2].length - L.fence.length : 0) + text.length + d);
  }
  // (the changes that make a code block's fence longer than any in x, lines of its code to be)
  grow(L, x) {
    const F = L.fence, run = !F ? 0 : Math.max(0, ...[...x.matchAll(F[0] === "`" ? /`{3,}/g : /~{3,}/g)].map((m) => m[0].length));
    if (!F || run < F.length) return [];
    const f = F[0].repeat(run + 1), c0 = this.T.indexOf(F, L.closeAt);
    return [[L.openAt, L.openAt + F.length, f], [c0, c0 + F.length, f]];
  }
  // an empty paragraph after a block (and the caret in it)
  paragraphAfter(n) {
    const pre = this.prefix(n), t = pre.trimEnd(), end = n.e, next = n.parent.kids[n.index + 1];
    if (next?.empty) return this.set(next.s);
    const gap = next ? this.T.slice(end, next.s).split("\n").length - 2 : 1;
    this.cut([[end, end, "\n" + t + "\n" + pre + (gap < 1 ? "\n" + t : "")]], end + 2 + t.length + pre.length);
  }
  paragraphBefore(n) {
    const s = this.lineStart(n.s), pre = this.prefix(n), first = n.parent.type === "doc" && n.index === 0;
    if (!first) return;
    this.cut([[s, s, pre + "\n" + pre.trimEnd() + "\n"]], s + pre.length);
  }

  /** Enter. */
  enter() {
    if (this.fill()) return;
    if (this.a !== this.f) this.erase();
    const p = this.a, L = this.leafAt(p), T = this.T, pre = this.prefix(L);
    this.pend = null;
    if (L.type === "code") return this.enterCode(L);
    if (L.type === "hr") return this.paragraphAfter(L);
    if (L.type === "math" || L.type === "html" || L.type === "def") return this.cut([[p, p, "\n" + pre]], p + 1 + pre.length);
    if (L.type === "cell") {
      const row = L.parent, below = row.parent.kids[row.index + 1];
      return below ? this.set(this.ce(below.kids[Math.min(L.index, below.kids.length - 1)])) : this.paragraphAfter(row.parent);
    }
    const cs = this.cs(L), ce = this.ce(L), line = T.slice(this.segOf(L, p)[0], ce);
    // ``` or $$ alone on the line: the block, and the caret in it
    let m;
    if (L.type === "p" && p === ce && (m = /^(`{3,}|~{3,})[^`]*$|^(\$\$|\\\[)$/.exec(line))) {
      const add = "\n" + pre, close = m[1] ?? (m[2] === "$$" ? "$$" : "\\]");
      if (m[1]) return this.cut([[p, p, add + "\n" + pre + close]], p + add.length);
      return this.cut([[p, p, add + "x\n" + pre + close]], p + add.length), (this.f = this.a + 1);
    }
    const it = this.item(L);
    if (it && it.kids[0] === L && L.parent === it) {
      if (L.empty) return it.parent.parent.type === "item" ? this.outdent() : this.unwrapItem(it);
      const list = it.parent, out = this.prefix(list) + " ".repeat(it.col);
      const n = list.ordered ? parseInt(it.marker) + (this.constant(list) ? 0 : 1) + it.marker.slice(-1) : it.marker;
      const mk = out + n + " " + (it.task !== undefined ? "[ ] " : "");
      const at = this.split(p, L), sep = "\n" + (list.loose ? this.prefix(list).trimEnd() + "\n" : "") + mk;
      this.cut([[at.s, at.e, at.close + sep + at.open]], at.s + at.close.length + sep.length + at.open.length);
      const now = this.item(this.leafAt(this.a));
      if (now?.parent.ordered) this.renumber(now.parent);
      return;
    }
    if (L.empty && L.parent.type === "quote" && L.parent.kids.length === L.index + 1 && L.index > 0) { // out of the quote
      const q = L.parent, prev = q.kids[L.index - 1], outer = this.prefix(q), end = this.lineEnd(p);
      const next = q.parent.kids[q.index + 1];
      this.cut([[prev.e, end, "\n" + outer.trimEnd() + "\n" + outer + (next && this.T.slice(q.e, next.s).split("\n").length < 3 ? "\n" + outer.trimEnd() : "")]], prev.e + 2 + outer.trimEnd().length + outer.length);
      return;
    }
    if (L.type === "h" && L.setext !== undefined && p < ce) this.plainHeading(L);
    if (p === cs && !L.empty && L.type === "h") { // an empty paragraph above
      const s = this.lineStart(L.s) , ins = "\n" + pre.trimEnd() + "\n" + pre;
      return this.cut([[L.mark ?? cs, L.mark ?? cs, ins]], p + ins.length);
    }
    const end = L.setext !== undefined && p === ce ? L.e : null;
    const next = L.parent.kids[L.index + 1], gap = next ? T.slice(L.e, next.s).split("\n").length - 2 : 1;
    const at = end !== null ? { s: end, e: end, open: "", close: "" } : this.split(p, L);
    const sep = "\n" + pre.trimEnd() + "\n" + pre, tail = p === ce && gap < 1 ? "\n" + pre.trimEnd() : "";
    this.cut([[at.s, at.e, at.close + sep + at.open + tail]], at.s + at.close.length + sep.length + at.open.length);
  }
  segOf(L, p) { return L.segs.findLast(([s]) => s <= p) ?? L.segs[0]; }
  // where to cut a paragraph in two: bold and the like end before and start again after; spaces and a line's end there go
  split(p, L) {
    const T = this.T;
    let ms = this.marksAt(p, L).filter((m) => !m.auto);
    // (at a mark's edge: outside it)
    while (ms.length) { const m = ms[ms.length - 1]; if (p === m.cs) p = m.e; else if (p === m.os) p = m.s; else break; ms.pop(); }
    let s = p, e = p;
    const nl = this.runs(L).find((r) => r.k === "nl" && (r.s === p || r.e === p));
    if (nl) { s = nl.s; e = nl.e; }
    const [a, b] = this.segOf(L, s), z = this.segOf(L, e);
    while (s > a && /[ \t]/.test(T[s - 1])) s--;
    while (e < z[1] && /[ \t]/.test(T[e])) e++;
    const open = ms.map((m) => T.slice(m.s, m.os)).join(""), close = ms.map((m) => T.slice(m.cs, m.e)).reverse().join("");
    // (text that would read as a list or a heading at a line's start is kept text)
    const esc = !open && e < this.ce(L) && s > this.cs(L) && BLOCK.test(T.slice(e, e + 12)) && !/^[`~$|]/.test(T[e]) ? "\\" : "";
    if (esc && /\d/.test(T[e])) return { s, e, open, close }; // (an escaped number needs the backslash at its dot; left)
    return { s, e, open: open + esc, close };
  }
  enterCode(L) {
    const T = this.T, p = this.a, pre = this.prefix(L);
    if (L.indented && p === this.ce(L)) return this.paragraphAfter(L);
    if (!L.segs.length) return this.cut([[L.closeAt, L.closeAt, pre + "\n" + pre + "\n"]], L.closeAt + pre.length * 2 + 1);
    const [s, e] = this.segOf(L, p), line = T.slice(s, p), k = L.segs.findIndex((x) => x[0] === s);
    if (this.born !== null && L.fence && !L.lang && L.segs.length === 1 && p === e) { // (```python and Enter, or ``` and Enter)
      const b = this.born;
      this.born = null;
      if (b === p) return;
      if (LANGS.has(line.toLowerCase())) return this.cut([[...L.infoAt, line], [s, e, ""]]);
    }
    // a third Enter at the end: out of the block
    if (L.fence && p === this.ce(L) && k >= 2 && s === e && L.segs[k - 1][0] === L.segs[k - 1][1]) {
      this.cut([[L.segs[k - 2][1], p, ""]]);
      return this.paragraphAfter(this.leafAt(L.s));
    }
    let ind = /^[ \t]*/.exec(line)[0];
    if (/^(r|c|cpp|js|ts|java|rust|go|javascript|typescript|json|css|bash|sh)$/i.test(L.lang) ? /[{([]\s*$/.test(line) : /(:|[{([])\s*(#.*)?$/.test(line)) ind += /^(js|ts|json|javascript|typescript|css|r)$/i.test(L.lang) ? "  " : "    ";
    else if (p === e && /^\s*(return|pass|break|continue|raise)\b/.test(line) && !/[;{}]/.test(line)) ind = ind.slice(0, Math.max(0, ind.length - 4));
    this.codeCut(L, p, p, "\n" + pre + ind);
  }
  /** A line break inside a paragraph. */
  lineBreak() {
    if (this.fill()) return;
    if (this.a !== this.f) this.erase();
    const p = this.a, L = this.leafAt(p), pre = this.prefix(L);
    if (L.type === "cell") return this.cut([[p, p, "<br>"]], p + 4);
    if (L.type !== "p" || L.empty) return this.enter();
    const next = L.parent.kids[L.index + 1], gap = next ? this.T.slice(L.e, next.s).split("\n").length - 2 : 1;
    const tail = p === this.ce(L) && gap < 1 ? "\n" + pre.trimEnd() : "";
    this.cut([[p, p, "\\\n" + pre + tail]], p + 2 + pre.length);
  }

  /* ---- deleting ---- */

  /** Delete the selection. */
  erase() { const a = this.lo, b = this.hi; if (a !== b) this.erase2(a, b); }
  erase2(a, b) {
    const ls = this.leaves, A = this.leafAt(a), B = this.leafAt(b), T = this.T;
    this.pend = null;
    if (a <= this.cs(ls[0]) && b >= this.ce(ls[ls.length - 1]) && A !== B) { this.T = ""; this.a = this.f = 0; return; }
    if (A === B) return this.eraseIn(A, a, b);
    if (flows(A) && flows(B)) {
      const ed = [...this.cuts(A, a, this.ce(A)).list, ...this.cuts(B, this.cs(B), b).list, [this.ce(A), this.cs(B), ""]];
      if (A.setext !== undefined) ed[ed.length - 1] = [this.ce(A), this.cs(B), ""];
      this.cut(ed, undefined);
      this.a = this.f = Math.min(this.a, this.f);
      return;
    }
    // (code, a table or math at an end: what is selected goes from each, the blocks between go whole)
    const tA = this.top(A), tB = this.top(B), ed = [];
    if (tA === tB) { for (let i = A.leaf; i <= B.leaf; i++) { const L = ls[i], s = Math.max(a, this.cs(L)), e = Math.min(b, this.ce(L)); if (e > s) ed.push(...this.cuts(L, s, e).list); } }
    else {
      const whole = (t, from, to) => { let x = ls.find((L) => this.top(L) === t), y = ls.findLast((L) => this.top(L) === t); return from <= this.cs(x) && to >= this.ce(y); };
      const all = this.doc.kids, dA = whole(tA, a, b), dB = whole(tB, a, b);
      if (!dA) for (const L of ls) if (this.top(L) === tA && this.ce(L) > a) ed.push(...this.cuts(L, Math.max(a, this.cs(L)), this.ce(L)).list);
      if (!dB) for (const L of ls) if (this.top(L) === tB && this.cs(L) < b) ed.push(...this.cuts(L, this.cs(L), Math.min(b, this.ce(L))).list);
      const s = dA ? tA.s : tA.e, e = dB ? tB.e : tB.s;
      const gone = all.slice(tA.index + (dA ? 0 : 1), tB.index + (dB ? 1 : 0)).length;
      if (gone) ed.push([s, e, dA && dB ? "" : dA || dB ? (dA ? "" : all[tB.index + 1] || !dB ? "" : "") : "\n\n"]);
      if (dA && !dB) { ed[ed.length - 1] = [s, e, ""]; }
      if (!dA && dB) { ed[ed.length - 1] = [s, e, ""]; }
    }
    this.cut(ed);
    this.a = this.f = this.snap(Math.min(this.a, this.f));
  }
  eraseIn(L, a, b) {
    if (L.type === "hr") { this.removeBlock(L); return; }
    if (a === b) return;
    if (L.type === "code") return this.codeCut(L, Math.max(a, this.cs(L)), Math.min(b, this.ce(L)), "");
    const c = this.cuts(L, a, b), T = this.T;
    // (a backslash in a table, now before a "|" or another backslash: it stays the letter it was)
    if (L.type === "cell" && c.list.length === 1 && c.list[0][1] === b && /[\\|]/.test(T[b] ?? "") && /\\*$/.exec(T.slice(Math.max(L.s, a - 64), a))![0].length % 2) c.list[0][2] += T[b] === "|" ? " " : "\\";
    this.a = this.f = a;
    this.cut(c.list, c.caret);
    if (c.pend) this.pend = { at: this.a, ...c.pend };
  }
  // the changes that take [a, b) out of a leaf: its text and pictures, not the markers; a mark left empty goes with its
  // markers, and a space left at a mark's edge goes outside it
  cuts(L, a, b) {
    if (!texty(L)) {
      a = Math.max(a, this.cs(L)); b = Math.min(b, this.ce(L));
      return { list: b > a ? [[a, b, ""]] : [], caret: a };
    }
    const list = [], T = this.T;
    let caret = a, pend = null;
    const live = (n) => { // what stays of a node's visible text, first and last characters
      let first = "", last = "", any = false;
      const w = (ns) => { for (const x of ns) if (x.t === "mark") w(x.kids); else {
        const s = x.t === "text" && x.text === undefined ? T.slice(x.s, x.e) : "\u0001";
        const st = s === "\u0001" ? (x.s >= a && x.e <= b ? "" : s) : (x.s < a ? T.slice(x.s, Math.min(a, x.e)) : "") + (x.e > b ? T.slice(Math.max(b, x.s), x.e) : "");
        if (st) { if (!any) first = st; last = st; any = true; }
      } };
      w(n.kids);
      return { any, lead: /^[ \t]*/.exec(first)[0], trail: /[ \t]*$/.exec(last)[0] };
    };
    const walk = (ns) => { for (const n of ns) {
      if (n.e <= a || n.s >= b) continue;
      if (n.t === "mark") {
        const v = live(n);
        if (!v.any) {
          list.push([n.s, n.e, ""]);
          if (n.s < a && caret === a) { caret = n.s; if (!n.auto && n.tag !== "a") pend = { wrap: [T.slice(n.s, n.os)] }; }
          continue;
        }
        // (deleted up to the mark's end, a space last: the space goes out, and typing goes on in the mark)
        if (b >= n.cs && a > n.os && v.trail && n.tag !== "code" && !n.html && !n.auto && !n.kids.some((k) => k.t === "mark" && k.e > a)) {
          const sp = v.trail.length, close = T.slice(n.cs, n.e);
          list.push([a - sp, n.e, close + v.trail]);
          caret = a + close.length;
          pend = { close, from: a - sp };
          if (b > n.e) walk(ns.filter((x) => x.s >= n.e));
          return;
        }
        if (a <= n.os && b < n.cs && v.lead && n.tag !== "code" && !n.html && !n.auto && n.kids[0].t === "text" && n.kids[0].text === undefined && n.kids[0].e > b) {
          list.push([n.s, b + v.lead.length, v.lead + T.slice(n.s, n.os)]);
          continue;
        }
        walk(n.kids);
      } else if (n.t === "text" && n.text === undefined || n.t === "math" && (a > n.s || b < n.e) || n.t === "tag") list.push([Math.max(a, n.s), Math.min(b, n.e), ""]);
      else list.push([n.s, n.e, ""]);
    } };
    walk(this.inl(L));
    let q = caret;
    if (!pend?.close) for (const [s, e, t] of [...list].sort((x, y) => x[0] - y[0])) if (e <= caret) q += t.length - (e - s); else if (s < caret) q += t.length - (caret - s);
    if (pend?.close) { for (const [s, e, t] of list) if (e <= pend.from) { const d = t.length - (e - s); q += d; pend.from += d; } }
    return { list, caret: q, pend };
  }
  /** Backspace. */
  back() { this.back1(); this.keepLine(); }
  back1() {
    if (this.slot) return void (this.slot = null);
    if (this.a !== this.f) return this.erase();
    let p = this.a;
    const L = this.leafAt(p), T = this.T, cs = this.cs(L);
    this.pend = null;
    if (L.type === "hr") return this.removeBlock(L);
    if (p > cs && L.type === "code") {
      const [s] = this.segOf(L, p), lead = T.slice(s, p);
      if (p === s) { const k = L.segs.findIndex((x) => x[0] === s); return this.codeCut(L, L.segs[k - 1][1], p, ""); }
      const n = /^ +$/.test(lead) ? (lead.length % 4 || 4) : this.last(lead);
      return this.codeCut(L, p - n, p, "");
    }
    if (p > cs) {
      const r = this.runs(L).findLast((r) => r.s < p);
      if (r) {
        if (r.k === "t" || (r.k === "math" && p <= r.e)) { const q = Math.min(p, r.e), n = this.last(T.slice(r.s, q)); return this.eraseIn(L, q - n, q); }
        return this.eraseIn(L, r.s, r.e);
      }
    }
    // at the block's start
    const it = this.item(L);
    if (L.type === "h") return this.plainHeading(L);
    if (L.type === "cell") { const q = this.leaves[L.leaf - 1]; if (q?.type === "cell") this.set(this.ce(q)); return; }
    if (L.type === "code" && cs === this.ce(L)) return this.replaceBlock(L, "");
    if (it && L.parent === it && it.kids[0] === L) return it.parent.parent.type === "item" ? this.outdent() : this.unwrapItem(it);
    if (L.parent.type === "quote" && L.index === 0) return this.unquote(L.parent);
    const P = this.leaves[L.leaf - 1];
    if (!P) return;
    if (L.empty) { const at = this.ce(P), n = L.parent.kids[L.index - 1]; this.dropEmpty(L); return this.set(at); }
    if (P.empty) return this.dropEmpty(P);
    if (P.type === "hr") return this.removeBlock(P);
    if (flows(P) && L.type === "p") return this.cut([[this.ce(P), cs, ""]], this.ce(P));
    this.set(this.ce(P));
  }
  /** Delete (forward). */
  del() { this.del1(); this.keepLine(); }
  del1() {
    if (this.slot) return void (this.slot = null);
    if (this.a !== this.f) return this.erase();
    const p = this.a, L = this.leafAt(p), T = this.T;
    this.pend = null;
    if (L.type === "hr") return this.removeBlock(L);
    if (p < this.ce(L)) {
      const r = this.runs(L).find((r) => r.e > p);
      if (r) {
        const q = Math.max(p, r.s);
        if (r.k === "t" || (r.k === "math" && p > r.s)) return this.eraseIn(L, q, q + this.first(T.slice(q, r.e)));
        return this.eraseIn(L, r.s, r.e);
      }
    }
    const N = this.leaves[L.leaf + 1];
    if (!N || L.type === "cell" || N.type === "cell") return;
    if (L.empty) { const n = this.cs(N) - this.T.length; this.dropEmpty(L); return this.set(this.T.length + n); }
    if (N.empty) return this.dropEmpty(N);
    if (N.type === "hr") return this.removeBlock(N);
    if (flows(L) && flows(N)) this.cut([[this.ce(L), this.cs(N), ""]], p);
  }
  last(s) { let n = 1; for (const x of SEG.segment(s.slice(-32))) n = x.segment.length; return n; }
  first(s) { for (const x of SEG.segment(s.slice(0, 32))) return x.segment.length; return 1; }

  /* ---- blocks ---- */

  // an empty paragraph goes, with one of the blank lines around it
  dropEmpty(L) {
    const s = this.lineStart(L.s), e = this.lineEnd(L.s), T = this.T, n = T.length;
    const blank = (a, b) => /^[ \t>]*$/.test(T.slice(a, b));
    // (and the blank line beside it, never a line with text: "- " can be right above "- other")
    if (s === 0 || L.index === 0) { const d = Math.min(n, e + 1), x = this.lineEnd(d); return this.cut([[s, e < n && blank(d, x) ? Math.min(n, x + 1) : d, ""]]); }
    const up = this.lineStart(s - 1);
    this.cut([[blank(up, s - 1) ? Math.max(0, up - 1) : s - 1, e, ""]]);
  }
  removeBlock(n) { this.replaceBlock(n, ""); }
  // a block made an empty paragraph (or `text`), the caret in it
  replaceBlock(n, text) {
    const prev = n.parent.kids[n.index - 1], next = n.parent.kids[n.index + 1], pre = this.prefix(n.type === "code" ? { parent: n.parent } : n), t = pre.trimEnd();
    const lines = (a, b) => this.T.slice(a, b).split("\n").length - 2;
    const above = prev && lines(prev.e, n.s) < 1 ? "\n" + pre : "", below = next && lines(n.e, next.s) < 1 ? "\n" + t : "";
    const s = this.lineStart(n.s) + (n.index || n.parent.type !== "item" ? Math.min(pre.length, n.s - this.lineStart(n.s)) : n.s - this.lineStart(n.s));
    this.cut([[s, n.e, above + text + below]], s + above.length + text.length);
  }
  plainHeading(L) {
    if (L.setext !== undefined) { const e = this.ce(L); return this.cut([[e, L.e, ""]]); }
    const cs = this.cs(L), next = L.parent.kids[L.index + 1], prev = L.parent.kids[L.index - 1], pre = this.prefix(L).trimEnd();
    const ed = [[L.mark, cs, ""]];
    if (this.ce(L) < L.e) ed.push([this.ce(L), L.e, ""]);
    // (no blank line next to it: a heading may do without, a paragraph not)
    if (next && this.T.slice(L.e, next.s).split("\n").length < 3) ed.push([L.e, L.e, "\n" + pre]);
    if (prev && prev.type !== "h" && this.T.slice(prev.e, L.s).split("\n").length < 3) ed.unshift([prev.e, prev.e, "\n" + pre]);
    const a = this.a === cs;
    this.cut(ed);
  }
  // an item's lines: [start of its first line's own part, end], and every later line's start
  later(n) { const o = []; for (let i = this.T.indexOf("\n", n.s); i >= 0 && i < n.e; i = this.T.indexOf("\n", i + 1)) o.push(i + 1); return o; }
  // move lines right (n > 0) or left, after the prefix of the block they are in
  shift(n, by, outer) {
    const T = this.T, pre = this.prefix(outer), ed = [];
    for (const s of this.later(n)) {
      let i = s, k = 0;
      while (k < pre.length && i < T.length && (T[i] === pre[k] || (pre[k] === " " && T[i] === "\t"))) { i++; k++; }
      if (T[i] === "\n" || i >= T.length) continue;
      if (by > 0) ed.push([i, i, " ".repeat(by)]);
      else { let j = i, w = 0; while (w < -by && (T[j] === " " || T[j] === "\t")) { w += T[j] === "\t" ? 4 : 1; j++; } if (j > i) ed.push([i, j, ""]); }
    }
    return ed;
  }
  /** An item made paragraphs of the block around its list. */
  unwrapItem(it) {
    const list = it.parent, pre = this.prefix(list).trimEnd(), first = it.kids[0], T = this.T;
    const from = it.task !== undefined ? it.task + 4 : Math.min(this.lineEnd(it.mark), it.s + (it.mark - it.s) + (it.w - it.col));
    const ed = [[it.s, Math.max(from, Math.min(first.s, this.lineEnd(it.s))), ""], ...this.shift(it, -it.w, list)];
    const gap = (a, b) => T.slice(a, b).split("\n").length - 2;
    const prev = it.index ? list.kids[it.index - 1] : list.parent.kids[list.index - 1], next = list.kids[it.index + 1] ?? list.parent.kids[list.index + 1];
    if (prev && gap(prev.e, it.s) < 1) ed.unshift([this.lineStart(it.s), this.lineStart(it.s), pre + "\n"]);
    if (next && gap(it.e, next.s) < 1) ed.push([it.e, it.e, "\n" + pre]);
    else if (next && !prev && first.empty && gap(it.e, next.s) < 1) ed.push([it.e, it.e, "\n" + pre]);
    const k = it.kids[1];
    if (k && gap(first.e, k.s) < 1) ed.push([first.e, first.e, "\n" + pre]);
    this.cut(ed);
    this.a = this.snap(this.a); this.f = this.snap(this.f);
    const after = this.doc.kids.length && this.leaves[this.leafAt(this.a).leaf + 1], ni = after && this.item(after);
    if (ni?.parent.ordered && ni.index === 0 && it.index > 0) this.renumber(ni.parent);
  }
  unquote(q) {
    const T = this.T, ed = [];
    const outer = this.prefix(q);
    for (const s of [q.mark, ...this.later(q).map((s) => { let i = s; for (let k = 0; k < outer.length && T[i] === outer[k]; k++) i++; while (T[i] === " ") i++; return i; })])
      if (T[s] === ">") ed.push([s, s + (T[s + 1] === " " ? 2 : 1), ""]);
    const prev = q.parent.kids[q.index - 1], next = q.parent.kids[q.index + 1], gap = (a, b) => T.slice(a, b).split("\n").length - 2;
    if (prev && gap(prev.e, q.s) < 1) ed.unshift([this.lineStart(q.s), this.lineStart(q.s), outer.trimEnd() + "\n"]);
    if (next && gap(q.e, next.s) < 1) ed.push([q.e, q.e, "\n" + outer.trimEnd()]);
    this.cut(ed);
    this.a = this.snap(this.a); this.f = this.snap(this.f);
  }

  /* ---- lists ---- */

  constant(list) { return list.kids.length > 1 && parseInt(list.kids[0].marker) === parseInt(list.kids[1].marker); }
  // an ordered list's numbers, one after another
  renumber(list) {
    if (!list.ordered || this.constant(list) && list.kids.length > 2 && parseInt(list.kids[2].marker) === list.start) return;
    const ed = [];
    list.kids.forEach((it, i) => {
      const m = list.start + i + it.marker.slice(-1);
      if (m === it.marker) return;
      ed.push([it.mark, it.mark + it.marker.length, m]);
      if (m.length !== it.marker.length) ed.push(...this.shift(it, m.length - it.marker.length, { parent: list.parent, type: "list" }));
    });
    if (ed.length) this.cut(ed);
  }
  // the items the selection touches, the outermost of one list
  items() {
    const A = this.item(this.leafAt(this.lo)), B = this.item(this.leafAt(this.hi));
    if (!A || !B) return A && this.a === this.f ? [A] : [];
    for (let x = A; x; x = this.item(x.parent)) for (let y = B; y; y = this.item(y.parent)) if (x.parent === y.parent) return x.parent.kids.slice(x.index, y.index + 1);
    return [];
  }
  /** Tab in a list: under the item above. */
  indent() {
    const its = this.items(), prev = its[0]?.parent.kids[its[0].index - 1];
    if (!prev) return false;
    const by = prev.w - its[0].col, ed = [], list = its[0].parent, o = { parent: list.parent, type: "list" };
    for (const it of its) ed.push([it.mark, it.mark, " ".repeat(by)], ...this.shift(it, by, o));
    // (the numbers of a list it starts, or goes on with)
    const sub = prev.kids[prev.kids.length - 1];
    if (list.ordered && !(sub?.type === "list")) ed.push([its[0].mark, its[0].mark + its[0].marker.length, "1" + its[0].marker.slice(-1)]);
    const merged = ed.filter((e) => !(e[0] === its[0].mark && e[1] === e[0]));
    if (merged.length < ed.length && ed.some((e) => e[0] === its[0].mark && e[1] > e[0])) { const r = merged.find((e) => e[0] === its[0].mark); r[2] = " ".repeat(by) + r[2]; this.cut(merged); } else this.cut(ed);
    this.number();
    return true;
  }
  /** Shift+Tab: out of the item it is under. */
  outdent() {
    const its = this.items(), list = its[0]?.parent, outer = list?.parent;
    if (outer?.type !== "item") return false;
    const by = its[0].col + (outer.w - outer.col), ed = [], o = { parent: outer.parent.parent, type: "list" };
    const T = this.T, pre = this.prefix(outer.parent);
    for (const it of its) {
      const ls = this.lineStart(it.mark), i = Math.min(ls + pre.length, it.mark), from = Math.min(i + outer.col, it.mark);
      ed.push([from, it.mark, ""], ...this.shift(it, -by, o));
    }
    // (the outer list is of another kind: its marker)
    const kind = outer.parent.ordered;
    for (const it of its) if (kind !== list.ordered || (!kind && it.marker !== outer.marker)) {
      const m = kind ? "1" + outer.marker.slice(-1) : outer.marker;
      const e = ed.find((x) => x[1] === it.mark);
      e[1] = it.mark + it.marker.length; e[2] = m;
    }
    // (what follows it in its list goes under it: at least as deep as its text)
    const last = its[its.length - 1], need = outer.col + (last.w - last.col) - (list.kids[last.index + 1] ? list.kids[last.index + 1].col + outer.w : 1e9);
    if (need > 0) for (const it of list.kids.slice(last.index + 1)) ed.push([it.mark, it.mark, " ".repeat(need)], ...this.shift(it, need, o));
    this.cut(ed);
    this.number();
    return true;
  }
  number() {
    const it = this.item(this.leafAt(this.a));
    if (!it) return;
    this.renumber(it.parent);
    const now = this.item(this.leafAt(this.a)), up = now && this.item(now.parent);
    if (up) this.renumber(up.parent);
    const first = this.item(this.leafAt(this.a))?.kids.find((k) => k.type === "list" && k.ordered);
    if (first && first.start !== 1) { const it0 = first.kids[0], m = "1" + it0.marker.slice(-1); if (m.length === it0.marker.length) this.cut([[it0.mark, it0.mark + it0.marker.length, m]]); const l = this.item(this.leafAt(this.a))?.kids.find((k) => k.type === "list"); if (l) this.renumber(l); }
  }
  // blank lines between a list's items (true), none (false), or null: no list of two items here
  spaced() {
    const list = this.items()[0]?.parent;
    return list?.kids[1] ? list.kids.some((it, i) => i && this.T.slice(list.kids[i - 1].e, it.s).split("\n").length > 2) : null;
  }
  /** The other way. */
  space() {
    const was = this.spaced(), list = this.items()[0]?.parent;
    if (was === null) return false;
    const pre = this.prefix(list).trimEnd();
    this.cut(list.kids.slice(1).map((it, i) => [list.kids[i].e, this.lineStart(it.s), was ? "\n" : `\n${pre}\n`]));
    return true;
  }
  /** An item (or, outside lists, a block) up or down past its neighbour, with all that is under it. */
  move(dir) {
    let its = this.items(), n, m;
    if (its.length) { n = its[0]; m = its[its.length - 1]; }
    else { n = this.top(this.leafAt(this.lo)); m = this.top(this.leafAt(this.hi)); }
    const kids = n.parent.kids;
    let o = kids[dir < 0 ? n.index - 1 : m.index + 1];
    while (o?.empty) o = kids[o.index + dir];
    if (!o) return false;
    const [x, y] = dir < 0 ? [[o.s, o.e], [n.s, m.e]] : [[n.s, m.e], [o.s, o.e]], T = this.T;
    const X = T.slice(...x), Y = T.slice(...y), mid = T.slice(x[1], y[0]);
    const d = dir < 0 ? x[0] - y[0] : Y.length + mid.length, a = this.a + d, f = this.f + d;
    this.T = T.slice(0, x[0]) + Y + mid + X + T.slice(y[1]);
    this.a = a; this.f = f;
    const it = this.item(this.leafAt(this.a));
    if (its.length && it?.parent.ordered) { const st = Math.min(...it.parent.kids.map((k) => parseInt(k.marker))); it.parent.start = st; this.renumber(it.parent); }
    return true;
  }
  check(at) { const T = this.T, i = T.indexOf("[", at); this.cut([[i + 1, i + 2, T[i + 1] === " " ? "x" : " "]]); }

  /* ---- styles ---- */

  // what is selected in each leaf, spaces at the ends left out
  spans(includeCode = false) {
    const o = [];
    for (let i = this.leafAt(this.lo).leaf; i <= this.leafAt(this.hi).leaf; i++) {
      const L = this.leaves[i];
      if (!texty(L) && !(includeCode && L.type === "code")) continue;
      let s = Math.max(this.lo, this.cs(L)), e = Math.min(this.hi, this.ce(L));
      while (s < e && /\s/.test(this.T[s])) s++;
      while (e > s && /\s/.test(this.T[e - 1])) e--;
      if (e > s) o.push([L, s, e]);
    }
    return o;
  }
  has(tag) {
    if (this.a === this.f) { const on = this.marksAt(this.a).some((m) => m.tag === tag), w = this.pend?.at === this.a && (this.pend.wrap?.includes(TAGS[tag]) || this.pend.close?.includes(TAGS[tag])); return on || !!w; }
    return this.allMarked(tag, this.spans(true));
  }
  // The menu counts code blocks as unmarked. A toggle only considers the spans it can change.
  allMarked(tag, spans) {
    // In source view a selection can cover just the delimiters of a mark.
    let seen = false;
    for (const [L, s, e] of spans) {
      if (L.type === "code") return false;
      for (const r of this.runs(L)) {
        if (r.k === "nl" || r.e <= s || r.s >= e) continue;
        if (r.k === "t" && !this.T.slice(Math.max(s, r.s), Math.min(e, r.e)).trim()) continue;
        if (!r.marks.some((m) => m.tag === tag)) return false;
        seen = true;
      }
    }
    return seen;
  }
  toggle(tag) {
    this.fill();
    const d = TAGS[tag];
    if (this.a === this.f) {
      const p = this.a, L = this.leafAt(p);
      if (!texty(L)) return;
      if (this.pend?.at === p) {
        const w = this.pend.wrap ?? [];
        if (this.pend.close?.includes(d)) { this.pend = null; return; }
        const nw = w.includes(d) ? w.filter((x) => x !== d) : [...w, d];
        this.pend = nw.length ? { at: p, wrap: nw } : null;
        return;
      }
      const m = this.marksAt(p, L).find((x) => x.tag === tag);
      if (!m) { this.pend = { at: p, wrap: [d] }; return; }
      if (p === m.cs) { this.a = this.f = m.e; return; }
      if (p === m.os) { this.a = this.f = m.s; return; }
      return this.cut([[m.s, m.os, ""], [m.cs, m.e, ""]]); // (in the middle of a bold word: the word plain)
    }
    this.wrap(tag, d, this.allMarked(tag, this.spans()));
  }
  // what is selected put in a mark that starts with d, or taken out of the marks of that kind
  wrap(tag, d, off) {
    const sp = this.spans().reverse(), a = this.a, f = this.f, end = d && shut(d);
    if (!sp.length) return;
    // (from the last leaf back, so the earlier offsets hold; the selection is kept by counting visible text)
    const at = [this.where(Math.min(a, f)), this.where(Math.max(a, f))];
    for (const [L, s0, e0] of sp) {
      let s = s0, e = e0;
      const marks = [], walk = (ns) => { for (const n of ns) if (n.t === "mark") { marks.push(n); walk(n.kids); } };
      walk(this.inl(L));
      [s, e] = whole(off ? marks.filter((m) => m.tag !== tag) : marks, s, e);
      if (s >= e) continue;
      const ed = [], mine = marks.filter((m) => m.tag === tag && m.e > s && m.s < e);
      if (off) for (const m of mine) {
        const o = this.T.slice(m.s, m.os), c = this.T.slice(m.cs, m.e);
        let x = s, y = e;
        while (/\s/.test(this.T[x - 1]) && x > m.os) x--;
        while (/\s/.test(this.T[y]) && y < m.cs) y++;
        if (x > m.os) ed.unshift([x, x, c]); else ed.push([m.s, m.os, ""]);
        if (y < m.cs) ed.push([y, y, o]); else ed.push([m.cs, m.e, ""]);
      } else {
        for (const m of marks) if (m.tag === tag && m.s >= s && m.e <= e) ed.push([m.s, m.os, ""], [m.cs, m.e, ""]);
        ed.push([s, s, d], [e, e, end]);
      }
      const old = this.T, was = this.plain(L);
      this.put(ed);
      const now = this.leaves[L.leaf];
      if (now && this.plain(now) !== was && !off && tag !== "code" && d[0] !== "<") { // (Markdown can't mark this: HTML can)
        this.T = old;
        this.put(ed.map(([x, y, t], i) => t === d ? [x, y, i === ed.length - 1 ? `</${tag}>` : `<${tag}>`] : [x, y, t]));
        const now = this.leaves[L.leaf];
        if (!now || this.plain(now) !== was) this.T = old; // (nor can HTML: left as it is)
      } else if (now && this.plain(now) !== was) this.T = old;
    }
    const x = this.find(at[0], false), y = this.find(at[1], true);
    [this.a, this.f] = a < f ? [x, y] : [y, x];
    this.pend = null;
  }
  /** The colour of what is selected, or typed next (null: none). */
  colour(c) {
    const d = c && `<span style="color: ${c}">`, p = this.a, mine = (m) => m.tag === "color";
    if (p !== this.f) { this.wrap("color", "", true); if (d) this.wrap("color", d, false); return; }
    this.fill();
    const L = this.leafAt(this.a);
    if (!texty(L)) return;
    const m = this.marksAt(p, L).findLast(mine);
    if (m && p > m.os && p < m.cs) return this.cut(d && this.T.slice(m.cs, m.e) === "</span>" ? [[m.s, m.os, d]] : [[m.s, m.os, ""], [m.cs, m.e, ""]]);
    const w = (this.pend?.at === p && this.pend.wrap || []).filter((x) => !x.startsWith("<span"));
    if (m) this.a = this.f = p === m.cs ? m.e : m.s;
    if (d) w.push(d);
    this.pend = w.length ? { at: this.a, wrap: w } : null;
  }
  colourAt() { const p = this.pend?.at === this.a && this.pend.wrap?.find((x) => x.startsWith("<span")); return p ? /(?:^|[;"'\s])color:\s*([^;"']+)/i.exec(p)?.[1].trim() ?? null : this.marksAt(this.f).findLast((m) => m.tag === "color")?.color ?? null; }
  // (edits with several at one place, in the order given: outer markers first at an end's right, last at its left)
  put(ed) {
    const ds = ed.map((x, i) => [...x, i]).sort((x, y) => x[0] - y[0] || (x[1] - x[0] === 0 ? 0 : 1) - (y[1] - y[0] === 0 ? 0 : 1) || x[3] - y[3]);
    let out = "", at = 0;
    for (const [s, e, t] of ds) { out += this.T.slice(at, s) + t; at = Math.max(at, e); }
    this.T = out + this.T.slice(at);
  }
  /** The leaf's visible text. */
  plain(L) { return this.runs(L).map((r) => r.k === "t" ? this.T.slice(r.s, r.e) : r.k === "x" ? r.n.text : r.k === "nl" ? "\n" : "\ufffc").join(""); }
  // a place as (leaf, visible characters before it), and back
  where(p) {
    const L = this.leafAt(p);
    let n = 0;
    for (const r of this.runs(L)) { if (r.s >= p) break; n += r.k === "t" ? Math.min(p, r.e) - r.s : r.k === "x" ? r.n.text.length : 1; }
    return [L.leaf, n];
  }
  find([i, n]: number[], end) {
    const L = this.leaves[Math.min(i, this.leaves.length - 1)];
    for (const r of this.runs(L)) {
      const w = r.k === "t" ? r.e - r.s : r.k === "x" ? r.n.text.length : 1;
      if (end ? n <= w : n < w) return r.k === "t" ? r.s + n : n ? r.e : r.s;
      n -= w;
    }
    return this.ce(L);
  }
  link(href) {
    if (href) this.fill();
    const { a: p, f } = this, m = this.marksAt(this.f).find((x) => x.tag === "a");
    if (m) { // (an address given: changed; none: the text alone)
      if (m.auto) return;
      return this.cut(href ? [[m.cs, m.e, `](${dest(href)}${m.title ? " " + m.title : ""})`]] : [[m.s, m.os, ""], [m.cs, m.e, ""]]);
    }
    if (!href) return;
    const [sp] = this.spans(), L = this.leafAt(this.lo);
    if (!sp) { if (this.a === this.f && texty(L) && !this.marksAt(this.a).some(solid)) this.insert(`[${href}](${dest(href)})`); return; }
    const marks = [], walk = (ns) => { for (const n of ns) if (n.t === "mark") { marks.push(n); walk(n.kids); } };
    walk(this.inl(sp[0]));
    const [s, e] = whole(marks, sp[1], sp[2]), T = this.T, was = this.plain(sp[0]);
    if (s >= e) return;
    // (no link in a link: those in it go)
    this.cut([[s, s, "["], ...marks.filter((m) => m.tag === "a" && !m.auto && m.s >= s && m.e <= e).flatMap((m) => [[m.s, m.os, ""], [m.cs, m.e, ""]]), [e, e, `](${dest(href)})`]]);
    if (this.plain(this.leaves[sp[0].leaf]) !== was) { this.T = T; this.a = p; this.f = f; return; } // (it can't be one: left as it is)
    this.a = this.f = this.snap(this.hi);
  }

  /** Does `k`: a mark (strong, em, del, code, u), a color `c` (null: none), a formula, space between list items, or a
   *  kind of block. */
  act(k, c?: string | null) {
    if (TAGS[k]) this.toggle(k);
    else if (k === "color") this.colour(c);
    else if (k === "space") this.space();
    else if (k === "math") { this.fill(); const t = this.a !== this.f ? this.T.slice(this.lo, this.hi) : "x"; this.erase(); const p = this.a; this.cut([[p, p, `$${t}$`]]); this.a = p + 1; this.f = p + 1 + t.length; }
    else this.block(k === "block" ? "code" : k);
  }
  /** The same in the source, where the caret can be anywhere (beside a marker, on an empty line) and there is no style of
   *  what is typed next: with nothing selected the marks themselves are put in, the caret between them. */
  actRaw(k, c?: string | null) {
    this.pend = this.slot = this.born = this.rule = null;
    const back = this.f < this.a, some = this.a !== this.f, T = this.T;
    let s = this.lo, e = this.hi;
    while (some && s < e && /\s/.test(T[s])) s++;
    while (e > s && /\s/.test(T[e - 1])) e--;
    if (some && s === e) return; // (spaces only)
    const put = (x, y, t, a, f = a) => { this.T = T.slice(0, x) + t + T.slice(y); this.a = a; this.f = f; };
    if (k === "space") return void this.space();
    if (k === "math") { const t = T.slice(s, e) || "x"; return put(s, e, `$${t}$`, s + 1, s + 1 + t.length); }
    if (k === "link" && !some && !this.marksAt(s).some((m) => m.tag === "a")) return c ? put(s, s, `[${c}](${dest(c)})`, s + c.length + dest(c).length + 4) : undefined;
    const tag = TAGS[k];
    if (!some && (tag || k === "color")) {
      const [l, r] = k === "color" ? [/<span style="color: [^<>"]*">$/.exec(T.slice(0, s))?.[0], "</span>"] : [tag, shut(tag)], n = l?.length ?? 0;
      const stars = (d) => { let i = 0; while (T[d < 0 ? s - 1 - i : s + i] === "*") i++; return i; }, x = stars(-1), y = stars(1);
      // (marks with nothing between them yet)
      if (k === "em" ? x % 2 && y % 2 : k === "strong" ? x > 1 && y > 1 : l && T.slice(s - n, s) === l && T.startsWith(r, s) && !(k === "code" && T[s - 2] === "`"))
        return k === "color" && c ? put(s - n, s, `<span style="color: ${c}">`, s - n + 22 + c.length) : put(s - n, s + r.length, "", s - n);
      const L = this.leafAt(s), here = s >= L.s && s <= L.e;
      // (a line of nothing but marks, "****", reads as a rule or a fence until something is between them)
      if (here && !texty(L) && !/^\s*[*~]+\s*$/.test(T.slice(this.lineStart(s), this.lineEnd(s)))) return;
      const on = here ? this.marksAt(s, L) : [], m = on.findLast((m) => m.tag === k);
      if (m) {
        if (k !== "color" || !c) return s === m.cs && k !== "color" ? void (this.a = this.f = m.e) : this.cut([[m.s, m.os, ""], [m.cs, m.e, ""]]);
        if (T.slice(m.cs, m.e) === "</span>") return this.cut([[m.s, m.os, `<span style="color: ${c}">`]]);
      }
      if (on.some(solid) || (k === "color" && !c)) return;
      const d = k === "color" ? `<span style="color: ${c}">` : tag;
      return put(s, s, d + r, s + d.length);
    }
    const at = this.lineStart(s), lead = { h2: "## ", bullet: "- ", number: "1. ", task: "- [ ] ", quote: "> " }[k];
    if (!some && !tag && k !== "link" && !T.slice(at, this.lineEnd(s)).trim()) return k === "block" ? put(at, this.lineEnd(s), "```\n\n```", at + 4) : lead && put(at, this.lineEnd(s), lead, at + lead.length);
    this.set(back ? e : s, back ? s : e);
    if (some && this.a === this.f) return; // (markers only)
    if (k === "link") this.link(c); else this.act(k, c);
    this.pend = null;
  }

  /** Every block the selection touches made a paragraph, h1..h6, quote, bullet, number, task or code. */
  block(kind) {
    this.fill();
    const tops = () => { const x = this.leafAt(this.lo).leaf, y = this.leafAt(this.hi).leaf; return this.leaves.slice(x, y + 1); };
    const ls = tops();
    const L = ls[0];
    if (kind === "quote") {
      let q = L; while (q && q.type !== "quote") q = q.parent;
      if (q) return this.unquote(q);
      const A = this.top(L), B = this.top(ls[ls.length - 1]), ed = [];
      for (let i = A.s; i <= B.e;) { ed.push([i, i, this.T[i] === "\n" ? ">" : "> "]); const j = this.T.indexOf("\n", i); if (j < 0 || j >= B.e) break; i = j + 1; }
      this.fence(A, B, ed);
      this.cut(ed);
      return void (this.a = this.snap(this.a), this.f = this.snap(this.f));
    }
    if (kind === "code") {
      if (L.type === "code" && L.fence) { const t = L.segs.map(([s, e]) => this.T.slice(s, e)).join("\n" + this.prefix({ parent: L.parent })); return this.replaceBlock(L, t); }
      const A = L.parent.type === "doc" ? L : this.top(L), B = this.top(ls[ls.length - 1]);
      const t = this.T.slice(A.s, B.e), f = "`".repeat(Math.max(3, ...[...t.matchAll(/`{3,}/g)].map((m) => m[0].length + 1)));
      const ed = [[A.s, A.s, f + "\n"], [B.e, B.e, "\n" + f]];
      const a = this.a + f.length + 1, b = this.f + f.length + 1;
      this.fence(A, B, ed);
      const more = ed.length > 2 ? 1 : 0;
      this.T = this.T.slice(0, A.s) + (ed[2]?.[0] < A.s ? "\n" : "") + f + "\n" + t + "\n" + f + (ed.some((x) => x[0] === B.e && x[2] === "\n") ? "\n" : "") + this.T.slice(B.e);
      const d = more && ed[2]?.[0] < A.s ? 1 : 0;
      return void (this.a = this.snap(a + d), this.f = this.snap(b + d));
    }
    const list = { bullet: "- ", number: "1. ", task: "- [ ] " }[kind];
    const its = this.items();
    if (its.length && (list || kind === "p")) {
      const same = its.every((it) => kind === "number" ? it.parent.ordered : !it.parent.ordered && (it.task !== undefined) === (kind === "task"));
      if (same || kind === "p") {
        // (from the last one back, each found again by its first leaf)
        const at = its.map((it) => { let L: any = it, d = 0; while (L.kids) { L = L.kids[0]; if (L.type === "item") d++; } return [L.leaf, d]; }).reverse();
        for (const [k, d] of at) { let it = this.item(this.leaves[k]); for (let i = d; i--;) it = this.item(it.parent); this.unwrapItem(it); }
        return;
      }
      const ed = [], o = { parent: its[0].parent.parent, type: "list" };
      const all = kind === "task" || its[0].task !== undefined ? its : its[0].parent.kids;
      all.forEach((it, i) => {
        const mk = kind === "number" ? i + 1 + "." : "-", to = it.task !== undefined ? it.task + 4 : it.mark + it.marker.length + 1;
        ed.push([it.mark, Math.min(to, this.lineEnd(it.mark)), mk + " " + (kind === "task" ? "[ ] " : "")], ...this.shift(it, it.col + mk.length + 1 - it.w, o));
      });
      this.cut(ed);
      return void (this.a = this.snap(this.a), this.f = this.snap(this.f));
    }
    // paragraphs and headings, one by one, from the last
    const ps = ls.filter((x) => flows(x)), lead = kind[0] === "h" ? "#".repeat(+kind[1]) + " " : list ?? "";
    const same = ps.every((x) => x.type === "h" && "h" + x.level === kind), ids = ps.map((x) => x.leaf).reverse();
    for (const id of ids) {
      let x = this.leaves[id];
      if (x.type === "h") { this.plainHeading(x); x = this.leaves[id]; }
      // (an empty heading at the end leaves nothing there to change: its new marker goes in where the caret is)
      if (!x) { if (lead && !same) { const p = this.a; this.cut([[p, p, lead]]); this.a = this.f = p + lead.length; } continue; }
      if (!lead || same) continue;
      const ed = [], cs = this.cs(x), pre = this.prefix(x);
      ed.push([cs, cs, kind === "number" ? ids.length - ids.indexOf(id) + ". " : lead]);
      if (kind[0] === "h") for (let k = 1; k < x.segs.length; k++) ed.push([x.segs[k - 1][1], x.segs[k][0], " "]);
      else for (let k = 1; k < x.segs.length; k++) ed.push([x.segs[k][0], x.segs[k][0], kind === "number" ? "   " : "  "]);
      // (items one after another, without the blank line the paragraphs had)
      const nx = this.leaves[id + 1];
      if (list && ids.includes(id + 1) && nx) ed.push([x.e, this.item(nx)?.s ?? nx.s, "\n" + pre]);
      this.cut(ed);
      if (cs === this.a) this.a += ed[0][2].length;
      if (cs === this.f) this.f += ed[0][2].length;
    }
    this.a = this.snap(this.a); this.f = this.snap(this.f);
  }
  // (blank lines around blocks A..B where there are none)
  fence(A, B, ed) {
    const k = A.parent.kids, prev = k[A.index - 1], next = k[B.index + 1];
    if (prev && this.T.slice(prev.e, A.s).split("\n").length < 3) ed.push([A.s - 1, A.s - 1, "\n"]);
    if (next && this.T.slice(B.e, next.s).split("\n").length < 3) ed.push([B.e, B.e, "\n"]);
  }

  /* ---- pasting ---- */

  /** Markdown put in at the caret: in the line if it is one line, as blocks of its own if it is blocks. */
  paste(md, own = false) { // (`own`: a paragraph of its own, whatever it is)
    this.fill();
    md = md.replace(/\r\n?/g, "\n").replace(/\u0000/g, "");
    if (this.a !== this.f) this.erase();
    this.pend = null;
    const L = this.leafAt(this.a), pre = this.prefix(L);
    if (L.type === "code") return this.insertCode(L, md);
    if (flows(L)) md = closed(md);
    if (!md.includes("\n") && !(own && flows(L)) && !(BLOCK.test(md) && !L.empty)) return this.insert(md);
    md = trimLines(md);
    if (!md) return;
    if (!flows(L)) return this.insert(md);
    const blocky = own || BLOCK.test(md) || /\n[ \t]*\n/.test(md) || /\n[ \t]*(?:```|~~~|\$\$|#{1,6} |[-*+] |>)/.test(md);
    const put = md.replace(/\n/g, "\n" + pre);
    if (!blocky) return this.cut([[this.a, this.a, put]], this.a + put.length);
    const sep = "\n" + pre.trimEnd() + "\n" + pre, p = this.a, head = p === this.cs(L), tail = p === this.ce(L);
    // (beside a heading, not in it: above it from its start, below all of it from its end)
    if (own && L.type === "h" && head && !tail) return this.cut([[L.s, L.s, put + sep]], L.s + put.length);
    if (own && L.type === "h" && tail) return this.cut([[L.e, L.e, sep + put + (L.parent.kids[L.index + 1] && !/^\n[ \t>]*\n/.test(this.T.slice(L.e)) ? "\n" + pre.trimEnd() : "")]], L.e + sep.length + put.length);
    const li = head && L.empty && L.parent.type === "item" && /^[ \t]*(?:[-*+]|\d+[.)]) /.test(md);
    if (li) { // (items pasted in an empty item: in its place)
      const it = L.parent, at = it.mark;
      const t = md.replace(/\n/g, "\n" + this.prefix(it.parent));
      return this.cut([[at, L.e, t]], at + t.length), void (this.a = this.f = this.snap(this.a));
    }
    const s = head ? "" : sep, e = tail ? "" : sep;
    const at = head ? { s: p, e: p, open: "", close: "" } : tail ? { s: p - /[ \t]*$/.exec(this.T.slice(this.segOf(L, p)[0], p))[0].length, e: p, open: "", close: "" } : this.split(p, L);
    const nx = L.parent.kids[L.index + 1], gap = nx ? this.T.slice(L.e, nx.s).split("\n").length - 2 : 1;
    const ins = at.close + s + put + (tail && gap < 1 ? "\n" + pre.trimEnd() : "") + e + at.open;
    this.cut([[at.s, at.e, ins]], at.s + at.close.length + s.length + put.length);
    this.a = this.f = this.snap(this.a);
  }
  /** Text put in as a fenced block. */
  pasteCode(text, lang = "") {
    text = trimLines(text.replace(/\r\n?/g, "\n"), true);
    if (this.leafAt(this.lo).type === "code") return this.paste(text);
    const f = "`".repeat(Math.max(3, ...[...text.matchAll(/`{3,}/g)].map((m) => m[0].length + 1)));
    this.paste(f + lang + "\n" + text + "\n" + f);
    const L = this.leafAt(this.a);
    if (L.type === "code" && L.fence && !this.doc.kids[this.top(L).index + 1]) this.paragraphAfter(this.leafAt(L.s));
  }

  /* ---- the caret by keys ---- */

  /** One place left or right (d = -1, 1). */
  step(p, d) {
    const L = this.leafAt(p), rs = this.runs(L), T = this.T;
    if (L.type !== "hr" && (d > 0 ? p < this.ce(L) || rs.some((r) => r.marks.some((m) => p < m.e)) : p > this.cs(L))) {
      if (d > 0) {
        // (inline code's edges are places of their own: inside, then outside)
        const m = this.marksAt(p, L).findLast((x) => x.tag === "code");
        if (m && p === m.cs) return m.e;
        const r = rs.find((r) => r.e > p);
        if (r) {
          const c = r.marks.findLast((x) => x.tag === "code");
          if (c && p <= c.s && r.s === c.os) return p === c.s || this.gap(L, p, c.s) ? c.os : c.s;
          const q = Math.max(p, r.s);
          if (r.k === "t" || r.k === "math") return q + this.first(T.slice(q, r.e));
          return r.e;
        }
      } else {
        const m = this.marksAt(p, L).findLast((x) => x.tag === "code");
        if (m && p === m.os && m.s > this.cs(L)) return m.s;
        const r = rs.findLast((r) => r.s < p);
        if (r) {
          const c = r.marks.findLast((x) => x.tag === "code");
          if (c && p >= c.e && r.e === c.cs) return c.cs;
          const q = Math.min(p, r.e);
          if (r.k === "t" || r.k === "math") return q - this.last(T.slice(r.s, q));
          return r.s;
        }
      }
    }
    const N = this.leaves[L.leaf + d];
    // (at the end of all, in bold or a colour: out of it)
    return N ? (d > 0 ? this.cs(N) : this.ce(N)) : d > 0 ? Math.max(p, ...this.marksAt(p, L).filter((m) => p === m.cs).map((m) => m.e)) : p;
  }
  // (nothing to see between p and q)
  gap(L, p, q) { return !this.runs(L).some((r) => r.s >= p && r.e <= q); }

  /** The Markdown of what is selected. */
  copied() {
    const a = this.lo, b = this.hi, A = this.leafAt(a), B = this.leafAt(b), T = this.T;
    if (A === B && !(a <= this.cs(A) && b >= this.ce(A) && A.type !== "p")) {
      if (!texty(A)) return T.slice(a, b);
      // (inside one paragraph: the marks it is in, whole, if it is all of them)
      let s = a, e = b;
      for (const r of this.runs(A)) for (const m of r.marks) if (a <= m.os && b >= m.cs) { s = Math.min(s, m.s); e = Math.max(e, m.e); }
      return T.slice(s, e);
    }
    if (A === B && A.type === "cell") return T.slice(a, b);
    const s = a <= this.cs(A) ? this.lineStart(A.s) : a, e = b >= this.ce(B) ? B.e : b;
    // (whole rows of a table, with nothing in the cells, or the parts of them, that aren't selected)
    const ed = [], from = A.type === "cell" ? this.lineStart(A.s) : s, to = B.type === "cell" ? this.lineEnd(B.e) : e;
    if (A.type === "cell") for (const c of A.parent.kids.slice(0, A.index + 1)) ed.push(...this.cuts(c, this.cs(c), c === A ? a : this.ce(c)).list);
    if (B.type === "cell") for (const c of B.parent.kids.slice(B.index)) ed.push(...this.cuts(c, c === B ? b : this.cs(c), this.ce(c)).list);
    let o = "", i = from;
    for (const [x, y, t] of ed.sort((x, y) => x[0] - y[0] || x[1] - y[1])) { o += T.slice(i, x) + t; i = y; }
    return o + T.slice(i, to);
  }
  /** A picture's width set (it becomes an <img>, the way Markdown keeps one). */
  resize(n, width) {
    const T = this.T, raw = T.slice(n.s, n.e);
    const q = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
    if (!n.html) return this.cut([[n.s, n.e, `<img src="${q(n.src)}" alt="${q(n.alt)}"${n.title ? ` title="${q(n.title.slice(1, -1).replace(/\\([!-/:-@[-`{-~])/g, "$1"))}"` : ""} width="${width}">`]]);
    const w = attr(raw, "width"), t = w === null ? raw.replace(/\s*\/?>$/, ` width="${width}">`) : raw.replace(/(\swidth\s*=\s*)("[^"]*"|'[^']*'|[^\s"'=<>`]+)/i, `$1"${width}"`);
    this.cut([[n.s, n.e, t]]);
  }
}
// (a text without the empty lines at its end, and at its start; a pattern like \n+$ takes for ever on a long run of them)
function trimLines(t, end?: boolean) {
  let s = 0, e = t.length;
  while (e > s && t[e - 1] === "\n") e--;
  while (!end && s < e && t[s] === "\n") s++;
  return t.slice(s, e);
}
// (code, a bare address, a name: nothing in it can be bold or a link)
const solid = (m) => m.tag === "code" || m.auto;
// (from s to e, with no mark cut in two: a mark is in it, or it is in the mark's text)
function whole(marks, s, e) {
  for (const m of marks) { if (s >= m.cs && s < m.e) s = m.e; if (e <= m.os && e > m.s) e = m.s; }
  for (let again = true; again && s < e;) {
    again = false;
    for (const m of marks) {
      if (e <= m.s || s >= m.e || (s <= m.s && e >= m.e) || (!solid(m) && s >= m.os && e <= m.cs && !(s === m.os && e === m.cs))) continue;
      s = Math.min(s, m.s); e = Math.max(e, m.e); again = true;
    }
  }
  return [s, e];
}
// (a code block pasted without its end gets one: or it would take in all that follows)
function closed(md) {
  let open = null;
  for (const l of md.split("\n")) {
    const t = l.trim(), m = FENCE.exec(t);
    if (!open) { if (m) open = [m[1], /^\s*/.exec(l)[0]]; } else if (t.length >= open[0].length && t === open[0][0].repeat(t.length)) open = null;
  }
  return open ? `${trimLines(md, true)}\n${open[1]}${open[0]}` : md;
}
const dest = (h) => (/[\s()<>]/.test(h) ? `<${h.replace(/[<>\\\n]/g, encodeURIComponent)}>` : h);
