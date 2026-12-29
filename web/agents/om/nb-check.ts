// notebook_check's look at a notebook's Markdown cells (William, Dec 20: "make it easy for the agent to verify that
// markdown cells worked"): each one's math typeset with KaTeX (throwOnError: an error said with what's near it), and
// the marks a lost or doubled JSON escape leaves: control characters (a form feed from "\f" of \frac, a backspace from
// "\b" of \beta, a tab from "\t" of \theta, a carriage return), a literal "\n" (an over-escaped newline), and inside
// math a command's name without its backslash (fracN_p, simC_E, logx, mathrmrank). One line a Markdown cell: ok, or
// what was found.

import { mathIn, proseOf } from "../../markdown-scan";

type Katex = { renderToString(tex: string, o: Record<string, unknown>): string };

/** The most lines of a text whose formulas are looked for: past some tens of thousands, Marked's patterns for a paragraph, a
 *  quote or a table give up in Bun and Safari, and every line is then tried against all after it, for minutes. */
const LINES_MAX = 10_000;
/** The most characters of one: the look at a text can't be stopped halfway, and some take the square of their length. */
const CHARS_MAX = 100_000;
/** What a text has too much of for its formulas to be checked ("more than 10,000 lines"; null: it isn't too long): who asked
 *  is told. */
export function tooLong(text: string): string | null {
  const more = (n: number, of: string) => `more than ${n.toLocaleString("en-US")} ${of}`;
  let n = 0;
  for (const _ of text.matchAll(/\r\n?|\n/g)) if (++n >= LINES_MAX) return more(LINES_MAX, "lines");
  return text.length > CHARS_MAX ? more(CHARS_MAX, "characters") : null;
}

/** A Markdown text with its code (fenced blocks, inline spans) blanked out, its other characters where they were. */
function withoutCode(md: string): string {
  // (a fence's block to its closing line, or to the end of the text where it isn't closed: (?![\s\S]), as "$" here is
  //  each line's end)
  //  (its body may be empty: "```" then "```" closes at once, never reading on into the Markdown after it)
  const t = md.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*(?:\n[\s\S]*?)??(?:\n {0,3}\1[`~]*[ \t]*(?=\n|(?![\s\S]))|(?![\s\S]))/gm, (m) => m.replace(/[^\n]/g, " "));
  return t.replace(/(`+)[^`\n][\s\S]*?\1/g, (m) => " ".repeat(m.length));
}
/** A Markdown text's math as the page draws it (web/markdown-scan.ts): never code, and `$…$` within its block (a list's
 *  item, a table's cell), so a price's "$" pairs with no formula's after it. \(…\) and \[…\] with one backslash too. */
export const mathSpans = (md: string): { tex: string; display: boolean }[] => mathIn(md, { texParens: true }).math;
/** The text with that math and its code out of it (a mark in the place of each character), by its blocks: a paragraph, a list's
 *  item, a table's cell. */
export function besideMath(md: string): string[] {
  const { s, math } = mathIn(md, { texParens: true }), hide = (x: string) => x.replace(/[^\n]/g, "\ufffc");
  let t = "", from = 0;
  for (const e of math) { t += s.slice(from, e.at) + hide(s.slice(e.at, e.end)); from = e.end; }
  t += s.slice(from);
  return (proseOf(s)?.map((b) => t.slice(b.from, b.to)) ?? [t]).map(withoutCode);
}
/** Formulas the page leaves as text because a brace isn't closed in them (`$\frac{1}{2$`, `$x+{y$`): between dollars in one
 *  block, $$…$$, \(…\) or \[…\]. */
function unclosed(md: string): { tex: string; display: boolean }[] {
  const out: { tex: string; display: boolean }[] = [];
  if (!/[{}]/.test(md)) return out;
  const open = (tex: string) => { let n = 0; for (const b of tex.matchAll(/\\[\s\S]|[{}]/g)) n += b[0] === "{" ? 1 : b[0] === "}" ? -1 : 0; return n !== 0; };
  for (const block of besideMath(md)) {
    if (!/[{}]/.test(block)) continue;
    const rest = block.replace(/\$\$([^$]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)/g, (m, a, b, c) => { const tex = a ?? b ?? c; if (open(tex)) out.push({ tex, display: c === undefined }); return " ".repeat(m.length); });
    // (a "$" that opens none, a price's, may stand before one that does: each is tried with the next)
    const at = [...rest.matchAll(/\\[\s\S]|\$/g)].filter((m) => m[0] === "$").map((m) => m.index!);
    for (let i = 0; i + 1 < at.length; i++) {
      const tex = rest.slice(at[i] + 1, at[i + 1]);
      if (!tex || /^\s|\s$/.test(tex) || /\d/.test(rest[at[i + 1] + 1] ?? "") || !open(tex)) continue;
      out.push({ tex, display: false });
      i++;
    }
  }
  return out;
}

// (commands whose names, written without their backslash, run into what follows: a prefix of a run of letters)
const LONG = ["frac", "dfrac", "tfrac", "sqrt", "mathrm", "mathbb", "mathcal", "mathbf", "mathit", "mathfrak", "operatorname", "text", "textbf", "sim", "simeq", "cdot", "cdots", "ldots", "times", "infty", "leq", "geq", "neq", "approx", "equiv", "partial", "nabla", "alpha", "beta", "gamma", "delta", "epsilon", "varepsilon", "theta", "lambda", "sigma", "omega", "Gamma", "Delta", "Lambda", "Sigma", "Omega", "sum", "prod", "int", "lim", "log", "binom", "pmod", "bmod", "left", "right", "begin", "end", "quad", "qquad", "overline", "underline", "widehat", "hat", "bar", "vec", "tilde", "rightarrow", "Rightarrow", "mapsto", "subseteq", "supseteq", "otimes", "oplus"];
// (short ones, only as a whole run of letters: "pi", never "pixel")
const SHORT = ["pi", "mu", "nu", "xi", "rho", "phi", "chi", "psi", "eta", "tau", "ln", "sin", "cos", "tan", "exp", "max", "min", "det", "dim", "ker", "deg", "gcd"];
const LONG_RE = new RegExp(`^(${[...LONG].sort((a, b) => b.length - a.length).join("|")})`);
// (macros that begin with \n, a real one: never a literal newline)
const N_MACROS = /^(nabla|natural|ne|neg|neq|nexists|ngeq|ngtr|ni|nleq|nless|nmid|not|notin|nparallel|nprec|nsubseteq|nsupseteq|nu|nwarrow|nearrow|newline|newcommand|nolimits|normalsize|nonumber|notag|nleftarrow|nrightarrow|ncong|nsim|nVdash|nvdash)$/;

/** A math span's commands written without their backslash: the runs of letters that start with one. */
function bare(tex: string): string[] {
  // (a \text{…}, \mathrm{…} or \operatorname{…} argument is words: left out)
  const t = tex.replace(/\\(?:text\w*|mathrm|operatorname\*?|mbox|textrm|mathit)\s*\{[^{}]*\}/g, " ");
  const found: string[] = [];
  for (const m of t.matchAll(/(?<![\\A-Za-z])[A-Za-z]{2,}/g)) {
    const w = m[0];
    const long = LONG_RE.exec(w);
    if (long) found.push(long[1] === w ? w : `${long[1]} (in "${w}")`);
    else if (SHORT.includes(w)) found.push(w);
  }
  return [...new Set(found)];
}

const CTRL: Record<string, string> = { "\f": "a form feed (a lost \\f: \\frac?)", "\b": "a backspace (a lost \\b: \\beta, \\binom?)", "\r": "a carriage return (a lost \\r: \\right, \\rho?)", "\v": "a vertical tab (a lost \\v: \\vec?)" };
const near = (s: string, at: number) => JSON.stringify(s.slice(Math.max(0, at - 12), at + 12));

/** What's wrong in one Markdown cell's text (none: it's fine; of a text that is `tooLong`, not its formulas). */
export function markdownProblems(md: string, katex: Katex | null): string[] {
  const p: string[] = [];
  // (Windows line ends are line ends, never a lost \r)
  md = md.replace(/\r\n/g, "\n");
  for (const [ch, what] of Object.entries(CTRL)) { const i = md.indexOf(ch); if (i >= 0) p.push(`${what} near ${near(md, i)}`); }
  for (const m of md.matchAll(/[\u0000-\u0007\u000e-\u001f\u007f]/g)) { p.push(`a control character U+${m[0].charCodeAt(0).toString(16).padStart(4, "0").toUpperCase()} near ${near(md, m.index!)}`); break; }
  // (in the prose and math, not in code, where a tab or a "\n" is code's own)
  const prose = withoutCode(md);
  { const m = /\t(?=[A-Za-z])/.exec(prose); if (m) p.push(`a tab before a letter (a lost \\t: \\theta, \\text, \\times?) near ${near(md, m.index)}`); }
  for (const m of prose.matchAll(/\\n([A-Za-z]*)/g)) if (!N_MACROS.test("n" + m[1])) { p.push(`a literal "\\n" (a newline written as backslash-n?) near ${near(md, m.index!)}`); break; }
  for (const s of tooLong(md) ? [] : [...mathSpans(md), ...unclosed(md)]) {
    if (katex) {
      try { katex.renderToString(s.tex, { displayMode: s.display, throwOnError: true, strict: "ignore" }); }
      catch (e) { p.push(`math error in ${JSON.stringify(s.tex.length > 60 ? s.tex.slice(0, 57) + "…" : s.tex)}: ${String((e as Error)?.message ?? e).replace(/^KaTeX parse error:\s*/, "").slice(0, 160)}`); }
    }
    const b = bare(s.tex);
    if (b.length) p.push(`in ${JSON.stringify(s.tex.length > 60 ? s.tex.slice(0, 57) + "…" : s.tex)}: ${b.slice(0, 4).join(", ")} without its backslash? (\\${b[0].split(" ")[0]})`);
  }
  return p;
}

/** The most problems said of one cell (its line), the rest counted. */
const PER_CELL = 6;
/** notebook_check's lines for a notebook's Markdown cells (`cells`, in the notebook's order, each with its number):
 *  "cell N (Markdown): ok", or its problems. None when it has no Markdown cells. */
export function markdownLines(cells: { index: number; code: string }[], katex: Katex | null): { lines: string[]; bad: number } {
  let bad = 0;
  const lines = cells.map((c) => {
    const p = markdownProblems(c.code, katex), over = tooLong(c.code);
    if (p.length) bad++;
    // (a cell's first problems, the rest counted: one cell's line never so long that none of it is shown)
    const shown = p.slice(0, PER_CELL).join("; ") + (p.length > PER_CELL ? `; and ${p.length - PER_CELL} more` : "");
    return `cell ${c.index + 1} (Markdown): ${p.length ? shown : "ok"}${over ? `; its formulas NOT checked (${over})` : ""}`;
  });
  return { lines, bad };
}
