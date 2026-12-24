// A .bib read as BibTeX reads it, and the cited entries written as BibTeX's plain style writes them: the thebibliography
// a .bbl would hold, for a document whose \bibliography names .bib files when no .bbl is beside the .tex (BibTeX not
// run). inputs.ts gives it to the engine as that .bbl, so \cite's numbers and natbib's options apply as for one BibTeX
// made. A chunk of its own (sagebrush-latex-bib.js), the worker's, fetched when a document has a .bib read; the CLI's
// bundled. Plain's style only (sorted by author, year and title; numbered labels); fields it has no place for are left
// out, but a doi, an eprint and a url are shown, simply. Pure: test-latex-units.mjs checks it.

import { PLAIN_MACROS, labelStyle, listsAsCited, nameParts, plainBbl, titleCase, wrapLine } from "./bib-plain";
type Entry = import("./bib-plain").Entry;
type LabelStyle = import("./bib-plain").LabelStyle;
/** `preamble`: each @preamble's text. */
export type Bib = { entries: Map<string, Entry>; strings: Map<string, string>; preamble: string[] };

/** A macro name as BibTeX compares it: only A-Z folded, so "CAFÉ" and "cafÉ" are one macro and "café" another. */
const macroName = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());

export const newBib = (): Bib => ({ entries: new Map(), strings: new Map(PLAIN_MACROS), preamble: [] });

/** `s` as BibTeX writes it to the .bbl, its long lines broken: a "%" in it is a comment to that line's end only. */
const bblLines = (s: string) => wrapLine(s).replace(/ +$/gm, "").replace(/\n$/, "");
/** Whether TeX reads the groups in these lines as closed (a comment's braces are none): a @preamble with one left open
 * would take the list after it. */
const closed = (s: string) => { let d = 0; for (const m of s.matchAll(/\\[^]|%.*|[{}]/g)) if (m[0] === "{") d++; else if (m[0] === "}" && --d < 0) return false; return d === 0; };

/** One .bib's @string's and entries added to `bib` (its @string's are seen by the files after it, as BibTeX reads them in
 * order; an entry whose key is already there is left out, as BibTeX keeps the first). Text outside an entry is a
 * comment, as in BibTeX; an entry that doesn't parse ends at the next "@" (and nothing after a command that ends on the
 * file's last line is read, as BibTeX stops there). */
export function parseBib(text: string, bib: Bib = newBib()): Bib {
  const n = text.length;
  let i = 0;
  const ws = () => { while (i < n && /\s/.test(text[i])) i++; };
  const ident = (): string | null => { const re = /[^\s"#%'(),={}]+/y; re.lastIndex = i; const m = re.exec(text); if (!m) return null; i = re.lastIndex; return m[0]; };
  // (an unclosed value ends at a line that starts an entry, "@" and a letter: the entries after it are read)
  const nextEntry = (j: number) => { const re = /\n[ \t]*@[A-Za-z]/y; re.lastIndex = j; return re.test(text); };
  // (the index of the "}" closing the "{" at `at`, or where an unclosed one ends)
  // (as BibTeX: an "@" inside braces is text; only a group that never closes ends at the next line starting an entry)
  // (each "{"'s "}" found once for the whole text, so many unclosed groups cost one pass, not one each)
  let match: Int32Array | null = null;
  const pairs = () => {
    if (!match) { match = new Int32Array(n).fill(-1); const st: number[] = []; for (let j = 0; j < n; j++) { if (text[j] === "{") st.push(j); else if (text[j] === "}" && st.length) match[st.pop()!] = j; } }
    return match;
  };
  const balanced = (at: number) => {
    const e = pairs()[at];
    if (e >= 0) return e;
    const re = /\n[ \t]*@[A-Za-z]/g; re.lastIndex = at; const m = re.exec(text);
    return m ? m.index : n;
  };
  // (the index of the quote closing the one at `at`, outside the groups in it. Past a "}" outside them, where BibTeX ends the
  //  entry, or a line starting an entry, only a quote a value's end follows; without one, the value ends at that "}" or line:
  //  BibTeX would lose the entries an unclosed one runs into)
  const quoted = (at: number) => {
    let stop = -1;
    for (let j = at + 1; j < n; j++) {
      const c = text[j];
      if (c === "{") j = Math.max(j, pairs()[j]);
      else if (c === '"') return stop < 0 || /^\s*(?:[,#})]|$)/.test(text.slice(j + 1, j + 200)) ? j : stop;
      else if (c === "}" || c === "\n" && nextEntry(j)) { if (stop < 0) stop = j; else if (c === "}" || text[stop] === "}") return stop; }
    }
    return stop < 0 ? n : stop;
  };
  // (where an unclosed value broke its command off: the line end before the next entry; -1 for none)
  let cut = -1;
  // (`self`: the @string being defined; BibTeX reads its own name in its definition as empty, with a warning)
  const value = (self?: string): string => {
    let out = "";
    for (;;) {
      ws();
      const c = text[i];
      if (c === "{") { const e = balanced(i); if (text[e] !== "}") cut = e; out += text.slice(i + 1, e); i = e + 1; }
      else if (c === '"') {
        const e = quoted(i); out += text.slice(i + 1, e); i = e;
        if (text[e] === '"') i++; else cut = e;
      }
      else if (c !== undefined && /[0-9]/.test(c)) { const re = /[0-9]+/y; re.lastIndex = i; out += re.exec(text)![0]; i = re.lastIndex; }
      else { const id = ident(); if (id === null) break; const lid = macroName(id); out += lid === self ? "" : bib.strings.get(lid) ?? ""; }
      ws();
      if (text[i] === "#") { i++; continue; }
      break;
    }
    // (white space collapsed but not trimmed: an @string keeps the spaces at its ends, as BibTeX does, so
    //  label # "Suffix" with label = "Prefix " reads "Prefix Suffix"; a field is trimmed once it is whole. BibTeX's
    //  white space is space, tab, CR and LF only: a no-break or thin space is text, kept as it is)
    return out.replace(/[ \t\r\n]+/g, " ");
  };
  // (BibTeX reads a line at a time and stops once it has read the last: nothing after the command that ends on the
  //  file's last line is read, so "@string{s="S"} @misc{x,title=s}" there gives no x. A "\r" ends a line as "\n" does;
  //  a line end that is the file's last character starts no line. A command an unclosed value broke off ends at the line
  //  end before the next entry (`cut`), so the entry starting the last line after it is read; any other ends where it
  //  stopped, so "@string{\n=} @misc{x}" stops at its "=" and "@misc{v,t="V"\n @misc{y}" at its second "@")
  let last = n - 1;
  while (last > 0 && !"\r\n".includes(text[last - 1])) last--;
  while (i < n) {
    const end = cut < 0 ? i : cut;
    cut = -1;
    if (i && end >= last) break;
    const at = text.indexOf("@", i);
    if (at < 0) break;
    i = at + 1;
    ws();
    const type = ident()?.toLowerCase();
    if (!type || type === "comment") continue;
    ws();
    const open = text[i];
    if (open !== "{" && open !== "(") continue;
    const close = open === "{" ? "}" : ")";
    i++;
    if (type === "preamble") { bib.preamble.push(value()); ws(); if (text[i] === close) i++; continue; }
    if (type === "string") {
      ws(); const name = ident(); ws();
      if (!name || text[i] !== "=") continue;
      i++;
      bib.strings.set(macroName(name), value(macroName(name)));
      ws(); if (text[i] === close) i++;
      continue;
    }
    ws();
    // (as BibTeX: a key goes to a comma, white space or a "}"; a parenthesis in it is the key's, but for the one too many
    //  that ends "@misc(k)". One with a "{" is an entry whose key was left out, "@misc{author={A}": its \bibitem would take
    //  the list's other entries with it, so it ends before the "{")
    const kre = /[^, \t\r\n{}]+/y; kre.lastIndex = i;
    let key = kre.exec(text)?.[0] ?? "";
    if (open === "(" && key.endsWith(")") && key.split(")").length > key.split("(").length) { const c = /\s*,/y; c.lastIndex = i + key.length; if (!c.test(text)) key = key.slice(0, -1); }
    if (!key) continue;
    i += key.length;
    const fields = new Map<string, string>();
    for (;;) {
      ws();
      if (text[i] === ",") { i++; ws(); }
      if (i >= n || text[i] === close) { i++; break; }
      if (text[i] === "@") break;
      const name = ident();
      ws();
      if (!name || text[i] !== "=") break;
      i++;
      // (a field given twice keeps its first value, as BibTeX does ("I'm ignoring x's extra "title" field"); the repeat
      //  is still read past)
      //  (a name's case folded as BibTeX folds it, A-Z only: toLowerCase would make "booKtitle", its K U+212A, booktitle)
      const v = value().replace(/^ | $/g, ""), fk = name.replace(/[A-Z]+/g, (c) => c.toLowerCase());
      if (!fields.has(fk)) fields.set(fk, v);
    }
    const lk = key.toLowerCase();
    if (!bib.entries.has(lk)) bib.entries.set(lk, { type, key, fields });
  }
  return bib;
}

// (names, title case, sorting and the plain style's text: bib-plain.ts; nameParts and titleCase re-exported for tests)
export { nameParts, titleCase };

/** Strip TeX comments: "%" to the line's end, not "\%". */
const uncomment = (s: string) => s.replace(/(^|[^\\])%.*$/gm, "$1");
/** The keys a document cites (\cite, \citep, \nocite, REVTeX's \onlinecite, ... in its own and its included texts), in order, and whether it
 * has \nocite{*}. */
export function citedKeys(texts: string[]): Cited {
  const keys: string[] = []; let all = false, allAt: number | undefined;
  for (const t of texts) for (const m of uncomment(t).matchAll(/\\(?:no|online|text)?cite[a-zA-Z]*\*?\s*(?:\[[^\]]*\]\s*){0,2}\{([^}]*)\}/g))
    for (const k of m[1].split(",").map((x) => x.trim()).filter(Boolean)) { if (k === "*") { all = true; allAt ??= keys.length; } else keys.push(k); }
  return allAt !== undefined ? { all, keys, allAt } : { all, keys };
}
/** The style the texts' first \bibliographystyle names, "" for none: the first render's, before what ran is known. */
export function bibStyle(texts: string[]): string {
  for (const t of texts) { const m = /\\bibliographystyle\s{0,20}\{([^{}]{0,200})\}/.exec(uncomment(t)); if (m) return m[1].trim(); }
  return "";
}
/** The .bib names a document's \bibliography gives (".bib" added where it isn't written), in order. */
export function bibNames(texts: string[]): string[] {
  const out: string[] = [];
  for (const t of texts) for (const m of uncomment(t).matchAll(/\\bibliography\s*\{([^}]*)\}/g))
    for (const x of m[1].split(",").map((s) => s.trim()).filter(Boolean)) { const nm = /\.bib$/i.test(x) ? x : x + ".bib"; if (!out.includes(nm)) out.push(nm); }
  return out;
}

/** natbib's part in a .bbl, as far as the texts show it: null without natbib, else the style their \bibliographystyle names
 * and whether natbib is to cite by number (its options, the class's, the class). Only the first render's: what that render
 * found (Cited's `nat`: the commands that ran, macros included) is used after it, inputs.ts renderInputs. */
export function natGuess(texts: string[]): { style: string; numbers: boolean } | null {
  let style = "", nat = false, opt = "";
  // (each pattern's gaps bounded: this runs on whatever text is there)
  for (const t of texts.map((x) => uncomment(x).replace(/\\verb\*?([^A-Za-z\s*])[^\n]{0,300}?\1/g, ""))) {
    style ||= /\\bibliographystyle\s{0,20}\{\s{0,20}([^{}\s]{0,200})\s{0,20}\}/.exec(t)?.[1] ?? "";
    for (const m of t.matchAll(/\\(?:usepackage|RequirePackage)\s{0,20}(?:\[([^\[\]]{0,1000})\]\s{0,20})?\{([^{}]{0,2000})\}/g)) if (!nat && m[2].split(",").some((x) => x.trim() === "natbib")) { nat = true; opt += "," + (m[1] ?? ""); }
    const [, co = "", c = ""] = /\\documentclass\s{0,20}(?:\[([^\[\]]{0,2000})\]\s{0,20})?\{\s{0,20}([\w-]{1,100})\s{0,20}\}/.exec(t) ?? [];
    if (/^aastex(?:631|701)$/.test(c)) { nat = true; style ||= "aasjournal"; }
    if (c === "elsarticle" && !/\bnonatbib\b/.test(co)) { nat = true; opt += ",numbers"; }
    if (/^revtex4-[12]$/.test(c) && !/\brmp\b/.test(co)) opt += ",numbers";
    opt += "," + co;
  }
  const has = (o: string) => opt.split(",").some((x) => x.trim() === o);
  return nat ? { style, numbers: !has("authoryear") && (has("numbers") || has("super")) } : null;
}

/** Whether the texts ask natbib for numbers in a way the preview doesn't follow (\setcitestyle{numbers}, \bibpunct's "n",
 * \citestyle): their list is plain's then, whose labels aren't shown as authors. */
export function numberedElsewhere(texts: string[]): boolean {
  return texts.map((x) => uncomment(x).replace(/\\verb\*?([^A-Za-z\s*])[^\n]{0,300}?\1/g, "")).some((t) => [...t.matchAll(/\\setcitestyle\s{0,20}\{((?:[^{}]|\{[^{}]{0,50}\}){0,1000})\}/g)].some((m) => m[1].split(",").some((x) => /^\s*(?:numbers|super)\s*$/.test(x)))
    || /\\citestyle\s{0,20}\{/.test(t) || /\\bibpunct\s{0,20}(?:\[[^\[\]]{0,100}\]\s{0,20})?(?:\{[^{}]{0,20}\}\s{0,20}){3}\{\s?[ns]\s?\}/.test(t));
}

/** The thebibliography for `bibs` (the .bib texts, in \bibliography's order) and the keys cited: the entries BibTeX
 * puts in the reference list, in the order it reads them, written by the plain style (bib-plain.ts). */
export function bibToBbl(bibs: string[], cited: Cited, style?: LabelStyle, numbers = false): string {
  const bib = newBib();
  for (const b of bibs) parseBib(b, bib);
  const asCited = new Map<string, string>();
  for (const k of cited.keys) if (!asCited.has(k.toLowerCase())) asCited.set(k.toLowerCase(), k);
  // (\nocite{*}: the entries cited before it, in the .aux's order, then all the .bib's in its order, each where it
  //  first comes, as BibTeX reads them; entries that sort the same keep that order)
  const inBib = (ks: string[]) => [...new Set(ks.map((k) => k.toLowerCase()))].filter((k) => bib.entries.has(k));
  const chosen = cited.all ? [...new Set([...inBib(cited.keys.slice(0, cited.allAt ?? cited.keys.length)), ...bib.entries.keys()])] : inBib(cited.keys);
  // (btxdoc §2.1 item 3: an entry cross-referenced by two or more of the entries cited is put in the reference list
  //  too; how the entries then read is bib-plain.ts's)
  const listed = new Set(chosen);
  const position = new Map([...bib.entries.keys()].map((k, i) => [k, i]));
  const refs = new Map<string, { count: number; firstChild: number }>();
  const entries = chosen.map((lk) => {
    const entry = bib.entries.get(lk)!;
    const p = entry.fields.get("crossref")?.toLowerCase();
    if (!p || listed.has(p)) return entry;
    // SPEC.md §3.2: an unlisted parent is found only after a child refers to it.
    const child = position.get(lk)!;
    if ((position.get(p) ?? -1) <= child) return entry;
    const previous = refs.get(p);
    refs.set(p, { count: (previous?.count ?? 0) + 1, firstChild: Math.min(child, previous?.firstChild ?? child) });
    return entry;
  });
  // When two automatically added parents sort alike, the first reference in database order wins.
  const parents = [...refs].filter(([, ref]) => ref.count >= 2);
  parents.sort(([, a], [, b]) => a.firstChild - b.firstChild);
  for (const [p] of parents) entries.push(bib.entries.get(p)!);
  // (the @preambles' text comes first, as BibTeX writes it: often a \newcommand the entries use. If a group in it is left
  //  open, those whose own groups are closed, or none)
  const pre = [bib.preamble, bib.preamble.filter((p) => closed(bblLines(p)))].map((ps) => bblLines(ps.join(""))).find(closed);
  return (pre ? pre + "\n" : "") + plainBbl(entries, bib.entries, (lk) => asCited.get(lk) ?? bib.entries.get(lk)!.key, listsAsCited(cited.bst ?? ""), style, numbers);
}

/** The .bbl for a document's texts (its own and its included files'), the .bib files its \bibliography names read by
 * `read` (undefined for one not read; `crlfEnd`: its bytes end with CRLF, which its text, LF only, doesn't show): null if
 * none is. inputs.ts's engineInputs takes it as its `makeBbl`. */
// (allAt: with all (\\nocite{*}), how many of keys come before it; none, all of them)
// (bst: the \bibliographystyle, its first, as BibTeX takes it; "" for none; undefined where the render didn't say, a
//  worker from before it)
export type Cited = { all: boolean; keys: string[]; over?: boolean; allAt?: number; bst?: string; nat?: { style: string; numbers: boolean; whole?: boolean } | null };
/** `cited`: the keys a render cited (render.mjs's cites, \cite's through macros included), the style and natbib's part there, else those the texts show. */
export function bblFor(texts: string[], read: (name: string) => string | { text: string; crlfEnd?: boolean } | undefined, cited?: Cited): { bbl: string; cited: Cited } | null {
  // (a final CRLF put back: BibTeX reads the LF after the last CR as a line of its own, so the CR's line isn't the last;
  //  a text alone is what a worker from before #5734 reads, still open when this chunk is fetched after a deploy)
  const bibs = bibNames(texts).map(read).filter((k) => k !== undefined).map((k) => typeof k === "string" ? k : k.crlfEnd ? k.text.replace(/\n$/, "\r\n") : k.text);
  // (natbib's part: the render's, not known before its chunk is there)
  const nat = cited?.nat !== undefined ? cited.nat : natGuess(texts), c = { ...(cited ?? citedKeys(texts)), bst: cited?.bst ?? bibStyle(texts), nat };
  // (by number the labels are for \citet's names, whatever a \citestyle says; REVTeX's whole years, and rmp's list then by full first names)
  const base = nat && (nat.numbers || !numberedElsewhere(texts)) ? labelStyle(nat.style.replace(/\.bst$/, "")) : undefined, style = base?.rev && nat?.whole ? { ...base, year4: undefined, first: "full" as const } : base;
  return bibs.length ? { bbl: bibToBbl(bibs, c, style, nat?.numbers), cited: c } : null;
}
