// MyST directives and roles in a Jupytext MyST notebook's Markdown cells
// (plan-myst-notebooks r3): built as its own asset, sagebrush-myst.js, which
// the notebook loads only for such a notebook (web/notebook/notebook.js), so
// no other page or notebook carries it (§8.1).
//
// It is a marked extension that web/markdown.ts's render() takes through its
// `myst` option (MystHook), with render() itself, one level deeper, for the
// bodies: so raw HTML in a body is still safeHtml's, its links safeLink's,
// its pictures safeImage's (§8.2).  What this file writes itself is fixed
// markup: element, attribute and class names are literals from the tables
// below; every value from the notebook (a title, an option, a label, an
// {eval}'s stored result) is escaped text; a :class: only selects an entry of
// a closed table; anchors are opaque numbers ("data-myst-anchor", never a
// label, never an id), found through the index (a Map) when a reference is
// clicked.  A directive it doesn't know, or one nested deeper than MAX_DEPTH,
// is shown as its text, escaped, never dropped.
//
// Numbering follows the built book (jupyter-book with sphinx-proof): each kind
// of prf box counted on its own in a chapter ("Algorithm 9.1", "Proposition
// 9.1"), labelled equations as "(9.1)"; the chapter number is the notebook's
// (metadata.sagebrush.myst.chapter, from the .md's name), none if it has none.

import { buildBook, hold, type Book, type BookCap, type BookLabel, type BookChapter, type Pending } from "./book";

export const MAX_DEPTH = 8;
// (quote levels read one at a time by the index; deeper, all at once: each level copies its text, so the bound keeps
// a cell of thousands of ">" linear)
const MAX_QUOTES = 64;

/** The boxes' styles, added to the page once with this asset (web/notebook/notebook.js): one box, its kind word
 * always shown, four families of admonition, the notebook's own colours (so its dark theme too). */
export const css = `
.sbnb :is(.mdout, .mb) .myst-box { --mk: var(--line); border: 1px solid var(--line); border-left: 4px solid var(--mk); border-radius: 6px; padding: 2px 12px; margin: .7em 0; }
.sbnb :is(.mdout, .mb) .myst-info { --mk: var(--hb); } .sbnb :is(.mdout, .mb) .myst-emphasis { --mk: var(--accent); } .sbnb :is(.mdout, .mb) .myst-warning { --mk: var(--hs); } .sbnb :is(.mdout, .mb) .myst-prf { --mk: var(--accent2); }
.sbnb :is(.mdout, .mb) .myst-proof { border: 0; padding: 0; } .sbnb :is(.mdout, .mb) .myst-qed { text-align: right; margin-top: -.3em; }
.sbnb :is(.mdout, .mb) .myst-unknown pre { white-space: pre-wrap; font: .9em ui-monospace, Menlo, monospace; color: var(--muted); }
.sbnb :is(.mdout, .mb) .myst-eq { display: flex; align-items: center; gap: 1em; } .sbnb :is(.mdout, .mb) .myst-eq > .math { flex: 1; }
.sbnb :is(.mdout, .mb) :is(.myst-note, .myst-ref-missing) { color: var(--muted); } .sbnb :is(.mdout, .mb) figure { margin: .7em 0; }
.sbnb :is(.mdout, .mb) details.myst-box > summary { cursor: pointer; margin: .5em 0; }
.sbnb .myst-bookline { margin: 4px 0 8px; color: var(--muted); } .sbnb .myst-bookline button { font: inherit; }
.sbnb .myst-live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.sbnb :is(.mdout, .mb) .myst-toc ol { margin: .2em 0 .6em; } .sbnb :is(.mdout, .mb) .myst-toc-part { margin: .6em 0 0; font-weight: 600; }
`;

/** A heading's text as a reader sees it: its closing #s (a space before them) dropped, a literal # kept ("C#"), its
 * Markdown (emphasis, code, links) read as text. */
export function headingText(s: string): string {
  // (every step linear, as a heading may be a chapter's 2 MiB: a scan for the closing #s, no regex that backtracks)
  let t = s.trimEnd(), k = t.length;
  while (k > 0 && t[k - 1] === "#") k--;
  if (k < t.length && (k === 0 || t[k - 1] === " " || t[k - 1] === "\t")) t = t.slice(0, k);
  return inlineText(t);
}

const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// sphinx-proof's kinds: the word shown
const PRF: Record<string, string> = {
  "prf:theorem": "Theorem", "prf:definition": "Definition", "prf:proposition": "Proposition", "prf:lemma": "Lemma",
  "prf:corollary": "Corollary", "prf:algorithm": "Algorithm", "prf:example": "Example", "prf:property": "Property",
  "prf:conjecture": "Conjecture", "prf:remark": "Remark", "prf:axiom": "Axiom", "prf:criterion": "Criterion",
  "prf:observation": "Observation", "prf:assumption": "Assumption",
};
// admonitions: their family (a fixed class) and the word shown
const ADMON: Record<string, [string, string]> = {
  note: ["info", "Note"], tip: ["info", "Tip"], hint: ["info", "Hint"], seealso: ["info", "See also"],
  important: ["emphasis", "Important"], attention: ["emphasis", "Attention"],
  warning: ["warning", "Warning"], caution: ["warning", "Caution"], danger: ["warning", "Danger"], error: ["warning", "Error"],
  admonition: ["neutral", "Note"],
};
const has = (o: object, k: string) => Object.hasOwn(o, k);
// the :class: values that mean something here (anything else is dropped)
const CLASSES = new Set(["dropdown"]);
// :width: and :align: as fixed styles
const WIDTH = new Map([["25%", "25%"], ["50%", "50%"], ["75%", "75%"], ["100%", "100%"]]);
const ALIGN = new Map([["left", "left"], ["center", "center"], ["right", "right"]]);

export type Directive = { raw: string; name: string; arg: string; opts: Map<string, string>; body: string };

const OPEN = /^( {0,3})(`{3,}|~{3,}|:{3,})\{([A-Za-z][\w:.-]*)\}[ \t]*([^\n]*)(?:\n|$)/;
// (as the published book's parser has it: also blanks before the name)
const OPEN_SPACED = /^( {0,3})(`{3,}|~{3,}|:{3,})[ \t]*\{([A-Za-z][\w:.-]*)\}[ \t]*([^\n]*)(?:\n|$)/;
// YAML's double-quoted escapes (the ones a label or a title may hold)
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", "0": "\0", a: "\x07", b: "\b", e: "\x1b", f: "\f", v: "\v", " ": " ", "/": "/", "\\": "\\", '"': '"', _: "\u00a0", N: "\u0085", L: "\u2028", P: "\u2029" };
/** An option's value as MyST reads it (YAML): a quoted scalar's text, its escapes decoded, a comment after it
 * dropped; a plain one without its comment.  Linear: a scan, no regex that backtracks. */
export function yamlText(v: string): string {
  v = v.trim();
  const q = v[0];
  if (q === '"' || q === "'") {
    let out = "", i = 1;
    for (; i < v.length; i++) {
      const c = v[i];
      if (q === "'" && c === "'") { if (v[i + 1] === "'") { out += "'"; i++; continue; } break; }
      if (q === '"' && c === '"') break;
      if (q === '"' && c === "\\") {
        const e = v[i + 1], n = e === "x" ? 2 : e === "u" ? 4 : e === "U" ? 8 : 0;
        if (n) { const h = v.slice(i + 2, i + 2 + n); if (/^[0-9a-fA-F]+$/.test(h) && h.length === n) {
          // (past U+10FFFF: not a character, YAML's error, so the value as written: never a throw that stops the index)
          const cp = parseInt(h, 16);
          if (cp > 0x10ffff) return v;
          out += String.fromCodePoint(cp); i += 1 + n; continue;
        } }
        if (e !== undefined && Object.hasOwn(ESCAPES, e)) { out += ESCAPES[e]; i++; continue; }
      }
      out += c;
    }
    // (closed, and nothing after it but a comment: its text; else the value as written)
    if (i < v.length && /^\s*(?:#|$)/.test(v.slice(i + 1))) return out;
    return v;
  }
  const c = v.search(/[ \t]#/);
  return c < 0 ? v : v.slice(0, c).trimEnd();
}
const unquote = yamlText;
/** A caption or a title as a reader sees it: its Markdown (links, code, emphasis) read as text, its lines one.
 * `noAlt`: a picture's alt text dropped, as Sphinx reads a caption's text to number it (clean_astext).
 * Linear: no regex that backtracks. */
// code spans as CommonMark reads them: a run of n backticks opens one, closed by the next run of exactly n (``List<T>``);
// each set aside as a placeholder, one space trimmed from both ends; a run with no match stays. Linear: per length, a
// pointer into its runs only moves forward.
function codeSpans(s: string, code: string[]): string {
  const runs = [...s.matchAll(/`+/g)].map((m) => ({ at: m.index!, n: m[0].length }));
  const byLen = new Map<number, number[]>(), ptr = new Map<number, number>();
  runs.forEach((r, i) => { if (!byLen.has(r.n)) byLen.set(r.n, []); byLen.get(r.n)!.push(i); });
  let out = "", from = 0;
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i], list = byLen.get(r.n)!;
    let p = ptr.get(r.n) ?? 0;
    while (p < list.length && list[p] <= i) p++;
    ptr.set(r.n, p);
    if (p === list.length) continue;
    const j = list[p], c = s.slice(r.at + r.n, runs[j].at);
    out += s.slice(from, r.at) + `\u0000${code.push(/^ .*[^ ].* $/s.test(c) ? c.slice(1, -1) : c) - 1}\u0000`;
    from = runs[j].at + r.n;
    i = j;
  }
  return out + s.slice(from);
}
// emphasis as CommonMark reads it: the runs of * and _ that open and close it dropped, the rest kept ("C* overview", "*nix",
// snake_case, "x**2"). A placeholder (\u0000, \u0001) stands for a "`", a "$" or a picture's brackets: punctuation.
// Linear: each closer looks back past a run once, `least`: up to which run its kind was looked for in vain.
function noEmphasis(t: string): string {
  type Run = { c: string; i: number; s: number; n: number; left: number; from: number; open: boolean; close: boolean };
  const runs: Run[] = [], P = /[\p{P}\p{S}\u0000\u0001]/u;
  for (const m of t.matchAll(/\*+|_+/g)) {
    const s = m.index!, n = m[0].length, c = m[0][0];
    const a = /(?:[\ud800-\udbff][\udc00-\udfff]|[^])$/.exec(t.slice(Math.max(0, s - 2), s))?.[0] ?? " ", b = s + n < t.length ? String.fromCodePoint(t.codePointAt(s + n)!) : " ";
    const sa = /\s/.test(a), sb = /\s/.test(b), pa = P.test(a), pb = P.test(b);
    const l = !sb && (!pb || sa || pa), r = !sa && (!pa || sb || pb);
    runs.push({ c, i: runs.length, s, n, left: n, from: 0, open: c === "_" ? l && (!r || pa) : l, close: c === "_" ? r && (!l || pb) : r });
  }
  // (a run's characters are used from its inner side: an opener's from its end, a closer's from its start (`from`))
  const drop: [number, number][] = [], stack: Run[] = [], least = new Map<string, number>();
  for (const C of runs) {
    while (C.close && C.left) {
      const kind = C.c + (C.open ? "o" : "") + (C.n % 3), stop = least.get(kind) ?? -1;
      let k = stack.length - 1;
      for (; k >= 0 && stack[k].i > stop; k--) { const O = stack[k]; if (O.c === C.c && !((O.close || C.open) && (O.n + C.n) % 3 === 0 && (O.n % 3 || C.n % 3))) break; }
      if (k < 0 || stack[k].i <= stop) { least.set(kind, C.i - 1); break; }
      const O = stack[k], n = O.left > 1 && C.left > 1 ? 2 : 1;
      stack.length = k + 1;
      drop.push([O.s + O.from + O.left - n, n], [C.s + C.from, n]);
      O.left -= n; C.left -= n; C.from += n;
      if (!O.left) stack.pop();
    }
    if (C.open && C.left) stack.push(C);
  }
  let out = "", at = 0;
  for (const [s, n] of drop.sort((x, y) => x[0] - y[0])) { out += t.slice(at, s); at = s + n; }
  return out + t.slice(at);
}
export function inlineText(s: string, noAlt = false): string {
  // (code spans, `...`, kept as written: set aside as placeholders (\u0000 n \u0000) while the Markdown around them,
  // emphasis around a code span included, is read, then put back, their backticks dropped)
  const code: string[] = [];
  let t = codeSpans(s.replace(/[\u0000\u0001]/g, "").replace(/\s+/g, " ").trim(), code)
    // (math, $...$ or $$...$$, likewise kept as written, dollars included: "$x<y$" is no tag, "$a*b*c$" no emphasis)
    .replace(/\$\$[^$]+\$\$|\$(?![\s$])[^$]*?[^\s\\$]\$|\$[^\s$]\$/g, (m) => `\u0000${code.push(m) - 1}\u0000`)
    // (an escaped character is that character, never Markdown: "a\*b", "snake\_case")
    .replace(/\\([!-/:-@[-`{-~])/g, (_, c: string) => `\u0000${code.push(c) - 1}\u0000`);
  if (noAlt) {
    // (a picture as CommonMark reads one: its address without spaces unless in <...> (one level of parentheses; read
    // once, no backtracking into it), then an optional title; then a link it leaves empty, dropped too: where one was is
    // marked (\u0001) until the end, for the emphasis around it)
    t = t.replace(/!\[[^[\]]*\]\( ?(?:<[^<>]*>|(?=((?:[^()\s]|\([^()\s]*\))*))\1)(?: (?:"[^"]*"|'[^']*'|\([^()]*\)))? ?\)/g, "\u0001")
      .replace(/\[( ?\u0001(?: ?\u0001)* ?)\]\((?:[^()]|\([^()]*\))*\)/g, "$1");
  }
  const back = (x: string) => x.replace(/\u0000(\d+)\u0000/g, (_, n: string) => code[+n]);
  // (an inline HTML tag, "<em>", "</span>", "<br/>": dropped, its text kept)
  // (a quoted attribute may hold ">", not "<", so each try ends at the next "<")
  const read = (x: string) => noEmphasis(x.replace(/`+/g, "").replace(/<\/?[A-Za-z][A-Za-z0-9-]*(?:\s(?:[^<>"']|"[^"<]*"|'[^'<]*')*)?\/?>/g, ""));
  t = back(read(t
    // (a link or picture: its text, read on its own and set aside, since emphasis never goes over a link's edge
    // ("[3*3](u) vs [5*5](v)"); brackets inside it end the try at once; its address may hold one level of
    // parentheses)
    .replace(/!?\[([^[\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, (_, x: string) => `\u0000${code.push(back(read(x))) - 1}\u0000`)));
  if (noAlt) t = t.replace(/\u0001/g, "").replace(/ {2,}/g, " ");
  if (t.trim() || !noAlt || !t) return t.trim();
  // (pictures alone with a space between them: a caption of that space, which numbers its figure; a hard line break
  // between two is none)
  const rest = s.replace(/([)*_\]]) {2,}\r?\n[ \t]*(?=[![*_])/g, "$1");
  return rest === s ? " " : inlineText(rest, true);
}
// a :name: as docutils keeps it: lower case, its spaces one (fully_normalize_name); a reference finds it in any case
export const fold = (lab: string) => lab.toLowerCase().replace(/\s+/g, " ");

/** A directive at the start of `src` (a backtick, tilde or colon fence with a {name}), or null.  Shared by the
 * renderer's tokenizer and the index, so both see the same directives (`spaced`: a count of the published book's). */
export function matchDirective(src: string, spaced = false): Directive | null {
  const m = (spaced ? OPEN_SPACED : OPEN).exec(src);
  if (!m) return null;
  // (its name in any case, as docutils reads directive names: {Note} is {note})
  const ch = m[2][0], n = m[2].length, name = m[3].toLowerCase(), arg = m[4].trim();
  let pos = m[0].length, end = src.length, bodyEnd = src.length, depth = 0;
  const closeTicks = new RegExp(`^ {0,3}${ch === "~" ? "~" : "\`"}{${n},}[ \\t]*$`);
  while (pos < src.length) {
    const nl = src.indexOf("\n", pos), line = src.slice(pos, nl < 0 ? src.length : nl);
    let close = false;
    if (ch !== ":") close = closeTicks.test(line);
    else {
      const c = /^ {0,3}(:{3,})(\{)?/.exec(line);
      // (the book's parser closes at the first long enough)
      if (c && c[2] && c[1].length === n && !spaced) depth++;
      else if (c && !c[2] && /^ {0,3}:{3,}[ \t]*$/.test(line) && c[1].length >= n) {
        if (depth > 0 && c[1].length === n) depth--;
        else close = true;
      }
    }
    if (close) { bodyEnd = pos; end = nl < 0 ? src.length : nl + 1; break; }
    pos = nl < 0 ? src.length : nl + 1;
  }
  let body = src.slice(m[0].length, bodyEnd);
  const opts = new Map<string, string>();
  // its options: ":key: value" lines at the start, or a "---" block of "key: value" lines
  if (/^---[ \t]*\n/.test(body)) {
    const close = /\n---[ \t]*(?:\n|$)/.exec(body);
    if (close) {
      for (const l of body.slice(body.indexOf("\n") + 1, close.index).split("\n")) {
        const o = /^([\w-]+):[ \t]*(.*)$/.exec(l.trim());
        if (o) opts.set(o[1], unquote(o[2].trim()));
      }
      body = body.slice(close.index + close[0].length);
    }
  } else if (spaced) {
    // (as myst-parser reads them: every line there that starts with a colon, a nested ::: fence's too, though not the
    // first line of a colon fence's; text there spoils them all)
    let o: RegExpExecArray | null, bad = false;
    while (!(ch === ":" && !opts.size && !bad && /^ {0,3}:{3}/.test(body)) && (o = /^[ \t]*:(?:([\w-]+):(?=[ \t\n]|$)[ \t]*)?([^\n]*)(?:\n|$)/.exec(body))) {
      if (o[1]) opts.set(o[1], unquote(o[2].trim())); else if (/^[^\s:]|^:+[^\s:]/.test(o[2])) bad = true;
      body = body.slice(o[0].length);
    }
    if (bad) opts.clear();
  } else {
    let o: RegExpExecArray | null;
    while ((o = /^[ \t]*:([\w-]+):[ \t]*([^\n]*)(?:\n|$)/.exec(body))) {
      opts.set(o[1], unquote(o[2].trim()));
      body = body.slice(o[0].length);
    }
  }
  return { raw: src.slice(0, end), name, arg, opts, body: body.replace(/\n$/, "") };
}

// ---------------------------------------------------------------- the index

export type Entry = { kind: string; display: string; cell: string; anchor: number; number?: string };
export type Occurrence = { name: string; number?: string; anchor?: number; dup?: string };
export type MystIndex = {
  chapter: number;
  labels: Map<string, Entry>;
  // labels one object is given twice (its own :name: and a (label)= target right above it): out of `labels`, as
  // docutils leaves a duplicate explicit target unresolved, so a reference to one is left unlinked
  ambiguous: Set<string>;
  // per cell id: its directives and its (label)= targets, in the order they render
  directives: Map<string, Occurrence[]>;
  targets: Map<string, Occurrence[]>;
  texts: Map<string, string>;
  // each kind's count at the end (an unnumbered chapter's: the next such chapter's start, web/myst/book.ts)
  counts: Map<string, number>;
};

const num = (chapter: number, n: number) => (chapter > 0 ? `${chapter}.${n}` : `${n}`);
const KNOWN = (name: string) => has(PRF, name) || has(ADMON, name) || ["prf:proof", "math", "table", "figure", "tableofcontents"].includes(name);
// what a count of the published book's numbers also reads the bodies of (Full): the directives of docutils, Sphinx,
// sphinx-design, sphinx-togglebutton and the book's theme that hold Markdown; an unknown one is an error there, its
// body never read
const HOLDS = new Set(["dropdown", "tab-set", "tab-item", "grid", "grid-item", "grid-item-card", "card", "card-carousel", "div", "margin", "sidebar", "aside", "container", "compound", "topic", "epigraph", "highlights", "pull-quote", "only", "toggle"]);
// (docutils' that take no argument: text on the opening line is their body's first line)
const NO_ARG = (name: string) => (has(ADMON, name) && name !== "admonition") || ["prf:proof", "epigraph", "highlights", "pull-quote", "compound", "grid-item"].includes(name);
// (of those, the ones that are an error without their argument)
const NEEDS_ARG = new Set(["tab-item", "topic", "only", "card-carousel"]);
/** A count of what the published book numbers in a chapter, for the chapters after it (web/myst/book.ts): also what
 * the notebook shows as text or doesn't number: labelled $$ math, a footnote's, an {include}'s and any container's
 * directives.  `all`: the book's math_number_all; `dollars`, `amsmath`: whether it reads $$ math, and LaTeX's
 * environments (each unstarred one numbered); `colons`: whether ::: fences are; `eqnos`: whether "$$ (label)" labels;
 * `include`: an included file's text, or null (none, or not read yet). */
export type Full = { all: boolean; dollars: boolean; eqnos: boolean; amsmath: boolean; colons: boolean; include(path: string): string | null };
// (nesting past these isn't read; the includes' bounds how many times a chapter is read again with their files)
const FULL_DEPTH = 64, INCLUDES = 8;
/** The most text the includes of one chapter may come to, each time one is included, and the most read of their files
 * for it (a few lines of a large one); an include past either isn't counted. */
export const INCLUDED = 4 * 1024 * 1024, INCLUDED_READ = 32 * 1024 * 1024;
// $$ math starting at `pos`, a line's start, as the published book's parser (mdit-py-plugins' dollarmath) reads it: where
// it ends, whether it is labelled ("$$ (label)"); null: not math; "open": never closed
const EQNO = /\$\$\s*\([^)$\r\n]+\)\s*$/;
function dollars(text: string, pos: number, eqnos: boolean): { end: number; labelled: boolean } | "open" | null {
  for (let at = pos, first = true; at < text.length; first = false) {
    const nl = text.indexOf("\n", at), line = text.slice(at, nl < 0 ? text.length : nl).trim(), end = nl < 0 ? text.length : nl + 1;
    if (!first || line.length > 3) {
      if (line.endsWith("$$")) return { end, labelled: false };
      if (eqnos && EQNO.test(line)) return { end, labelled: true };
      // (closed inside its first line, text after it: a paragraph)
      if (first && line.includes("$$", 2)) return null;
    }
    at = end;
  }
  return "open";
}
// LaTeX's environments the parser's amsmath extension reads (mdit-py-plugins): from a line that starts with one to the
// first line that ends with its \end
const AMS = /^ {0,3}\\begin\{((?:equation|multline|gather|align|alignat|flalign|[pbBvV]?matrix|eqnarray)(\*?))\}/;
function endOfEnv(text: string, pos: number, name: string): number {
  for (let tag = `\\end{${name}}`, at = text.indexOf(tag, pos); at >= 0; at = text.indexOf(tag, at + 1)) {
    const nl = text.indexOf("\n", at), end = nl < 0 ? text.length : nl;
    if (!text.slice(at + tag.length, end).trim()) return nl < 0 ? end : nl + 1;
  }
  return -1;
}
// What a block of reStructuredText ({eval-rst}) numbers, in order: its labelled (or named) math and its boxes, also in
// other directives; not in a comment, a literal block, code, or a directive that isn't known
const RST_CODE = new Set(["math", "tableofcontents"]);
function rstNumbered(text: string, all: boolean, include: (arg: string, opts: Map<string, string>, read: (text: string) => void) => void): string[] {
  const out: string[] = [], lines = text.split("\n");
  // (past here, a block that isn't read: every line blank or indented more than this)
  let skip = -1;
  for (let i = 0; i < lines.length; i++) {
    // (a list item's marker, a table's cell: what follows it is as far in as it stands)
    const l = lines[i].replace(/^\s*(?:(?:[-*+]|\(?(?:\d+|#|[ivxlcdm]+|[IVXLCDM]+|[abe-hjkn-uwyz]|[ABE-HJKN-UWYZ])[.)])[ \t]+)+(?=\.\.\s)/, (m) => " ".repeat(m.length)), at = indent(l, Infinity);
    if (!l.trim() || (skip >= 0 && at > skip)) continue;
    skip = -1;
    const d = /^\s*\.\.[ \t]+([\w:.+-]*\w)::(?:\s|$)/.exec(l), name = d?.[1].toLowerCase() ?? "";
    if (!d) { if (/^\s*\.\.(?:\s|$)/.test(l) || /::\s*$/.test(l)) skip = at; continue; }
    const opts = new Map<string, string>();
    for (let k = i + 1; k < lines.length && indent(lines[k], Infinity) > at; k++) {
      const o = /^\s*:([\w-]+):(?:\s+(.*))?$/.exec(lines[k]);
      if (!o) break;
      opts.set(o[1].toLowerCase(), (o[2] ?? "").trim());
    }
    if (name === "math" ? all || opts.has("label") || opts.has("name") : has(PRF, name) && !opts.has("nonumber")) out.push(name);
    if (name === "include") include(l.slice(d[0].length).trim(), opts, (t) => { for (const kind of rstNumbered(t, all, include)) out.push(kind); });
    if (RST_CODE.has(name) || !(KNOWN(name) || HOLDS.has(name) || name === "list-table")) skip = at;
  }
  return out;
}
// a {list-table}'s body: a bullet list whose items are each a bullet list, all as long
function listOfRows(body: string): boolean {
  // (a row's first cell on the line after its marker, indented past it: else the marker is an empty cell's)
  body = body.replace(/^( {0,3}[-*+])[ \t]*\n( +)(?=[-*+] )/gm, (all, row: string, sp: string) => (sp.length > row.length ? row + " ".repeat(sp.length - row.length) : all));
  const first = /^\s*?( {0,3})([-*+]) +([-*+])(?=[ \n]|$)/.exec(body);
  if (!first) return false;
  const row = new RegExp(`^ {${first[1].length}}\\${first[2]} `), cell = new RegExp(`^ {${first[0].length - 1 - first[0].lastIndexOf("\n") - 1}}\\${first[3]}(?: |$)`);
  const cols: number[] = [];
  for (const l of body.split("\n")) {
    if (row.test(l)) cols.push(1);
    else if (cols.length && cell.test(l)) cols[cols.length - 1]++;
  }
  return cols.every((n) => n === cols[0]);
}
// where a link's definition at `pos` ends ("[a]: http://x.y 'title'", its address maybe on the next line), or 0
function linkDefined(text: string, pos: number): number {
  const line = (at: number) => { const nl = text.indexOf("\n", at); return nl < 0 ? text.length : nl; };
  let end = line(pos), l = text.slice(pos, end);
  if (!/^ {0,3}\[(?!\^)[^\]]+\]:/.test(l)) return 0;
  if (/\]:[ \t]*$/.test(l) && end < text.length) { const to = line(end + 1); l += " " + text.slice(end + 1, to); end = to; }
  return /^ {0,3}\[[^\]]+\]:[ \t]*[^\s]+(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^()]*\)))?[ \t]*$/.test(l) ? Math.min(end + 1, text.length) : 0;
}
// the part of an included file its options ask for (its lines as Python slices them, then the text after and before
// two marks); null: a mark that isn't there (an error)
function included(text: string, opts: Map<string, string>): string | null {
  const line = (k: string) => { const v = opts.get(k); return v !== undefined && /^[-+]?\d+$/.test(v) ? parseInt(v, 10) : undefined; };
  let t = text;
  if (opts.has("start-line") || opts.has("end-line")) t = t.replace(/\n$/, "").split("\n").slice(line("start-line") ?? 0, line("end-line")).join("\n");
  const from = opts.get("start-after"), to = opts.get("end-before");
  if (from) { const k = t.indexOf(from); if (k < 0) return null; t = t.slice(k + from.length); }
  if (to) { const k = t.indexOf(to); if (k < 0) return null; t = t.slice(0, k); }
  return t;
}
// A plain page's text after its front matter as myst-parser (markdown-it's front-matter rule) reads it: a byte-order
// mark before it, a first line of three or more dashes (trailing blanks allowed), up to a line of dashes or "..."
const PLAIN_FM = /^\uFEFF?-{3,}[ \t]*\n[^]*?^(?:-{3,}|\.{3})[ \t]*(?:\n|(?![^]))/m;
// (only at the file's start: a later "---" is a rule or a directive's options, never front matter)
export const plainBody = (t: string) => { const m = PLAIN_FM.exec(t); return t.slice(m?.index === 0 ? m[0].length : 0).replace(/^\uFEFF/, ""); };
// Reads lines in order: whether each is right in the document, in no list item, fence, HTML block or $$ math begun
// above it (one that begins one is)
function topLevel(lines: string[], colons: boolean, dollars: boolean): { (at: number): boolean; past(): void } {
  // (the end of the fence, HTML block or math it is in; the column a list item's lines start at; whether the line
  // before is a paragraph's, right here or in an item)
  let until: RegExp | null = null, item = 0, para = false;
  const math = /\$\$[ \t]*(?:\([^()\n]*\)[ \t]*)?$/, closer = lines.findLastIndex((l) => math.test(l));
  const read = (at: number): boolean => {
    const line = lines[at], text = para;
    para = false;
    if (until) {
      if (until.test(line)) until = null;
      return false;
    }
    if (item && (!line.trim() || indent(line, item) >= item)) {
      para = !!line.trim();
      return false;
    }
    item = 0;
    const f = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,}|:{3,})/.exec(line);
    if (f && (colons || f[1][0] !== ":")) {
      until = new RegExp(`^ {0,3}${f[1][0]}{${f[1].length},}[ \\t]*$`);
      return true;
    }
    const rule = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(line);
    // (a paragraph is ended by an item with text only, numbered 1 if it is)
    const m = rule ? null : /^( {0,3}(?:[-*+]|(\d{1,9})[.)]))( +|$)(.*)$/.exec(tabs(line));
    if (m && !(text && (!m[4] || (m[2] && +m[2] !== 1)))) {
      item = m[1].length + (m[3].length > 4 || !m[4] ? 1 : m[3].length);
      para = !!m[4] && !/^(?:`{3}|~{3}|:{3})/.test(m[4]);
      return true;
    }
    if (dollars && !text && /^ {0,3}\$\$/.test(line)) {
      // (one closed on its line with more after it is a paragraph's)
      if (line.includes("$$", line.indexOf("$$") + 2)) para = !math.test(line);
      else if (at < closer) until = math;
      else para = true;
      return true;
    }
    const end = htmlEnd(line, !text);
    if (end) {
      if (!end.test(line.replace(/^ {0,3}<(?:!--|\w+)/, ""))) until = end;
    } else para = !!line.trim() && !rule && (text || (indent(line, 4) < 4 && !linkDefined(line, 0))) && !/^ {0,3}(?:#{1,6}(?:\s|$)|=+\s*$|-+\s*$|%|\+{3}|\([^()\n]+\)=\s*$)/.test(line);
    return true;
  };
  // (`past`: what the line read last begins was passed over)
  return Object.assign(read, { past: () => { until = null; para = false; } });
}
/** A MyST notebook's text without the Markdown cells its metadata removes from the published book ("+++" with the tag
 * remove-cell): each to the next cell's start.  (`colons`: whether ::: fences are; `dollars`: whether $$ is math: in
 * one, a card's say, +++ starts no cell.) */
export function publishedCells(text: string, { colons = true, dollars = true } = {}): string {
  const out: string[] = [], lines = text.split("\n"), top = topLevel(lines, colons, dollars);
  let removed = false;
  for (const [at, line] of lines.entries()) {
    if (top(at)) {
      if (/^ {0,3}(?:`{3,}|~{3,})\{(?:code|raw)-cell\}/.test(line)) removed = false;
      else if (/^\+{3}/.test(line)) {
        let tags: unknown = null;
        try { tags = JSON.parse(line.replace(/^\++/, "") || "{}")?.tags; } catch {}
        removed = Array.isArray(tags) && (tags.includes("remove-cell") || tags.includes("remove_cell"));
        out.push("+++");
        continue;
      }
    }
    if (!removed) out.push(line);
  }
  return out.join("\n");
}
// {numref}'s words for a table's and a figure's number (Sphinx's numfig_format)
const NUMREF: Record<string, string> = { table: "Table %s", figure: "Fig. %s" };
// a math directive's TeX, as Sphinx makes it: its argument (the opening line's equation), a blank line, its body; each
// part between blank lines an equation, several of them rows of one aligned display
const texOf = (d: Directive) => {
  const parts = [d.arg, d.body].join("\n\n").split(/\n[ \t]*\n/).map((p) => p.trim()).filter(Boolean);
  return parts.length > 1 ? `\\begin{aligned}${parts.join("\\\\")}\\end{aligned}` : parts[0] ?? "";
};
// a CommonMark HTML block's start (its kinds 1, 2 and 6; 7, an element alone on its line, only after a blank line or
// at the start), and its end: kind 1 and 2 at their closers, the others at a blank line
const HTML_RAW = /^ {0,3}<(?:script|pre|style|textarea)(?:\s|>|$)/i, HTML_COMMENT = /^ {0,3}<!--/;
// (kinds 3, 4 and 5: a processing instruction, a declaration, a CDATA section, each to its own closer)
const HTML_OTHER: [RegExp, RegExp][] = [[/^ {0,3}<\?/, /\?>/], [/^ {0,3}<![A-Z]/, />/], [/^ {0,3}<!\[CDATA\[/, /\]\]>/]];
const HTML_BLOCK = /^ {0,3}<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\s|\/?>|$)/i;
const HTML_ALONE = /^ {0,3}(?:<[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][\w.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>|<\/[A-Za-z][A-Za-z0-9-]*\s*>)\s*$/;
// a tab set's tabs, all of it that is in the published book, and the files it includes: anything else right in it is
// dropped
function tabItems(body: string, colons: boolean): (string | Directive)[] {
  const out: (string | Directive)[] = [], lines = body.split("\n"), top = topLevel(lines, colons, false);
  for (let pos = 0, at = 0; at < lines.length;) {
    const line = lines[at], fence = top(at) && /^ {0,3}(?:`{3}|~{3}|:{3})/.test(line);
    const d = fence && (colons || !/^ *:/.test(line)) ? matchDirective(body.slice(pos), true) : null;
    if (!d) { pos += line.length + 1; at++; continue; }
    if (d.name === "tab-item") {
      const raw = d.raw.replace(/\n?$/, "\n");
      if (typeof out.at(-1) === "string") out[out.length - 1] += raw; else out.push(raw);
    } else if (d.name === "include") out.push(d);
    top.past();
    pos += d.raw.length;
    at += d.raw.split("\n").length - (d.raw.endsWith("\n") ? 1 : 0);
  }
  return out;
}
// where an HTML block starting on this line ends, or null: none starts (`alone`: a tag alone on its line may)
function htmlEnd(line: string, alone: boolean): RegExp | null {
  if (HTML_RAW.test(line)) return /<\/(?:script|pre|style|textarea)>/i;
  if (HTML_COMMENT.test(line)) return /-->/;
  return HTML_OTHER.find(([open]) => open.test(line))?.[1] ?? (HTML_BLOCK.test(line) || (alone && HTML_ALONE.test(line)) ? /^\s*$/ : null);
}

// what docutils passes over to find what a (label)= target names: blank lines, other targets, Markdown cell breaks (+++),
// HTML comments (to the end of the line their --> is on, as CommonMark ends that block)
const INVISIBLE = /(?:[ \t]*\n| {0,3}\([^()\n]+\)=[ \t]*(?:\n|$)| {0,3}\+\+\+[^\n]*(?:\n|$)| {0,3}<!--[\s\S]*?-->[^\n]*(?:\n|$))/y;
// (the offset past them from `at`)
const invisible = (s: string, at = 0) => {
  for (let m; ; at += m[0].length) { INVISIBLE.lastIndex = at; if (!(m = INVISIBLE.exec(s)) || !m[0]) return at; }
};
// a line's indentation in columns as the renderer (Marked) counts it, each leading tab 4 wherever it falls, counted to
// `cap` at most: no copy of the line
function indent(line: string, cap: number): number {
  let col = 0;
  for (let i = 0; i < line.length && col < cap; i++) {
    const c = line.charCodeAt(i);
    if (c === 32) col++;
    else if (c === 9) col += 4;
    else break;
  }
  return col;
}

// a line's tabs before its text (around a list marker too) as spaces, to tab stops of 4 (CommonMark's), for its
// indentation
function tabs(line: string): string {
  const m = /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?/.exec(line)![0];
  if (!m.includes("\t")) return line;
  let out = "";
  for (const c of m) out += c === "\t" ? " ".repeat(4 - (out.length % 4)) : c;
  return out + line.slice(m.length);
}

// a setext heading at the start of `text`: its title (its lines of text, one paragraph's, up to an underline of = or -,
// read as text, a # kept as written), or null if the paragraph isn't one
function setext(text: string): string | null {
  // (line by line, to the paragraph's end only: a target before every line of a long text stays linear)
  const lines: string[] = [];
  for (let pos = 0; pos < text.length;) {
    const nl = text.indexOf("\n", pos), line = text.slice(pos, nl < 0 ? text.length : nl);
    if (lines.length && /^ {0,3}(?:=+|-+)[ \t]*$/.test(line)) return inlineText(lines.join(" "));
    // (its first line starts no other block; a later one ends it only by starting a block that may interrupt a
    // paragraph (an indented line, "2. x", an empty item continue it); a table's delimiter row makes it a table)
    if (!line.trim() || (lines.length ? INTERRUPTS.test(line) || HTML_BLOCK.test(line) : STARTS.test(line) || htmlStart(line))) return null;
    // (a delimiter row under a line of as many cells makes the two a table's head, not a heading's text)
    if (lines.length && /\|/.test(line) && /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/.test(line) && cells(line) === cells(lines[lines.length - 1])) return null;
    lines.push(line.trim());
    pos = nl < 0 ? text.length : nl + 1;
  }
  return null;
}
// whether a line starts a raw HTML block (CommonMark's kinds 1 to 7): an inline tag ("<em>Title</em>") starts text
const htmlStart = (line: string) => HTML_RAW.test(line) || HTML_COMMENT.test(line) || HTML_OTHER.some(([open]) => open.test(line)) || HTML_BLOCK.test(line) || HTML_ALONE.test(line);
// a table row's cells: its | outside a code span or an escape, a leading and a trailing one dropped
function cells(row: string): number {
  return row.trim().replace(/\\\|/g, "").replace(/`[^`]*`/g, "").replace(/^\|/, "").replace(/\|$/, "").split("|").length;
}
// what a paragraph's first line can't start with, and what ends one
const STARTS = /^(?: {4}|\t| {0,3}(?:#{1,6}(?:[ \t]|$)|>|`{3}|~{3}|:{3}|[-*+](?:[ \t]|$)|\d{1,9}[.)](?:[ \t]|$)|(?:[-*_][ \t]*){3,}$|\([^()\n]+\)=[ \t]*$))/;
const INTERRUPTS = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|>|`{3}|~{3}|:{3}|[-*+][ \t]+\S|1[.)][ \t]+\S|(?:[*_][ \t]*){3,}$|\([^()\n]+\)=[ \t]*$|<(?:script|pre|style|textarea)(?:\s|>|$)|<!--)/i;

/** The index of a notebook's Markdown cells, in order: labels (a Map: no inherited names), each
 * directive's number and anchor, each (label)= target's anchor.  `start`: each kind's count before this notebook
 * (an unnumbered chapter's: the book numbers those on through the chapters, as jupyter-book does).  A cell's `apart`:
 * another kind of cell comes between it and the Markdown cell before it.  `full`: only its counts are for use, the
 * published book's. */
export function buildIndex(cells: { id: string; text: string; apart?: boolean }[], chapter: number, start?: Iterable<readonly [string, number]>, full?: Full): MystIndex {
  const counts = new Map<string, number>(start ?? []);
  const idx: MystIndex = { chapter, labels: new Map(), ambiguous: new Set(), directives: new Map(), targets: new Map(), texts: new Map(), counts };
  let anchors = 0;
  const label = (lab: string | undefined, kind: string, display: string, cell: string, o: Occurrence, number = o.number) => {
    if (!lab) return;
    if (idx.labels.has(lab) || idx.ambiguous.has(lab)) {
      o.dup = lab;
      // (a table's or figure's own name, a (label)= naming nothing before it: neither, as docutils has it)
      const first = idx.labels.get(lab)?.kind ?? "";
      if ((has(NUMREF, kind) && first === "label") || (kind === "label" && has(NUMREF, first))) { idx.labels.delete(lab); idx.ambiguous.add(lab); }
      return;
    }
    o.anchor = ++anchors;
    // (the number apart from the display only for what {numref} reads it from: a table, a figure)
    idx.labels.set(lab, { kind, display, cell, anchor: o.anchor, ...(number && has(NUMREF, kind) ? { number } : {}) });
  };
  const bump = (kind: string) => { const c = (counts.get(kind) ?? 0) + 1; counts.set(kind, c); return num(chapter, c); };
  // (the (label)= targets right above a table or figure: that object's labels, numbered, once it is read; `carry`: ones
  // at the end of a cell, naming the next cell's first object)
  let pending: { lab: string; o: Occurrence }[] = [], carry = false, following = "";
  // (a full count's footnotes: the labels the text refers to, null in a footnote's own; each label's first
  // definition; the files being included, and how much text they came to)
  // (`aimed`: a (label)= comes just before, past blank lines and cell breaks: math right after it is numbered)
  let aimed = false;
  let refs: Set<string> | null = null, notes = new Map<string, string>();
  const files: string[] = [];
  let came = 0, seen = 0;
  const refer = (t: string) => {
    if (!full || !refs || !t.includes("[^")) return;
    // (not in a code span or in math, nor escaped)
    const text = codeSpans(t, []).replace(/\$[^$\n]+\$/g, "");
    for (const m of text.matchAll(/\[\^([^\]\s]{1,999})\]/g)) {
      let k = m.index!;
      while (k > 0 && text[k - 1] === "\\") k--;
      if ((m.index! - k) % 2 === 0) refs.add(m[1]);
    }
  };
  // (a full count of a text read on its own, a cell's, a directive's or an included file's: of the footnotes defined in
  // it, those it refers to itself are drawn; what it refers to counts for the text around it too.  A label is drawn
  // once: its outermost definition, so all wait for the cell's end)
  let drawn: { label: string; body: string; depth: number }[] = [];
  const whole = (text: string, cell: string, depth: number) => {
    const outer = refs, around = notes;
    refs = new Set();
    notes = new Map();
    scan(text, cell, depth);
    for (const [label, body] of notes) if (refs.has(label)) drawn.push({ label, body, depth });
    if (outer) for (const l of refs) outer.add(l);
    refs = outer;
    notes = around;
  };
  const cellWhole = (text: string, cell: string) => {
    const done = new Set<string>();
    refs = null;
    whole(text, cell, 0);
    while (drawn.length) {
      const now = drawn.sort((a, b) => a.depth - b.depth);
      drawn = [];
      for (const { label, body, depth } of now) if (!done.has(label)) { done.add(label); aimed = false; scan(body, cell, depth); }
    }
  };
  // (an {include}'s text, read as `read` does; shown as code, nothing in it counts, so it isn't asked for.  One inside
  // itself is left out, unless it is another part of the file)
  const include = (arg: string, opts: Map<string, string>, read: (text: string) => void) => {
    const key = JSON.stringify([arg, ...["start-line", "end-line", "start-after", "end-before"].map((k) => opts.get(k) ?? null)]);
    if (!full || !arg || files.length >= INCLUDES || files.includes(key) || opts.has("literal") || opts.has("code")) return;
    const got = full.include(arg), part = got === null || (seen += got.length) > INCLUDED_READ ? null : included(got, opts);
    if (part === null || (came += part.length) > INCLUDED) return;
    files.push(key);
    read(part);
    files.pop();
  };
  // (a tab set's tabs, those of a file it includes too)
  const tabSet = (body: string, cell: string, depth: number) => {
    for (const part of tabItems(body, full!.colons)) {
      if (typeof part === "string") whole(part, cell, depth);
      else include(part.arg, part.opts, (t) => tabSet(plainBody(t), cell, depth));
    }
  };
  // (says whether it ends in an open paragraph)
  const scan = (text: string, cell: string, depth: number, quote = 0): boolean => {
    const ds = idx.directives.get(cell)!, ts = idx.targets.get(cell)!;
    let pos = 0, fence: [string, number] | null = null, html: RegExp | null = null, blank = true, para = false;
    // (a full count: the paragraph being read, for its references to footnotes; whether a list item comes just before)
    let words = "", item = false;
    // (the run of targets being read: where what follows it starts, what that is, and whether it is the next cell's)
    let run: { at: number; title: string | null; obj: Directive | null; atEnd: boolean } = { at: -1, title: null, obj: null, atEnd: false };
    // (a full count: no $$ closes past here, nor these environments)
    let unclosed = false;
    const open = new Set<string>();
    // (where the last thing that may be indexed starts: past it, a list item is read as lines)
    const last = full ? text.length : Math.max(text.lastIndexOf("```"), text.lastIndexOf("~~~"), text.lastIndexOf(":::"), text.lastIndexOf(")="));
    while (pos < text.length) {
      const nl = text.indexOf("\n", pos), next = nl < 0 ? text.length : nl + 1;
      let line = text.slice(pos, nl < 0 ? text.length : nl);
      // (whether the line before was a paragraph's, which only some blocks may interrupt)
      const afterPara = para, afterItem = item, aim = aimed;
      para = item = false;
      if (line.trim() && !/^ {0,3}\+{3}/.test(line)) aimed = false;
      if (fence) {
        if (new RegExp(`^ {0,3}\\${fence[0]}{${fence[1]},}[ \\t]*$`).test(line)) fence = null;
        pos = next;
        continue;
      }
      // (a raw HTML block: its text isn't Markdown, as the renderer has it, so nothing in it counts)
      if (html) {
        if (html.source === "^$" ? !line.trim() : html.test(line)) html = null;
        pos = next;
        blank = !line.trim();
        continue;
      }
      // (as the renderer has them: none interrupts a paragraph)
      const other = afterPara ? undefined : HTML_OTHER.find(([open]) => open.test(line));
      if (other) {
        // (its closer may be on its first line, past the opener)
        if (!other[1].test(line.replace(/^ {0,3}</, ""))) html = other[1];
        pos = next;
        blank = false;
        continue;
      }
      if (HTML_RAW.test(line) || HTML_COMMENT.test(line) || HTML_BLOCK.test(line) || (blank && HTML_ALONE.test(line))) {
        // (a raw tag's block ends at its own closing tag, as the renderer (Marked) has it: </pre> inside a script doesn't)
        const tag = HTML_RAW.test(line) ? /<(\w+)/.exec(line)![1].toLowerCase() : "";
        const end = tag ? new RegExp(`</${tag}>`, "i") : HTML_COMMENT.test(line) ? /-->/ : /^$/;
        // (one that closes on its own first line ends there)
        if (end.source === "^$" || !end.test(line.replace(/^ {0,3}<(?:!--|\w+)/, ""))) html = end;
        pos = next;
        blank = false;
        continue;
      }
      // (a ::: fence that is no directive's: only its body is anything)
      if (full?.colons && /^ {0,3}:{3,}[^{]*$/.test(line)) line = "";
      blank = !line.trim();
      const d = !line || full && !full.colons && /^ {0,3}:{3}/.test(line) ? null : matchDirective(text.slice(pos), !!full);
      if (d) {
        // (and its lines with the fence's own indent off)
        const lead = full ? indent(line, 3) : 0;
        if (lead) d.body = d.body.replace(new RegExp(`^ {1,${lead}}`, "gm"), "");
        refer(d.arg);
        const body = full && d.arg && NO_ARG(d.name) ? d.arg + "\n" + d.body : d.body;
        if (full && !KNOWN(d.name)) {
          if (d.name === "include") include(d.arg, d.opts, (part) => whole(plainBody(part), cell, depth + 1));
          else if (d.name === "eval-rst") for (const kind of rstNumbered(d.arg + "\n" + d.body, full.all, include)) bump(kind);
          // (its definitions: the lines indented under its terms, by as much as an entry's first)
          else if (d.name === "glossary") for (const m of depth < FULL_DEPTH ? d.body.matchAll(/^([ \t]+)\S.*(?:\n(?:[ \t].*|(?=\n|$)))*/gm) : []) whole(m[0].replace(new RegExp(`^[ \\t]{1,${m[1].length}}`, "gm"), ""), cell, depth + 1);
          // (its cells: a list of lists, else it is an error)
          else if (d.name === "list-table") { if (depth < FULL_DEPTH && listOfRows(d.body)) whole(d.body, cell, depth + 1); }
          else if (depth < FULL_DEPTH && HOLDS.has(d.name) && (d.arg || !NEEDS_ARG.has(d.name)) && (d.name !== "card-carousel" || /^(?:[1-9]|1[0-2])$/.test(d.arg))) {
            // (a card's header ends at its ^^^ line)
            if (d.name === "tab-set") tabSet(body, cell, depth + 1);
            else whole(d.name === "card" || d.name === "grid-item-card" ? body.replace(/^\^{3,}[ \t]*$/m, "") : body, cell, depth + 1);
          }
        }
        // (as the renderer: past MAX_DEPTH, or not known, shown as text: no number, nothing inside scanned)
        if (depth < (full ? FULL_DEPTH : MAX_DEPTH) && KNOWN(d.name)) {
          const o: Occurrence = { name: d.name };
          ds.push(o);
          // (a name as docutils normalizes it: case-folded, its spaces collapsed and trimmed; a table's or a figure's
          // name only its :name: (:label: isn't one of their options))
          const name = d.opts.get("name"), named = name === undefined ? undefined : fold(name).trim();
          const lab = d.name === "table" || d.name === "figure" ? named : d.opts.get("label") ?? named;
          const before = pending;
          pending = [];
          const nonumber = d.opts.has("nonumber");
          if (has(PRF, d.name)) {
            if (!nonumber) o.number = bump(d.name);
            label(lab, d.name, o.number ? `${PRF[d.name]} ${o.number}` : PRF[d.name], cell, o);
          } else if (d.name === "math") {
            // (:nonumber: isn't one of Sphinx's options for math: the book numbers a labelled one all the same)
            if (full ? lab || full.all || aim || d.opts.has("label") : lab && !nonumber) o.number = bump("math");
            label(lab, "math", o.number ? `(${o.number})` : lab ?? "", cell, o);
          } else if (d.name === "table" || d.name === "figure") {
            // (numbered as Sphinx's numfig numbers them: a table with its title, a figure with its caption, its first
            // paragraph, read as text)
            const caption = inlineText(d.name === "table" ? d.arg : d.body.trim().split(/\n[ \t]*\n/)[0] ?? "", true);
            if (caption) o.number = bump(d.name);
            label(lab, d.name, caption || lab || "", cell, o);
            for (const b of before) label(b.lab, d.name, caption || b.lab, cell, b.o, o.number);
            // (one object given a name twice, by its :name: and a target above it or by two targets: neither one
            // resolves, as in jupyter-book)
            const own = new Set([...(lab && o.anchor ? [lab] : []), ...before.filter((b) => b.o.anchor).map((b) => b.lab)]);
            for (const b of before) if (b.o.dup && own.has(b.o.dup)) { idx.labels.delete(b.o.dup); idx.ambiguous.add(b.o.dup); }
          } else if (has(ADMON, d.name)) label(lab, "admonition", d.name === "admonition" ? d.arg || "Note" : ADMON[d.name][1], cell, o);
          // (a table directive holds a table only, a figure's body starts with its caption, else it is an error there)
          if (d.name !== "math" && !(full && ((d.name === "table" && !/^\s*(?:`{3,}|~{3,}|:{3,})[ \t]*\{list-table\}/i.test(d.body)) || (d.name === "figure" && /^\s*(?:`{3}|~{3}|:{3}|\$\$)/.test(d.body))))) (full ? whole : scan)(body, cell, depth + 1);
        }
        pos += d.raw.length || next - pos;
        continue;
      }
      const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (f) { fence = [f[1][0], f[1].length]; pos = next; continue; }
      const env = full?.amsmath ? AMS.exec(line) : null;
      if (env && !open.has(env[1])) {
        const end = endOfEnv(text, pos, env[1]);
        if (end < 0) open.add(env[1]);
        else {
          if (!env[2] || aim) bump("math");
          pos = end;
          continue;
        }
      }
      if (full?.dollars && !afterPara && !unclosed && /^ {0,3}\$\$/.test(line)) {
        const m = dollars(text, pos, full.eqnos);
        if (m === "open") unclosed = true;
        else if (m) {
          if (m.labelled || aim) bump("math");
          pos = m.end;
          continue;
        }
      }
      if (full) {
        // (a comment, a cell break: they end a paragraph; a link's definition, which can't be in one)
        if (/^ {0,3}(?:%|\+{3})/.test(line)) { pos = next; continue; }
        const def = afterPara ? null : linkDefined(text, pos);
        if (def) { pos = def; continue; }
      }
      // (a footnote's definition: its text, and the lines indented under it or continuing its paragraph)
      const fn = full ? /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*/.exec(line) : null;
      if (fn) {
        const own = [line.slice(fn[0].length)];
        let end = next, gap = !own[0].trim();
        while (end < text.length) {
          const nl2 = text.indexOf("\n", end), l2 = text.slice(end, nl2 < 0 ? text.length : nl2);
          const deep = indent(l2, 4) >= 4;
          if (l2.trim() && !deep && (gap || INTERRUPTS.test(l2) || /^ {0,3}\[\^[^\]\s]+\]:/.test(l2))) break;
          gap = !l2.trim();
          own.push(deep ? tabs(l2).slice(4) : l2.trim());
          end = nl2 < 0 ? text.length : nl2 + 1;
        }
        if (refs && !notes.has(fn[1])) notes.set(fn[1], own.join("\n"));
        pos = end;
        blank = gap;
        continue;
      }
      // (a blockquote: its lines without their "> ", every level at once (nested quotes are read in the same order, and
      // a cell of thousands of ">" never recurses per level), scanned as the renderer draws them)
      if (/^ {0,3}>/.test(line)) {
        let end = next;
        while (end < text.length) {
          const nl2 = text.indexOf("\n", end), l2 = text.slice(end, nl2 < 0 ? text.length : nl2);
          if (!/^ {0,3}>/.test(l2)) break;
          end = nl2 < 0 ? text.length : nl2 + 1;
        }
        // (one level at a time, as the renderer reads them, so a quoted code sample's own quotes stay in it; past
        // MAX_QUOTES levels, the rest at once: a cell of thousands of ">" never recurses per level)
        const strip = quote < MAX_QUOTES ? /^ {0,3}>[ \t]?/ : /^(?: {0,3}>[ \t]?)+/;
        const open = scan(text.slice(pos, end).split("\n").map((l) => l.replace(strip, "")).join("\n"), cell, depth, quote + 1);
        // (a full count: the line after it goes on with its last paragraph)
        para = !!full && open;
        pos = end;
        continue;
      }
      // (a list item: its content, the item's indent taken off, scanned as the renderer lexes it, so a directive or a
      // target in it counts; only while something after this line may be indexed (a fence, a ")="), and past
      // MAX_QUOTES levels of lists and quotes read as lines)
      let li = pos <= last && quote < MAX_QUOTES && /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/.test(line) && !/^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line) ? /^( {0,3})([-*+]|\d{1,9}[.)])( +|$)/.exec(tabs(line)) : null;
      // (after a paragraph, only a non-empty bullet or "1." starts a list (CommonMark): "2. x" there is its text)
      if (li && afterPara && !afterItem && (!/^(?:[-*+]|1[.)])$/.test(li[2]) || !tabs(line).slice(li[0].length).trim())) li = null;
      if (li) {
        const xl = tabs(line), gap = li[3].length;
        // (its content's column: after the marker and its spaces, or one past the marker when they are 5 or more, an
        // indented code block's)
        const w = li[1].length + li[2].length + (gap >= 1 && gap <= 4 && xl.length > li[0].length ? gap : 1);
        // (its lines: indented to its content, blank, or a lazy continuation of its paragraph (a line not starting
        // another block, right after text); its end found first, its content built only if it may hold something)
        const empty = !xl.slice(li[0].length).trim();
        let end = next, last2 = next, prevBlank = empty, inFence = false;
        while (end < text.length) {
          const nl2 = text.indexOf("\n", end), l2 = text.slice(end, nl2 < 0 ? text.length : nl2);
          // (an item opened by its marker alone, then a blank line, is empty: what follows isn't its content)
          if (empty && end === next && !l2.trim()) break;
          if (!l2.trim()) prevBlank = true;
          else {
            if (indent(l2, w) >= w) { if (/^[ \t]*(?:`{3,}|~{3,}|:{3,})/.test(l2)) inFence = !inFence; }
            else if (prevBlank || inFence || /^ {0,3}(?:[-*+](?:[ \t]|$)|\d{1,9}[.)](?:[ \t]|$)|[>#<]|`{3}|~{3}|:{3}|\([^()\n]+\)=|(?:[-*_][ \t]*){3,}$|=+[ \t]*$)/.test(l2) || (full && (/^ {0,3}(?:%|\+{3})/.test(l2) || (full.amsmath && AMS.test(l2))))) break;
            prevBlank = false;
            last2 = nl2 < 0 ? text.length : nl2 + 1;
          }
          end = nl2 < 0 ? text.length : nl2 + 1;
        }
        // (the blank lines after its last text are the list's, not its content)
        const span = text.slice(pos, last2);
        if (full || /`{3}|~{3}|:{3}|\)=/.test(span)) {
          // (each line with its first w columns taken off: as is when no tab is in them, else its tabs expanded)
          const inner = span.replace(/\n$/, "").split("\n").map((l, k) => {
            if (!k) return xl.slice(w);
            if (!l.trim()) return "";
            if (indent(l, w) < w) return l.trim();
            return l.slice(0, w).includes("\t") ? l.replace(/^[ \t]+/, (m) => m.replace(/\t/g, "    ")).slice(w) : l.slice(w);
          }).join("\n");
          para = scan(inner, cell, depth, quote + 1) && !!full && !prevBlank;
        }
        pos = end;
        blank = prevBlank;
        item = !!full;
        continue;
      }
      // (not an indented code block's lines)
      if (full && (afterPara || indent(line, 4) < 4)) {
        if (!afterPara) { refer(words); words = ""; }
        words += line + "\n";
      }
      const t = /^ {0,3}\(([^()\n]+)\)=[ \t]*$/.exec(line);
      // (the published book's may have spaces in it)
      if (t || (full && /^ {0,3}\([^\n]+\)=[ \t]*$/.test(line))) aimed = true;
      if (t) {
        const o: Occurrence = { name: "target" };
        ts.push(o);
        // (what it names: the heading after it, a table or figure right after it (labelled when it is read), else the
        // label; past blank lines, other targets, comments and cell breaks, which docutils passes over; at the end of a
        // cell, the next cell's first)
        // (what follows the run of targets it is in, as Sphinx gives each target of a run what follows: worked out once
        // per run, so a run of thousands stays linear)
        if (pos >= run.at) {
          const at = invisible(text, next);
          let rest = text.slice(at);
          const atEnd = !rest.trim() && depth === 0 && quote === 0 && !!following;
          if (atEnd) rest = following;
          const atx = /^ {0,3}#{1,6}[ \t]+([^\n]*)/.exec(rest), title = atx ? headingText(atx[1]) : setext(rest);
          const obj = title === null && /^ {0,3}(?:`{3,}|~{3,}|:{3,})\{(?:table|figure)\}/i.test(rest) ? matchDirective(rest) : null;
          run = { at, title, obj, atEnd };
        }
        const { title, obj, atEnd } = run;
        // (Sphinx's labels are case-folded: (MixedCase)= is mixedcase's)
        if (obj && (obj.name === "table" || obj.name === "figure") && depth < MAX_DEPTH) { pending.push({ lab: fold(t[1]).trim(), o }); carry ||= atEnd; }
        // (one naming no heading is a bare label: a {ref} to it without a title is its text, no link, as Sphinx has it
        // ("a title or caption not found"))
        else label(fold(t[1]).trim(), title !== null ? "target" : "label", title ?? t[1], cell, o);
      }
      // (a paragraph's line: not a target, a heading or a setext underline)
      // (nor a thematic break, nor an indented code block's line, which only continues a paragraph already open)
      para = !!line.trim() && !t && !aimed && !/^ {0,3}(?:#{1,6}(?:[ \t]|$)|=+[ \t]*$|-+[ \t]*$|(?:[-*_][ \t]*){3,}$)/.test(line) && (afterPara || indent(line, 4) < 4);
      pos = next;
    }
    refer(words);
    return para;
  };
  // (past each cell's end: the next Markdown cell's first text past what docutils passes over, through cells that hold
  // nothing else, up to another kind of cell; `empty`: a cell that holds nothing else)
  const after: string[] = [], empty: boolean[] = [];
  for (let i = cells.length - 1; i >= 0; i--) {
    const c = cells[i], n = cells[i + 1];
    empty[i] = !c.text.slice(invisible(c.text)).trim();
    after[i] = !n || n.apart ? "" : empty[i + 1] ? after[i + 1] : n.text.slice(invisible(n.text));
  }
  cells.forEach((c, i) => {
    idx.texts.set(c.id, c.text);
    idx.directives.set(c.id, []);
    idx.targets.set(c.id, []);
    following = after[i];
    if (full) cellWhole(c.text, c.id);
    else scan(c.text, c.id, 0);
    // (targets carried into a cell of nothing else go on to the object after it)
    if (!carry && !(empty[i] && after[i])) pending = [];
    carry = false;
  });
  return idx;
}

// ---------------------------------------------------------------- rendering

// (the kinds a reference role reaches, as Sphinx's domains part them: {eq} an equation's, {prf:ref} a proof box's,
// {numref} a table's or a figure's (an unnumbered heading has no number), {ref} the rest)
const reaches = (role: string, kind: string) => (role === "eq" ? kind === "math" : role === "prf:ref" ? has(PRF, kind) : role === "numref" ? has(NUMREF, kind) : kind !== "math" && !has(PRF, kind));
/** For a label this notebook gives one object twice: the book's definition of it in another chapter that `role`
 * reaches (this chapter's saved one isn't this notebook's), with the key the book has it under; else null. */
export function elsewhere(book: Book | null | undefined, lab: string, role: string): [string, BookLabel] | null {
  if (!book) return null;
  for (const l of [lab, fold(lab)]) for (const be of [book.labels.get(l), ...(book.more.get(l) ?? [])]) if (be && be.chapter !== book.own && reaches(role, be.kind)) return [l, be];
  return null;
}

/** The renderer's view of one render (web/markdown.ts MystHook): `render` a body as Markdown with the same
 * options one level deeper, `inline` a title, `depth` this level. */
export type Renderer = { render(src: string): string; inline(src: string): string; depth: number };

/** The hook web/markdown.ts takes (Options.myst) for one cell's render: its directives and targets numbered
 * from the index, in the order they render; `evals`: its stored {eval} results (text/plain), shown as text. */
export function hook(idx: MystIndex | null, cell: string, evals?: Map<string, string>, book?: Book | null) {
  let d = 0, t = 0;
  const ds = idx?.directives.get(cell) ?? [], ts = idx?.targets.get(cell) ?? [];
  // (the next occurrence, if it is this directive's; else none: no number rather than a wrong one)
  const take = (name: string) => (ds[d]?.name === name ? ds[d++] : undefined);
  return {
    extension(r: Renderer) {
      return {
        extensions: [
          {
            name: "mystDirective",
            level: "block",
            start: (src: string) => { const i = src.search(/^ {0,3}(?:`{3,}|~{3,}|:{3,})\{/m); return i < 0 ? undefined : i; },
            tokenizer(src: string) {
              const m = matchDirective(src);
              return m ? { type: "mystDirective", raw: m.raw, d: m } : undefined;
            },
            renderer: (tok: any) => directive(tok.d, r),
          },
          {
            name: "mystTarget",
            level: "block",
            start: (src: string) => { const i = src.search(/^ {0,3}\([^()\n]+\)=[ \t]*$/m); return i < 0 ? undefined : i; },
            tokenizer(src: string) {
              const m = /^ {0,3}\(([^()\n]+)\)=[ \t]*(?:\n|$)/.exec(src);
              return m ? { type: "mystTarget", raw: m[0], label: m[1] } : undefined;
            },
            renderer: () => {
              const o = ts[t++];
              if (o?.dup) return `<p class="myst-note">Duplicate label: ${esc(o.dup)}</p>\n`;
              return o?.anchor ? `<span class="myst-target" data-myst-anchor="${o.anchor}"></span>\n` : "";
            },
          },
          {
            name: "mystRole",
            level: "inline",
            start: (src: string) => { const i = src.search(/\{[A-Za-z][\w:.-]*\}`/); return i < 0 ? undefined : i; },
            tokenizer(src: string) {
              // (its content in a run of backticks closed by a run as long, as a code span's: one space each side of
              // it dropped, so that it may start or end with a backtick)
              // (its content may span lines (each line end a space, as a code span's); in single backticks, any length
              // (the next backtick ends it: linear); in longer runs, at most 2000 characters, so a line of unclosed roles
              // stays linear)
              const m = /^\{([A-Za-z][\w:.-]*)\}(`)(?!`)([^`]*)`(?!`)/.exec(src) ?? /^\{([A-Za-z][\w:.-]*)\}(`{2,})(?!`)([^]{0,2000}?)(?<!`)\2(?!`)/.exec(src);
              if (!m || /\n[ \t]*\n/.test(m[3])) return undefined;
              const c = m[3].replace(/\n/g, " ");
              const t = c.length > 2 && c.startsWith(" ") && c.endsWith(" ") && c.trim() ? c.slice(1, -1) : c;
              // (its name in any case, as docutils reads role names: {Math} is {math})
              return { type: "mystRole", raw: m[0], role: m[1].toLowerCase(), text: t };
            },
            renderer: (tok: any) => role(tok.role, tok.text),
          },
        ],
      };
    },
  };

  function role(name: string, text: string): string {
    if (name === "math") return `<span class="math" data-tex="${esc(text)}">${esc(text)}</span>`;
    if (name === "eval") {
      const v = evals?.get(text.trim());
      return v === undefined ? `<code>${esc(text)}</code>` : `<span class="myst-eval">${esc(v)}</span>`;
    }
    if (name === "prf:ref" || name === "ref" || name === "numref" || name === "eq") {
      const m = /^([\s\S]*?)\s*<([^<>]+)>$/.exec(text);
      const lab = (m ? m[2] : text).trim(), shown = m ? m[1].trim() : "";
      // (a target's label is case-folded: a reference finds it in any case)
      const e = idx?.labels.get(lab) ?? idx?.labels.get(fold(lab));
      // ({numref} to a table or figure: its number in Sphinx's words, or in the text's own, %s or {number} for it,
      // {name} for its caption)
      const numbered = (x: { kind: string; display: string; number?: string } | undefined) => {
        if (name !== "numref" || !x?.number || !has(NUMREF, x.kind)) return "";
        const w = shown || NUMREF[x.kind];
        // (one pass, each placeholder replaced by a function: a caption's own "$&" or "{number}" stays as it is; %% is %)
        return w.replace(/%%|%s|\{number\}|\{name\}/g, (p) => (p === "%%" ? "%" : p === "{name}" ? x.display : x.number!));
      };
      // ({numref} to a table or figure with no number (no caption text): Sphinx can't number it and leaves it
      // unlinked; its own text as text, else its label said so)
      const unnumbered = (x: { kind: string; number?: string }) =>
        name !== "numref" || !has(NUMREF, x.kind) || x.number ? "" : shown ? `<span class="myst-ref-other">${esc(shown)}</span>` : `<span class="myst-ref-missing">${esc(lab)} (no number)</span>`;
      // ({ref} as Sphinx resolves it: without a title, only what it can title (a heading, a table or figure with its
      // caption); with one, any of its own labels (a heading, a bare label, a named admonition, a table, a figure),
      // never a proof box's or an equation's; else its text (its own, else the label), no link)
      const x = e ?? book?.labels.get(lab) ?? book?.labels.get(fold(lab));
      const std = !!x && (x.kind === "target" || x.kind === "label" || x.kind === "admonition" || has(NUMREF, x.kind));
      if (name === "ref" && x && !(shown ? std : x.kind === "target" || (has(NUMREF, x.kind) && !!x.number))) return `<span class="myst-ref-other">${esc(shown || lab)}</span>`;
      // (not in this notebook: another chapter's, P2 links it; its own text as text, else its label said so, no dead link)
      if (!e) {
        // (a label this notebook gives one object twice: resolved nowhere here; another chapter's of the role's kind,
        // else its own text, unlinked, as jupyter-book leaves it)
        if (idx?.ambiguous.has(lab) || idx?.ambiguous.has(fold(lab))) {
          const o = elsewhere(book, lab, name);
          if (o) return `<a href="#" class="myst-ref myst-ref-book myst-ref-via-${name === "prf:ref" ? "prf" : name}" data-myst-ref="${esc(lab)}">${esc(numbered(o[1]) || shown || o[1].display)}</a>`;
          return shown ? `<span class="myst-ref-other">${esc(shown)}</span>` : `<span class="myst-ref-missing">${esc(lab)} (duplicate label)</span>`;
        }
        // (another chapter's, in this notebook's book (P2): a link that reads as that chapter numbers it, followed by
        // the page's book capability; a label two chapters define: the first's, said)
        const be = book?.labels.get(lab) ?? book?.labels.get(fold(lab));
        if (be) return (unnumbered(be) || `<a href="#" class="myst-ref myst-ref-book" data-myst-ref="${esc(lab)}">${esc(numbered(be) || shown || be.display)}</a>`) + (book!.dups.has(book!.labels.has(lab) ? lab : fold(lab)) ? `<span class="myst-note"> (label in two chapters)</span>` : "");
        return shown ? `<span class="myst-ref-other">${esc(shown)}</span>` : `<span class="myst-ref-missing">${esc(lab)} (in another chapter)</span>`;
      }
      if (unnumbered(e)) return unnumbered(e);
      return `<a href="#" class="myst-ref" data-myst-ref="${esc(lab)}">${esc(numbered(e) || shown || e!.display)}</a>`;
    }
    return `<code>${esc(text)}</code>`;
  }

  function directive(x: Directive, r: Renderer): string {
    if (r.depth >= MAX_DEPTH || !KNOWN(x.name)) return asText(x);
    const o = take(x.name);
    const dup = o?.dup ? `<p class="myst-note">Duplicate label: ${esc(o.dup)}</p>\n` : "";
    const anchor = o?.anchor ? ` data-myst-anchor="${o.anchor}"` : "";
    const classes = new Set((x.opts.get("class") ?? "").split(/\s+/).filter((c) => CLASSES.has(c)));
    if (x.name === "math") {
      const tex = texOf(x);
      const m = `<div class="math display" data-tex="${esc(tex)}">${esc(tex)}</div>`;
      return dup + (o?.number ? `<div class="myst-eq"${anchor}>${m}<span class="myst-eqno">(${esc(o.number)})</span></div>\n` : anchor ? `<div class="myst-eq"${anchor}>${m}</div>\n` : m + "\n");
    }
    if (x.name === "tableofcontents") return book ? tocNav(book) : `<p class="myst-note">The book's table of contents: open _toc.yml's chapters from the file browser.</p>\n`;
    if (x.name === "table") return dup + `<figure class="myst-table"${anchor}>${x.arg ? `<figcaption>${r.inline(x.arg)}</figcaption>` : ""}${r.render(x.body)}</figure>\n`;
    if (x.name === "figure") {
      const path = x.arg, alt = x.opts.get("alt") ?? "";
      const w = WIDTH.get(x.opts.get("width") ?? ""), a = ALIGN.get(x.opts.get("align") ?? "");
      const style = [w ? `max-width: ${w}` : "", a ? `text-align: ${a}` : ""].filter(Boolean).join("; ");
      // (the picture through render(): safeImage decides what it may be; an address it can't take is its text)
      const pic = /^[^<>\n\\]+$/.test(path) ? r.render(`![${alt.replace(/[[\]\\]/g, "")}](<${path}>)`) : `<p>${esc(alt || path)}</p>`;
      return dup + `<figure class="myst-figure"${anchor}${style ? ` style="${style}"` : ""}>${pic}${x.body.trim() ? `<figcaption>${r.render(x.body)}</figcaption>` : ""}</figure>\n`;
    }
    const prf = has(PRF, x.name) ? PRF[x.name] : "";
    let family: string, word: string, title = "";
    if (x.name === "prf:proof") { family = "proof"; word = "Proof."; }
    else if (prf) { family = "prf"; word = o?.number ? `${prf} ${o.number}` : prf; title = x.arg; }
    else { [family, word] = ADMON[x.name]; if (x.name === "admonition") { word = ""; title = x.arg || "Note"; } }
    const label = [word, title].filter(Boolean).join(" ");
    const head = (x.name === "prf:proof" ? `<i>${esc(word)}</i>` : word ? `<b class="myst-kind">${esc(word)}</b>` : "")
      + (title ? (word ? ` (${r.inline(title)})` : `<b class="myst-kind">${r.inline(title)}</b>`) : "");
    const body = r.render(x.body) + (x.name === "prf:proof" ? `<p class="myst-qed">∎</p>` : "");
    const cls = `myst-box myst-${family}${prf ? ` myst-${x.name.slice(4)}` : ""}`;
    if (classes.has("dropdown")) return dup + `<details class="${cls} myst-dropdown"${anchor}><summary class="myst-title">${head}</summary>${body}</details>\n`;
    return dup + `<aside class="${cls}" role="note" aria-label="${esc(label)}"${anchor}><p class="myst-title">${head}</p>${body}</aside>\n`;
  }
}

// The book's chapters ({tableofcontents} in a book: P2, agents-ui's A-2): a nav, an ol per part, captions as text; a
// chapter's number and title (text), a link (by its place in the TOC, a number) if it can be opened as a notebook;
// the open one marked current, not a link; a missing one by its name, said so
function tocNav(book: Book): string {
  const item = (c: BookChapter, i: number) => {
    const words = (c.number ? `${c.number} · ` : "") + (c.present ? c.title || c.entry : c.entry) + (c.file && !c.present ? " (not in this folder)" : "");
    if (i === book.own) return `<li><span aria-current="page">${esc(words)}</span></li>`;
    return c.present && c.myst ? `<li><a href="#" class="myst-toc-ch" data-myst-chapter="${i}">${esc(words)}</a></li>` : `<li>${esc(words)}</li>`;
  };
  let out = "";
  const roots = book.chapters.map((c, i) => [c, i] as const).filter(([c]) => c.root);
  if (roots.length) out += `<ol>${roots.map(([c, i]) => item(c, i)).join("")}</ol>`;
  book.parts.forEach((p, k) => {
    const cs = book.chapters.map((c, i) => [c, i] as const).filter(([c]) => !c.root && c.part === k);
    out += (p.caption ? `<p class="myst-toc-part">${esc(p.caption)}</p>` : "") + `<ol>${cs.map(([c, i]) => item(c, i)).join("")}</ol>`;
  });
  return `<nav class="myst-toc" aria-label="Contents">${out}</nav>\n`;
}

// a directive shown as its text: a box naming it, its source escaped
function asText(x: Directive): string {
  return `<div class="myst-box myst-unknown"><p class="myst-title">${esc(x.name)}</p><pre>${esc(x.raw)}</pre></div>\n`;
}

// ---------------------------------------------------------------- in a notebook (web/notebook/notebook.js)

type Cell = { id: string; type?: string; el: HTMLElement; md: HTMLElement; ta: HTMLTextAreaElement; metadata?: any };
type Notebook = { root: HTMLElement; cells: () => Cell[]; renderMd: (c: Cell) => unknown; h: (tag: string, cls: string, props?: object) => HTMLElement; book?: () => Promise<BookCap | null> };

const BOOK_REFUSED = {
  unsupported: "This book's table of contents isn't supported, so chapters open one at a time.",
  large: "This book is too large to link its chapters; chapters open one at a time.",
};

/** What a notebook needs from this asset, once it has loaded it: its styles added to the page (once), references
 * followed by a click, and `hookFor(cell)` for each Markdown cell's render.  The index is built from the Markdown
 * cells, again when they changed (a cell's text, or the cells themselves); `editing`: a block of a cell being
 * written, drawn as typed: the index as it was, its boxes unnumbered there rather than numbered wrongly.
 * `nb.book` (the workspace page's, P2): the open document's book capability, as a promise; its book is built in the
 * background (web/myst/book.ts) and the cells drawn again with it, unless another document opened meanwhile. */
export function attach(nb: Notebook) {
  if (!document.querySelector("style[data-sbnb-myst]")) {
    // (after the notebook's own styles: the page's still win)
    const st = nb.h("style", "", { textContent: css });
    st.dataset.sbnbMyst = "";
    const own = document.querySelector("style[data-sbnb]");
    if (own) own.after(st); else document.head.prepend(st);
  }
  let idx: MystIndex | null = null, key = "", chapterUsed = -1, countsUsed = "[]";
  // the book: the promise of the document's capability it is for, its capability, the book, its build's stop
  let bookP: Promise<BookCap | null> | null = null, cap: BookCap | null = null, book: Book | null = null, stop: AbortController | null = null;
  let line: HTMLElement | null = null;
  // (said for a screen reader: cleared, then set on the next frame, so a repeat is said too: A-4)
  const live = nb.h("div", "myst-live");
  live.setAttribute("aria-live", "polite");
  nb.root.append(live);
  const announce = (t: string) => { live.textContent = ""; requestAnimationFrame(() => { live.textContent = t; }); };
  // (another document opened, MyST or not: this one's lines go; the page's getter gives a new promise per document,
  // and for one that isn't a MyST copy answers without reading anything)
  const cellsEl = nb.root.querySelector(".cells");
  if (cellsEl) new MutationObserver(() => { const p = nb.book?.() ?? null; if (p !== bookP) switchTo(p); }).observe(cellsEl, { childList: true });
  const cellOf = (el: Element) => nb.cells().find((c) => c.el.contains(el));
  const drawAll = () => { for (const c of nb.cells()) if (c.type === "markdown" && c.el.classList.contains("rendered")) nb.renderMd(c); };
  // a line at the notebook's top (the book's refusal, or the way back): one at a time, gone with the document
  const showLine = (el: HTMLElement | null) => {
    line?.remove();
    line = el;
    if (el) { el.classList.add("myst-bookline"); nb.root.prepend(el); }
  };
  // the target shown: scrolled to; its anchor focused if drawn, else its cell's text (edit mode kept): N-1
  const reveal = (cell: Cell | undefined, anchor?: number) => {
    if (!cell) return;
    const at = anchor && cell.el.classList.contains("rendered") ? (cell.md.querySelector(`[data-myst-anchor="${anchor}"]`) as HTMLElement | null) : null;
    (at ?? cell.el).scrollIntoView({ block: "center" });
    if (at) { at.setAttribute("tabindex", "-1"); at.focus({ preventScroll: true }); }
    else if (cell.el.classList.contains("rendered")) { cell.el.setAttribute("tabindex", "-1"); cell.el.focus({ preventScroll: true }); }
    else cell.ta.focus({ preventScroll: true });
  };
  // what the chapter that opened this one asked to be shown here, and the way back to it (A-3)
  const arrived = (c: BookCap, t: Pending) => {
    let said = "";
    if (t.label) {
      const e = idx?.labels.get(t.label);
      reveal(e ? nb.cells().find((x) => x.id === e.cell) : undefined, e?.anchor);
      if (e) said = e.display;
    } else if (t.cell) reveal(nb.cells().find((x) => x.id === t.cell));
    const n = book && book.own >= 0 ? book.chapters[book.own].number : 0;
    announce(`Opened ${n ? `chapter ${n}` : "the chapter"}${said ? `: ${said}` : ""}`);
    if (t.back) {
      const back = t.back, div = nb.h("div", ""), b = nb.h("button", "", { type: "button", textContent: `← Back to ${back.number ? `Chapter ${back.number}` : back.name}` });
      // (with this document's capability: the one that opened this was the last document's)
      b.addEventListener("click", () => void follow(b, () => c.open(back.name, { cell: back.cell, number: back.number })));
      div.append(b);
      showLine(div);
    }
  };
  // a chapter opened from a click: cancelled, focus back on what was clicked; refused, said there (not an alert)
  const follow = async (a: HTMLElement, go: () => ReturnType<BookCap["open"]>) => {
    a.parentElement?.querySelector(":scope > .myst-said")?.remove();
    const r = await go();
    if (r === "cancelled") a.focus();
    else if (typeof r === "object" && r.refused !== "stale") {
      const s = nb.h("span", "myst-note myst-said", { textContent: ` ${r.refused}` });
      s.setAttribute("role", "status");
      a.after(s);
    }
  };
  // another chapter of the book, opened (a reference's target, or a TOC entry), with the way back here
  const open = (a: HTMLElement, ch: BookChapter, label?: string) => {
    const c = cap, b = book;
    if (!c || !b) return;
    const own = b.own >= 0 ? b.chapters[b.own] : null, from = cellOf(a);
    // (back to this chapter only if the book can open it again: a chapter of another kind, a notebook it names, can't)
    const back = own?.file && from ? { name: own.entry, cell: from.id, number: own.number } : undefined;
    void follow(a, () => c.open(ch.entry, { label, number: ch.number, title: ch.title, back }));
  };
  // a book for the document open now: the last one's build stopped, its lines gone; this one's built, then drawn
  const switchTo = (p: Promise<BookCap | null> | null) => {
    stop?.abort();
    bookP = p; cap = null; book = null; stop = null;
    showLine(null);
    if (!p) return;
    p.then(async (c) => {
      if (bookP !== p || !c) return;
      cap = c;
      const ctl = (stop = new AbortController());
      const r = await buildBook(c, ctl.signal);
      await hold("before-publish");
      // (published only for the document it was built for: g4)
      if (bookP !== p || ctl.signal.aborted || !c.live()) return;
      if (r && "book" in r) { book = r.book; idx = null; drawAll(); }
      else if (r) { const d = nb.h("div", "", { textContent: BOOK_REFUSED[r.refused] }); d.setAttribute("role", "status"); showLine(d); }
      const t = c.take();
      if (t) arrived(c, t);
    }, () => {});
  };
  // a reference followed: its target found through the index when clicked (an edit may have renumbered anchors);
  // one in another chapter, through the book; a TOC entry, its chapter
  nb.root.addEventListener("click", (e) => {
    const el = e.target as Element | null;
    const ch = el?.closest?.("a.myst-toc-ch") as HTMLElement | null;
    if (ch && nb.root.contains(ch)) {
      e.preventDefault();
      const c = book?.chapters[Number(ch.dataset.mystChapter)];
      if (c) open(ch, c);
      return;
    }
    const a = el?.closest?.("a.myst-ref") as HTMLElement | null;
    if (!a || !nb.root.contains(a)) return;
    e.preventDefault();
    const lab = a.dataset.mystRef ?? "";
    const ent = idx?.labels.get(lab) ?? idx?.labels.get(fold(lab));
    if (ent) { reveal(nb.cells().find((c) => c.id === ent.cell), ent.anchor); return; }
    // (a label this notebook gives one object twice: the other chapter its link was drawn for)
    if (idx?.ambiguous.has(lab) || idx?.ambiguous.has(fold(lab))) {
      const via = /\bmyst-ref-via-(\w+)/.exec(a.className)?.[1], o = via ? elsewhere(book, lab, via === "prf" ? "prf:ref" : via) : null;
      if (o && book) open(a, book.chapters[o[1].chapter], o[0]);
      return;
    }
    const be = book?.labels.get(lab) ?? book?.labels.get(fold(lab));
    if (be && book) open(a, book.chapters[be.chapter], book.labels.has(lab) ? lab : fold(lab));
  });
  return {
    /** a hook without the index: a text's directives drawn the same wherever the cell is (nothing numbered) */
    plainHook: () => hook(null, ""),
    hookFor(cell: Cell, editing: boolean, chapter: number) {
      const p = nb.book?.() ?? null;
      if (p !== bookP) switchTo(p);
      // (in a book, its own chapter's number is the TOC's)
      const counts = book && book.own >= 0 ? book.chapters[book.own].counts : undefined;
      if (book && book.own >= 0) chapter = book.chapters[book.own].number;
      // (the key: the Markdown cells and which of them another kind of cell comes before, as buildIndex reads them)
      const all = nb.cells(), prev = new Map(all.map((c, i) => [c, all[i - 1]]));
      const md = all.filter((c) => c.type === "markdown"), apart = (c: Cell) => prev.get(c)?.type !== "markdown";
      const k = md.map((c) => (apart(c) ? "|" : "") + c.id).join(",");
      const from = JSON.stringify(counts ?? []);
      if (!idx || chapter !== chapterUsed || from !== countsUsed || (!editing && (k !== key || idx.texts.get(cell.id) !== cell.ta.value))) {
        const again = !!idx;
        idx = buildIndex(md.map((c) => ({ id: c.id, text: c.ta.value, apart: apart(c) })), chapter, counts);
        countsUsed = from;
        key = k;
        chapterUsed = chapter;
        // (an edit can renumber what follows: the other cells shown are drawn again)
        if (again) queueMicrotask(() => { for (const c of md) if (c !== cell && c.el.classList.contains("rendered")) nb.renderMd(c); });
      }
      // (its stored {eval} results: text/plain only, shown as text)
      const ue = cell.metadata?.user_expressions;
      const evals = Array.isArray(ue) ? new Map<string, string>(ue.filter((u: any) => typeof u?.expression === "string" && typeof u?.result?.data?.["text/plain"] === "string").map((u: any) => [u.expression, u.result.data["text/plain"]])) : undefined;
      return hook(idx, editing ? "" : cell.id, evals, book);
    },
  };
}
