// A jupyter-book's chapters, for a MyST notebook whose folder is a book (plan-myst-notebooks-p2 r2): its _toc.yml read
// by a closed grammar (no YAML library: nothing is built from it but a list of names), every chapter name checked
// (D1, web/workspace/book-names.ts) before the page's capability is asked for it, the chapters' numbers taken from
// the TOC's order, and each present chapter's labels indexed by P1's reader and indexer, as that chapter numbers them.
// The page's capability (web/workspace/book-cap.ts) does every read, confined to the book's folder; this module only
// asks, one chapter at a time, and stops when the document it was built for isn't the open one any more.
import { badChapterName, chapterFile } from "../workspace/book-names";
import { isMystHead, frontMatter, lf, TEXT } from "../notebook/myst-head.js";
import { buildIndex, headingText } from "./index";

/** The bounds (r3 §8.3): past any, the book isn't linked, and the notebook is drawn on its own. */
export const BOUNDS = { toc: 64 * 1024, chapters: 200, chapter: 2 * 1024 * 1024, total: 32 * 1024 * 1024, labels: 20000, scalar: 255 };

/** The page's book capability, as this asset sees it (web/workspace/book-cap.ts makes it). */
export type BookCap = {
  /** the book's folder, as an opaque key (the cache's) */
  book: string;
  /** the open notebook's own name in the folder (its copy's) */
  self: string;
  /** whether it is still the open document's: false once another document opened */
  live(): boolean;
  /** whether the folder holds a file of that name (its listing: no content read) */
  has(name: string): Promise<boolean>;
  /** a file's bytes, up to `max` (else refused: "large"); refused with a reason code for a name it won't read */
  read(name: string, max: number): Promise<{ bytes?: Uint8Array; refused?: string }>;
  /** open a chapter as a notebook (its copy, or one made after asking): what happened */
  open(name: string, target: OpenTarget): Promise<OpenResult>;
  /** what the document that opened this one asked to be shown here, once (and only by the document opened for it) */
  take(): Pending | null;
};
export type OpenTarget = { label?: string; cell?: string; number?: number; title?: string; back?: { name: string; cell: string; number: number } };
export type OpenResult = "opened" | "cancelled" | { refused: string };
export type Pending = { label?: string; cell?: string; back?: { name: string; cell: string; number: number } };

export type Toc = { root: string | null; parts: { caption: string; numbered: boolean; chapters: string[] }[] };
export type BookChapter = {
  entry: string; file: string | null; number: number; title: string; present: boolean; myst: boolean; part: number; root: boolean;
  // (an unnumbered chapter's: each kind's count before it, as the book numbers those on through its chapters)
  counts?: [string, number][];
};
export type BookLabel = { chapter: number; kind: string; display: string; number?: string };
export type Book = { parts: { caption: string; numbered: boolean }[]; chapters: BookChapter[]; labels: Map<string, BookLabel>; dups: Set<string>;
  // (a label's definitions in later chapters, in the TOC's order)
  more: Map<string, BookLabel[]>; own: number };
export type BookResult = { book: Book } | { refused: "unsupported" | "large"; why: string } | null;

// ------------------------------------------------------------------ the TOC's closed grammar

// YAML 1.1's booleans (PyYAML's, as jupyter-book reads its TOC), and the plain scalars that aren't text
const YAML_BOOL = new Map<string, boolean>([..."true True TRUE yes Yes YES on On ON".split(" ").map((w) => [w, true] as [string, boolean]), ..."false False FALSE no No NO off Off OFF".split(" ").map((w) => [w, false] as [string, boolean])]);
// (a float has a digit: "." alone is text; sexagesimal numbers (1:20) and dates (2026-12-07) are YAML 1.1's too)
const YAML_NOT_TEXT = /^(?:[-+]?(?:0|[1-9][0-9_]*|0[0-7_]+|0x[0-9a-fA-F_]+|0b[01_]+)|[-+]?(?=\.?[0-9])(?:[0-9][0-9_]*)?\.[0-9_]*(?:[eE][-+][0-9]+)?|[-+]?[1-9][0-9_]*(?::[0-5]?[0-9])+(?:\.[0-9_]*)?|[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}(?:(?:[Tt]|[ \t]+)[0-9]{1,2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]*)?(?:[ \t]*(?:Z|[-+][0-9]{1,2}(?::[0-9]{2})?))?)?|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN)|true|True|TRUE|false|False|FALSE|yes|Yes|YES|no|No|NO|on|On|ON|off|Off|OFF|null|Null|NULL|~)$/;

type Line = { indent: number; dash: number; key: string; value: string | null; quoted: boolean; n: number };

/** A _toc.yml's chapters, or why it isn't read (the whole TOC refused: no partial book). */
export function parseToc(text: string): { toc: Toc } | { refused: string } {
  const lines: Line[] = [];
  const src = text.replace(/\r\n?/g, "\n").split("\n");
  for (let n = 0; n < src.length; n++) {
    const raw = src[n];
    if (!raw.trim() || /^ *#/.test(raw)) continue;
    if (raw.includes("\t")) return { refused: `line ${n + 1}: a tab` };
    const m = /^( *)(- +)?([A-Za-z_]+):(?: +(.*?))? *$/.exec(raw);
    if (!m) return { refused: `line ${n + 1}: not "key: value"` };
    let value: string | null = m[4] ?? null;
    const quoted = value !== null && /^["']/.test(value);
    if (value !== null) {
      const v = scalar(value);
      if (v === null) return { refused: `line ${n + 1}: not a plain or quoted value` };
      value = v;
    }
    lines.push({ indent: m[1].length, dash: m[2]?.length ?? 0, key: m[3], value, quoted, n: n + 1 });
  }
  let i = 0;
  const why = (l: Line | undefined, w: string) => (l ? `line ${l.n}: ${w}` : w);
  const toc: Toc = { root: null, parts: [] };
  // a chapters list under a key at indent `key`: "- file: <name>" items, at one indent, at least the key's (YAML lets a
  // list sit at its key's own indent, as jupyter-book's TOCs do); each item that one key only
  const chapters = (key: number, into: string[]): string | null => {
    const first = lines[i];
    if (!first || !first.dash || first.indent < key) return why(first, "a chapters list is \"- file: <name>\" items");
    const at = first.indent;
    while (i < lines.length && lines[i].dash && lines[i].indent === at) {
      const l = lines[i++];
      if (l.key !== "file" || l.value === null) return why(l, 'a chapter is "- file: <name>"');
      if (i < lines.length && !lines[i].dash && lines[i].indent === at + l.dash) return why(lines[i], 'a chapter is "- file: <name>" only');
      into.push(l.value);
    }
    return null;
  };
  // the parts list: "- caption: ...", "numbered: ...", "chapters:" (each once) per item
  const parts = (): string | null => {
    const first = lines[i];
    if (!first || !first.dash) return why(first, "parts is a list");
    const at = first.indent;
    while (i < lines.length && lines[i].dash && lines[i].indent === at) {
      const ci = at + lines[i].dash, part = { caption: "", numbered: false, chapters: [] as string[] }, keys = new Set<string>();
      // (the item's keys: its "- key" line, then lines at its content's indent, none with a dash)
      for (let first = true; i < lines.length; first = false) {
        const l = lines[i];
        if (!first && (l.dash || l.indent !== ci)) break;
        i++;
        if (keys.has(l.key)) return why(l, `"${l.key}" twice`);
        keys.add(l.key);
        // (a caption is a YAML string: unquoted, a number, a boolean or null isn't one, which jupyter-book refuses)
        if (l.key === "caption") { if (l.value === null || (!l.quoted && YAML_NOT_TEXT.test(l.value))) return why(l, "a caption is text"); part.caption = l.value; }
        // (a YAML 1.1 boolean: true, yes, on in any of their cases; quoted, 'true' is a string, which jupyter-book refuses)
        else if (l.key === "numbered") { const b = l.quoted ? undefined : YAML_BOOL.get(l.value ?? ""); if (b === undefined) return why(l, "numbered is true or false"); part.numbered = b; }
        else if (l.key === "chapters") { if (l.value !== null) return why(l, "chapters is a list"); const w = chapters(ci, part.chapters); if (w) return w; }
        else return why(l, `"${l.key}" isn't read`);
      }
      // (jupyter-book: a part has its chapters)
      if (!keys.has("chapters")) return why(lines[i - 1], "a part has chapters");
      toc.parts.push(part);
    }
    return null;
  };
  const seen = new Set<string>();
  while (i < lines.length) {
    const l = lines[i];
    if (l.indent !== 0 || l.dash) return { refused: why(l, "unexpected indentation") };
    if (seen.has(l.key)) return { refused: why(l, `"${l.key}" twice`) };
    seen.add(l.key);
    i++;
    let w: string | null = null;
    if (l.key === "format") { if (l.value !== "jb-book") w = why(l, 'format is "jb-book"'); }
    else if (l.key === "root") { if (l.value === null) w = why(l, "root is a name"); else toc.root = l.value; }
    else if (l.key === "chapters" && l.value === null && !seen.has("parts")) {
      // (unnumbered, as jupyter-book has a TOC without parts unless its defaults say otherwise, which aren't read)
      const part = { caption: "", numbered: false, chapters: [] as string[] };
      w = chapters(0, part.chapters);
      toc.parts.push(part);
    } else if (l.key === "parts" && l.value === null && !seen.has("chapters")) w = parts();
    else w = why(l, `"${l.key}" isn't read here`);
    if (w) return { refused: w };
  }
  if (!seen.has("format")) return { refused: 'no "format: jb-book"' };
  // (every name, root and chapters, checked here first: D1)
  for (const name of [toc.root, ...toc.parts.flatMap((p) => p.chapters)]) {
    if (name === null) continue;
    const bad = badChapterName(name);
    if (bad) return { refused: `a chapter name (${bad})` };
  }
  // (jupyter-book refuses a jb-book without its root (MalformedError), with or without chapters or parts: so here)
  if (toc.root === null) return { refused: 'no "root"' };
  if (toc.parts.reduce((n, p) => n + p.chapters.length, 0) + (toc.root ? 1 : 0) > BOUNDS.chapters) return { refused: "large" };
  // (a name listed twice, the root's included, as written: jupyter-book refuses the TOC, "document file used multiple
  // times"; "a" and "a.md" it takes as two)
  const docs = new Set<string>();
  for (const name of [toc.root, ...toc.parts.flatMap((p) => p.chapters)]) {
    if (name === null) continue;
    if (docs.has(name)) return { refused: `a document listed twice (${name})` };
    docs.add(name);
  }
  return { toc };
}

// a plain or quoted scalar (no escapes), at most BOUNDS.scalar bytes; null for anything else (a trailing comment, a
// flow collection, an anchor, an alias, a tag, a block scalar, a document marker)
function scalar(v: string): string | null {
  let s: string;
  const q = /^"([^"\\]*)"$|^'([^']*)'$/.exec(v);
  if (q) s = q[1] ?? q[2];
  else {
    if (/^[&*!|>{[%@`#'"]/.test(v) || /\s#/.test(v) || v === "---" || v === "...") return null;
    s = v;
  }
  return new TextEncoder().encode(s).length <= BOUNDS.scalar ? s : null;
}

// ------------------------------------------------------------------ the book

// a chapter's title: its first "# " heading outside fenced blocks, as text (headingText)
export function titleOf(body: string): string {
  let fence: string | null = null;
  for (const line of body.split("\n")) {
    const f = /^ {0,3}(`{3,}|~{3,}|:{3,})/.exec(line);
    if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !/\S/.test(line.slice(line.indexOf(f[1]) + f[1].length))) fence = null; continue; }
    if (f) { fence = f[1]; continue; }
    const h = /^ {0,3}#[ \t]+(.*)$/.exec(line);
    if (h) return headingText(h[1]);
  }
  return "";
}

// (one book's chapters, by name, each with the sha256 and number it was indexed with: rebuilding the same book
// re-reads its chapters but indexes again only those changed; another book replaces it)
// (a test's hold on a step (the stale-work rows: hold one, switch documents, release); unset in use)
export const hold = (phase: string): unknown => (globalThis as any).__sbBookHold?.(phase);

let cache: { book: string; files: Map<string, { key: string; title: string; labels: [string, string, string, string?][]; markdown: boolean; counts: [string, number][] }> } | null = null;
const sha = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b as BufferSource))].map((x) => x.toString(16).padStart(2, "0")).join("");

// A plain chapter's body: after its front matter as myst-parser (markdown-it's front-matter rule) reads it: a byte-order
// mark before it, a first line of three or more dashes (trailing blanks allowed), up to a line of dashes or "..."
const PLAIN_FM = /^\uFEFF?-{3,}[ \t]*\n[^]*?^(?:-{3,}|\.{3})[ \t]*(?:\n|(?![^]))/m;
// (only at the file's start: a later "---" is a rule or a directive's options, never front matter)
const plainBody = (t: string) => { const m = PLAIN_FM.exec(t); return t.slice(m?.index === 0 ? m[0].length : 0).replace(/^\uFEFF/, ""); };

/** The book `cap`'s folder is, built one chapter at a time; null if stopped (another document opened: `signal`, or
 * the capability not live), refused if its TOC isn't read or it's past a bound. */
export async function buildBook(cap: BookCap, signal: AbortSignal): Promise<BookResult> {
  const live = () => !signal.aborted && cap.live();
  if (!live()) return null;
  const t = await cap.read("_toc.yml", BOUNDS.toc);
  if (!live()) return null;
  if (t.refused === "large") return { refused: "large", why: "its table of contents is over 64 KiB" };
  if (!t.bytes) return { refused: "unsupported", why: t.refused ?? "no table of contents" };
  const parsed = parseToc(new TextDecoder(TEXT.encoding, TEXT).decode(t.bytes));
  if ("refused" in parsed) return parsed.refused === "large" ? { refused: "large", why: `over ${BOUNDS.chapters} chapters` } : { refused: "unsupported", why: parsed.refused };
  const toc = parsed.toc;
  if (cache?.book !== cap.book) cache = { book: cap.book, files: new Map() };
  const book: Book = { parts: toc.parts.map((p) => ({ caption: p.caption, numbered: p.numbered })), chapters: [], labels: new Map(), dups: new Set(), more: new Map(), own: -1 };
  const entries: { entry: string; part: number; root: boolean }[] = [];
  if (toc.root) entries.push({ entry: toc.root, part: -1, root: true });
  toc.parts.forEach((p, k) => { for (const c of p.chapters) entries.push({ entry: c, part: k, root: false }); });
  let number = 0, total = 0, labels = 0;
  // (the counts the unnumbered chapters carry on, in the TOC's order: jupyter-book numbers their boxes and equations
  // on through the book)
  let flat: [string, number][] = [];
  // (its name in the book's folder: a chapter in a subfolder has its folder in it, as its TOC entry does)
  const own = cap.self.replace(/(?: \(\d+\))?\.ipynb$/i, "");
  // (a notebook in a folder below the book's that the TOC doesn't list: not this book's chapter, no book, before any
  // chapter is read, so none of them can refuse it)
  if (own.includes("/") && !entries.some((e) => e.entry === cap.self || chapterFile(e.entry)?.replace(/\.md$/i, "") === own)) return null;
  const stem = entries.findIndex((e) => chapterFile(e.entry)?.replace(/\.md$/i, "") === own);
  const exact = entries.findIndex((e) => e.entry === cap.self);
  for (const e of entries) {
    const numbered = !e.root && toc.parts[e.part].numbered;
    const file = chapterFile(e.entry);
    const ch: BookChapter = { entry: e.entry, file, number: 0, title: "", present: false, myst: false, part: e.part, root: e.root };
    book.chapters.push(ch);
    // (the .md whose copy the open notebook is, as on master; else a notebook the TOC names as itself, "a.ipynb", that
    // chapter, present, with its number, never read here (the page indexes its own cells))
    if (stem >= 0 ? e === entries[stem] : e === entries[exact]) book.own = book.chapters.length - 1;
    if (stem < 0 && e === entries[exact]) ch.present = true;
    // (a chapter of another kind: listed, never read; a missing one: listed, keeps its number, never read: a folder
    // with some of a published book's chapters numbers them as the book does)
    const n = numbered ? ++number : 0;
    ch.number = n;
    if (!file || !live()) { if (!live()) return null; continue; }
    if (!(await cap.has(file))) { if (!live()) return null; continue; }
    await hold("before-read");
    if (!live()) return null;
    const left = BOUNDS.total - total;
    if (left <= 0) return { refused: "large", why: "its chapters are over 32 MiB in all" };
    const r = await cap.read(file, Math.min(BOUNDS.chapter, left));
    if (!live()) return null;
    if (r.refused === "large") return { refused: "large", why: left < BOUNDS.chapter ? "its chapters are over 32 MiB in all" : `${file} is over 2 MiB` };
    if (!r.bytes) continue;
    ch.present = true;
    total += r.bytes.length;
    const key = (await sha(r.bytes)) + ":" + n + (n ? "" : ":" + JSON.stringify(flat));
    if (!live()) return null;
    let got = cache.files.get(file);
    if (got?.key !== key) {
      const text = new TextDecoder(TEXT.encoding, TEXT).decode(r.bytes);
      got = { key, title: "", labels: [], markdown: false, counts: flat };
      // (a non-MyST .md: listed, no labels)
      if (isMystHead(text)) {
        // (its body indexed as one text: the indexer skips fenced blocks, and a ```{code-cell} is one, so only the
        // Markdown's directives and targets count, in order, numbered as the notebook would number them)
        const t2 = lf(text), body = t2.slice(frontMatter(t2)?.end ?? 0);
        const idx = buildIndex([{ id: "b", text: body }], n, n ? [] : flat);
        got.markdown = true;
        got.labels = [...idx.labels].map(([l, x]) => (x.number ? [l, x.kind, x.display, x.number] : [l, x.kind, x.display]));
        if (!n) got.counts = [...idx.counts];
        got.title = titleOf(body);
      } else if (!n) {
        // (a non-MyST .md in an unnumbered part: no labels, but jupyter-book reads it through myst-parser too, so its
        // boxes and equations count, and the chapters after it number on from them)
        got.counts = [...buildIndex([{ id: "b", text: plainBody(lf(text)) }], 0, flat).counts];
      }
      cache.files.set(file, got);
    }
    ch.title = got.title;
    ch.myst = got.markdown;
    if (!n) { ch.counts = flat; flat = got.counts; }
    for (const [l, kind, display, num] of got.labels) {
      if (++labels > BOUNDS.labels) return { refused: "large", why: `over ${BOUNDS.labels} labels` };
      // (a label two chapters define: the first in the TOC's order, the reference saying so)
      const x = { chapter: book.chapters.length - 1, kind, display, ...(num ? { number: num } : {}) };
      if (book.labels.has(l)) { book.dups.add(l); const m = book.more.get(l); if (m) m.push(x); else book.more.set(l, [x]); }
      else book.labels.set(l, x);
    }
  }
  return live() ? { book } : null;
}
