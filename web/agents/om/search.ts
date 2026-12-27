// search, the open models' function search (ported from the prototype's spike-local/search.ts): Sagebrush's own function
// documentation, the indexes the notebook's "Search functions" box uses (web/docsearch.ts: docs-index.json, Sage's;
// docs-index-python.json, Python's numpy, matplotlib and standard library), fetched from this site on the first search.
// A small model can't be assumed to know Sage's names; it can search "count primes" and find prime_pi. Every word
// matching ranks first, as the box ranks; then what matches the most words (a plural matching its singular, "count"
// matching "number"), so a query in the model's own words still finds something.
import { docHead, docStatus, docWords, prepareIndex, type DocEntry } from "../../docsearch";
import { mapCode, preparse } from "../../../src/sagepre";

const SYN: Record<string, string[]> = { count: ["number of"], number: ["count"], how: [], many: ["number of"], graph: ["plot"], plot: ["graph"], draw: ["plot"], list: ["range"], picture: ["figure"], image: ["figure"], save: ["savefig"], solve: ["solve", "roots"], root: ["roots"] };
const stems = (w: string) => [...new Set([w, w.replace(/(ies)$/, "y"), w.replace(/(es|s)$/, ""), ...(Object.hasOwn(SYN, w) ? SYN[w] : [])].filter((x) => x.length >= 2))];

/** Where the indexes come from: this site's root in the page; a test gives its own (from disk). */
export type IndexSource = (file: "docs-index.json" | "docs-index-python.json") => Promise<unknown[]>;
let source: IndexSource = async (f) => {
  const r = await fetch(new URL(`/${f}`, (globalThis as any).location?.href));
  if (!r.ok) throw new Error(`the function index ${f}: HTTP ${r.status}`);
  return r.json();
};
export function setIndexSource(s: IndexSource) { source = s; indexes = null; }
let indexes: Promise<DocEntry[][]> | null = null;
function load(): Promise<DocEntry[][]> {
  return (indexes ??= Promise.all(([["docs-index.json", "sage"], ["docs-index-python.json", "python"]] as const).map(async ([f, lang]) =>
    // (what doesn't work in Sagebrush, a catalog's "Not yet", is never offered)
    prepareIndex(await source(f), lang).filter((e) => docStatus(e) !== "not-yet" && e.summary.trim()),
  )).catch((e) => { indexes = null; throw e; }));
}

const RE = new Map<string, RegExp>();
/** Whether `text` has `w` as a word (or a phrase), not inside another ("count" isn't in "counterexample"). */
const wordIn = (text: string, w: string) => { let r = RE.get(w); if (!r) RE.set(w, (r = new RegExp(`(^|[^a-z0-9_])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9_]|$)`))); return r.test(text); };
const NW = new WeakMap<DocEntry, Set<string>>();
/** A name's words, its CamelCase split too (EllipticCurve: elliptic, curve). */
const nameWords = (e: DocEntry) => { let s = NW.get(e); if (!s) NW.set(e, (s = new Set([...e._words, ...docWords(e.name.replace(/([a-z0-9])([A-Z])/g, "$1 $2"))]))); return s; };
/** These say something only where a name has them (two_squares): "the resultant of two polynomials" is resultant. */
const NUMBERS = new Set(["one", "two"]);
/** How well `e` matches: [words matched, score] (a word's best: in the name 10, part of it 6, the summary 3, the doc 1). */
function score(e: DocEntry, words: string[], query: string): [number, number] {
  let n = 0, total = 0, inSummary = 0;
  for (const w of words) {
    let best = 0;
    const nw = nameWords(e);
    if (NUMBERS.has(w)) { if (nw.has(w)) { n++; total += 10; } continue; }
    for (const s of stems(w)) best = Math.max(best, nw.has(s) ? 10 : e._name.includes(s) || (s.length >= 5 && e._name.replace(/_/g, "").includes(s)) ? 6 : wordIn(e._sum, s) ? 3 : wordIn(e._doc, s) ? 1 : 0);
    if (best) { n++; total += best; }
    if (stems(w).some((s) => wordIn(e._sum, s))) inSummary++;
  }
  // (a summary that says the words, "The number of primes <= x" for "count primes", says what the function is for; a
  //  function called as it is, prime_pi, is easier for a model than a method of some object)
  // (the name itself: "factor" is factor, "elliptic curve" EllipticCurve, "prime pi" prime_pi)
  const q = query.trim().toLowerCase(), ph = [q, q.replace(/\s+/g, ""), q.replace(/\s+/g, "_")], low = e.name.toLowerCase();
  const exact = ph.includes(low) ? 20 : ph.some((x) => e._lasts.includes(x)) ? 4 : 0;
  return [n, exact + total + (10 * inSummary) / words.length + (e.name.includes(".") && e.lang === "sage" ? 0 : 4)];
}

/** A Sage example as run_python runs it (plain Python): Sage's own syntax written as the Python it stands for, outside
 *  strings: ^ is **, 1/2 and 2^-3 exact, and what Sage's preparser rewrites (R.<x> = QQ[], 1.5, [1..5], f(x) = x^2). */
export function pyExample(code: string): string {
  return preparse(mapCode(code, (c) =>
    c.replace(/\^\^|\^/g, (m) => (m === "^^" ? "^" : "**")).replace(/(?<![\w.]|\*\*\s*)(\d+)(?=\s*\/(?!\/)\s*\d)/g, "QQ($1)").replace(/(?<![\w.])(\d+)(?=\s*\*\*\s*-)/g, "QQ($1)")));
}
/** An example's code at most this long is shown (never cut: a part of it doesn't run, or gives something else); of what
 *  it gives, the first line, at most this much. */
const CODE_MAX = 240, GIVES_MAX = 90;
/** An example as it's shown: "prime_pi(100) -> 25"; code of several lines on lines of its own. "…": it gives more. */
function shown(code: string, out: string): string {
  if (!code || code.length > CODE_MAX) return "";
  // (a picture in words, as a catalog has it: what a tool gives says only that there is one)
  const lines = (/^\[figure /.test(out) ? "" : out.replace(/^<BLANKLINE>$/gm, "")).trim().split("\n"), first = lines[0].trimEnd();
  const gives = first ? `-> ${first.slice(0, GIVES_MAX)}${lines.length > 1 || first.length > GIVES_MAX ? " …" : ""}` : "";
  return code.includes("\n") ? `\n${code}${gives && `\n${gives}`}` : `${code}${gives && ` ${gives}`}`;
}
/** A docstring's note after a statement: one whose result may be another each time, or that may not run here. */
const NOTE = /\s*#\s*(long time|sagebrush only|random|not tested|known bug|optional|needs|abs tol|rel tol|tol)\b[^'"\n]*$/;
/** A statement that shows a widget (interact), which a tool's result doesn't. */
const WIDGET = /(^|[^\w.])interact\b/;
/** Whether a statement of a docstring, run as a cell, shows what the docstring says it gives. Sage's prompt shows every
 *  expression's value, also one in a block or before a ";"; a cell shows what's printed, and its last expression's. */
function showsIt(code: string, out: string[]): boolean {
  if (/(^|[^\w.])print\(/.test(code)) return true;
  const plain = code.replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, "''"), lines = plain.split("\n");
  if (/^(@|(def|class|for|while|with|if|try)\b)/.test(plain) && (lines.length > 1 || /:\s*\S/.test(plain))) return false;
  // (the last statement's value, if the ones before it gave none)
  const parts = lines.at(-1)!.split(";").map((x) => x.trim()).filter(Boolean), last = parts.at(-1) ?? "";
  return parts.length < 2 || (!SETS.test(last) && (out.length < 2 || parts.slice(0, -1).every((x) => SETS.test(x))));
}
/** (gives a name a value, or takes one in) */
const SETS = /^(import|from|del|assert)\b|^[\w.,\s()[\]*]+?\s*[-+*/|&%@]?=(?!=)/;
/** An entry's first example that shows what it gives, whole: with all that comes before it in the docstring or the
 *  catalog's example (names given a value, imports), so that it runs by itself. None if that is too long to show. */
export function exampleOf(e: DocEntry): string {
  // (a catalog's: each runs by itself after its setup)
  if (Array.isArray(e.examples) && e.examples.length)
    return (e.examples as { code: string; setup?: string; expected?: string }[]).filter((x) => !WIDGET.test(x.code)).map((x) => shown([x.setup ?? "", x.code].map((c) => c.trim()).filter(Boolean).join("\n"), x.expected ?? "")).find(Boolean) ?? "";
  const lines = (e.doc ?? "").split("\n"), before: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*(sage:|>>>)\s+(.*)$/.exec(lines[i]);
    if (!m) continue;
    // (a statement over several lines: all of them)
    const code = [m[2]];
    for (let c; (c = /^\s*(?:\.{4,}:|\.{3})(?: (.*))?$/.exec(lines[i + 1] ?? "")); i++) code.push(c[1] ?? "");
    const out: string[] = [];
    while (lines[i + 1]?.trim() && !/^\s*(sage:|>>>)/.test(lines[i + 1])) out.push(lines[++i].trim());
    const note = NOTE.exec(code[0])?.[1] ?? "";
    // (one that shows an error, or that needs what may not be here: not it, and nothing after it can need it)
    if (/^Traceback \(/.test(out[0] ?? "") || /^(not tested|known bug|optional|needs)$/.test(note)) continue;
    const text = code.map((l) => l.replace(NOTE, "")).join("\n").trimEnd();
    if (WIDGET.test(text)) continue;
    // (one whose result a cell doesn't show: not it, but what it sets or changes the next may need)
    if (out.length && note !== "random" && !showsIt(text, out)) { if (/\w\.\w+\(/.test(text) || text.split(/[;\n]/).some((x) => SETS.test(x.trim()))) before.push(m[1] === "sage:" ? pyExample(text) : text); continue; }
    // (one before it that shows something of its own, a picture say, isn't needed for it)
    if (!out.length && !SETS.test(text) && (note === "random" || /(^|[^\w])(show|print)\(/.test(text))) continue;
    before.push(m[1] === "sage:" ? pyExample(text) : text);
    if (out.length) return shown(before.join("\n"), note === "random" ? "" : out.join("\n"));
  }
  return shown(before.join("\n"), "");
}

const STOP = new Set(["a", "an", "the", "of", "to", "in", "for", "with", "and", "how", "do", "i", "use", "using", "function", "python", "sage", "up", "below", "above", "under", "compute", "calculate", "find", "get", "give", "me", "what", "which", "is", "are", "all", "from", "by", "on", "at", "or", "as", "that", "this", "it", "its", "be", "over", "than", "into", "between", "my", "some", "any"]);
/** The top `limit` functions for `query`, each on one line: its call form, what it does, an example. */
export async function searchFunctions(query: string, limit = 6): Promise<string> {
  // (a name with underscores, a_p or prime_pi, is one word as well as its parts: "a_p" finds ap, "the trace a_p")
  const ids = (query.toLowerCase().match(/[a-z0-9]+(?:_[a-z0-9]+)+/g) ?? []).flatMap((w) => [w, w.replace(/_/g, "")]);
  const words = [...new Set([...ids, ...docWords(query.replace(/[a-z0-9]+(?:_[a-z0-9]+)+/gi, " "))])].filter((w) => !/^\d+$/.test(w) && !STOP.has(w) && (w.length > 1 || ids.length > 0));
  if (!words.length) return "Give a few words saying what the function does, e.g. \"count primes\".";
  const [sage, pyIdx] = await load();
  const hits: [number, number, number, DocEntry][] = [];
  for (const [i, idx] of [sage, pyIdx].entries()) for (const e of idx) { const [n, s] = score(e, words, query); if (n) hits.push([n, s, i, e]); }
  hits.sort((a, b) => b[0] - a[0] || b[1] - a[1] || a[2] - b[2] || a[3].name.length - b[3].name.length);
  const seen = new Set<string>();
  const top = hits.filter(([, , , e]) => !seen.has(e.name) && !!seen.add(e.name)).slice(0, limit).map(([, , , e]) => {
    const ex = exampleOf(e);
    const head = docHead(e);
    return `- ${head.length > 90 ? head.slice(0, 87) + "...)" : head}: ${e.summary.split(/(?<=\.)\s/)[0].slice(0, 120)}${ex ? `  e.g. ${ex}` : ""}`;
  });
  return top.length ? `Functions for "${query}" (Sage's are built in; import Python's modules as usual):\n${top.join("\n")}` : `Nothing found for "${query}": try other words, or fewer.`;
}
