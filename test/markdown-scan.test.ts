import test from "node:test";
import assert from "node:assert/strict";
import { decodeHTMLAttribute } from "entities/decode";
import { Marked, type Token } from "marked";
import { parseFragment } from "parse5";
import { render, renameAttachmentRefs } from "../web/markdown";
import { blocksOf, equations, masked, type Equation, type Reading, type Source } from "../web/markdown-scan";
import { decodePath, readmePath } from "../web/share-client/readme-path";
import { ghPath } from "../web/gh/source";

// web/markdown-scan.ts: the equations of a Markdown text, as JupyterLab 4.6.7 takes them out of it before it reads the
// Markdown, found in work linear in the text whatever is repeated in it. The work is counted, not timed: every character
// read of the text (one at a time, by indexOf, by slice) and every access to a table.

const ops = { n: 0, max: Infinity };
// (too much is stopped at once: the test ends, whatever a scan would do)
class TooMuch extends Error {}
const tick = (n: number) => { ops.n += n; if (ops.n > ops.max) throw new TooMuch(`${ops.n} operations`); };
class Counted {
  constructor(private readonly s: string) {}
  get length() { return this.s.length; }
  charCodeAt(i: number) { tick(1); return this.s.charCodeAt(i); }
  indexOf(q: string, from = 0) { const at = this.s.indexOf(q, from); tick((at < 0 ? this.s.length : at) - from + q.length); return at; }
  slice(a?: number, b?: number) { const r = this.s.slice(a, b); tick(r.length); return r; }
}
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
const repeat = (unit: string, n: number) => unit.repeat(Math.ceil(n / unit.length));
/** The operations of a scan of `s`, and the table entries it makes. */
function work(s: string, max: number, o?: Reading): { ops: number; entries: number } {
  ops.n = entries = 0;
  ops.max = max;
  const blocks = blocksOf(s);
  try { withTables(() => equations(counted(s), { ...o, blocks })); } catch (e) { if (!(e instanceof TooMuch)) throw e; } finally { ops.max = Infinity; }
  return { ops: ops.n, entries };
}
const B = "\\";
const UNITS = ["$", "$$", "\\[", "\\]", "\\(", "\\)", "\\\\[", "\\\\]", "\\\\(", "\\\\)", "\\$", "\\\\", "\\", "\\\\[\\\\\\] ", "\\\\[a\\\\]\n", "\\\\[ ", "\\\\( ", "$ ", "$$ ", "$$ a ", "$$a$$ b\n", "$$a$$\n", "$$a\\$$ ", "$$a\\$$ b\n",
  "\\\\[ a\n", "$$ a\n", "$$ a\n\n", "$$\n\n", "$$\na\n\nb\n$$\n", "\\\\[ a\n\n", "a\n\n", "`a` ", "$a$ ", "$a$1", "$a ", "$\\$", "\n   $$", "> $$ ", "> $$\n", "$$$$ ", "$${ ", "${", "$}", "{$", "$$ {{ $$ } ", "{", "}", "\\{$",
  "`", "`$", "`` ` ", "```\n", "```\n\n", "    ```\n", "- ```\n", "    ```\n    ~~~\n", "> ```\n", "~~~\n$$\n", "<", "<a", "<a b='", "<a b=\"$", "<a b=c", "<a $", "<!--", "<!-- $", "](", "](a", "](a $", "](<", "](<a", "](((", "](()", "http://", "http://$", "a://b ", "http://a(", "www.a(", "http://a( ", "http://a)(", "http://a()", "http://a(*", "<http://a(", "<http://a", "http://a|(", "](a(", "](a)", "](\\(a", "](<a(", "<!--a(", "- $$\n", "- $$ a\n- ", "# $$ a\n", "> $$\n\n", "- - $$ ", "a $$\n- b $$\n", "|$$|\n|-|\n|$$|\n", "|a|$$ ", "$`$ ", "- ", "- - ", "1. ", ":::\n", "\\\\\\"];
test("equations in Markdown: work and tables linear in the text, for every delimiter alone, escaped, unclosed and balanced", () => {
  const n = 20_000;
  const texts = UNITS.map((u) => [u, repeat(u, n)]);
  // (nested: openings, then as many closings)
  for (const [a, b] of [["\\\\[", "\\\\]"], ["\\\\(", "\\\\)"], ["$$ ", " $$"], ["$${", "}$$"], ["{$", "$}"], ["\\\\[\\\\(", "\\\\)\\\\]"], ["${", "$"], ["$${", "$$"], ["`$", "$"]]) texts.push([a + " ... " + b, a.repeat(3000) + b.repeat(3000)]);
  // (openings in braces that all have the same closing, in another block, with much before it or after it on its line)
  for (const open of ["a {$$\n", "{$$\n", "a {$$b\n", "{$$ b\n", "- {$$\n", "a {$$\\{ "]) for (const [a, b] of [["", " z"], ["x" + " ".repeat(4000), " z"], ["x" + " ".repeat(4000), ""], [" ".repeat(4000), " z"], ["x", " ".repeat(4000) + "z"], ["> ".repeat(2000), ""], ["", " ".repeat(4000) + "z"], [" ".repeat(4000) + "\\", " ".repeat(4000)]]) texts.push([open + "}***" + a.length + b.length, open.repeat(1000) + "}".repeat(1000) + "\n***\n" + a + "$$" + b]);
  // (runs of backticks, each of another length)
  texts.push(["` `` ```", Array.from({ length: 200 }, (_, i) => "`".repeat(i + 1)).join(" ")]);
  for (const [name, s] of texts) for (const o of [{}, { texParens: true, colons: true }]) {
    const w = work(s, 100 * s.length, o);
    assert.ok(w.ops <= 100 * s.length, `${JSON.stringify(name)}: ${w.ops} operations for ${s.length} characters`);
    assert.ok(w.entries <= 40 * s.length + 1000, `${JSON.stringify(name)}: ${w.entries} table entries for ${s.length} characters`);
  }
});
test("equations in Markdown: work linear in the text, for generated units repeated", () => {
  const atoms = ["$", "$$", "\\\\[", "\\\\]", "\\\\(", "\\\\)", "\\", "a", " ", "\n", "\n\n", "1", "{", "}", "> ", "`", "```", "<a", "](", "http://a", "www.a", "(", ")", "|", "\"", "- "];
  const units = atoms.flatMap((a) => atoms.map((b) => a + b));
  const rnd = random(9161);
  for (let i = 0; i < 1000; i++) units.push(Array.from({ length: 3 + rnd(4) }, () => atoms[rnd(atoms.length)]).join(""));
  for (const u of units) {
    const s = repeat(u, 1500), w = work(s, 100 * s.length);
    assert.ok(w.ops <= 100 * s.length, `${JSON.stringify(u)}: ${w.ops} operations for ${s.length} characters`);
  }
});
test("equations in Markdown: the tables hold the delimiters, not the text, which is read once however deep its quotes", () => {
  const prose = "word ".repeat(20_000);
  assert.ok(work(prose + "$x$ " + prose, Infinity).entries < 1000);
  // (a text of a megabyte in 100 quotes: one scan, of the whole of it, and nothing kept at each level)
  const deep = Array.from({ length: 100 }, (_, i) => `${"> ".repeat(i + 1)}a\n${">".repeat(i + 1)}\n`).join("") + "> ".repeat(100) + "$x$ " + prose;
  assert.ok(work(deep, Infinity).entries < 5000);
  entries = 0;
  assert.deepEqual(texOf(withTables(() => render(deep))), ["x"]);
  assert.ok(entries < 7000, String(entries));
});

/** The equations of `s` by the rule as it is said, each closing looked for from its opening. (No code, tags or addresses.) */
function plain(s: string, o: Reading): Equation[] {
  const n = s.length, out: Equation[] = [];
  const escaped = (i: number) => { let k = i; while (k > 0 && s[k - 1] === B) k--; return (i - k) % 2 === 1; };
  const blankAt = (p: number) => { const m = /\n[ \t]*(?:\n|$)/.exec(s.slice(p)); return m ? p + m.index : n; };
  // (a "$$" is counted from the start of its run of dollars)
  const pairAt = (i: number) => { if (s[i] !== "$" || s[i + 1] !== "$" || escaped(i)) return false; let k = i; while (k > 0 && s[k - 1] === "$" && !escaped(k - 1)) k--; return (i - k) % 2 === 0; };
  const closing = (p: number, is: (i: number) => boolean) => {
    const end = blankAt(p);
    for (let i = p, open = 0; i < end; i++) {
      if (open <= 0 && is(i)) return i;
      if ((s[i] === "{" || s[i] === "}") && !escaped(i)) open += s[i] === "{" ? 1 : -1;
    }
    return -1;
  };
  const line = (a: number, b: number) => /(?:^|\n)[ \t]*$/.test(s.slice(0, a)) && /^[ \t]*(?:\n|$)/.test(s.slice(b));
  for (let p = 0; p < n;) {
    const add = (from: number, to: number, end: number, display: boolean) => { out.push({ at: p, from, to, end, display, quotes: 0 }); p = end; };
    if (s[p] === "$" && !escaped(p)) {
      if (s[p + 1] !== "$") {
        const j = closing(p + 1, (i) => s[i] === "$" && !escaped(i));
        if (j > 0 && !/\s/.test(s[p + 1] + s[j - 1]) && !/\d/.test(s[j + 1] ?? "")) add(p + 1, j, j + 1, false); else p++;
        continue;
      }
      const run = /^\$+/.exec(s.slice(p))![0].length;
      if (run > 3) { p += run; continue; }
      let j = closing(p + 2, pairAt), more = 2;
      if (j < 0) { for (let i = p + 2; i < blankAt(p + 2) && j < 0; i++) if (s[i] === B && !escaped(i) && s.startsWith("$$", i + 1)) j = i; more = 3; }
      if (j < 0) { for (j = p + 2; j < n && !pairAt(j); j++); if (j >= n || !line(p, j + 2)) j = -1; more = 2; }
      if (j < 0) p += 2; else add(p + 2, j, j + more, true);
      continue;
    }
    if (s[p] === B) {
      const run = /^\\+/.exec(s.slice(p))![0].length, c = s[p + run], single = run % 2 === 1 && !!o.texParens;
      if ((c === "(" || c === "[") && (run === 2 || single)) {
        const open = p + run + 1, by = c === "(" ? ")" : "]";
        // (the last of the backslashes before the closing are its own)
        const j = closing(open, (i) => s[i] === by && /\\+$/.test(s.slice(open, i)) && (single || s.slice(open, i).endsWith("\\\\")));
        if (j > 0) {
          const slashes = /\\+$/.exec(s.slice(open, j))![0].length, to = j - (single && slashes % 2 === 1 ? 1 : 2);
          if (!(single && j - 1 === open)) { p = open - (single ? 2 : 3); add(open, to, j + 1, c === "["); continue; }
        }
      }
      p += run;
      continue;
    }
    p++;
  }
  return out;
}
test("equations in Markdown: the scan finds what the rule says, looked for from each opening", () => {
  const atoms = ["$", "$", "$$", "$$", "\\", "\\\\[", "\\\\]", "\\\\(", "\\\\)", "\\[", "\\]", "\\(", "\\)", "\\\\", "\\$", "\n", "\n\n", " ", "\t", "a", "1", "{", "}", "\\{"];
  const rnd = random(1);
  const texts = new Set<string>();
  let some = 0;
  for (let k = 0; k < 40_000; k++) {
    const s = Array.from({ length: 1 + rnd(16) }, () => atoms[rnd(atoms.length)]).join(""), o = { texParens: k % 2 === 1 };
    texts.add(s);
    const want = plain(s, o);
    some += want.length;
    assert.deepEqual(equations(s, o), want, JSON.stringify([s, o]));
  }
  assert.ok(texts.size > 30_000 && some > 10_000, `${texts.size} different texts, ${some} equations`);
});
test("equations in Markdown: taken out of a text and put back, the text is as it was, whatever characters it has", () => {
  const atoms = ["$", "$$", "\\\\(", "\\\\)", "a", " ", "\n", "é", "😀", "\ue000", "\ue084", "\uf8ff", "\u00a6", "<", "&", "`", "\0"];
  const rnd = random(3);
  for (let k = 0; k < 5000; k++) {
    const s = Array.from({ length: 1 + rnd(14) }, () => atoms[rnd(atoms.length)]).join(""), m = masked(s, {});
    if (m) assert.equal(m.written(m.text), s, JSON.stringify(s));
  }
  // (every private-use character in the text: no equations rather than one read for another)
  assert.equal(masked(Array.from({ length: 6400 }, (_, i) => String.fromCharCode(0xe000 + i)).join("") + "$x$", {}), null);
});

const texOf = (h: string) => [...h.matchAll(/data-tex="([^"]*)"/g)].map((m) => decodeHTMLAttribute(m[1]));
/** What a page shows: its text, each equation as D(...) or I(...), each link as [text](address), spaces as one. */
const shown = (h: string) => {
  let s = "";
  const walk = (n: any) => {
    const at = (k: string) => n.attrs?.find((a: any) => a.name === k)?.value;
    if (n.nodeName === "#text") s += n.value;
    else if (at("data-tex") !== undefined) s += `${/display/.test(at("class")) ? "D" : "I"}(${at("data-tex")})`;
    else { const a = n.tagName === "a"; if (a) s += "["; (n.childNodes ?? []).forEach(walk); if (a) s += `](${at("href")})`; }
  };
  walk(parseFragment(h));
  return s.replace(/\s+/g, " ").trim();
};
test("markdown: an equation is read before the Markdown around it and in it, as JupyterLab does", () => {
  for (const [src, want] of [
    // (its closing is no opening)
    ["A $$x\n$$\nthen\n$$\ny\n$$", "A D(x) then D(y)"], ["$$x\n$$ b $$y$$", "D(x) b D(y)"],
    // (what would be a list, a heading, a quote, a rule, a table, a tag, emphasis or a link)
    ["A $$x\n- 1$$", "A D(x - 1)"], ["A $$\nx\n+ y\n$$", "A D(x + y)"], ["A $x\ny$ b", "A I(x y) b"], ["A \\\\(x\n- y\\\\) b", "A I(x - y) b"], ["$$x\n1. y\n# z\n> w\n***\n---\n===\nv$$", "D(x 1. y # z > w *** --- === v)"],
    ["$$a<b>c$$ $_a_$ $*x$ b*", "D(a<b>c) I(_a_) I(*x) b*"], ["| a |\n|---|\n| $|x|$ |", "a I(|x|)"], ["- $$a\n  - 1$$\n- b", "D(a - 1) b"], ["- $$\n  x\n  + y\n  $$\n- b", "D(x + y) b"], ["1. $$x\n   - y$$ ok\n2. b", "D(x - y) ok b"], ["> - A $$x\n>   - 1$$", "A D(x - 1)"], ["$a [b](c)$", "I(a [b](c))"],
    // (inside braces a delimiter closes nothing)
    ["$$a \\text{if $$b$$ c}$$ d", "D(a \\text{if $$b$$ c}) d"], ["$\\text{a $n$ b}$ c", "I(\\text{a $n$ b}) c"], ["$$a\\{$$ b", "D(a\\{) b"], ["$$a}$$ b", "D(a}) b"], ["$$a{$$ b", "$$a{$$ b"],
    // (code first is code; an equation first holds a backtick)
    ["`$a` b$", "$a b$"], ["- a ` b $x$\n- c ` d $y$", "a ` b I(x) c ` d I(y)"], ["`a $x$\nb` $y$", "a $x$ b I(y)"], ["`a = $B(\n  $G)`, then `$B`, $x$", "a = $B( $G), then $B, I(x)"], ["> a ` $x$\n\nb ` $y$", "a ` I(x) b ` I(y)"], ["$$ `$$` b", "D(`)` b"], ["$`a$ b`", "$a$ b"], ["`a $$x$$ b", "`a D(x) b"], ["```\n$$a\n```\nb$$", "$$a b$$"], ["$$a\n```\nb$$\n```\nc", "$$a b$$ c"], ["> ```\n> $$a$$\n> ```\n\n$b$", "$$a$$ I(b)"], ["$a\n> ```\n> x\nb$", "$a x b$"], ["- ```\n  $a$\n  ```\n- $b$", "$a$ I(b)"], ["    $$a\n    b$$", "$$a b$$"],
    ["<code>$x$</code> $y$", "$x$ I(y)"], ["``` `$a``$", "``` `$a``$"],
    // (an address is one)
    ["[x](a$b) and [y](c$d)", "[x](a$b) and [y](c$d)"], ["[$x$](u$) c$", "[I(x)](u$) c$"], ["http://a.b/$x$ $y$", "[http://a.b/$x$](http://a.b/$x$) I(y)"], ["<b title=\"$\">a</b> $x$", "a I(x)"], ["<b title=\"$a\">c</b>$x$", "cI(x)"],
    ["[x][r] $x$\n\n[r]: a$b$c", "[x](a$b$c) I(x)"], ["$x$ ![a $b$](u)", "I(x) a $b$"],
    // (a block of raw HTML is shown as written, its equations too)
    ["<div>\n$$x$$\n</div>\n\n$y$", "$$x$$ I(y)"],
    // (the marks of a quote around an equation aren't in it)
    ["> $$\n> a\n> $$\n> b", "D(a) b"], ["> > $$a\n> > - 1$$", "D(a - 1)"],
    // (alone on its lines, a blank line may be in it)
    ["$$\na\n\nb\n$$\nthen\n$$\nc\n$$", "D(a b) then D(c)"], ["- $$\n  a\n\n  b\n  $$\n- c", "D(a b) c"], ["5 $$\n\na\n$$", "5 $$ a $$"], ["$$ a\n\nthen $$x$$", "$$ a then D(x)"], ["\\\\[a\n\nb\\\\]", "\\[a b\\]"],
    ["$5 and $6, or $x$1, $ a $", "$5 and $6, or $x$1, $ a $"], ["$$x$$$$y$$ $a$$b$", "D(x)D(y) I(a)I(b)"], ["$$$$$$", "$$$$$$"], ["$a$$$$$ $b$$$c$$", "I(a)$$$$ I(b)D(c)"], ["$$a$", "$$a$"],
    ["$x$\r\n$$y\r\n+ 1$$", "I(x) D(y + 1)"], ["\\\\$x$ \\$x$", "\\I(x) $x$"],
  ]) assert.equal(shown(render(src)), want, src);
});
test("markdown: a dollar sign written as a character reference is text, never the start or end of an equation", () => {
  // (not as JupyterLab 4.6.7, which reads the finished page for "$" too: there "&#36;5 and &#36;6" is the formula
  //  "5 and" and a 6)
  for (const d of ["&#36;", "&#036;", "&#x24;", "&dollar;"]) {
    for (const s of [`costs ${d}5 and ${d}6 today`, `${d}x^2${d}`, `${d}${d}x^2${d}${d}`, `${d}x^2$ end`, `$x^2${d} end`, `$5 and ${d}6 today`]) {
      assert.equal(shown(render(s)), s.replaceAll(d, "$"), s);
    }
    assert.equal(shown(render(`costs ${d}5, and $x^2$ too`)), "costs $5, and I(x^2) too");
  }
});

test("markdown: in a notebook, two backslashes make math of a bracket and one makes it a bracket", () => {
  for (const [src, want] of [
    ["Call f\\(\\).", "Call f()."], ["Use \\[\\] for a list.", "Use [] for a list."], ["\\[a\\] \\[b\\] \\(c\\)", "[a] [b] (c)"],
    ["\\\\[x\\\\] \\\\[y\\\\]", "D(x) D(y)"], ["a \\\\(x\\\\) b \\\\(\\\\) c", "a I(x) b I() c"], ["\\\\[a \\\\\\\\[2pt] b\\\\]", "D(a \\\\\\\\[2pt] b)"], ["\\\\(x", "\\(x"], ["\\\\\\(x\\\\\\)", "\\(x\\)"], ["\\\\\\\\[a\\\\]", "\\\\[a\\]"],
  ]) assert.equal(shown(render(src)), want, src);
});
test("markdown: texParens (a chat's text, a board's): one backslash makes math of a bracket too, but not an empty one", () => {
  const chat = (s: string) => shown(render(s, { texParens: true }));
  for (const [src, want] of [
    ["So \\(x^2\\) and\n\n\\[\nx\n- 1\n\\]\n\nthen", "So I(x^2) and D(x - 1) then"], ["\\[x\\] \\[y\\]", "D(x) D(y)"], ["\\\\(x\\\\)", "I(x)"], ["$a$ $$b$$", "I(a) D(b)"],
    ["Call f\\(\\) with \\[\\], or \\(y\\)", "Call f() with [], or I(y)"],
    ["\\[a \\\\[2pt] b\\]", "D(a \\\\[2pt] b)"], ["\\[a \\\\ b\\]", "D(a \\\\ b)"],
    // (the first closing closes, also right after a row break, in its own paragraph)
    ["\\[x \\\\]\n\nImportant text\n\n\\[b\\]", "D(x) Important text D(b)"], ["\\(x \\\\) \\(y\\)", "I(x) I(y)"], ["\\[a\n\nImportant text\n\nb\\]", "[a Important text b]"],
  ]) assert.equal(chat(src), want, src);
});
test("markdown: a line of an equation and text stays in its paragraph; one with an equation alone is a block", () => {
  assert.match(render("a\n$$x$$ b\n$$y$$ c\nd"), /^<p>a\n<span[^>]*data-tex="x"[^>]*>.*<\/span> b\n<span[^>]*data-tex="y"[^>]*>.*<\/span> c\nd<\/p>\n$/);
  assert.match(render("a\n$$x$$  \nd"), /^<p>a<\/p>\n<div class="math display" data-tex="x">.*<\/div>\n<p>d<\/p>\n$/);
  assert.match(render("- $$x$$\n- b"), /^<ul>\n<li><div class="math display" data-tex="x">\$\$x\$\$<\/div>\n<\/li>\n<li>b<\/li>\n<\/ul>\n$/);
  // (inside emphasis it stays in the line: no element is cut in two)
  assert.match(render("*a\n$$x$$\nb*"), /^<p><em>a\n<span class="math display" data-tex="x">.*<\/span>\nb<\/em><\/p>\n$/);
  // (one in a later paragraph changes nothing before it)
  const before = "\\a|a|\n|-|\na|a|\n|-|\n\n";
  assert.equal(render(before + "$$y$$"), render(before) + render("$$y$$"));
  // (in a quote, a list and a link's text)
  assert.deepEqual(texOf(render("> $$x$$ $$y$$\n> - \\\\[z\\\\]\n\n*[$a$](b) \\\\(c\\\\)* $d$")), ["x", "y", "z", "a", "c", "d"]);
});
test("markdown: an equation is put back before an address, an attribute or HTML is checked, never after", () => {
  const all = [
    "[x](java$script:alert(1)$)", "[x]($javascript:alert(1)$)", "[x](<$ $javascript:alert(1)>)", "[x][r]\n\n[r]: $javascript:alert(1)$", "$a [x](javascript:$b$alert(1))",
    "<a href=\"$javascript:alert(1)$\">x</a>", "$\"><a href=\"javascript:alert(1)$\">x</a>", "<img src=\"$x$\" onerror=\"$y$\" alt='$\"$'>", "![$\"><script>alert(1)</script>$](https://x.example/$\"$)",
    "[x](a \"$\"><script>$\")", "$<script>alert(1)</script>$", "$$\n<img src=x onerror=alert(1)>\n$$", "`$<script>$`", "```$\"><b>$\n$<i>$\n```", "&#xe080;$x$ <b title=\"&#xe080;&#xa6;&#xe06a;\">y</b>", "<b title='>$\"<i>$'>x</b>",
  ];
  for (const src of all) for (const texParens of [false, true]) {
    const walk = (n: any) => {
      assert.ok(!["script", "i"].includes(n.tagName), `${src}: <${n.tagName}>`);
      for (const a of n.attrs ?? []) {
        assert.ok(!/^on/.test(a.name), `${src}: ${a.name}`);
        if (a.name === "href" || a.name === "src") assert.doesNotMatch(a.value, /^\s*javascript:|[\ue000-\uf8ff]/, src);
      }
      (n.childNodes ?? []).forEach(walk);
    };
    walk(parseFragment(render(src, { texParens })));
  }
  // (an equation in an attribute, where a "<" before it hides from the scan that it's in a tag)
  assert.match(render("a <a href=\"u<b$x$\" title=\"c<d $y$\">x</a>"), /^<p>a <a href="u&lt;b\$x\$" title="c&lt;d \$y\$"/);
  assert.doesNotMatch(render("a <a href=\"$java<script:$\">x</a> <a href=\"a<b$:$/x\">y</a>"), /href/);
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
  // (spaces at the ends of the name are its own; a backslash is the slash a browser reads it as)
  assert.match(link("[x](< a b >)"), /\/%20a%20b%20$/);
  assert.match(link("[x](docs/a&#92;b.md)"), /\/docs\/a\/b\.md$/);
  assert.match(link("[x](données/100%.ipynb)"), /\/donn%C3%A9es\/100%25\.ipynb$/);
});

test("markdown: an attachment's new name is written where the page shows the picture, beside equations and in none", () => {
  const names = { "a.png": "b.png" };
  for (const [src, want] of [
    ["$x$ ![p](attachment:a.png) $y$", "$x$ ![p](attachment:b.png) $y$"],
    ["$$\na\n$$\n\n![p][r] $x$\n\n[r]: attachment:a.png", "$$\na\n$$\n\n![p][r] $x$\n\n[r]: attachment:b.png"],
    // (text of an equation is no picture)
    ["$[p](attachment:a.png)$ ![p](attachment:a.png)", "$[p](attachment:a.png)$ ![p](attachment:b.png)"],
    ["$$x\n![p](attachment:a.png)$$", "$$x\n![p](attachment:a.png)$$"],
    ["> $$a\n> b$$ ![$p$](attachment:a.png \"$t$\")", "> $$a\n> b$$ ![$p$](attachment:b.png \"$t$\")"],
    ["- \\\\(x\\\\) <img src=\"attachment:a.png\"> $y$", "- \\\\(x\\\\) <img src=\"attachment:b.png\"> $y$"],
    ["a <img alt=\"b<c $x$\" src=\"attachment:a.png\"> $y$", "a <img alt=\"b<c $x$\" src=\"attachment:b.png\"> $y$"],
    // (raw HTML is shown as written, the picture between two dollars too)
    ["<div>\n$x <img src=\"attachment:a.png\"> y$\n</div>", "<div>\n$x <img src=\"attachment:b.png\"> y$\n</div>"],
    ["$x$\r\n\r\n![p](attachment:a.png)\r\n$y$ ![q](attachment:a.png)", "$x$\r\n\r\n![p](attachment:b.png)\r\n$y$ ![q](attachment:b.png)"],
  ]) assert.equal(renameAttachmentRefs(src, names), want, src);
  const rnd = random(77), pic = { "image/png": "iVBORw0KGgo=" };
  const units = ["![p](attachment:a.png)", "![$q$](<attachment:a.png>)", "<img src=\"attachment:a.png\">", "![c](attachment:c.png)", "$", "$$", "$x$", "$$y$$", "\\\\(", "\\\\)", "`", "\\", "a ", " ", "\n", "\n\n", "\n> ", "\n- ", "\n\n<div>\n", "\n```\n", "{", "}"];
  let renamed = 0, refused = 0;
  for (let i = 0; i < 6000; i++) {
    const src = Array.from({ length: 2 + rnd(9) }, () => units[rnd(units.length)]).join(""), out = renameAttachmentRefs(src, names);
    if (out === null) { refused++; continue; }
    renamed += +(out !== src);
    // (text that only names the file stays; a picture left with the old name would no longer be one)
    const page = (t: string, name: string) => render(t, { attachments: { [name]: pic, "c.png": pic } }).replace(/attachment:[ab]\.png/g, "attachment:*");
    assert.equal(page(out, "b.png"), page(src, "a.png"), JSON.stringify([src, out]));
  }
  assert.ok(renamed > 2000 && refused < 600, String([renamed, refused]));
});

test("markdown: an address ends where Marked ends it, and the equation beside it is one", () => {
  for (const [src, want] of [
    ["|a|b|\n|--|--|\n|https://a.com|$x y$|\n|c|$z$|", "a b [https://a.com](https://a.com) I(x y) c I(z)"], ["|https://a.com|$x$|\n|--|--|", "[https://a.com](https://a.com) I(x)"],
    ["see <https://a.com>$x$ ok $y$", "see [https://a.com](https://a.com)I(x) ok I(y)"], ["**https://a.com**$x$", "[https://a.com](https://a.com)I(x)"],
    ["file://$x$ a://$y$ https://$z$", "file://I(x) a://I(y) https://I(z)"], ["file://a$x$ a://b$y$", "file://aI(x) a://bI(y)"], ["https://a.com($x$", "[https://a.com](https://a.com)(I(x)"],
    ["https://a.com/$x$ www.a.com/$y$ $z$", "[https://a.com/$x$](https://a.com/$x$) [www.a.com/$y$](http://www.a.com/$y$) I(z)"], ["https://a.com/a|b$x$", "[https://a.com/a|b$x$](https://a.com/a|b$x$)"],
    // (a tag, or a comment, that its block ends before is none)
    ["<b title=\"a\n\n$x$ c\">d", "<b title=\"a I(x) c\">d"], ["a <!-- b\n\n$x$ -->", "a <!-- b I(x) -->"], ["|a <b title=\"|$x$ \">|\n|-|-|", "a <b title=\" I(x) \">"],
  ]) assert.equal(shown(render(src)), want, src);
});
test("markdown: code is where Marked has it, and the equations after it are found", () => {
  for (const [src, tex] of [
    ["```\na\n    ```\nb $c$\n```\n$d$", ["d"]], ["    ```\n    $a$\n\ntext $b$ and\n\n```\n$c$\n```\n$d$", ["b", "d"]], ["- a\n  ```\n  code\n\n$x$ after\n\n```\nz\n```\n$w$", ["x", "w"]],
    ["    $a\nb$ c $d$", ["d"]], ["```\n$a$", []], ["- ~~~\n  $a$\n- $b$", ["b"]], ["<div>\n$a\n</div>\n\nb$ $c$", ["c"]], ["$$\na\n\n    b\n$$ \n$c$", ["a\n\n    b", "c"]],
    // (a link defined twice, a row that ends in a backslash)
    ["[r]: u$v$\n[r]: u$v$\n\n~~~\n$a\n~~~\nb$ $c$", ["c"]], ["a|b\n-|-\nc|\\\n\n~~~\n$a\n~~~\nb$ $c$", ["c"]],
  ] as [string, string[]][]) assert.deepEqual(texOf(render(src)), tex, src);
  // (code keeps to itself what would open an equation)
  assert.match(render("    $$a\nb$$"), /<pre.*\$\$a\s*<\/code><\/pre>\n<p>b\$\$<\/p>/);
  // (against Marked's own lexer: numbered equations in lists, quotes and code of both fences, at every indent, closed or not)
  const lines = ["```", "```", "~~~", "~~~~", "````", "```py", "``` a`b", "", "", "", "text", "- a", "* b", "1. c", "> q", "# h", "---", "<div>", "</div>", "[r]: u"], marks = ["", "", "", "", "> ", "- ", "1. ", "> > ", "  - ", "\t"], indents = [0, 0, 0, 1, 2, 3, 4, 5, 6, 8];
  const rnd = random(5), md = new Marked({ gfm: true });
  let found = 0, inCode = 0;
  for (let i = 0; i < 8000; i++) {
    let k = 0;
    const src = Array.from({ length: 2 + rnd(9) }, () => marks[rnd(marks.length)] + " ".repeat(indents[rnd(indents.length)]) + lines[rnd(lines.length)] + (rnd(2) ? ` $x_{${++k}}$` : "")).join("\n");
    const want: number[] = [], numbers = (t: string) => [...t.matchAll(/x_\{(\d+)\}/g)].map((m) => +m[1]);
    const walk = (ts: Token[]) => { for (const t of ts as any[]) {
      if (t.type === "codespan" || t.type === "code") inCode += numbers(t.raw).length;
      else if (t.type === "html" || t.type === "def") continue;
      else if (t.items) t.items.forEach((x: any) => walk(x.tokens));
      else if (t.tokens) walk(t.tokens);
      else want.push(...numbers(t.raw));
    } };
    walk(md.lexer(src));
    const got = texOf(render(src)).flatMap(numbers).sort((a, b) => a - b);
    found += got.length;
    assert.deepEqual(got, want.sort((a, b) => a - b), JSON.stringify(src));
  }
  assert.ok(found > 5000 && inCode > 5000, String([found, inCode]));
});
test("markdown: two prices don't join their blocks: `$...$` stays in its item, heading, row and cell (not as JupyterLab)", () => {
  for (const src of [
    "- apples: 5$/kg\n- pears: 6$/kg", "1. 5$/kg\n2. 6$/kg", "|a|b|\n|-|-|\n|x|5$/kg|\n|y|6$/kg|", "|a|b|\n|-|-|\n|5$|6$|", "# a 5$/kg\nb 6$/kg", "a 5$/kg\n---\nb 6$/kg", "a 5$/kg\n> b 6$/kg", "a 5$/kg\n<div>6$/kg</div>", "- a 5$/kg\n\n  b 6$/kg", "A $x\n+ y$ b",
  ]) { assert.deepEqual(texOf(render(src)), [], src); assert.equal(render(src).replaceAll("$", "€"), render(src.replaceAll("$", "€")), src); }
  // (a "|" in a cell's equation is its own; an equation in a paragraph may be on two lines, a displayed one on any)
  for (const [src, tex] of [["| a |\n|---|\n| $|x|$ |", ["|x|"]], ["|a|b|\n|-|-|\n|$|x|$|$y$|", ["|x|", "y"]], ["- $a\n  b$", ["a\n  b"]], ["- $$a\n  - 1$$", ["a\n  - 1"]], ["|a|b|\n|-|-|\n|$$x$$|\\\\(|y|\\\\)|", ["x", "|y|"]]] as [string, string[]][]) assert.deepEqual(texOf(render(src)), tex, src);
  // (and whatever the text: the page's blocks are those of the text with "€")
  const words = ["5$/kg", "6$ kg", "5$", "$7", "$8.", "a", "b", "$x$", "$", "`c`", "\\$", "(3$)", "$/"], marks = ["", "", "- ", "* ", "1. ", "# ", "  - ", "    ", "  ", "- - "];
  const rnd = random(8), pick = <T>(a: T[]) => a[rnd(a.length)], some = () => Array.from({ length: 1 + rnd(4) }, () => pick(words)).join(" ");
  const row = () => `|${some()}|${some()}|`;
  const blocks = (h: string) => { const out: string[] = []; const go = (n: any) => { const b = /^(?:ul|ol|li|blockquote|h\d|table|tr|td|th|pre|p|hr|div)$/.test(n.tagName ?? ""); if (b) out.push(n.tagName); (n.childNodes ?? []).forEach(go); if (b) out.push("/"); }; go(parseFragment(h)); return out.join(" "); };
  let drawn = 0;
  for (let i = 0; i < 6000; i++) {
    const quote = pick(["", "", "> "]);
    const src = Array.from({ length: 1 + rnd(4) }, () => (rnd(4) ? pick(marks) + some() : `\n${row()}\n|-|-|\n${row()}\n${row()}\n`)).join("\n").split("\n").map((l) => quote + l).join("\n");
    if (src.includes("$$")) continue;
    const page = render(src);
    drawn += texOf(page).length;
    assert.equal(blocks(page), blocks(render(src.replaceAll("$", "€"))), JSON.stringify(src));
  }
  assert.ok(drawn > 3000, String(drawn));
});
test("markdown: `$$` prices in list items, quotes, headings and table rows stay as written (not as JupyterLab)", () => {
  // (price tiers)
  for (const src of [
    "| a | b |\n|---|---|\n| low | $$ |\n| high | $$$ |\n| mid | $$ |", "- pay $$\n- cost $$\n- free", "- pay $$\n  - cost $$", "pay $$\n- cost $$", "pay $$\n\n- cost $$", "> pay $$\n- cost $$", "# pay $$\ncost $$", "- $$\n\n- $$", "- pay $$\n- $$ cost",
    "| a $$ | b $$ |\n|--|--|", "x $$\n|a $$|b|\n|-|-|", "|a|\n|-|\n|b $$|\n\nc $$", "- $$a\n- 1$$\n- b", "|a|\n|-|\n|\\\\(b|\n|c\\\\)|", "|a|\n|-|\n|\\\\[b|\n\nc\\\\]", "x \\\\[\n|a \\\\]|b|\n|-|-|", "|a|\n|-|\n|\\\\[b|\n# c\\\\]", "|a|\n|-|\n|\\\\(b|\n- c\\\\)", "|a|\n|-|\n|b $$|\n> c$$", "price ($$$$)",
  ]) { assert.deepEqual(texOf(render(src)), [], src); assert.equal(render(src).replaceAll("$", "€"), render(src.replaceAll("$", "€")), src); }
  assert.deepEqual(texOf(render("|a|b|\n|-|-|\n|\\(a|b\\)|\n|\\[c|d|\n|e\\]|f|", { texParens: true })), []);
  // (brackets are no prices)
  assert.deepEqual(texOf(render("- F\n\\[\na\n- b\n\\]", { texParens: true })), ["a\n- b"]);
  // (one that starts in a paragraph may go on over what looks like a list)
  for (const [src, tex] of [["A $$x\n- 1$$", ["x\n- 1"]], ["A $$\nx\n+ y\n$$", ["x\n+ y"]], ["AB \\\\[x\n- 1\\\\]", ["x\n- 1"]]] as [string, string[]][]) assert.deepEqual(texOf(render(src)), tex, src);
  // (whatever the text of a list or a table, its items and rows are those of the text with "€")
  const words = ["$$", "$$", "$$$", "$$$$", "pay", "or", "$$x$$", "`c`", "\\$$", "5$"], brackets = ["\\\\(", "\\\\)", "\\\\[", "\\\\]"], rnd = random(12);
  const some = (all: string[]) => Array.from({ length: 1 + rnd(4) }, () => all[rnd(all.length)]).join(" "), cells = () => `|${some([...words, ...brackets])}|${some([...words, ...brackets])}|`, blocks = (h: string) => [...h.matchAll(/<(\/?(?:ul|ol|li|tr|td|th|table|h\d))\b/g)].map((m) => m[1]).join(" ");
  let drawn = 0;
  for (let i = 0; i < 6000; i++) {
    const kind = rnd(4), marks = [["- "], ["1. "], ["- ", "  - ", "  "], ["# "]][kind], n = 2 + rnd(4);
    const src = rnd(3) ? Array.from({ length: n }, (_, k) => (k ? marks[rnd(marks.length)] : marks[0]) + "a " + some(words)).join("\n") : `${cells()}\n|-|-|\n` + Array.from({ length: n }, cells).join("\n");
    const page = render(src);
    drawn += texOf(page).length;
    if (kind !== 2) assert.equal(blocks(page), blocks(render(src.replaceAll("$", "€").replaceAll("\\\\", "€"))), JSON.stringify(src));
  }
  assert.ok(drawn > 2000, String(drawn));
});
test("markdown: `$$...$$` over lines that would be a heading, a list, a rule, a quote or a table; and prices that aren't", () => {
  for (const [src, tex] of [
    ["$$\nx\n=\ny\n$$", "x\n=\ny"], ["$$\nx\n-\ny\n$$", "x\n-\ny"], ["$$\nx\n---\ny\n$$", "x\n---\ny"], ["$$\nx\n=\n\\begin{pmatrix}\n1\n\\end{pmatrix}\n$$", "x\n=\n\\begin{pmatrix}\n1\n\\end{pmatrix}"],
    ["- $$\n  x\n  =\n  y\n  $$", "x\n  =\n  y"], ["> $$\n> x\n> =\n> y\n> $$", "x\n=\ny"], ["$$\na | b\n--|--\nc | d\n$$", "a | b\n--|--\nc | d"], ["- Formula:\n$$\na\n- b\n$$", "a\n- b"], ["- Formula: $$\na\n- b\n$$", "a\n- b"], ["- $$\nx\n- b\n$$", "x\n- b"],
    ["A $$x\n- 1$$", "x\n- 1"], ["A $$\nx\n+ y\n$$", "x\n+ y"], ["$$ x\n=\ny $$", "x\n=\ny"], ["$$x\n=\ny$$", "x\n=\ny"], ["$$\nx\n=\ny\n$$ where", "x\n=\ny"], ["- $$ x\n  =\n  y $$", "x\n  =\n  y"], ["$$a\n=\nb\\$$", "a\n=\nb"], ["- > $$\n  > x\n  > =\n  > $$", "x\n="],
  ]) assert.deepEqual(texOf(render(src)), [tex], src);
  // (the rows and items Marked saw in an equation are none for the next one)
  assert.deepEqual(texOf(render("$$\na | b\n--|--\nc | d\n$$\n$$\ny\n$$")), ["a | b\n--|--\nc | d", "y"]);
  assert.deepEqual(texOf(render("$$\na\n- b\n$$ A $$x\n- 1$$")), ["a\n- b", "x\n- 1"]);
  assert.deepEqual(texOf(render("$$\na | b\n--|--\n$$\n\\\\[x\ny\\\\]")), ["a | b\n--|--", "x\ny"]);
  for (const src of [
    "- $$\n- $$$", "- $$ cheap\n- $$ dear", "- $$\n- $$", "- $$ cheap\n- dear $$", "- $$ cheap\n  - dear $$", "Budget: $$ per night\n- Hotel A: $$\n- Hotel B: $$$", "Mid-range ($$) places:\n- Foo\n- Bar ($$)", "- pay $$x\n- cost $$",
    "$$ cheap\n- Foo\n$$$ dear\n- Bar", "$$ cheap\n- Foo\n$$ dear", "$$\n- Foo\n$$$\n- Bar", "**$$**\n- a **$$**", "Luxury: $$$\n- Hotel: $$", "Mid-range: $$/night\n- Hotel: $$", "Pay $$x\n\n|a|\n|-|\n|$$|", "Pay $$x\n|a|b|\n|-|-|\n|$$|c|", "|a|b|\n|-|-|\n|$$|c|\n|$$|d|", "a|b\n-|-\n$$|c\nd|$$",
    "|a|b|\n|-|-|\n|$$x|c|\n|y$$|d|", "a|b\n-|-\n$$x|c\nd|y$$", "a|b\n-|-\nc|d\n$$\nx\n$$", "Budget: $$ per night\n- Foo\n$$", "- $$ cheap\n- Foo\n$$", "- $$ cheap\n  # Foo $$ dear", "$$\n\n```\nx\n```\n\n$$",
  ]) { assert.deepEqual(texOf(render(src)), [], src); assert.equal(render(src).replaceAll("$", "€"), render(src.replaceAll("$", "€")), src); }
});
test("markdown: whatever the lines of a `$$` block, it is one equation with that body: at the top, in items, in quotes", () => {
  const lines = ["=", "=", "-", "---", "+ y", "- b", "# x", "> z", "a | b", "--|--", "a | b\n--|--\nc | d", "x", "x &= 1 \\\\", "\\begin{pmatrix}", "1. y", "***"], rnd = random(41);
  const wrong: string[] = [];
  const trim = (t: string) => t.split("\n").map((l) => l.trim()).join("\n");
  for (let k = 0; k < 8000; k++) {
    const bodies = Array.from({ length: 1 + rnd(2) }, () => Array.from({ length: 1 + rnd(5) }, () => lines[rnd(lines.length)]).join("\n"));
    const [first, rest] = [["", ""], ["- ", "  "], ["1. ", "   "], ["- - ", "    "], ["> ", "> "], ["> > ", "> > "], ["> - ", ">   "], ["- > ", "  > "]][rnd(8)];
    const text = ["", "", "Text\n", "Text:\n\n"][rnd(4)] + bodies.map((b) => `$$\n${b}\n$$`).join(["\n", "\nthen\n", "\n\n"][rnd(3)]) + ["", "\nthen", "\n\nthen"][rnd(3)];
    const src = first + text.split("\n").join("\n" + rest);
    if (JSON.stringify(texOf(render(src)).map(trim)) !== JSON.stringify(bodies)) wrong.push(src);
  }
  assert.deepEqual([wrong.length, ...wrong.slice(0, 3)], [0]);
});
test("markdown: price tiers in paragraphs, lists, headings and tables: the page is the one with a euro sign for the dollar", () => {
  const rnd = random(42), pick = <T>(a: T[]) => a[rnd(a.length)], tier = () => pick(["$", "$$", "$$", "$$$", "$$$$"]);
  const lead = () => pick([(t: string) => `Budget: ${t} per night`, (t: string) => `Mid-range (${t}) places:`, (t: string) => `We paid ${t}`, (t: string) => `Around ${t}, or less:`, (t: string) => `Rooms at ${t}/night.`, (t: string) => `Price **${t}**`, () => "Places:"])(tier());
  const entry = () => pick([(t: string) => t, (t: string) => `${t} cheap`, (t: string) => `Hotel A: ${t}`, (t: string) => `Bar (${t})`, (t: string) => `**${t}** Foo`, (t: string) => `Foo ${t}, good`, (t: string) => `${t}: Foo`, () => "Foo"])(tier());
  const list = () => { const mark = pick(["- ", "* ", "1. "]), gap = pick(["\n", "\n", "\n\n"]); return Array.from({ length: 1 + rnd(4) }, (_, i) => mark + entry() + (rnd(4) ? "" : "\n" + " ".repeat(mark.length) + "- " + entry())).join(gap); };
  const table = () => "| Name | Price |\n|---|---|\n" + Array.from({ length: 1 + rnd(4) }, () => `| ${entry()} | ${tier()} |`).join("\n");
  const wrong: string[] = [];
  for (let k = 0; k < 8000; k++) {
    const src = Array.from({ length: 1 + rnd(3) }, () => pick([() => `${lead()}\n${list()}`, () => `${"#".repeat(1 + rnd(3))} ${pick([lead, entry])()}\n${pick([list, lead])()}`, () => `${lead()}\n\n${table()}`, () => `${lead()}\n${table()}`, list, () => `> ${lead()}\n${list()}`])()).join("\n\n");
    if (render(src).replaceAll("$", "€") !== render(src.replaceAll("$", "€"))) wrong.push(src);
  }
  assert.deepEqual([wrong.length, ...wrong.slice(0, 3)], [0]);
});
