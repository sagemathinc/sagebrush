// The files a .tex reads with \input and \include (William's L4, Nov 2: they were silently ignored, which broke his
// shared macros file). Found as TeX finds them (images.ts texCandidates: the .tex's folder, ../, a leading "/" for
// the workspace's top; .tex added first), read by the host (the page from the workspace, the CLI from the folder it
// runs in, each with its own read rules), bounded here, and given to the engine as a snapshot: the engine never reads
// a file itself (engine/pipeline.mjs inputs, engine/demo-machine.mjs doInput). Pure: test-latex-units.mjs checks it.
import { texCandidates, bibCandidates, clsCandidates, notFoundWhy } from "./images";
import { openBytes, EDIT_MAX } from "./save";

/** At most this many included files, of at most EDIT_MAX bytes each and INPUT_BOUNDS.total in all. */
export const INPUT_BOUNDS = { files: 64, perFile: EDIT_MAX, total: 16 * 2 ** 20 };

/** What the host knows of a candidate path: its text, why it isn't read (refused, too large, not text), or absent.
 * `crlfEnd`: the file's bytes end with CRLF, which its text (LF only) doesn't show; BibTeX reads the LF after the last CR
 * as a line of its own, so a .bib's last line isn't the one the CR ends (bib.ts parseBib). */
export type Known = { text: string; crlfEnd?: boolean } | { why: string } | { absent: true };

/** The engine's inputs, for the .tex at `docPath`, from what the host has read (`known`, by workspace path):
 * `files` (key -> text: the read ones), `resolve(name)` (the key, or why there is none) and `wanted(names)` (the
 * candidate paths the host should look at next: unknown ones for each name, in order, up to the first that might
 * be it). The .tex itself is the engine's main.tex; `jobname` is its name, as TeX's \jobname, and `jobname`.bbl is looked
 * for by that exact name. `relativeToFile`: the folders named from the file's (the CLI). */
type Cited = { all: boolean; keys: string[]; over?: boolean; allAt?: number; bst?: string; nat?: { style: string; numbers: boolean; whole?: boolean } | null };
export function engineInputs(docPath: string, known: Map<string, Known>, relativeToFile = false, main?: string, makeBbl?: (texts: string[], read: (name: string) => { text: string; crlfEnd?: boolean } | undefined, cited?: Cited) => { bbl: string; cited: Cited } | null, cited?: Cited) {
  const files = new Map<string, string>();
  for (const [p, k] of known) if ("text" in k && p !== docPath) files.set(p, k.text);
  // (TeX's \jobname: the .tex's name without its folder and ".tex"; \bibliography reads \jobname.bbl by that exact name,
  //  beside the .tex, as pdflatex does: never a .bbl.tex, as an \input's name would be tried first)
  const slash = docPath.lastIndexOf("/"), base = docPath.slice(slash + 1);
  const jobname = /\.tex$/i.test(base) ? base.slice(0, -4) : base;
  const bbl = jobname + ".bbl";
  const bblPath = docPath.slice(0, slash + 1) + bbl;
  // (a \bibliography's .bib, by its name as BibTeX finds it: ".bib" added unless written, never a .tex)
  const candidates = (name: string) => name === bbl ? { ok: true as const, paths: [bblPath], searched: [docPath.slice(0, Math.max(slash, 1))] } : /\.bib$/i.test(name) ? bibCandidates(name, docPath) : /\.cls$/i.test(name) ? clsCandidates(name, docPath) : texCandidates(name, docPath);
  let made = false;
  // (absent: every place it may be was looked at and holds no file, as against a file not looked at or refused)
  const resolve = (name: string): { key?: string; why?: string; absent?: true } => {
    if (name === bbl && made) return { key: bblPath };
    const c = candidates(name);
    if (!c.ok) return { why: c.why };
    for (const p of c.paths) {
      if (p === docPath) return { key: "main.tex" };
      const k = known.get(p);
      if (k === undefined) return { why: "not read yet" };
      if ("text" in k) return { key: p };
      if ("why" in k) return { why: k.why };
    }
    return { why: notFoundWhy(docPath, c.searched, [], relativeToFile, name), absent: true };
  };
  // (a \documentclass's .cls, read only to know it is there, is asked for last, once no \input file is wanted: so it never
  //  takes one of the INPUT_BOUNDS.files an \input file needs)
  const wanted = (names: string[]): string[] => {
    const out: string[] = [];
    const cls = names.filter((n) => /\.cls$/i.test(n) && n !== bbl);
    for (const name of [...names.filter((n) => !cls.includes(n)), ...cls]) {
      if (out.length && cls.includes(name)) break;
      const c = candidates(name);
      if (!c.ok) continue;
      for (const p of c.paths) {
        if (p === docPath) break;
        const k = known.get(p);
        if (k === undefined) { if (!out.includes(p)) out.push(p); break; }
        if (!("absent" in k)) break;
      }
    }
    return out;
  };
  // (no .bbl beside the .tex, and the .bib files its \bibliography names read: the .bbl BibTeX would make, in plain's
  //  style (`makeBbl`: bib.ts's bblFor, a chunk the worker fetches), given to the engine as that .bbl. `main`: the .tex's
  //  text, for its \bibliography and its \cite's (with the included files'); without it or `makeBbl`, or with a .bbl
  //  there or not yet known, nothing is made)
  const k0 = known.get(bblPath);
  if (main !== undefined && makeBbl && k0 !== undefined && "absent" in k0) {
    const texts = [main, ...[...files].filter(([p]) => !/\.bib$/i.test(p)).map(([, t]) => t)];
    // (each .bib as the host read it, its text and whether its bytes end with CRLF: bblFor reads it as BibTeX does)
    const m = makeBbl(texts, (nm) => { const k = known.get(resolve(nm).key!); return k && "text" in k ? k : undefined; }, cited);
    if (m !== null) { files.set(bblPath, m.bbl); made = true; return { files, resolve, wanted, jobname, bbl: m.bbl, cited: m.cited }; }
  }
  return { files, resolve, wanted, jobname, bbl: undefined as string | undefined, cited: undefined as Cited | undefined };
}

/** The files a document's text names, as the engine will ask for them once it has read it (the names \input, \include,
 * \bibliography, \usepackage and \documentclass have there), and its pictures: for the host to look for beforehand. */
export function namesIn(text: string, docPath: string) {
  const files = new Set<string>(), images = new Set<string>();
  for (const m of text.matchAll(/\\(documentclass|usepackage|RequirePackage|input|include|bibliography|includegraphics)\b\*?\s*(?:\[[^\]]{0,2000}\]\s*)?(?:\{([^{}]{0,4000})\}|(?<=\\input\s+)([\w./-]{1,200}))/g)) {
    if (files.size > 256 || images.size > 256) break;
    // (in a comment)
    if (/(^|[^\\])(\\\\)*%/.test(text.slice(text.lastIndexOf("\n", m.index) + 1, m.index))) continue;
    const c = m[1], names = (m[2] ?? m[3]).split(/graphics|in|class/.test(c) ? "\n" : ",").map((n) => n.trim()).filter((n) => n && !/[\\#]/.test(n));
    if (c === "bibliography" && names.length) files.add(engineInputs(docPath, new Map()).jobname + ".bbl");
    for (const n of names) if (c === "includegraphics") images.add(n); else files.add(/^in/.test(c) ? n : c === "bibliography" ? (/\.bib$/i.test(n) ? n : n + ".bib") : n + (c === "documentclass" ? ".cls" : ".sty"));
  }
  return { files: [...files], images: [...images] };
}

/** An included file's bytes as the engine's text, or why not, against what is already kept (`kept` bytes, `count`
 * files). */
/** Whether a render cited other keys than a .bbl was made for (a \\cite inside a macro, a \\nocite inside \\verb): then the
 * .bbl is made again for the render's own, as LaTeX's second run reads the citations its first wrote. Keys as BibTeX
 * matches them, whatever their case. Or whether natbib had another style than it was made in. */
export function citesDiffer(a: Cited | undefined, b: Cited | undefined): boolean {
  if (!a || !b) return false;
  // (in order: BibTeX lists entries that sort the same in the order the .aux cites them)
  const set = (c: Cited) => [...new Set(c.keys.map((k) => k.toLowerCase()))].join(",");
  // (and where \nocite{*} comes: the distinct keys before it)
  const at = (c: Cited) => (c.all ? new Set(c.keys.slice(0, c.allAt ?? c.keys.length).map((k) => k.toLowerCase())).size : -1);
  // (and the style, when the render knows it: the text's first \bibliographystyle may never run, or be named by a macro)
  // (and natbib's style and numbers, when the render knows them: the text's first \bibliographystyle may never run)
  const nat = ({ nat: n }: Cited) => (n ? n.style + (n.numbers ? "#" : "") : null);
  return a.all !== b.all || set(a) !== set(b) || at(a) !== at(b) || (b.bst !== undefined && a.bst !== b.bst) || (b.nat !== undefined && nat(a) !== nat(b));
}

type Made = ReturnType<typeof engineInputs>;
/** The inputs' version the engine compares (pipeline.mjs: a change renders from the start): the host's, and a made .bbl's
 * hash, so an edit that changes the citations, and so the .bbl, isn't rendered on the old one; the same .bbl keeps the
 * incremental rendering. */
export function inputsVersion(ei: Made, host: number): string | number {
  if (ei.bbl === undefined) return host;
  let h = 0x811c9dc5; for (let i = 0; i < ei.bbl.length; i++) { h ^= ei.bbl.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return host + ":" + (h >>> 0).toString(16);
}
/** A render with a .bib's .bbl made for the keys it cites: `make(cited)` the inputs (cited: the keys a render cited, or none
 * for those the texts show), `render` with them; when the render cited other keys than the .bbl was made for, made again
 * for those and rendered again, once (citesDiffer). The worker's and the tests' one way. */
export function renderInputs<R extends { cites?: Cited }>(make: (cited?: Cited) => Made, render: (ei: Made) => R): { r: R; ei: Made } {
  let ei = make(), r = render(ei);
  const want = citesWanted(r.cites);
  if (citesDiffer(ei.cited, want)) { ei = make(want); r = render(ei); }
  return { r, ei };
}
/** The keys a .bbl is made for from a render's: its own, or, when it cited more different keys than the render records
 * (render.mjs CITE_KEYS, a problem said), every entry, as \nocite{*}: none cited is left out. */
export function citesWanted(c: Cited | undefined): Cited | undefined {
  return c?.over ? { all: true, keys: c.keys, bst: c.bst, nat: c.nat, ...(c.all ? { allAt: c.allAt } : {}) } : c;
}

// (a .sty beside the .tex is read as any included file, within the byte bounds, but outside the count of included files:
//  each package a document loads is looked for (engine/demo-machine.mjs), and 64 of them mustn't keep its \input files
//  out; the hosts count with includedCount)
/** The included files read so far, as admitInput counts them: a .sty isn't one. */
export function includedCount(known: Map<string, Known>): number {
  let n = 0; for (const [p, k] of known) if ("text" in k && !/\.sty$/i.test(p)) n++;
  return n;
}
export function admitInput(bytes: Uint8Array, kept: number, count: number, b = INPUT_BOUNDS, path = ""): Known {
  if (count >= b.files && !/\.sty$/i.test(path)) return { why: "too many included files (" + b.files + ")" };
  if (bytes.length > b.perFile || kept + bytes.length > b.total) return { why: "too large" };
  const o = openBytes(bytes);
  if (o.kind === "binary") return { why: o.why };
  // (the text's own line ends are LF; whether the bytes ended with CRLF, kept for a .bib's reading)
  return { text: o.text, crlfEnd: bytes.at(-2) === 13 && bytes.at(-1) === 10 };
}
