// The names a book's table of contents (a jupyter-book _toc.yml) may give its chapters: relative, inside the
// book's folder, plain (plan-myst-notebooks-p2 r2 §2, §3, §11.6).  Checked twice, independently: by the TOC's reader
// in the MyST asset (web/myst/book.ts, D1) and by the page's book capability before it reads or opens anything
// (web/workspace/book-cap.ts, D2); either alone keeps a name inside the folder.
import { normPath, join, within } from "./paths";

/** Why `name` isn't a chapter name (a reason code), or null if it is one. */
export function badChapterName(name: string): string | null {
  if (new TextEncoder().encode(name).length > 255) return "length";
  if (/[\u0000-\u001f\u007f]/.test(name)) return "control";
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(name)) return "scheme";
  if (/^[/\\]{2}/.test(name)) return "authority";
  if (/^[/\\]/.test(name) || name.includes("\\")) return "absolute";
  const segs = name.split("/");
  if (segs.some((s) => s === "" || s === "." || s === "..")) return "dot-segment";
  if (segs.length > 8) return "segments";
  return null;
}

/** A chapter's file name from its TOC entry: as jupyter-book reads it, "<name>.md" for a name without a source
 * suffix (a dotted stem, "release.v1", is a name: its file "release.v1.md"); as given for an .md; null for another
 * source kind (.ipynb, .rst: listed, never read). */
export function chapterFile(name: string): string | null {
  if (/\.md$/i.test(name)) return name;
  if (/\.(?:ipynb|rst)$/i.test(name)) return null;
  return name + ".md";
}

/** A chapter name resolved to a path in the book's folder, or the reason it isn't (D2 → D3 → D4); `open`: a chapter
 * entry, its extension settled (<name> → <name>.md), else `_toc.yml` or an .md name as given. */
export function resolveIn(root: string, name: string, open: boolean): { path: string } | { refused: string } {
  const bad = badChapterName(name);
  if (bad) return { refused: bad };
  let n = name;
  if (open) {
    const f = chapterFile(name);
    if (!f) return { refused: "extension" };
    n = f;
  } else if (name !== "_toc.yml" && !/\.md$/i.test(name)) return { refused: "extension" };
  let p: string;
  try { p = normPath(join(root, n)); } catch { return { refused: "path" }; }
  return insideOf(root, p);
}
/** D4, the folder's containment, on a resolved path: its own interface (no name that passes D2 resolves outside). */
export function insideOf(root: string, p: string): { path: string } | { refused: string } {
  return within(p, root) && p !== root ? { path: p } : { refused: "outside" };
}

/** The book a notebook at `path` is a chapter of: the nearest folder holding a _toc.yml (`hasToc`), its own or one
 * above it, as near as a chapter name's segments reach; but with more than one such folder (a book inside another),
 * the nearest whose TOC lists it (`lists`, given its name there), else the nearest, as jupyter-book builds a chapter
 * "sub/chapter" of the outer book whose TOC lists it though "sub" has a TOC of its own that doesn't (#5556); a TOC
 * listing it by its own name before one listing only the name a numbered copy was copied from ("copy").  Its name
 * there (as the TOC names it, with its folders), or null; null at once when `hasToc` or `lists` answers null (the
 * document it was asked for isn't open any more). */
export async function bookFolderOf(path: string, hasToc: (folder: string) => Promise<boolean | null>, lists?: (folder: string, self: string) => Promise<"name" | "copy" | false | null>): Promise<{ root: string; self: string } | null> {
  let folder = path.slice(0, Math.max(1, path.lastIndexOf("/")));
  const found: { root: string; self: string }[] = [];
  for (let k = 0; k < 8; k++) {
    const has = await hasToc(folder);
    if (has === null) return null;
    if (has) {
      found.push({ root: folder, self: path.slice(folder === "/" ? 1 : folder.length + 1) });
      if (!lists) break;
    }
    if (folder === "/") break;
    folder = folder.slice(0, Math.max(1, folder.lastIndexOf("/")));
  }
  // (one book: its TOC not read here; the book's own reading decides whether it lists the notebook)
  if (found.length < 2) return found[0] ?? null;
  let copy: { root: string; self: string } | null = null;
  for (const f of found) {
    const listed = await lists!(f.root, f.self);
    if (listed === null) return null;
    if (listed === "name") return f;
    if (listed === "copy") copy ??= f;
  }
  return copy ?? found[0];
}
