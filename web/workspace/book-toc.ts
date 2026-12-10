// A jupyter-book's table of contents (_toc.yml), read by a closed grammar (no YAML library: nothing is built from it
// but a list of names), every chapter name checked (D1, ./book-names.ts).  Read by the MyST asset for a book's chapters
// (web/myst/book.ts) and by the page's book capability to find which book a notebook is a chapter of
// (web/workspace/book-cap.ts): no MyST renderer in it, so the page's bundle takes it alone.
import { join } from "./paths";
import { badChapterName, bookFolderOf, chapterFile } from "./book-names";
import { TEXT } from "../notebook/myst-head.js";

/** The bounds (r3 §8.3): past any, the book isn't linked, and the notebook is drawn on its own. */
export const BOUNDS = { toc: 64 * 1024, chapters: 200, chapter: 2 * 1024 * 1024, total: 32 * 1024 * 1024, labels: 20000, scalar: 255 };

export type Toc = { root: string | null; parts: { caption: string; numbered: boolean; chapters: string[] }[] };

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
  // (jupyter-book refuses a jb-book without its root; read here, as nothing a valid book shows changes by it)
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
  if (toc.parts.reduce((n, p) => n + p.chapters.length, 0) + (toc.root ? 1 : 0) > BOUNDS.chapters) return { refused: "large" };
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

/** The notebook `self`'s names in the book's folder, as a TOC would list it: its own stem ("chapter (2)" for
 * "chapter (2).ipynb", the copy of "chapter (2).md"), then, for a copy's numbered name ("<name> (2).ipynb", a
 * second copy of "<name>.md"), the stem it was copied from ("chapter"). */
export function ownNames(self: string): { name: string; copy: string } {
  return { name: self.replace(/\.ipynb$/i, ""), copy: self.replace(/(?: \(\d+\))?\.ipynb$/i, "") };
}

/** Whether `toc` lists the notebook `self` as its root or a chapter, as jupyter-book builds "<name>.md" for it: by its
 * own name ("name"), else only by the name a numbered copy was copied from ("copy"), else not (false).  A file whose
 * name is "chapter (2).md" is listed by that name, never as a copy of "chapter.md" (#8565). */
export function tocLists(toc: Toc, self: string): "name" | "copy" | false {
  const { name, copy } = ownNames(self);
  const stems = [toc.root, ...toc.parts.flatMap((p) => p.chapters)].map((e) => (e === null ? null : chapterFile(e)?.replace(/\.md$/i, "")));
  return stems.includes(name) ? "name" : copy !== name && stems.includes(copy) ? "copy" : false;
}

/** The book the notebook at `path` in `w` is a chapter of (bookFolderOf): its folder's _toc.yml or one above it, found
 * by the folders' listings; only when there are two or more (a book inside another), each read, up to BOUNDS.toc, for
 * whether it lists the notebook; null once `live()` is false (another document opened meanwhile: no more listings or
 * reads for this one). */
export async function discoverBook(w: { list(folder: string): Promise<{ path: string; kind: string }[]>; readUpTo(p: string, max: number): Promise<{ content: Uint8Array }> }, path: string, live: () => boolean): Promise<{ root: string; self: string } | null> {
  return bookFolderOf(path, async (root) => {
    // (live checked before each listing and each read as well as after: none started for a document not open)
    if (!live()) return null;
    const listed = await w.list(root).catch(() => []);
    if (!live()) return null;
    return listed.some((e) => e.path === join(root, "_toc.yml") && e.kind === "file");
  }, async (root, self) => {
    // (a TOC not read, past its bound or not in the grammar, lists nothing: the book's own reading refuses it)
    if (!live()) return null;
    const got = await w.readUpTo(join(root, "_toc.yml"), BOUNDS.toc).catch(() => null);
    if (!live()) return null;
    if (!got) return false;
    const parsed = parseToc(new TextDecoder(TEXT.encoding, TEXT).decode(got.content));
    return "toc" in parsed ? tocLists(parsed.toc, self) : false;
  });
}
