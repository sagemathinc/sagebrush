// ci: checks.2 order=61 runner=bun
// Long Markdown renders in a time that grows with its length (web/markdown.ts, web/markdown-lexer.ts): 10,000 lines of
// each kind below, in Bun and in Node, as their regular expression engines slow down on different texts. Each is
// rendered in a process of its own, stopped at the limit. And the lexer that makes it so gives Marked's own tokens.
//   bun web/test-markdown-long.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Lexer } from "marked";
import { newLexer } from "./markdown-lexer";
import { render } from "./markdown";

const LINES = 10000, LIMIT = 10000; // (1.6 s at most where this was written)
const line = { words: "aa", dollars: "$$a", dollar: "$a", bracket: "\\[a", paren: "\\(a", equation: "\\begin{equation}a" };
const shape = {
  lines: (l) => `${l}\n`.repeat(LINES),
  quote: (l) => `> ${l}\n`.repeat(LINES),
  items: (l) => `- ${l}\n`.repeat(LINES),
  item: (l) => "- x\n" + `  ${l}\n`.repeat(LINES),
  "quote in an item": (l) => "- x\n" + `  > ${l}\n`.repeat(LINES),
  "item in a quote": (l) => "> - x\n" + `>   ${l}\n`.repeat(LINES),
  "item with a heading at its end": (l) => "- x\n" + `  ${l}\n`.repeat(LINES) + "  # h\n  ===\n",
};

if (process.argv[2] === "one") {
  const html = render(shape[process.argv[3]](line[process.argv[4]]));
  process.exit(html.length >= LINES * 2 ? 0 : 3);
}

let fails = 0;
const ok = (c, what) => { console.log((c ? "ok   " : "FAIL ") + what); if (!c) fails++; };

// ---- the same tokens as Marked's
let seed = 20261223;
const pick = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff, (seed >> 8) % n);
const parts = ["a", "b c", "===", "---", "=", "-", "--- ", "  ===", "    ===", "  - ", "- ", "1. ", "* ", "> ", "# h", "```", "~~~", "$$a", "| a | b |", "|--|--|", "<div>", "</div>", "<!-- x", "[a]: b", "\u2028", "\u2029", "\t", " ", "    ", "***", "*e*", "`c", "[ ] ", "\\"];
let headings = 0, differ = null;
for (let n = 0; n < 6000 && !differ; n++) {
  let s = ["", "", "- ", "> ", "1. ", "- - "][pick(6)];
  for (let i = 1 + pick(14); i > 0; i--) {
    for (let k = pick(4); k >= 0; k--) s += parts[pick(parts.length)];
    s += (pick(8) ? "\n" : "\n\n") + ["", "", "  ", "> ", "    ", "   "][pick(6)];
  }
  const want = JSON.stringify(new Lexer({ gfm: true }).lex(s));
  if (/"type":"heading","raw":"[^#]/.test(want)) headings++;
  if (JSON.stringify(newLexer({ gfm: true }).lex(s)) !== want) differ = s;
}
ok(!differ && headings > 300, `6000 random texts, ${headings} with underlined headings: Marked's own tokens${differ ? `; not for ${JSON.stringify(differ)}` : ""}`);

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
  for (const [name, engine] of [["Bun", process.execPath], ["Node", "node"]]) for (const s in shape) for (const l in line) todo.push([name, engine, s, l]);
  let slowest = 0;
  const bad = [];
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, cpus().length - 1)) }, async () => {
    for (let j; (j = todo.shift()); ) {
      const r = await one(j[1], j[2], j[3]);
      slowest = Math.max(slowest, r.ms);
      if (r.code !== 0) bad.push(`${j[0]}, ${j[2]}, ${j[3]}: ${r.signal ? `not done in ${LIMIT / 1000} s` : `exit ${r.code}`}`);
    }
  }));
  ok(!bad.length, `${LINES} lines of each kind, in Bun and in Node: each within ${LIMIT / 1000} s (the slowest ${slowest} ms)${bad.length ? "\n  " + bad.join("\n  ") : ""}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
