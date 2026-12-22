import test from "node:test";
import assert from "node:assert/strict";
import { Lexer, Marked } from "marked";
import { decodeHTMLAttribute } from "entities/decode";
import { mathExtension, render } from "../web/markdown";
import { MathScan, type Source } from "../web/markdown-scan";
import { decodePath, readmePath } from "../web/share-client/readme-path";
import { ghPath } from "../web/gh/source";

// web/markdown-scan.ts: the equations of a Markdown text, as JupyterLab 4.6.7 reads them, found in work linear in the
// text whatever is repeated in it. The work is counted, not timed: every character read of the text (one at a time, by
// indexOf, by slice, or all of it by a regular expression, which must make a string of it) and every access to a table.

const ops = { n: 0, max: () => Infinity };
// (too much is stopped at once: the test ends, whatever a scan would do)
class TooMuch extends Error {}
const tick = (n: number) => { ops.n += n; if (ops.n > ops.max()) throw new TooMuch(`${ops.n} operations`); };
class Counted {
  constructor(private readonly s: string) {}
  get length() { return this.s.length; }
  charCodeAt(i: number) { tick(1); return this.s.charCodeAt(i); }
  indexOf(q: string, from = 0) { const at = this.s.indexOf(q, from); tick((at < 0 ? this.s.length : at) - from + q.length); return at; }
  slice(a?: number, b?: number) { const r = this.s.slice(a, b); tick(r.length); return r; }
  toString() { tick(this.s.length); return this.s; }
}
const LIMIT = 250;
const counted = (s: string) => new Counted(s) as unknown as Source;
/** The entries of every table made since it was set to 0. */
let entries = 0;
/** `f` run with every table it makes (a typed array) counting its entries, its reads and writes, and what fill() and set() write. */
function withTables<T>(f: () => T): T {
  const names = ["Int32Array", "Uint16Array", "Uint8Array"] as const, was = names.map((n) => globalThis[n]);
  const make = (A: any) => new Proxy(A, { construct: (_, args) => (entries += typeof args[0] === "number" ? args[0] : args[0].length, new Proxy(new A(...args), {
    get(t, k, r) { if (k === "fill") return (v: number) => { tick(t.length); t.fill(v); return r; }; if (k === "set") return (a: ArrayLike<number>, at?: number) => t.set(a, at); tick(1); return Reflect.get(t, k); },
    set(t, k, v) { tick(1); t[k as any] = v; return true; },
  })) });
  names.forEach((n, i) => { (globalThis as any)[n] = make(was[i]); });
  try { return f(); } finally { names.forEach((n, i) => { (globalThis as any)[n] = was[i]; }); }
}
/** Numbers below n, by mulberry32. (A linear congruential one's last digits, or its product past 2 ** 53, repeat the same few
 * hundred texts.) */
const random = (seed: number) => (n: number) => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % n;
};
/** `src` rendered with the equations' extensions counted: the work, and the text Marked itself read (each text its lexer
 * takes, a quote's or a link's inside it again). */
function work(src: string): { ops: number; read: number } {
  const ext = mathExtension(counted), md = new Marked(), proto = Lexer.prototype as any, was = [proto.blockTokens, proto.inlineTokens];
  for (const e of ext.extensions as any[]) for (const k of ["start", "tokenizer"]) { const f = e[k]; e[k] = function (s: string) { return f.call(this, new Counted(s)); }; }
  md.use(ext as any);
  let read = 0;
  ["blockTokens", "inlineTokens"].forEach((k, i) => { proto[k] = function (s: string, ...rest: unknown[]) { read += s.length; return was[i].call(this, s, ...rest); }; });
  ops.n = 0;
  ops.max = () => LIMIT * read;
  // (quotes or lists nested too deep for Marked's own recursion: what was done until then counts the same; render()
  //  bounds them)
  try { withTables(() => md.parse(src)); } catch (e) { if (!(e instanceof RangeError || e instanceof TooMuch)) throw e; } finally { ops.max = () => Infinity; [proto.blockTokens, proto.inlineTokens] = was; }
  return { ops: ops.n, read };
}
const repeat = (unit: string, n: number) => unit.repeat(Math.ceil(n / unit.length));

const UNITS = ["$", "$$", "\\[", "\\]", "\\(", "\\)", "\\$", "\\\\", "\\[\\\\] ", "\\[\\\\]", "\\[a\\\\]\n", "\\(\\\\) ", "\\[ ", "\\( ", "$ ", "$$ ", "$$ a ", "$$a$$ b\n", "$$a$$\n", "$$a\\$$ ", "$$a\\$$ b\n", "\\[a\\] b\n", "\\[ a\n", "$$ a\n",
  "$$ a\n\n", "\\[ a\n\n", "a\n\n", "a\n# h\n", "*a* ", "`a` ", "$a$ ", "$a$1", "$a ", "$\\$", "$$   ", "\n   $$", "> $$ ", "\\[\\] ", "$$$$ ", "a\n$$ b "];
test("equations in Markdown: work linear in the text, for every delimiter alone, escaped, unclosed and balanced", () => {
  for (const u of UNITS) {
    const n = 10000, w = work(repeat(u, n));
    assert.ok(w.ops <= LIMIT * w.read, `${JSON.stringify(u)} to ${n} characters: ${w.ops} operations for ${w.read} characters read`);
  }
  // (nested: n openings, then n closings)
  for (const [a, b] of [["\\[", "\\]"], ["\\(", "\\)"], ["$$ ", " $$"], ["\\[\\(", "\\)\\]"]]) {
    const w = work(a.repeat(2000) + b.repeat(2000));
    assert.ok(w.ops <= LIMIT * w.read, `${a} nested in ${a}: ${w.ops} for ${w.read}`);
  }
});
test("equations in Markdown: work linear in the text, for generated units repeated", () => {
  const atoms = ["$", "\\[", "\\]", "\\(", "\\)", "\\", "a", " ", "\n", "\n\n", "1", "{", "> ", "*", "- "];
  const units = atoms.flatMap((a) => atoms.map((b) => a + b));
  const rnd = random(9161);
  for (let i = 0; i < 120; i++) units.push(Array.from({ length: 3 + rnd(3) }, () => atoms[rnd(atoms.length)]).join(""));
  for (const u of units) {
    const w = work(repeat(u, 1500));
    assert.ok(w.ops <= LIMIT * w.read, `${JSON.stringify(u)}: ${w.ops} operations for ${w.read} characters read`);
  }
});
test("equations in Markdown: a scan of a million characters reads each a few times, wherever and however often it's asked", () => {
  for (const u of UNITS) {
    const s = repeat(u, 1_000_000), n = s.length;
    ops.n = 0;
    ops.max = () => 40 * n;
    try {
      const scan = new MathScan(counted(s));
      for (let i = 0; i < n; i++) { scan.display(i); scan.inline(i); scan.nextOpening(i); if (i === 0 || s[i - 1] === "\n") scan.block(i); scan.nextBlock(i); }
    } catch (e) { if (!(e instanceof TooMuch)) throw e; } finally { ops.max = () => Infinity; }
    assert.ok(ops.n <= 40 * n, `${JSON.stringify(u)}: ${ops.n} reads for ${n} characters`);
  }
});

/** The answers of a scan, each by a plain search from its place. */
function plain(s: string) {
  const n = s.length, free = (i: number) => { let k = i; while (k > 0 && s[k - 1] === "\\") k--; return (i - k) % 2 === 0; };
  const first = (p: number, is: (i: number) => boolean) => { for (let i = p; i < n; i++) if (is(i)) return i; return n; };
  const over = (p: number) => /^[ \t]*(?:\n|$)/.test(s.slice(p)), blank = (p: number) => first(p, (i) => s[i] === "\n" && over(i + 1));
  const closed = (p: number, by: string) => { const at = first(p, (i) => s.startsWith(by, i)); return at < blank(p) && at < n ? { from: p, to: free(at) ? at : at - 1, end: at + 2 } : null; };
  const display = (p: number) => {
    if (s.startsWith("\\[", p)) return closed(p + 2, "\\]");
    if (!s.startsWith("$$", p)) return null;
    const from = p + 2, close = first(from, (i) => s.startsWith("$$", i) && free(i)), loose = first(from, (i) => s.startsWith("\\$$", i) && free(i));
    if (loose < blank(from) && close >= blank(from)) return { from, to: loose, end: loose + 3 };
    return close < n ? { from, to: close, end: close + 2 } : null;
  };
  const block = (p: number) => {
    const m = display(p + /^ {0,3}/.exec(s.slice(p))![0].length);
    return m && over(m.end) ? { ...m, end: Math.min(first(m.end, (i) => s[i] === "\n") + 1, n) } : null;
  };
  const inline = (p: number) => {
    if (s.startsWith("\\(", p)) return closed(p + 2, "\\)");
    const to = first(p + 1, (i) => s[i] === "\n" || (s[i] === "$" && free(i)));
    return s[p] === "$" && s[to] === "$" && to > p + 1 && !/\s/.test(s[p + 1] + s[to - 1]) && !/\d/.test(s[to + 1] ?? "") ? { from: p + 1, to, end: to + 1 } : null;
  };
  const or = (i: number) => (i < n ? i : -1);
  const nextOpening = (p: number) => or(first(p, (i) => free(i) && (s[i] === "$" || /^\\[([]/.test(s.slice(i, i + 2)))));
  const nextBlock = (p: number) => { const at = first(p + 1, (i) => s[i - 1] === "\n" && !!block(i)); return at <= blank(p) ? or(at) : -1; };
  return { display, inline, block, nextOpening, nextBlock };
}
test("equations in Markdown: a scan answers as a plain search from each place does, in whatever order it's asked", () => {
  const atoms = ["$", "$$", "\\", "\\[", "\\]", "\\(", "\\)", "\\\\", "\\$", "\n", "\n\n", " ", "\t", "   $$", "a", "1", "\r\n"];
  const rnd = random(1);
  const texts = new Set<string>();
  for (let k = 0; k < 6000; k++) {
    const s = Array.from({ length: rnd(16) }, () => atoms[rnd(atoms.length)]).join(""), scan = new MathScan(s) as any, by = plain(s) as any;
    texts.add(s);
    const places = Array.from({ length: s.length + 1 }, (_, i) => i);
    if (k % 2) places.reverse();
    for (const p of places) for (const ask of ["display", "inline", "block", "nextOpening", "nextBlock"]) assert.deepEqual(scan[ask](p), by[ask](p), `${ask} at ${p} of ${JSON.stringify(s)}`);
  }
  assert.ok(texts.size > 5000, `${texts.size} different texts`);
});

test("equations in Markdown: quotes in quotes are scanned where an equation can start, not at each level", () => {
  const ext = mathExtension((s) => { scanned.push(s.length); return s; }), scanned: number[] = [], md = new Marked();
  md.use(ext as any);
  for (const deep of ["> ".repeat(300) + "x $a$", "> - ".repeat(150) + "$$a$$"]) {
    scanned.length = 0;
    assert.deepEqual(texOf(md.parse(deep) as string), ["a"]);
    assert.ok(scanned.length <= 6, `${scanned.length} texts read for one equation`);
  }
  // (none in the text: Marked's lexer as it is, so lists nest as deep as they did)
  const proto = Lexer.prototype as any, was = proto.blockTokens, own: boolean[] = [];
  proto.blockTokens = function (...a: unknown[]) { own.push(Object.hasOwn(this, "blockTokens")); return was.apply(this, a); };
  try {
    render("- a\n\n  1 + 1");
    assert.ok(own.length >= 2 && !own.includes(true));
    render("- a\n\n  $1$");
    assert.ok(own.includes(true));
  } finally { proto.blockTokens = was; }
});

/** `deep` quotes or lists, each with a short paragraph of its own, then `inside` in the innermost. */
const nested = (kind: string, deep: number, inside: string) => {
  let s = "";
  for (let i = 1; i <= deep; i++) {
    const quoted = kind === "quote" ? i : kind === "both" ? i >> 1 : 0, pad = "> ".repeat(quoted), indent = "  ".repeat(i - quoted);
    s += kind === "quote" ? `${pad}a\n${pad.trimEnd()}\n` : kind === "list" ? `${indent.slice(2)}- a\n` : "> - ".repeat(i) + "a\n" + "> - ".repeat(i - 1) + ">\n";
  }
  return s + (kind === "quote" ? "> ".repeat(deep) : kind === "list" ? "\n" + "  ".repeat(deep) : "> - ".repeat(deep)) + inside + "\n";
};
test("equations in Markdown: the tables of a text nested in quotes and lists hold its delimiters, not each level's text", () => {
  // (each level's text is read again, and its scan kept until the levels in it are read: with tables as long as the text,
  //  a megabyte 100 quotes deep took 4 GB. Every table made is counted, whether it's still held or not)
  for (const kind of ["quote", "list", "both"]) for (const deep of [20, 50]) {
    const src = nested(kind, deep, "$x$ " + "word ".repeat(8000));
    entries = 0;
    const html = withTables(() => new Marked().use(mathExtension() as any).parse(src) as string);
    assert.deepEqual(texOf(html), ["x"], kind);
    assert.ok(entries <= src.length, `${kind}, ${deep} deep: ${entries} table entries for ${src.length} characters`);
  }
});

const texOf = (h: string) => [...h.matchAll(/data-tex="([^"]*)"/g)].map((m) => decodeHTMLAttribute(m[1]));
test("markdown: \\[...\\] and \\(...\\) end at their first closing, in their own paragraph", () => {
  for (const [src, tex, text] of [
    ["\\[x \\\\]\n\nImportant text\n\n\\[b\\]", ["x", "b"], /<p>Important text<\/p>/],
    ["\\[x \\\\]", ["x"], null], ["\\(x \\\\) \\(y\\)", ["x", "y"], null], ["\\[x \\\\] \\[y\\]", ["x", "y"], null],
    ["\\[a \\\\[2pt] b\\]", ["a \\\\[2pt] b"], null], ["\\[a \\\\ b\\]", ["a \\\\ b"], null],
    ["\\[a\n\nImportant text\n\nb\\]", [], /<p>Important text<\/p>/],
    // (an empty one is one, and doesn't take the next)
    ["\\[\\] \\[y\\]", ["", "y"], null], ["\\(\\) \\(y\\)", ["", "y"], null], ["\\[\\]", [""], null],
  ] as [string, string[], RegExp | null][]) {
    const h = render(src);
    assert.deepEqual(texOf(h), tex, src);
    if (text) assert.match(h, text, src);
  }
});
test("markdown: a line of an equation and text stays in its paragraph; one with an equation alone is a block", () => {
  assert.match(render("a\n$$x$$ b\n$$y$$ c\nd"), /^<p>a\n<span[^>]*data-tex="x"[^>]*>.*<\/span> b\n<span[^>]*data-tex="y"[^>]*>.*<\/span> c\nd<\/p>\n$/);
  assert.match(render("a\n$$x$$  \nd"), /^<p>a<\/p>\n<div class="math display" data-tex="x">.*<\/div>\n<p>d<\/p>\n$/);
  // (one in a later paragraph changes nothing before it)
  const before = "\\a|a|\n|-|\na|a|\n|-|\n\n";
  assert.equal(render(before + "\\[y\\]"), render(before) + render("\\[y\\]"));
  // (in a quote, a list and a link's text, each read apart)
  assert.deepEqual(texOf(render("> $$x$$ $$y$$\n> - \\[z\\]\n\n*[$a$](b) \\(c\\)* $d$")), ["x", "y", "z", "a", "c", "d"]);
});

test("a README's relative link: the percent-encodings read, a lone % kept", () => {
  for (const [href, path] of [
    ["notes%20100%.ipynb", "notes 100%.ipynb"], ["donn%C3%A9es/100%.ipynb", "données/100%.ipynb"], ["100%.ipynb", "100%.ipynb"], ["a%20b.ipynb?x#y", "a b.ipynb"],
    ["%FF%20a", "%FF a"], ["%C3%20", "%C3 "], ["%F0%9F%98%80%", "😀%"], ["%ED%A0%80x", "%ED%A0%80x"], ["a%2520b", "a%20b"], ["../x/./y%", "x/y%"],
  ]) assert.equal(readmePath("", href), path, href);
  assert.equal(readmePath("docs/en/", "../100%25.md"), "docs/100%.md");
  assert.equal(decodePath("%"), "%");
  // (from the Markdown to the page's address: the name encoded once)
  const link = (md: string) => { const href = decodeHTMLAttribute(/href="([^"]*)"/.exec(render(md))![1]); return ghPath({ owner: "o", repo: "r", ref: "main", kind: "blob", path: readmePath("", href) }); };
  assert.match(link("[x](<notes 100%.ipynb>)"), /\/notes%20100%25\.ipynb$/);
  assert.match(link("[x](données/100%.ipynb)"), /\/donn%C3%A9es\/100%25\.ipynb$/);
});
