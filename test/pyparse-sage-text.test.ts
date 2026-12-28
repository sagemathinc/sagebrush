// preparse's text (pyparse/src/sage-text.ts): Sage 10.10's, character by character, where Sage's is Python and means what
// we mean; every other answer stands in test/fixtures/pyparse-sage/text-differences.json with our text.
//   answers.json       [level of implicit multiplication, input, preparse(input)]
//   text-answers.json  [input, options (file: preparse_file), Sage's text, "manual", "faq" or "probe"]
//   SAGE_SYNTAX_LIBRARY=/usr/lib/python3.14 node --test dist/test/pyparse-sage-text.test.js      a whole library too
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse, PegenError } from "../pyparse/src/index";
import { parseSage, lowerSage } from "../pyparse/src/sage";
import { preparseText, preparseFileText } from "../pyparse/src/sage-text";

const data = (name: string) => JSON.parse(readFileSync("test/fixtures/pyparse-sage/" + name, "utf8"));
const show = (v: any) => JSON.stringify(v);
type Row = { key: string; input: string; options: any; sage: string; where: string };

const rows: Row[] = [
  ...data("answers.json").map(([implicit, input, sage]: any) => ({ input, options: implicit ? { implicit } : {}, sage, where: "probe" })),
  ...data("text-answers.json").map(([input, options, sage, where]: any) => ({ input, options, sage, where })),
].map((r: any) => ({ ...r, key: show([r.options, r.input]) }));

function text(input: string, { file, ...options }: any): string {
  return file ? preparseFileText(input, options) : preparseText(input, options);
}

/** The tree, or null for a text that is refused. */
function tree(f: () => any): any {
  try {
    return f();
  } catch (e) {
    if (e instanceof PegenError) return null;
    throw e;
  }
}

/** The string of `str().join(map(chr, [49, 46, 53]))`, Sage's way around quotes in f-strings; undefined for any other node. */
function joined(n: any): string | undefined {
  if (n?._type !== "Call" || n.func._type !== "Attribute" || n.func.attr !== "join" || n.func.value.func?.id !== "str" || n.args[0]?.func?.id !== "map") return undefined;
  return String.fromCharCode(...n.args[0].args[1].elts.map((e: any) => Number(e.value)));
}

/** Where two trees differ, places apart, or null.  In the text the name Ellipsis stands for "...", __tmp__ is bound, and 2E5 may be 2e5. */
function differ(a: any, b: any, at = ""): string | null {
  if (a?._type === "Constant" && typeof a.value === "string" && (joined(b) ?? b?.value) === a.value.replace(/^([0-9._]+)E/, "$1e")) return null;
  if (a?._type === "Constant" && typeof a.value === "string" && joined(b) === a.value) return null;
  if (b?._type === "Name" && b.id === "Ellipsis" && a?._type === "Constant" && a.value?.name === "Ellipsis") return null;
  if (a?._type === "Expr" && b?._type === "Assign" && b.targets[0].id === "__tmp__") return differ(a.value, b.value, at);
  if (Object.is(a, b)) return null;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return `${at}: ${String(a)} and ${String(b)}`;
  if (a._type !== b._type) return `${at}: ${a._type} and ${b._type}`;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (/^(end_)?(lineno|col_offset)$/.test(k) || k === "silent") continue;
    const r = differ(a[k] ?? null, b[k] ?? null, `${at}.${k}`);
    if (r !== null) return r;
  }
  return null;
}

function none(failures: string[]): void {
  assert.ok(failures.length === 0, `${failures.length} failed\n${failures.slice(0, 20).join("\n")}`);
}

test("Sage 10.10's texts, character by character", () => {
  const listed = new Map<string, string>(), failures: string[] = [];
  for (const g of data("text-differences.json")) for (const [options, input, ours] of g.rows) listed.set(show([options, input]), ours);
  let same = 0;
  for (const r of rows) {
    const got = text(r.input, r.options), want = listed.get(r.key);
    if (got === r.sage) same++;
    if (got === r.sage ? want !== undefined : got !== want) failures.push(`${r.key}\n    got  ${show(got)}\n    Sage ${show(r.sage)}\n    list ${show(want)}`);
    if (r.where !== "probe" && got !== r.sage) failures.push(`${r.key}: an example of the manual`);
    listed.delete(r.key);
  }
  for (const k of listed.keys()) failures.push(`${k}: listed, but there is no answer of Sage's`);
  none(failures);
  assert.ok(same > 0.85 * rows.length, `${same} of ${rows.length}`);
});

test("the text means what lowerSage makes", () => {
  const failures: string[] = [];
  let n = 0;
  for (const r of rows) {
    // (on purpose: f"{2^2=}" shows its text, which is Sage's here; f(x,) and f(x,y,) have var("x,") and var("x,y,"))
    if (r.options.file || r.options.do_time || r.options.numeric_literals === false || /=\}|^f\([^()]*,\s*\)/.test(r.input)) continue;
    const input = r.options.ignore_prompts ? r.input.replace(/^(sage:|>>>)\s*/, "") : r.input;
    const want = tree(() => lowerSage(parseSage(input, "exec", { implicit: r.options.implicit, file: r.options.file })));
    if (want === null) continue;
    n++;
    const got = text(r.input, r.options), t = tree(() => parse(got));
    const d = t === null ? "the text is no Python" : differ(want, t);
    if (d !== null) failures.push(`${r.key} ${show(got)}: ${d}`);
  }
  none(failures);
  assert.ok(n > 2000, `only ${n}`);
});

test("line ends, blanks, options", () => {
  const same: [string, any, string][] = [
    ["1\r\n[1..\r\n3]\r\n", {}, "Integer(1)\r\n(ellipsis_range(Integer(1),Ellipsis,\r\nInteger(3)))\r\n"],
    ["\ufeff1", {}, "\ufeffInteger(1)"],
    ["\u{1d538} = 2^3 # \u{1d538}^1\nR.<\u00e9> = f()", {}, "\u{1d538} = Integer(2)**Integer(3) # \u{1d538}^1\nR = f(names=('\u00e9',)); (\u00e9,) = R._first_ngens(1)"],
    ["else\\\n5", {}, "else Integer(5)"],
    ["x = yield...", {}, "x = yield Ellipsis"],
    ["from . import a; from ...c import d; x = (yield from ...)", {}, "from . import a; from ...c import d; x = (yield from Ellipsis)"],
    ["from .. import b; from ...c import d; x = (yield from ...)", {}, "from .. import b; from ...c import d; x = (yield from ...)"],
    ["1".repeat(4300), {}, `Integer(${"1".repeat(4300)})`],
    ["1".repeat(4301), {}, `Integer('${"1".repeat(4301)}')`],
    ["$ 2^3 ? 1__0 'a", {}, "$ Integer(2)**Integer(3) ? 1__0 'a"],
    ["time R.<x> = f(1); time y", { do_time: true, implicit: 0 }, text("time R.<x> = f(1)", { do_time: true }) + "; " + text("time y", { do_time: true })],
    // (Sage's answer: the `else` after the ";" belongs to the next statement)
    ["time if x; y if a else b", { do_time: true }, text("time if x", { do_time: true }) + "; y if a else b"],
    ["time is x; time.y; time = 1", { do_time: true }, "time is x; time.y; time = Integer(1)"],
    ["from __future__ import annotations; x = 1\n", { file: true }, "from __future__ import annotations; _sage_const_1 = Integer(1); x = _sage_const_1 "],
  ];
  const failures = same.filter(([input, options, want]) => text(input, options) !== want).map(([input, options]) => `${show(input).slice(0, 80)}: ${show(text(input, options)).slice(0, 300)}`);
  none(failures);
  assert.throws(() => preparseText("1", { reset: false }), /reset/);
});

test("words in any order: never refused, and always an end", () => {
  let seed = 11;
  const r = (k: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % k;
  const words = ["R", "x", "f", "5", "1.5", "2j", "5r", ".0", ".0r", ".<", "<", ">", "=", "[]", "[", "]", "(", ")", "..", "...", ".", ",", "^", "^^", ":", "if", "for", "in", '"s"', "f\"{", '}"', "f'", "'",
    "\n", " ", "  ", "\n  ", "\n ", "\\", "\\\n", "*", "-", "x.0", "R.<x> = QQ[]", "f(x) = x", "[1..3]", "step=2", "{", "}", "\u00e9", "\u20ac", "\u{1d538}", ";", "1__0", "0x1", "!", "$", "?", "\t", "#c\n", '"""', "\0", "time "];
  const failures: string[] = [];
  for (let i = 0; i < 20000; i++) {
    let src = "";
    for (let j = 1 + r(12); j > 0; j--) src += words[r(words.length)] + (r(3) === 0 ? " " : "");
    const options = { implicit: [0, 0, 5, 10][r(4)], do_time: r(4) === 0, file: r(4) === 0 };
    try {
      const got = text(src, options), want = tree(() => lowerSage(parseSage(src, "exec", { implicit: options.implicit, file: options.file })));
      if (want === null || options.do_time || options.file || /=\s*\}|,\s*\)/.test(src)) continue;
      const t = tree(() => parse(got)), d = t === null ? "no Python" : differ(want, t);
      if (d !== null) failures.push(`${show([options, src])} ${show(got)}: ${d}`);
    } catch (e) {
      failures.push(`${show([options, src])}: ${String((e as Error).stack).slice(0, 300)}`);
    }
  }
  none(failures);
});

test("6,400 lines in well under a second, also when they are not right", () => {
  const block = "def f_N(x, y=2):\n    \"\"\"A line 2^3\"\"\"\n    R.<a, b> = QQ[]  # c\n    g(t) = t^2 + 1.5*t - N\n    for i in [1..N]:\n        if i^2 > 10 and x.0 != 3r:\n            y += f\"{i^2}: {x[1]}\"\n    return [a^i + 2*b for i in range(10)], y/3\n";
  let src = "";
  for (let i = 0; i < 800; i++) src += block.replace(/N/g, String(i));
  const wrong = src + "x = 1__0 + (\n" + ") ? 2^3\n".repeat(200);
  for (const [what, s] of [["right", src], ["wrong", wrong]]) {
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      preparseText(s);
      best = Math.min(best, performance.now() - t0);
    }
    assert.ok(best < 1000, `${what}: ${best.toFixed(0)} ms`);
  }
});

// (powers and signs: the parser and the text are loops, so their number has no limit from the stack)
test("the text of long chains of powers and signs", () => {
  const n = 8000, text = preparseText(Array(n).fill("x").join("^-"));
  assert.equal(text, Array(n).fill("x").join("**-"));
  assert.equal(preparseText("- + ~ ".repeat(n / 4) + "x"), "- + ~ ".repeat(n / 4) + "x");
});

test("many timed statements on one line take linear time", () => {
  const n = 40000, t0 = performance.now(), got = preparseText("time if x;".repeat(n), { do_time: true }), ms = performance.now() - t0;
  assert.equal(got, (preparseText("time if x", { do_time: true }) + ";").repeat(n));
  assert.ok(ms < 3000, `${ms.toFixed(0)} ms`);
});

// (300 and 3,000 of each kind in each other give Sage's text too.  A text that is deeper than the parser's stack is read
// in pieces, so what stands before and after it is still rewritten)
test("deep texts: never refused, and what stands beside them is rewritten", () => {
  const n = 8000, r = (s: string) => s.repeat(n);
  const deep: Record<string, string> = {
    not: r("not ") + "2", lambda: r("lambda: ") + "2", "lambda x": r("lambda x: ") + "2", "if else": r("1 if x else ") + "2", "**": r("2^") + "2",
    signs: r("- ~") + "2", "<": r("2<") + "2", "x.a": "x" + r(".a") + "^2", "x.0": "x" + r(".0") + "^2", "f(2)": "f" + r("(2)"), "f[2]": "f" + r("[2]"), "+": r("2+") + "2", and: r("2 and ") + "2",
    "x = ": r("x = ") + "2", elif: "if x: 2\n" + r("elif x: 2\n"), "for in": "[2 " + r("for x in y ") + "]", "case |": "match x:\n  case " + r("2r|") + "3: 2", "f{}": 'f"' + r("{2}") + '"', "\\": r("x+\\\n") + "2",
    // (brackets: Python refuses more than 200, and await await x, so the text gets the tokens' part)
    await: r("await ") + "2",
    "(": r("(") + "2" + r(")"), "[": r("[") + "2" + r("]"), "{": r("{") + "2" + r("}"), "f(": r("f(") + "2" + r(")"), "x[": r("x[") + "2" + r("]"), "(1..": r("(1..") + "2" + r(")"), "(-f(not x[lambda: ": r("(-f(not x[lambda: ") + "2" + r("]))"),
    'f"{': r('f"{') + "2" + r('}"'), "( alone": r("(") + "2", ") alone": r(")") + "2",
  };
  const failures: string[] = [];
  for (const [name, d] of Object.entries(deep)) {
    const read = !/^(?:await|[(\[{)]|f\(|x\[|f"\{)/.test(name) || name === "f(2)", quoted = name === 'f"{';
    for (const options of name === "not" || name === "(" ? [{}, { file: true }] : [{}]) {
      const t0 = performance.now(), got = text(`R.<x> = QQ[]\n${d}\nS.<y> = QQ[]\n`, options), ms = performance.now() - t0;
      const ends = got.includes("R = QQ['x']; (x,) = R._first_ngens(1)\n") && got.replace(/\n$/, "").endsWith("\nS = QQ['y']; (y,) = S._first_ngens(1)");
      if (read && !ends) failures.push(`${name} ${show(options)}: the statements beside it`);
      if (!quoted && !/Integer\(2\)|_sage_const_2 /.test(got)) failures.push(`${name} ${show(options)}: 2 as typed`);
      if (ms > 3000) failures.push(`${name} ${show(options)}: ${ms.toFixed(0)} ms`);
    }
  }
  none(failures);
});

test("every line end stays where it was typed", () => {
  const ends = ["\r\n", "\r", "\n", "\r\n"], failures: string[] = [];
  const mixed = (s: string) => {
    let k = 0;
    return s.replace(/\n/g, () => ends[k++ % ends.length]);
  };
  let n = 0;
  for (const r of rows) {
    if (r.options.file || !r.input.includes("\n") || /\r|\\\n/.test(r.input)) continue;
    const plain = text(r.input, r.options);
    if (plain.split("\n").length !== r.input.split("\n").length) continue; // (blanks beside a ".." go, and line ends with them)
    n++;
    if (text(mixed(r.input), r.options) !== mixed(plain)) failures.push(`${r.key}: ${show(text(mixed(r.input), r.options))}`);
  }
  none(failures);
  assert.ok(n > 300, `only ${n}`);
});

function pythonFiles(dir: string, most = Infinity): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const f = join(dir, e.name);
    if (e.isDirectory()) out.push(...pythonFiles(f, most));
    else if (e.name.endsWith(".py") && statSync(f).size <= most) out.push(f);
  }
  return out;
}

/** Whole files: their text has the tree that lowerSage makes. */
function library(files: string[]): void {
  const failures: string[] = [];
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    if (/=\s*(![rsa]\s*)?[:}]/.test(src) && /=\s*(![rsa])?(:[^{}"']*)?\}/.test(src)) continue; // (f"{x=}")
    const want = tree(() => lowerSage(parseSage(src)));
    if (want === null) continue;
    const t = tree(() => parse(preparseText(src))), d = t === null ? "the text is no Python" : differ(want, t);
    if (d !== null) failures.push(`${f}: ${d}`);
  }
  none(failures);
}
// (Python text, only read: the smaller files, one in five)
const small = existsSync("lib") ? pythonFiles("lib", 60000).filter((_f, i) => i % 5 === 0) : [];
test("the text of Python files: files of lib/", small.length === 0 ? { skip: "no Python files in lib/ of the working folder" } : {}, () => library(small));
const folder = process.env.SAGE_SYNTAX_LIBRARY;
test("the text of Python files: SAGE_SYNTAX_LIBRARY", folder ? {} : { skip: "SAGE_SYNTAX_LIBRARY names no folder" }, () => library(pythonFiles(folder!)));
