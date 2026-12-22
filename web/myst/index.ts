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
export function inlineText(s: string, noAlt = false): string {
  // (code spans, `...`, kept as written: set aside as placeholders (\u0000 n \u0000) while the Markdown around them,
  // emphasis around a code span included, is read, then put back, their backticks dropped)
  const code: string[] = [];
  let t = codeSpans(s.replace(/\u0000/g, "").replace(/\s+/g, " ").trim(), code)
    // (math, $...$ or $$...$$, likewise kept as written, dollars included: "$x<y$" is no tag, "$a*b*c$" no emphasis)
    .replace(/\$\$[^$]+\$\$|\$(?![\s$])[^$]*?[^\s\\$]\$|\$[^\s$]\$/g, (m) => `\u0000${code.push(m) - 1}\u0000`);
  if (noAlt) {
    // (a picture as CommonMark reads one: its address without spaces unless in <...> (one level of parentheses; read
    // once, no backtracking into it), then an optional title; then a link or emphasis it leaves empty, dropped too)
    const n = t.length;
    t = t.replace(/!\[[^[\]]*\]\( ?(?:<[^<>]*>|(?=((?:[^()\s]|\([^()\s]*\))*))\1)(?: (?:"[^"]*"|'[^']*'|\([^()]*\)))? ?\)/g, "");
    if (t.length < n) t = t.replace(/\[ ?\]\((?:[^()]|\([^()]*\))*\)/g, "").replace(/(\*{1,3}|_{1,3}) ?\1/g, "");
  }
  t = t
    // (a link or picture: its text; brackets inside it end the try at once; its address may hold one level of
    // parentheses)
    .replace(/!?\[([^[\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, "$1")
    .replace(/`+/g, "")
    // (an inline HTML tag, "<em>", "</span>", "<br/>": dropped, its text kept)
    // (a quoted attribute may hold ">", not "<", so each try ends at the next "<")
    .replace(/<\/?[A-Za-z][A-Za-z0-9-]*(?:\s(?:[^<>"']|"[^"<]*"|'[^'<]*')*)?\/?>/g, "")
    // (emphasis: a run of * or _ opening a word, closed by the same run ending one; a lone * ("C* overview",
    // "*nix"), an _ inside a word (snake_case) stay; its text holds no * or _, so each try ends at the next one)
    .replace(/(^|[\s\p{P}])(\*{1,3}|_{1,3})(?=\S)([^*_]*?\S)\2(?=$|[\s\p{P}])/gu, "$1$3");
  return (noAlt ? t.replace(/ {2,}/g, " ") : t).replace(/\u0000(\d+)\u0000/g, (_, n: string) => code[+n]).trim();
}
// a :name: as docutils keeps it: lower case, its spaces one (fully_normalize_name); a reference finds it in any case
export const fold = (lab: string) => lab.toLowerCase().replace(/\s+/g, " ");

/** A directive at the start of `src` (a backtick, tilde or colon fence with a {name}), or null.  Shared by the
 * renderer's tokenizer and the index, so both see the same directives. */
export function matchDirective(src: string): Directive | null {
  const m = OPEN.exec(src);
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
      if (c && c[2] && c[1].length === n) depth++;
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

// what docutils passes over to find what a (label)= target names: blank lines, other targets, Markdown cell breaks (+++),
// HTML comments (to the end of the line their --> is on, as CommonMark ends that block)
const INVISIBLE = /(?:[ \t]*\n| {0,3}\([^()\s]+\)=[ \t]*(?:\n|$)| {0,3}\+\+\+[^\n]*(?:\n|$)| {0,3}<!--[\s\S]*?-->[^\n]*(?:\n|$))/y;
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
const STARTS = /^(?: {4}|\t| {0,3}(?:#{1,6}(?:[ \t]|$)|>|`{3}|~{3}|:{3}|[-*+](?:[ \t]|$)|\d{1,9}[.)](?:[ \t]|$)|(?:[-*_][ \t]*){3,}$|\([^()\s]+\)=[ \t]*$))/;
const INTERRUPTS = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|>|`{3}|~{3}|:{3}|[-*+][ \t]+\S|1[.)][ \t]+\S|(?:[*_][ \t]*){3,}$|\([^()\s]+\)=[ \t]*$|<(?:script|pre|style|textarea)(?:\s|>|$)|<!--)/i;

/** The index of a notebook's Markdown cells, in order: labels (a Map: no inherited names), each
 * directive's number and anchor, each (label)= target's anchor.  `start`: each kind's count before this notebook
 * (an unnumbered chapter's: the book numbers those on through the chapters, as jupyter-book does).  A cell's `apart`:
 * another kind of cell comes between it and the Markdown cell before it. */
export function buildIndex(cells: { id: string; text: string; apart?: boolean }[], chapter: number, start?: Iterable<readonly [string, number]>): MystIndex {
  const counts = new Map<string, number>(start ?? []);
  const idx: MystIndex = { chapter, labels: new Map(), ambiguous: new Set(), directives: new Map(), targets: new Map(), texts: new Map(), counts };
  let anchors = 0;
  const label = (lab: string | undefined, kind: string, display: string, cell: string, o: Occurrence, number = o.number) => {
    if (!lab) return;
    if (idx.labels.has(lab) || idx.ambiguous.has(lab)) { o.dup = lab; return; }
    o.anchor = ++anchors;
    // (the number apart from the display only for what {numref} reads it from: a table, a figure)
    idx.labels.set(lab, { kind, display, cell, anchor: o.anchor, ...(number && has(NUMREF, kind) ? { number } : {}) });
  };
  const bump = (kind: string) => { const c = (counts.get(kind) ?? 0) + 1; counts.set(kind, c); return num(chapter, c); };
  // (the (label)= targets right above a table or figure: that object's labels, numbered, once it is read; `carry`: ones
  // at the end of a cell, naming the next cell's first object)
  let pending: { lab: string; o: Occurrence }[] = [], carry = false, following = "";
  const scan = (text: string, cell: string, depth: number, quote = 0) => {
    const ds = idx.directives.get(cell)!, ts = idx.targets.get(cell)!;
    let pos = 0, fence: [string, number] | null = null, html: RegExp | null = null, blank = true, para = false;
    // (the run of targets being read: where what follows it starts, what that is, and whether it is the next cell's)
    let run: { at: number; title: string | null; obj: Directive | null; atEnd: boolean } = { at: -1, title: null, obj: null, atEnd: false };
    // (where the last thing that may be indexed starts: past it, a list item is read as lines)
    const last = Math.max(text.lastIndexOf("```"), text.lastIndexOf("~~~"), text.lastIndexOf(":::"), text.lastIndexOf(")="));
    while (pos < text.length) {
      const nl = text.indexOf("\n", pos), line = text.slice(pos, nl < 0 ? text.length : nl);
      const next = nl < 0 ? text.length : nl + 1;
      // (whether the line before was a paragraph's, which only some blocks may interrupt)
      const afterPara = para;
      para = false;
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
      blank = !line.trim();
      const d = matchDirective(text.slice(pos));
      if (d) {
        // (as the renderer: past MAX_DEPTH, or not known, shown as text: no number, nothing inside scanned)
        if (depth < MAX_DEPTH && KNOWN(d.name)) {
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
            if (lab && !nonumber) o.number = bump("math");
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
          if (d.name !== "math") scan(d.body, cell, depth + 1);
        }
        pos += d.raw.length || next - pos;
        continue;
      }
      const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (f) { fence = [f[1][0], f[1].length]; pos = next; continue; }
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
        scan(text.slice(pos, end).split("\n").map((l) => l.replace(strip, "")).join("\n"), cell, depth, quote + 1);
        pos = end;
        continue;
      }
      // (a list item: its content, the item's indent taken off, scanned as the renderer lexes it, so a directive or a
      // target in it counts; only while something after this line may be indexed (a fence, a ")="), and past
      // MAX_QUOTES levels of lists and quotes read as lines)
      let li = pos <= last && quote < MAX_QUOTES && /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/.test(line) && !/^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line) ? /^( {0,3})([-*+]|\d{1,9}[.)])( +|$)/.exec(tabs(line)) : null;
      // (after a paragraph, only a non-empty bullet or "1." starts a list (CommonMark): "2. x" there is its text)
      if (li && afterPara && (!/^(?:[-*+]|1[.)])$/.test(li[2]) || !tabs(line).slice(li[0].length).trim())) li = null;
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
            else if (prevBlank || inFence || /^ {0,3}(?:[-*+](?:[ \t]|$)|\d{1,9}[.)](?:[ \t]|$)|[>#<]|`{3}|~{3}|:{3}|\([^()\s]+\)=|(?:[-*_][ \t]*){3,}$|=+[ \t]*$)/.test(l2)) break;
            prevBlank = false;
            last2 = nl2 < 0 ? text.length : nl2 + 1;
          }
          end = nl2 < 0 ? text.length : nl2 + 1;
        }
        // (the blank lines after its last text are the list's, not its content)
        const span = text.slice(pos, last2);
        if (/`{3}|~{3}|:{3}|\)=/.test(span)) {
          // (each line with its first w columns taken off: as is when no tab is in them, else its tabs expanded)
          const inner = span.replace(/\n$/, "").split("\n").map((l, k) => {
            if (!k) return xl.slice(w);
            if (!l.trim()) return "";
            if (indent(l, w) < w) return l.trim();
            return l.slice(0, w).includes("\t") ? l.replace(/^[ \t]+/, (m) => m.replace(/\t/g, "    ")).slice(w) : l.slice(w);
          }).join("\n");
          scan(inner, cell, depth, quote + 1);
        }
        pos = end;
        blank = prevBlank;
        continue;
      }
      const t = /^ {0,3}\(([^()\s]+)\)=[ \t]*$/.exec(line);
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
        if (obj && (obj.name === "table" || obj.name === "figure") && depth < MAX_DEPTH) { pending.push({ lab: fold(t[1]), o }); carry ||= atEnd; }
        // (one naming no heading is a bare label: a {ref} to it without a title is its text, no link, as Sphinx has it
        // ("a title or caption not found"))
        else label(fold(t[1]), title !== null ? "target" : "label", title ?? t[1], cell, o);
      }
      // (a paragraph's line: not a target, a heading or a setext underline)
      // (nor a thematic break, nor an indented code block's line, which only continues a paragraph already open)
      para = !!line.trim() && !t && !/^ {0,3}(?:#{1,6}(?:[ \t]|$)|=+[ \t]*$|-+[ \t]*$|(?:[-*_][ \t]*){3,}$)/.test(line) && (afterPara || indent(line, 4) < 4);
      pos = next;
    }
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
    scan(c.text, c.id, 0);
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
            start: (src: string) => { const i = src.search(/^ {0,3}\([^()\s]+\)=[ \t]*$/m); return i < 0 ? undefined : i; },
            tokenizer(src: string) {
              const m = /^ {0,3}\(([^()\s]+)\)=[ \t]*(?:\n|$)/.exec(src);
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
