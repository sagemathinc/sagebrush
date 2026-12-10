// A jupyter-book's chapters, for a MyST notebook whose folder is a book (plan-myst-notebooks-p2 r2): its _toc.yml read
// by a closed grammar (no YAML library: nothing is built from it but a list of names), every chapter name checked
// (D1, web/workspace/book-names.ts) before the page's capability is asked for it, the chapters' numbers taken from
// the TOC's order, and each present chapter's labels indexed by P1's reader and indexer, as that chapter numbers them.
// The page's capability (web/workspace/book-cap.ts) does every read, confined to the book's folder; this module only
// asks, one chapter at a time, and stops when the document it was built for isn't the open one any more.
import { chapterFile } from "../workspace/book-names";
import { BOUNDS, parseToc, tocLists, ownNames, type Toc } from "../workspace/book-toc";
import { isMystHead, frontMatter, lf, TEXT } from "../notebook/myst-head.js";
import { buildIndex, headingText } from "./index";

// (the TOC's grammar and the bounds: web/workspace/book-toc.ts, which the page's capability reads too)
export { BOUNDS, parseToc, type Toc };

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

export type BookChapter = {
  entry: string; file: string | null; number: number; title: string; present: boolean; myst: boolean; part: number; root: boolean;
  // (an unnumbered chapter's: each kind's count before it, as the book numbers those on through its chapters)
  counts?: [string, number][];
};
export type BookLabel = { chapter: number; kind: string; display: string; number?: string };
export type Book = { parts: { caption: string; numbered: boolean }[]; chapters: BookChapter[]; labels: Map<string, BookLabel>; dups: Set<string>; own: number };
export type BookResult = { book: Book } | { refused: "unsupported" | "large"; why: string } | null;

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
  const book: Book = { parts: toc.parts.map((p) => ({ caption: p.caption, numbered: p.numbered })), chapters: [], labels: new Map(), dups: new Set(), own: -1 };
  const entries: { entry: string; part: number; root: boolean }[] = [];
  if (toc.root) entries.push({ entry: toc.root, part: -1, root: true });
  toc.parts.forEach((p, k) => { for (const c of p.chapters) entries.push({ entry: c, part: k, root: false }); });
  let number = 0, total = 0, labels = 0;
  // (the counts the unnumbered chapters carry on, in the TOC's order: jupyter-book numbers their boxes and equations
  // on through the book)
  let flat: [string, number][] = [];
  // (its name in the book's folder: a chapter in a subfolder has its folder in it, as its TOC entry does; its own
  // name when the TOC lists that, so "chapter (2).md"'s copy is that chapter, not "chapter.md")
  const listed = tocLists(toc, cap.self), names = ownNames(cap.self);
  const own = listed === "name" ? names.name : names.copy;
  // (a notebook in a folder below the book's that the TOC doesn't list: not this book's chapter, no book, before any
  // chapter is read, so none of them can refuse it)
  if (own.includes("/") && !listed) return null;
  for (const e of entries) {
    const numbered = !e.root && toc.parts[e.part].numbered;
    const file = chapterFile(e.entry);
    const ch: BookChapter = { entry: e.entry, file, number: 0, title: "", present: false, myst: false, part: e.part, root: e.root };
    book.chapters.push(ch);
    if (file && file.replace(/\.md$/i, "") === own) book.own = book.chapters.length - 1;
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
      }
      cache.files.set(file, got);
    }
    ch.title = got.title;
    ch.myst = got.markdown;
    if (!n && got.markdown) { ch.counts = flat; flat = got.counts; }
    for (const [l, kind, display, num] of got.labels) {
      if (++labels > BOUNDS.labels) return { refused: "large", why: `over ${BOUNDS.labels} labels` };
      // (a label two chapters define: the first in the TOC's order, the reference saying so)
      if (book.labels.has(l)) book.dups.add(l);
      else book.labels.set(l, { chapter: book.chapters.length - 1, kind, display, ...(num ? { number: num } : {}) });
    }
  }
  return live() ? { book } : null;
}
