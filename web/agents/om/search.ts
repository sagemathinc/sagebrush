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
/** How well `e` matches: [words matched, score] (a word's best: in the name 10, part of it 6, the summary 3, the doc 1). */
function score(e: DocEntry, words: string[], query: string): [number, number] {
  let n = 0, total = 0, inSummary = 0;
  for (const w of words) {
    let best = 0;
    const nw = nameWords(e);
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
 *  strings: ^ is **, 1/2 exact, and what Sage's preparser rewrites (R.<x> = QQ[], 1.5, [1..5], f(x) = x^2). */
export function pyExample(code: string): string {
  return preparse(mapCode(code, (c) =>
    c.replace(/\^\^|\^/g, (m) => (m === "^^" ? "^" : "**")).replace(/(?<![\w.]|\*\*\s*)(\d+)(?=\s*\/(?!\/)\s*\d)/g, "QQ($1)")));
}
/** An example's code at most this long is shown (never cut: half a statement doesn't run); what it gives is cut. */
const CODE_MAX = 160, EXAMPLE_MAX = 200;
/** The first example of an entry, with what it gives: "prime_pi(100) -> 25". */
export function exampleOf(e: DocEntry): string {
  const lines = (e.doc ?? "").split("\n");
  let firstAny = "";
  for (let i = 0; i < lines.length; i++) {
    const m = /^(sage:|>>>)\s+(.*)$/.exec(lines[i].trim());
    if (!m) continue;
    const out = (lines[i + 1] ?? "").trim();
    // (one that goes on over more lines isn't whole here)
    if (/^\.{3,}:?/.test(out)) continue;
    const code = m[1] === "sage:" ? pyExample(m[2]) : m[2];
    if (code.length > CODE_MAX) continue;
    // (an example that shows what it gives, before one that only sets something up)
    if (!firstAny) firstAny = code;
    if (out && !/^(sage:|>>>)/.test(out)) return `${code} -> ${out}`.slice(0, EXAMPLE_MAX);
  }
  if (firstAny) return firstAny;
  if (Array.isArray(e.examples) && e.examples[0]) { const x = e.examples[0] as { code: string; expected?: string }; const code = x.code.split("\n").find((l) => !/^import |^from /.test(l)) ?? x.code; return code.length > CODE_MAX ? "" : code; }
  return "";
}

const STOP = new Set(["a", "an", "the", "of", "to", "in", "for", "with", "and", "how", "do", "i", "use", "using", "function", "python", "sage", "up", "below", "above", "under", "compute", "calculate", "find", "get", "give", "me", "what", "which", "is", "are", "all"]);
/** The top `limit` functions for `query`, each on one line: its call form, what it does, an example. `whole`: only those
 *  that every word matches in name or summary, and "" with none (beside the place's own help). */
export async function searchFunctions(query: string, limit = 6, whole = false): Promise<string> {
  // (a name with underscores, a_p or prime_pi, is one word as well as its parts: "a_p" finds ap, "the trace a_p")
  const ids = (query.toLowerCase().match(/[a-z0-9]+(?:_[a-z0-9]+)+/g) ?? []).flatMap((w) => [w, w.replace(/_/g, "")]);
  const words = [...new Set([...ids, ...docWords(query.replace(/[a-z0-9]+(?:_[a-z0-9]+)+/gi, " "))])].filter((w) => !/^\d+$/.test(w) && !STOP.has(w) && (w.length > 1 || ids.length > 0));
  if (!words.length) return whole ? "" : "Give a few words saying what the function does, e.g. \"count primes\".";
  const [sage, pyIdx] = await load();
  const hits: [number, number, number, DocEntry][] = [];
  for (const [i, idx] of [sage, pyIdx].entries()) for (const e of idx) { const [n, s] = score(e, words, query); if (whole ? n === words.length && words.every((w) => stems(w).some((x) => nameWords(e).has(x) || wordIn(e._sum, x))) : n) hits.push([n, s, i, e]); }
  hits.sort((a, b) => b[1] - a[1] || b[0] - a[0] || a[2] - b[2] || a[3].name.length - b[3].name.length);
  const seen = new Set<string>();
  const top = hits.filter(([, , , e]) => !seen.has(e.name) && !!seen.add(e.name)).slice(0, limit).map(([, , , e]) => {
    const ex = exampleOf(e);
    const head = docHead(e);
    return `- ${head.length > 90 ? head.slice(0, 87) + "...)" : head}: ${e.summary.split(/(?<=\.)\s/)[0].slice(0, 120)}${ex ? `  e.g. ${ex}` : ""}`;
  });
  if (whole && !top.length) return "";
  return top.length ? `Functions for "${query}" (Sage's are built in; import Python's modules as usual):\n${top.join("\n")}` : `Nothing found for "${query}": try other words, or fewer.`;
}
