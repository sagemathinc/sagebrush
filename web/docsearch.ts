// The function search, shared by the notebook page (web/index.html) and the
// board's code editor (web/board/inplace.ts): the functions a language has,
// and only those.
// - Sage's: every public function of Sagebrush's Sage library with its
//   signature and docstring (docs-index.json, made by lib/_pyjs_docsearch.py
//   at build time).
// - MATLAB's: its built-ins (docs-index-matlab.json, lib/_matlab_docsearch.py).
// - Magma's: the intrinsics Magma mode binds (docs-index-magma.json,
//   lib/_magma_docsearch.py).
// - R's: the functions R mode has, its catalog (docs-index-r.json,
//   lib/_rill_docsearch.py).
// - Python's: numpy, scipy and the standard library as Sagebrush has them
//   (docs-index-python.json, lib/_python_docsearch.py).
// Ranked as lib/_pyjs_docsearch.py ranks: every word must match; the name
// counts most.  A language without an index has none (null).

/** Each language's index, a file at the site's root. */
export const DOC_INDEX: Record<string, string> = { sage: "docs-index.json", python: "docs-index-python.json", matlab: "docs-index-matlab.json", magma: "docs-index-magma.json", r: "docs-index-r.json" };

/** Each language's real system's names that its index lacks (web/upstream-names.mts), fetched with its index (none
 * for R's yet: its list waits for an R notebook). */
export const DOC_UPSTREAM: Record<string, string> = { sage: "docs-upstream-sage.json", python: "docs-upstream-python.json", matlab: "docs-upstream-matlab.json", magma: "docs-upstream-magma.json" };

/** An index entry, as the build writes it (catalog/SCHEMA.md), and what the search reads of it. */
export interface DocEntry {
  name: string;
  aliases?: string[];
  signature?: string;
  summary: string;
  doc: string;
  module?: string;
  kind?: string;
  source?: string;
  open_problem?: boolean;
  /** a catalog entry's: full, partial, stub-error or absent (catalog/SCHEMA.md) */
  status?: string;
  differs?: string[];
  alternative?: string;
  /** false: auto-extracted (a docstring's summary, a curated PyPI package's); absent: a catalog entry */
  catalog?: boolean;
  /** a name only the real system's list has (docs-upstream-<lang>.json): "absent", Not yet; "present", undocumented */
  upstream?: "absent" | "present";
  examples?: number | { code: string; setup?: string }[];
  lang: string;
  _name: string;
  _words: Set<string>;
  _lasts: string[];
  _sum: string;
  _doc: string;
  _nex: number;
}

export const docWords = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** An index as fetched (its JSON), made ready to search. */
export function prepareIndex(raw: any[], lang: string): DocEntry[] {
  return raw.map((e) => ({
    // (a catalog entry's aliases are names of it too: catalog/SCHEMA.md)
    ...e, lang, _name: [e.name, ...(e.aliases ?? [])].join(" ").toLowerCase(), _words: new Set([e.name, ...(e.aliases ?? [])].flatMap(docWords)),
    _lasts: [e.name, ...(e.aliases ?? [])].map((n: string) => n.toLowerCase().split(".").at(-1)!), _sum: e.summary.toLowerCase(), _doc: e.doc.toLowerCase(),
    // (a count in the older indexes; the catalog's entries list their examples, catalog/SCHEMA.md)
    _nex: Array.isArray(e.examples) ? e.examples.length : e.examples || 0,
  }));
}

/** A language's upstream names as fetched (docs-upstream-<lang>.json), made ready to search: the ones Sagebrush has
 * (undocumented, no status) and the ones it hasn't (Not yet), each found by its name only.  An empty pair for none
 * (the file didn't load, or the language has none). */
export function prepareUpstream(raw: { groups?: string[]; absent?: string[]; present?: string[]; areas?: DocArea[] } | null, lang: string): { present: DocEntry[]; absent: DocEntry[]; areas: DocArea[] } {
  const groups = raw?.groups ?? [], real = REQUEST_MODE[lang] ?? lang;
  const make = (row: string, upstream: "absent" | "present"): DocEntry => {
    const [name, g] = row.split("\t"), group = g === undefined ? "" : groups[+g] ?? "";
    const summary = upstream === "absent" ? `Not in Sagebrush yet: ${real}${group ? `'s ${group}` : ""} has it.` : "In Sagebrush; not documented here yet.";
    const low = name.toLowerCase();
    return {
      name, summary, doc: "", kind: "", upstream, lang, ...(upstream === "absent" ? { status: "absent" } : { catalog: false }),
      _name: low, _words: new Set(docWords(name)), _lasts: [low.split(".").at(-1)!], _sum: "", _doc: "", _nex: 0,
    };
  };
  return {
    present: (raw?.present ?? []).map((r) => make(r, "present")), absent: (raw?.absent ?? []).map((r) => make(r, "absent")),
    areas: (raw?.areas ?? []).map(({ id, title, badge, line }) => ({ id, title, badge, line, _words: [...new Set(docWords(title + " " + id))].filter((w) => !AREA_STOP.has(w)) })),
  };
}

/** An area of a language (web/coverage-areas.mts): its title, badge (works, partly, not-yet, or none: no measure
 * yet) and evidence line; `_words`, the words a query names it by. */
export type DocArea = { id: string; title: string; badge: string; line: string; _words?: string[] };
const AREA_STOP = new Set(["a", "an", "and", "the", "of", "in", "to", "for", "with", "its"]);

/** The area a query names, or null: every word of the query is a word of the area's title or id (a word of 4 letters
 * or more matching as a prefix either way, so "curve" and "curves" agree); of several, the one with fewest other
 * words. */
export function findArea(up: { areas: DocArea[] } | null, query: string): DocArea | null {
  const words = docWords(query).filter((w) => !AREA_STOP.has(w));
  if (!words.length) return null;
  let best: DocArea | null = null, extra = Infinity;
  for (const a of up?.areas ?? []) {
    const aw = a._words ?? [];
    if (!words.every((w) => aw.some((x) => x === w || (w.length >= 4 && x.length >= 4 && (x.startsWith(w) || w.startsWith(x)))))) continue;
    if (aw.length - words.length < extra) [best, extra] = [a, aw.length - words.length];
  }
  return best;
}

/** The best of a language's index, then of its undocumented names, then of its Not yet names, at most `limit`:
 * every documented result before any upstream one. */
export function searchWithUpstream(idx: DocEntry[], up: { present: DocEntry[]; absent: DocEntry[] } | null, query: string, limit = 20): DocEntry[] {
  const hits = searchIndex(idx, query, limit);
  for (const tier of up ? [up.present, up.absent] : []) if (hits.length < limit) hits.push(...searchIndex(tier, query, limit - hits.length));
  return hits;
}

export function docScore(e: DocEntry, words: string[], phrase: string): number {
  let total = 0;
  for (const w of words) {
    if (e._words.has(w)) total += 10;
    else if (e._name.includes(w)) total += 6;
    else if (e._sum.includes(w)) total += 3;
    else if (e._doc.includes(w)) total += 1;
    else return 0;
  }
  if (e._lasts.includes(phrase) || e._lasts.includes(phrase.replaceAll(" ", "_"))) total += 20;
  if (e.open_problem && words.includes("open")) total += 5;
  return total;
}

/** On an equal score, a catalog entry (reviewed, with its examples) before an auto-extracted one (`catalog: false`: a
 * docstring's summary or a curated PyPI package's), then the shorter name. Mirrored in lib/_pyjs_docsearch.py. */
const autoRank = (e: DocEntry): number => (e.catalog === false ? 1 : 0);

/** The entries of `idx` matching `query`, best first, at most `limit`. */
export function searchIndex(idx: DocEntry[], query: string, limit = 20): DocEntry[] {
  const words = docWords(query);
  if (!words.length) return [];
  const phrase = query.trim().toLowerCase();
  return idx.map((e) => [docScore(e, words, phrase), e] as const).filter(([s]) => s > 0)
    .sort((a, b) => b[0] - a[0] || autoRank(a[1]) - autoRank(b[1]) || a[1].name.length - b[1].name.length || (a[1].name < b[1].name ? -1 : 1))
    .slice(0, limit).map(([, e]) => e);
}

/** The best entries of several languages' indexes, ranked together as
 * searchIndex ranks; equal scores in the order the indexes are given (the
 * notebook's own language first). `indexes` pairs a language with its index,
 * null when it has none or it didn't load. For the agents' search_docs, which
 * finds a function whatever the notebook's language (agent simulation run 2:
 * the web search found nothing for Sage functions in a Python notebook). */
export function searchIndexes(indexes: [string, DocEntry[] | null][], query: string, limit = 20): DocEntry[] {
  const words = docWords(query);
  if (!words.length) return [];
  const phrase = query.trim().toLowerCase();
  const hits: [number, number, DocEntry][] = [];
  indexes.forEach(([, idx], i) => {
    for (const e of idx ?? []) {
      const s = docScore(e, words, phrase);
      if (s > 0) hits.push([s, i, e]);
    }
  });
  return hits.sort((a, b) => b[0] - a[0] || a[1] - b[1] || autoRank(a[2]) - autoRank(b[2]) || a[2].name.length - b[2].name.length || (a[2].name < b[2].name ? -1 : 1))
    .slice(0, limit).map(([, , e]) => e);
}

/** An entry's head: a signature that starts with "(" follows the name; any
 * other, as MATLAB's "M = max(A)", is a whole call form (catalog/SCHEMA.md;
 * its first form here). */
export const docHead = (e: DocEntry) => { if (e.upstream) return e.name; const f = (e.signature || "").split("\n")[0]; return f && !f.startsWith("(") ? f : e.name + (f || (e.kind === "class" ? "" : "()")); };

/** What a result says Sagebrush has of it: a catalog entry's status as the person reads it (Works, Partly, Not yet);
 * null for an auto-extracted entry, which has no status. */
export function docStatus(e: DocEntry): "works" | "partly" | "not-yet" | null {
  if (e.catalog === false || !e.status) return null;
  return e.status === "full" ? "works" : e.status === "partial" ? "partly" : "not-yet";
}
export const STATUS_WORDS = { works: "Works", partly: "Partly", "not-yet": "Not yet" } as const;

/** The languages' names in a request's title and form. */
export const REQUEST_MODE: Record<string, string> = { sage: "Sage", python: "Python", magma: "Magma", matlab: "MATLAB", r: "R" };

// (as encodeURIComponent, and lib/_pyjs_docsearch.py's request_url, which must give the same bytes)
const enc = (s: string) => encodeURIComponent(s);

/** The prefilled coverage-request issue (.github/ISSUE_TEMPLATE/coverage-request.yml) asking for `name` in a
 * language: from a result that's Partly or Not yet, or a search with no match (its query). The same URL as
 * lib/_pyjs_docsearch.py's request_url, which agents get from `sagebrush --search` and the MCP server: at most 200
 * characters (code points) of the name, a lone surrogate as U+FFFD, so the link is bounded and always encodes. */
export function requestUrl(lang: string, name: string): string {
  // (the first 200 code points, read no further: a long query isn't split whole)
  let end = 0;
  for (let n = 0; n < 200 && end < name.length; n++) end += name.codePointAt(end)! > 0xffff ? 2 : 1;
  name = name.slice(0, end).replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD");
  const mode = REQUEST_MODE[lang] ?? lang;
  const q = [["template", "coverage-request.yml"], ["labels", "coverage-request"], ["title", `[Request] ${mode}: ${name}`], ["mode", mode], ["name", name]];
  return "https://github.com/sagemathinc/sagebrush/issues/new?" + q.map(([k, v]) => k + "=" + enc(v)).join("&");
}

/** The examples of a docstring as code: the sage: lines (with their ....:
 * continuations); for MATLAB's, the lines after its prompt, >>; for Magma's
 * and R's, the lines after their prompt, "> ". */
export function docExamples(doc: string, lang: string): string {
  const out: string[] = [];
  for (const line of doc.split("\n")) {
    const t = line.trim();
    if (lang === "matlab") {
      if (line.startsWith(">> ")) out.push(line.slice(3));
      continue;
    }
    if (lang === "magma" || lang === "r") {
      if (t.startsWith("> ")) out.push(t.slice(2));
      continue;
    }
    if (t.startsWith("sage: ")) out.push(t.slice(6));
    else if (t.startsWith("....: ")) out.push(t.slice(6));
    else if (t === "....:") out.push("");
  }
  return out.join("\n");
}

/** An entry's examples as code to insert: a catalog entry's own (each with
 * the imports it needs, its setup), else those of its docstring. */
export function entryExamples(e: DocEntry): string {
  if (Array.isArray(e.examples)) {
    const setup = [...new Set(e.examples.flatMap((x) => (x.setup || "").split("\n").filter(Boolean)))];
    return [...setup, ...(setup.length ? [""] : []), e.examples.map((x) => x.code).join("\n\n")].join("\n");
  }
  return docExamples(e.doc ?? "", e.lang);
}
