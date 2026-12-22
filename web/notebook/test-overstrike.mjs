// ci: checks.3 order=163 runner=bun
// A stream's carriage returns and backspaces (web/notebook/overstrike.js) and a LaTeX output's equations
// (web/notebook/latex-parts.js), as JupyterLab shows them:
// - overstrike-cases.json: streams (each a list of messages) and the text JupyterLab 4.6.7 showed for each, read from
//   its page (the hand-written ones first, then random ones). Here in the same messages, in one, and a unit at a time;
// - the work is linear: every read and write of the line's arrays is counted, those a splice or shift makes to move
//   its elements included, so a line shifted on each backspace fails however fast the machine is.
//   bun web/notebook/test-overstrike.mjs
import { readFileSync } from "node:fs";
import { hasOverstrike, newLine, take } from "./overstrike.js";
import { latexParts } from "./latex-parts.js";

const J = JSON.stringify;
let checks = 0;
const fails = [];
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };

// (as notebook.js draws it: the finished lines, then the line shown, only what changed of it replaced)
function show(messages, line = newLine()) {
  let done = "", shown = "", written = 0;
  for (const m of messages) {
    const r = take(line, m);
    done += r.done;
    shown = shown.slice(0, r.keep) + r.mid + shown.slice(shown.length - r.tail);
    written += r.mid.length + r.done.length;
  }
  return { text: done + shown, written };
}
const cases = JSON.parse(readFileSync(new URL("overstrike-cases.json", import.meta.url), "utf8"));
for (const [messages, want] of cases) {
  const whole = messages.join("");
  for (const [how, ms] of [["as sent", messages], ["in one", [whole]], ["a unit at a time", whole.split("")]]) {
    const got = show(ms).text;
    check(got === want, `${J(messages)} ${how}: ${J(got)}, JupyterLab shows ${J(want)}`);
  }
  if (!hasOverstrike(whole)) check(whole === want, `${J(messages)} has neither, and is shown as it is`);
}
check(cases.length >= 290, `${cases.length} observed streams`);

// ---- linear work
const ops = { n: 0 };
const counted = (a) => new Proxy(a, {
  get(t, k, r) { ops.n++; return Reflect.get(t, k, r); },
  set(t, k, v, r) { ops.n++; return Reflect.set(t, k, v, r); },
  has(t, k) { ops.n++; return Reflect.has(t, k); },
  deleteProperty(t, k) { ops.n++; return Reflect.deleteProperty(t, k); },
});
// (any array of the state, one put there later too)
const countedLine = () => {
  const line = newLine();
  for (const k of Object.keys(line)) if (Array.isArray(line[k])) line[k] = counted(line[k]);
  return new Proxy(line, { set(t, k, v) { t[k] = Array.isArray(v) ? counted(v) : v; return true; } });
};
const N = 4000, long = "x".repeat(N);
for (const [what, messages] of [
  ["backspaces over a long line", [long + "\r" + "y\b".repeat(N)]],
  ["the same, a message each", [long, "\r", ...Array(N).fill("y\b")]],
  ["backspaces at the end of a long line", [long + "y\b".repeat(N)]],
  ["a progress bar", Array.from({ length: N }, (_, i) => `\r${i} of ${N}`)],
  ["a progress bar over a long line", [long, ...Array.from({ length: N }, (_, i) => "\r" + (i % 10))]],
  ["returns alone", [long, ...Array(N).fill("\r"), "z"]],
  ["a long line in many messages after a return", ["a\r", ...Array(N).fill("bc")]],
]) {
  const chars = messages.join("").length;
  ops.n = 0;
  const { written } = show(messages, countedLine());
  // (a handful of reads and writes per character; shifting the line on each would be over N / 2 of them)
  check(ops.n <= 30 * chars, `${what}: ${ops.n} array operations for ${chars} characters`);
  check(written <= 3 * chars, `${what}: ${written} characters written to the page for ${chars}`);
}

// ---- LaTeX: [source, parts], a string for text, [TeX, displayed] for an equation (JupyterLab 4.6.7's reading)
for (const [src, want] of [
  ["$x^2$", [["x^2", false]]], ["$$x^2$$", [["x^2", true]]],
  ["\\(\\frac{1}{2}\\)", [["\\frac{1}{2}", false]]], ["\\[\\frac{1}{2}\\]", [["\\frac{1}{2}", true]]],
  ["$\\alpha$ and $\\beta$", [["\\alpha", false], " and ", ["\\beta", false]]],
  ["text $a$ then $$b$$ and \\(c\\) end", ["text ", ["a", false], " then ", ["b", true], " and ", ["c", false], " end"]],
  ["x^2", ["x^2"]], ["\\frac{1}{2}", ["\\frac{1}{2}"]], ["", []],
  ["cost \\$5 and $x$", ["cost $5 and ", ["x", false]]], ["$x$ costs 5$", [["x", false], " costs 5$"]], ["$x\\$y$", [["x\\$y", false]]],
  ["\\$x\\$", ["$x$"]], ["$a\nb$", [["a\nb", false]]], ["$ x $", [[" x ", false]]], ["$$a$$ $$b$$", [["a", true], " ", ["b", true]]],
  ["$\\text{$a$}$", [["\\text{$a$}", false]]], ["$$$$ x", [["", true], " x"]],
  ["\\begin{equation}a=b\\end{equation}", [["\\begin{equation}a=b\\end{equation}", true]]],
  ["\\begin{align}a&=b\\\\c&=d\\end{align} so", [["\\begin{align}a&=b\\\\c&=d\\end{align}", true], " so"]],
  ["$\\begin{matrix}a\\\\b\\end{matrix}$", [["\\begin{matrix}a\\\\b\\end{matrix}", false]]],
]) {
  const got = latexParts(src).map((p) => (typeof p === "string" ? p : [p.tex, p.display]));
  check(J(got) === J(want), `${J(src)}: ${J(got)}, want ${J(want)}`);
}
// (nothing lost, however malformed: the parts as written are the source (one with "\$", shown as "$", apart); and equations
//  never closed don't make it read to the end each time)
{
  let seed = 9176;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const bits = ["$", "$$", "\\(", "\\)", "\\[", "\\]", "{", "}", "\\", "\\\\", "a", " ", "\n", "\\begin{b}", "\\end{b}"];
  let bad = null;
  for (let i = 0; i < 20000 && !bad; i++) {
    const src = Array.from({ length: rnd(12) }, () => bits[rnd(bits.length)]).join("");
    if (src.includes("\\$")) continue;
    if (latexParts(src).map((p) => (typeof p === "string" ? p : p.raw)).join("") !== src) bad = src;
  }
  check(!bad, `parts lose text of ${J(bad)}`);
  let reads = 0;
  const src = "\\( ".repeat(20000), starts = String.prototype.startsWith;
  String.prototype.startsWith = function (...a) { reads++; return starts.apply(this, a); };
  try { latexParts(src); } finally { String.prototype.startsWith = starts; }
  check(reads <= 60 * src.length, `20,000 equations never closed: ${reads} reads for ${src.length} characters`);
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.slice(0, 40).join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
