// ci: checks.2 order=61 runner=bun
// Long Markdown renders in a time that grows with its length (web/markdown.ts, web/markdown-lexer.ts): 10,000 lines of
// each kind below, in Bun and in Node, as their regular expression engines slow down on different texts. Each is
// rendered in a process of its own, stopped at the limit. And the lexer that makes it so gives the tokens Marked's
// own methods give with its rules, and Marked's own where those rules are the same.
//   bun web/test-markdown-long.mjs
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Lexer, Tokenizer } from "marked";
import { newLexer, underlinedRule } from "./markdown-lexer";
import { render } from "./markdown";

const LINES = 10000, LIMIT = 10000, DEEPEST = 8000; // (1.6 s at most where this was written)
// (the first of the text's lines, and the others: math opened at each line, or once and never closed)
const line = {
  words: ["aa"], dollars: ["$$a"], dollar: ["$a"], bracket: ["\\[a"], paren: ["\\(a"], equation: ["\\begin{equation}a"],
  "dollars once": ["$$a", "aa"], "bracket once": ["\\[a", "aa"], "equation once": ["\\begin{equation}a", "aa"], "no-break space": ["a\u00a0"],
  // ("*" and "_" that begin emphasis and that nothing ends, or only the last)
  patterns: ["see *.py"], "arguments": ["f(*args, **kw)"], "low lines": ["_a"], "strong and not": ["**a *b*"], "strong in what isn't": ["*a **b**"],
};
const lines = ([first, rest = first], before) => `${before}${first}\n` + `${before}${rest}\n`.repeat(LINES - 1);
const shape = {
  lines: (l) => lines(l, ""),
  quote: (l) => lines(l, "> "),
  items: (l) => lines(l, "- "),
  item: (l) => "- x\n" + lines(l, "  "),
  "quote in an item": (l) => "- x\n" + lines(l, "  > "),
  "item in a quote": (l) => "> - x\n" + lines(l, ">   "),
  "item of short runs": (l) => "- x\n" + `${`  ${l[0]}\n`.repeat(4)}\n`.repeat(LINES * 2),
  "item with a heading at its end": (l) => "- x\n" + lines(l, "  ") + "  # h\n  ===\n",
};

if (process.argv[2] === "one") {
  // (as a notebook's text, and as a chat's, where \\( and \\[ open math)
  for (const texParens of [false, true]) if (render(shape[process.argv[3]](line[process.argv[4]]), { texParens }).length < LINES * 2) process.exit(3);
  process.exit(0);
}
// (how deep text can be nested before the stack ends, by Marked's lexer or this one: the most of three tries, once warm)
if (process.argv[2] === "deep") {
  const lex = process.argv[4] === "marked" ? (s) => new Lexer({ gfm: true }).lex(s) : (s) => newLexer({ gfm: true }).lex(s);
  const fits = (n) => { for (let k = 0; k < 3; k++) try { lex(process.argv[3].repeat(n) + "a" + (process.argv[5] ?? "").repeat(n)); return true; } catch (e) { if (!(e instanceof RangeError)) throw e; } return false; };
  for (let k = 0; k < 30; k++) fits(300);
  let lo = 1, hi = DEEPEST;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (fits(m)) lo = m; else hi = m; }
  console.log(lo);
  process.exit(0);
}
// (emphasis in emphasis, most of the text in the innermost; and one long run: how long this lexer and Marked's take)
const NEST = "**".repeat(400), full = `${NEST}x ${"*a* ".repeat(4000)}x${NEST}`;
if (process.argv[2] === "full") { newLexer({ gfm: true }).lex(full); process.exit(0); }
if (process.argv[2] === "page") {
  const { render } = await import("./markdown"), c = process.argv[3];
  process.exit((render(c.repeat(4000) + "x" + c.repeat(4000)).match(/<strong>/g) ?? []).length === 2000 ? 0 : 1);
}
if (process.argv[2] === "run") {
  const s = `hello ${process.argv[3].repeat(12000)} end`, took = { ours: Infinity, theirs: Infinity };
  for (let k = 0; k < 5; k++) for (const [who, l] of [["theirs", new Lexer({ gfm: true })], ["ours", newLexer({ gfm: true })]]) { const t = performance.now(); l.lex(s); took[who] = Math.min(took[who], performance.now() - t); }
  console.log(JSON.stringify(took));
  process.exit(0);
}

let fails = 0;
const ok = (c, what) => { console.log((c ? "ok   " : "FAIL ") + what); if (!c) fails++; };

// ---- the same tokens as Marked's
let seed = 20261223;
const pick = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff, (seed >> 8) % n);
const parts = ["a", "b c", "===", "---", "=", "-", "--- ", "  ===", "    ===", "  - ", "- ", "1. ", "* ", "> ", "# h", "```", "~~~", "$$a", "| a | b |", "|--|--|", "<div>", "</div>", "<!-- x", "[a]: b", "\u2028", "\u2029", "\t", " ", "    ", "***", "*e*", "`c", "[ ] ", "\\"];
let headings = 0, differ = null;
// (its rules, but no run of lines remembered; Marked's as they are where they read the same)
function wanted(s) {
  const plain = new Lexer({ gfm: true });
  // (a tab after an underline, U+2028 or U+2029: read differently from Marked)
  if (/[=-][ \t]*\t|[\u2028\u2029]/.test(s)) {
    plain.tokenizer.rules = newLexer({ gfm: true }).tokenizer.rules;
    plain.tokenizer.lheading = function (src) {
      const rules = { ...this.rules, block: { ...this.rules.block, lheading: underlinedRule(this) } };
      return Tokenizer.prototype.lheading.call(Object.create(this, { rules: { value: rules } }), src);
    };
  }
  return JSON.stringify(plain.lex(s));
}
const same = (s) => JSON.stringify(newLexer({ gfm: true }).lex(s)) === wanted(s);
// (a run looked through, then a text that begins like its end and goes on differently, with as much left after it)
for (const s of ["- aa\n  # hi\n- aab\n  ===\n", "- a\n  ---\u2028b\n- a\n  ---\n  #\n"]) ok(same(s), `Marked's own tokens for ${JSON.stringify(s)}`);
// (and many short ones of repeated words, where that comes up by chance)
const few = ["a", "aa", "aab", "ab", "b", "===", "---", "# h", "#", "\u2028", "\r", "```", "| a |", "|--|", "> ", "- "];
for (let n = 0; n < 30000 && !differ; n++) {
  let s = "";
  for (let i = 2 + pick(5); i > 0; i--) s += ["- ", "- ", "  ", "  ", "> ", ""][pick(6)] + few[pick(few.length)] + (pick(3) ? "" : few[pick(few.length)]) + (pick(9) ? "\n" : "\n\n");
  if (!same(s)) differ = s;
}
ok(!differ, `30000 short texts of a few words: Marked's own tokens${differ ? `; not for ${JSON.stringify(differ)}` : ""}`);
differ = null;
for (let n = 0; n < 6000 && !differ; n++) {
  let s = ["", "", "- ", "> ", "1. ", "- - "][pick(6)];
  for (let i = 1 + pick(14); i > 0; i--) {
    for (let k = pick(4); k >= 0; k--) s += parts[pick(parts.length)];
    s += (pick(8) ? "\n" : "\n\n") + ["", "", "  ", "> ", "    ", "   "][pick(6)];
  }
  const want = wanted(s);
  if (/"type":"heading","raw":"[^#]/.test(want)) headings++;
  if (JSON.stringify(newLexer({ gfm: true }).lex(s)) !== want) differ = s;
}
ok(!differ && headings > 300, `6000 random texts, ${headings} with underlined headings: Marked's own tokens${differ ? `; not for ${JSON.stringify(differ)}` : ""}`);

// (emphasis, begun and ended, within words and beside signs, and in strong text of the other sign)
differ = null;
const marks = ["*", "**", "***", "_", "__", "___", "a", "b ", " ", ".", "(", ")", "\"", "é", "😀", "\\", "`", "[a](b*)", "<b>", "~", "\n", "\u00a0"], fewMarks = ["*", "**", "_", "__", "a", " ", "."];
let emphasized = 0;
for (let n = 0; n < 40000 && !differ; n++) {
  const from = n % 2 ? marks : fewMarks, s = Array.from({ length: 2 + pick(n % 3 ? 14 : 36) }, () => from[pick(from.length)]).join(""), of = (l) => JSON.stringify(l.inlineTokens(s));
  const want = of(new Lexer({ gfm: true }));
  if (/"type":"(?:em|strong)"/.test(want)) emphasized++;
  if (of(newLexer({ gfm: true })) !== want) differ = s;
}
ok(!differ && emphasized > 8000, `40000 random texts of * and _, ${emphasized} with emphasis: Marked's own tokens${differ ? `; not for ${JSON.stringify(differ)}` : ""}`);

// ---- long texts
const dir = mkdtempSync(join(tmpdir(), "sb-md-"));
try {
  const built = await Bun.build({ entrypoints: [fileURLToPath(import.meta.url)], target: "node", outdir: dir, naming: "long.mjs" });
  if (!built.success) throw new Error(built.logs.join("\n"));
  const one = (engine, s, l) => new Promise((done) => {
    const t0 = performance.now(), p = spawn(engine, [join(dir, "long.mjs"), "one", s, l], { stdio: ["ignore", "ignore", "inherit"] });
    const t = setTimeout(() => p.kill("SIGKILL"), LIMIT);
    p.on("close", (code, signal) => { clearTimeout(t); done({ code, signal, ms: Math.round(performance.now() - t0) }); });
  });
  const todo = [];
  for (const [name, engine] of [["Bun", process.execPath], ["Node", "node"]]) for (const s in shape) for (const l in line) if (s !== "item of short runs" || l === "words") todo.push([name, engine, s, l]);
  let slowest = 0;
  const bad = [];
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, cpus().length - 1)) }, async () => {
    for (let j; (j = todo.shift()); ) {
      const r = await one(j[1], j[2], j[3]);
      slowest = Math.max(slowest, r.ms);
      if (r.code !== 0) bad.push(`${j[0]}, ${j[2]}, ${j[3]}: ${r.signal ? `not done in ${LIMIT / 1000} s` : `exit ${r.code}`}`);
    }
  }));
  // (text nested deep: as deep as with Marked's lexer. Without the engines' optimizing compilers: a function takes less of
  //  the stack once it's compiled, which happens at another moment in each run, so the depth differed by a tenth from run
  //  to run, on either side. Without them it's the same number each time. Bun's stack made smaller, so that it ends)
  const plain = { Bun: [[], { BUN_JSC_useDFGJIT: "0", BUN_JSC_maxPerThreadStackUsage: "1000000" }], Node: [["--no-opt", "--no-maglev", "--no-sparkplug"], {}] };
  const deep = (name, engine, nest, which, end = "") => new Promise((done) => execFile(engine, [...plain[name][0], join(dir, "long.mjs"), "deep", nest, which, end], { encoding: "utf8", env: { ...process.env, ...plain[name][1] } }, (e, out) => done(e ? 0 : Number(out))));
  for (const [name, engine] of [["Bun", process.execPath], ["Node", "node"]]) await Promise.all([["> "], ["- "], ["> - "], ["**", "**"], ["__", "__"]].map(async ([nest, end]) => {
    const [theirs, ours] = await Promise.all([deep(name, engine, nest, "marked", end), deep(name, engine, nest, "ours", end)]);
    // (DEEPEST: the search's own end, not the stack's)
    ok(theirs > 300 && theirs < DEEPEST - 1 && ours >= theirs * 0.92, `${name}: ${JSON.stringify(nest)} nested ${ours} deep, ${theirs} with Marked's lexer`);
  }));
  // (what is known of a text isn't kept while most of it is read as nested in it)
  const small = await new Promise((done) => execFile("node", ["--max-old-space-size=64", join(dir, "long.mjs"), "full"], { encoding: "utf8" }, (e) => done(!e)));
  ok(small, "emphasis in emphasis, 400 deep, with thousands of short ones in the innermost: read with little memory");
  for (const c of ["*", "_"]) {
    ok(await new Promise((done) => execFile("node", [join(dir, "long.mjs"), "page", c], { encoding: "utf8" }, (e) => done(!e))), `emphasis nested 2000 deep with ${c}, on a page: shown`);
    const took = await new Promise((done) => execFile("node", [join(dir, "long.mjs"), "run", c], { encoding: "utf8" }, (e, out) => done(e ? { ours: Infinity, theirs: 0 } : JSON.parse(out))));
    ok(took.ours <= took.theirs * 1.4, `one long run of ${c}: no slower than Marked's lexer (${Math.round(took.ours)} ms, ${Math.round(took.theirs)} ms)`);
  }
  ok(!bad.length, `${LINES} lines (100000 in short runs) of each kind, in Bun and in Node: each within ${LIMIT / 1000} s (the slowest ${slowest} ms)${bad.length ? "\n  " + bad.join("\n  ") : ""}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
