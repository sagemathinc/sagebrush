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
import { LATEX_MAX, frameOutputs, latexParts } from "./latex-parts.js";
import { LIMITS, encode } from "../output-shell/protocol.js";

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
const ops = { n: 0, max: Infinity };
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
  ["\\begin{equation}a=b\\end{equation}", [["\\begin{equation*}a=b\\end{equation*}", true]]],
  ["\\begin{align}a&=b\\\\c&=d\\end{align} so", [["\\begin{align*}a&=b\\\\c&=d\\end{align*}", true], " so"]],
  // (spaces before the brace; no number, no label shown; environments KaTeX hasn't)
  ["\\begin {align}a&=b\\end {align}", [["\\begin{align*}a&=b\\end{align*}", true]]], ["\\begin{align}a\\end\n\t{align} b", [["\\begin{align*}a\\end{align*}", true], " b"]],
  ["\\begin {matrix}a\\end {matrix}", [["\\begin {matrix}a\\end {matrix}", true]]], ["\\begin  x{a} $y$", ["\\begin  x{a} ", ["y", false]]], ["\\begins {a}x\\end{a}", ["\\begins {a}x\\end{a}"]],
  ["\\begin{equation}\\label{eq:x}x=1\\end{equation}", [["\\begin{equation*}x=1\\end{equation*}", true]]], ["$$\\label {a}x\\labelsep\\\\label{b}$$", [["x\\labelsep\\\\label{b}", true]]],
  ["\\begin{eqnarray}a&=&b\\end{eqnarray}", [["\\begin{darray}{rcl}a&=&b\\end{darray}", true]]], ["\\begin{multline}a\\\\b\\end{multline}", [["\\begin{gather*}a\\\\b\\end{gather*}", true]]],
  ["$$\\begin{alignat}{2}a&=b\\end{alignat}$$", [["\\begin{alignat*}{2}a&=b\\end{alignat*}", true]]],
  ["$\\begin{matrix}a\\\\b\\end{matrix}$", [["\\begin{matrix}a\\\\b\\end{matrix}", false]]],
]) {
  const got = latexParts(src).map((p) => (typeof p === "string" ? p : [p.tex, p.display]));
  check(J(got) === J(want), `${J(src)}: ${J(got)}, want ${J(want)}`);
}
// (in the text, "\\" is a backslash; a "\]" or "\)" after one closes nothing; a longer text than is read is its text)
for (const [src, want] of [
  ["a \\\\ b $x$", ["a \\ b ", ["x", false]]], ["\\[x \\\\]", ["\\[x \\]"]], ["\\[x \\\\] z \\]", [["x \\\\] z ", true]]], ["\\(\\) \\(y\\)", [["", false], " ", ["y", false]]],
  ["\\[\\] \\[y\\]", [["", true], " ", ["y", true]]], ["$x\\\\$", [["x\\\\", false]]], ["$a\n\nb$", [["a\n\nb", false]]], ["$x\\$", ["$x$"]],
  ["\\begin{a}\\begin{a}x\\end{a}\\end{a}", [["\\begin{a}\\begin{a}x\\end{a}\\end{a}", true]]], ["\\\\begin{align}x\\end{align}", ["\\begin{align}x\\end{align}"]],
  ["\\begin{a}\\begin{b}\\end{a}", [["\\begin{a}\\begin{b}\\end{a}", true]]],
  ["$x$" + " ".repeat(LATEX_MAX), ["$x$" + " ".repeat(LATEX_MAX)]], ["$x$" + " ".repeat(LATEX_MAX - 3), [["x", false], " ".repeat(LATEX_MAX - 3)]],
]) {
  const got = latexParts(src).map((p) => (typeof p === "string" ? p : [p.tex, p.display]));
  check(J(got) === J(want), `${J(src.slice(0, 60))}: ${J(got).slice(0, 200)}, want ${J(want).slice(0, 200)}`);
}
// (nothing lost, however malformed: the parts as written are the source, one with "\$" or "\\" in it apart)
let seed = 9176;
// (mulberry32: the low bits of a linear congruential generator repeat after a few hundred texts)
const rnd = (n) => {
  let t = (seed = (seed + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) % n;
};
{
  const bits = ["$", "$$", "\\(", "\\)", "\\[", "\\]", "{", "}", "\\", "a", " ", "\n", "\\begin{b}", "\\end{b}"];
  let bad = null;
  for (let i = 0; i < 20000 && !bad; i++) {
    const src = Array.from({ length: rnd(12) }, () => bits[rnd(bits.length)]).join("");
    if (/\\[$\\]/.test(src)) continue;
    if (latexParts(src).map((p) => (typeof p === "string" ? p : p.raw)).join("") !== src) bad = src;
  }
  check(!bad, `parts lose text of ${J(bad)}`);
}

// ---- a remote kernel's: the parts as its isolated frame's outputs, or null where a message can't take them
{
  const out = (src, max) => frameOutputs(latexParts(src, max), LIMITS);
  check(J(out("$a$ and $$b$$ ")) === J([{ id: "o1", kind: "math", body: "a" }, { id: "o2", kind: "text", body: "and" }, { id: "o3", kind: "math", body: "b" }]), "the frame's outputs, blank text left out");
  check(out("text") === null, "no equation: its text");
  check(out("$x$".repeat(LIMITS.outputsPerRender))?.length === LIMITS.outputsPerRender && out("$x$".repeat(LIMITS.outputsPerRender + 1)) === null, "at most a render's outputs");
  const big = "x".repeat(LIMITS.mathChars);
  check(out(`$${big}$`, Infinity)?.length === 1 && out(`$${big}x$`, Infinity) === null, "at most an equation's length each");
  // (whatever is sent, the frame's own encoder takes; just past it, not sent: the length of its JSON, escapes included)
  for (const [what, src] of [["over 4 MiB of prose", "$x$" + "word ".repeat(900000)], ["64 large equations", `$${big}$`.repeat(64)], ["characters JSON escapes", "$x$" + "\u0001".repeat(800000) + "."]])
    check(out(src, Infinity) === null, `${what}: not sent, shown as text`);
  for (const room of [900, 1000, 1023, 1024, 1100, 4000]) {
    const outputs = out("$x$" + "\n\u0001\"".repeat(10) + "w".repeat(LIMITS.messageChars - room - 200), Infinity);
    let sent = true;
    if (outputs) try { encode("to-frame", "render", { generation: Number.MAX_SAFE_INTEGER, area: "a".repeat(LIMITS.idChars), outputs }); } catch { sent = false; }
    check(sent, `within ${room} characters of the limit: what is sent fits a message`);
  }
}

// ---- work linear in the text, counted: each character read of it (by indexOf, slice, or a regular expression, which
// must make a string of all of it) and each access to a table
// (too much is stopped at once: the test ends, whatever a parser would do)
const TOO_MUCH = "too much work";
const tick = (n) => { ops.n += n; if (ops.n > ops.max) throw new Error(TOO_MUCH); };
class Counted {
  constructor(s) { this.s = s; }
  get length() { return this.s.length; }
  charCodeAt(i) { tick(1); return this.s.charCodeAt(i); }
  indexOf(q, from = 0) { const at = this.s.indexOf(q, from); tick((at < 0 ? this.s.length : at) - from + q.length); return at; }
  slice(a, b) { const r = this.s.slice(a, b); tick(r.length); return r; }
  toString() { tick(this.s.length); return this.s; }
}
function withTables(f) {
  const names = ["Int32Array", "Uint16Array", "Uint8Array"], was = names.map((n) => globalThis[n]);
  names.forEach((n, i) => { globalThis[n] = new Proxy(was[i], { construct: (A, args) => new Proxy(new A(...args), {
    get(t, k, r) { if (k === "fill") return (v) => { tick(t.length); t.fill(v); return r; }; tick(1); return Reflect.get(t, k); },
    set(t, k, v) { tick(1); t[k] = v; return true; },
  }) }); });
  try { return f(); } finally { names.forEach((n, i) => { globalThis[n] = was[i]; }); }
}
{
  const repeat = (u, n) => u.repeat(Math.ceil(n / u.length));
  const delimiters = ["$", "$$", "\\(", "\\)", "\\[", "\\]", "\\$", "\\\\", "{", "}", "\\{", "\\( ", "\\[\\\\] ", "$ {", "$} ", "$a$ ", "$$a$$ ", "\\(a\\) ", "\\[a\\]", "\\begin{a}", "\\end{a}", "\\begin{a}\\end{a}", "\\begin{a} \\begin{b} ",
    "\\begin{", "\\begin{a", "\\begin", "\\begin ", "\\end \n", "\\end{", "{$", "a", "\r", "\b", "a\r", "a\b", "\r\n", "ab\r\b"];
  const nested = [["\\begin{a}", "\\end{a}"], ["{", "}"], ["\\[", "\\]"], ["\\(", "\\)"], ["${", "}$"], ["\\begin{a}{", "}\\end{a}"], ["\\begin{a}\\begin{b}", "\\end{a}\\end{b}"]].map(([a, b]) => (n) => a.repeat(n / a.length / 2) + b.repeat(n / a.length / 2));
  const LIMIT = 60;
  const parsers = [["latexParts", (s) => latexParts(new Counted(s), Infinity)], ["a stream", (s) => take(countedLine(), s)]];
  const run = (what, s, tables) => {
    for (const [name, f] of parsers) {
      // (to a stream, whatever isn't a return, a backspace or a newline is an "a")
      if (name === "a stream" && s.length > 100000 && !/^a*$|[\r\b]/.test(s)) continue;
      ops.n = 0;
      ops.max = LIMIT * s.length;
      try { tables ? withTables(() => f(s)) : f(s); } catch (e) { if (e.message !== TOO_MUCH) throw e; }
      check(ops.n <= ops.max, `${name}, ${what} to ${s.length} characters: over ${LIMIT} operations a character`);
      ops.max = Infinity;
    }
  };
  for (const u of delimiters) { run(J(u), repeat(u, 10000), true); run(J(u), repeat(u, 1_000_000), false); }
  for (const [i, f] of nested.entries()) { run(`nested ${i}`, f(10000), true); run(`nested ${i}`, f(1_000_000), false); }
  run("one long name", "\\begin{" + "a".repeat(1_000_000) + "}", false);
  // (every pair of these, and random longer units)
  const atoms = ["$", "\\", "(", ")", "[", "]", "{", "}", "a", " ", "\n", "\r", "\b", "\\begin{a}", "\\end{a}", "\\begin{b}", "\\end{b}", "\\begin{"];
  const units = atoms.flatMap((a) => atoms.map((b) => a + b));
  for (let i = 0; i < 150; i++) units.push(Array.from({ length: 3 + rnd(3) }, () => atoms[rnd(atoms.length)]).join(""));
  for (const u of units) run(J(u), repeat(u, 1500), true);
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.slice(0, 40).join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
