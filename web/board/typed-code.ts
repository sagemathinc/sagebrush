// Code being typed in an item runs nowhere until the item is left or run, in no tab: so it isn't in the board, or its file,
// before that. Until then it is kept beside them in this browser (page.ts), and put into the board at the next opening if
// the page ended with the item open. Pure code.
import { getOwn, paged, type BoardDoc, type BoardPage, type DocNode, type DocNote } from "./doc";
import { typedOver } from "./take";

/** Code typed in an item, not in the board yet: the item with it, on which page, and the item's code in the board (`saved`: put into it by that save of its page, if that was kept; `in`: a later page's, that took it up). */
export interface TypedCode { page: string; item: DocNote; was?: string; saved?: number; in?: SavedIn }
/** The save a text left by a page is in since: whose page's, and which. */
export type SavedIn = [session: string, n: number];

/** The page's id, a board of one canvas having that `paged` gives it. */
export const pageId = (d: BoardDoc, p: BoardPage) => (d.pages?.length ? p.id : paged({ ...d })[0].id) ?? "";

/** The board with it; null: it says just that. What others made of the item's code since is in it too, and an item (or
 * page) taken away since is there again, on the first page if need be: someone was writing in it. */
export function withTypedCode(board: BoardDoc, t: TypedCode): BoardDoc | null {
  const d = JSON.parse(JSON.stringify(board)) as BoardDoc, pages: BoardPage[] = d.pages?.length ? d.pages : [d as BoardPage];
  const page = pages.find((p) => pageId(d, p) === t.page), code = t.item.code ?? "";
  const all = (ns: DocNode[] | undefined): DocNode[] => (ns ?? []).flatMap((n) => [n, ...(n.kind === "group" ? all(n.children) : [])]);
  const n = all(page?.nodes).find((x) => x.id === t.item.id) as DocNote | undefined;
  if (n && (n.kind ?? "note") === "note") {
    const now = n.code ?? "", was = t.was ?? "";
    if (now === code) return null;
    n.code = now === was ? code : typedOver("code", was, code, now);
    return d;
  }
  const to = page ?? pages[0], ids = new Set(all(to.nodes).map((x) => x.id));
  let id = t.item.id;
  while (ids.has(id)) id += "-2";
  (to.nodes ??= []).push({ ...t.item, id });
  return d;
}

/** As it was kept; null: not that. */
export function readTypedCode(text: string | null): TypedCode | null {
  let t: any = null;
  try { t = JSON.parse(text ?? "null"); } catch {}
  const own = (o: unknown, k: string) => (o && typeof o === "object" ? getOwn(o as Record<string, unknown>, k) : undefined);
  const item = own(t, "item"), was = own(t, "was");
  return typeof own(t, "page") === "string" && typeof own(item, "id") === "string" && typeof own(item, "code") === "string" && (own(item, "kind") ?? "note") === "note" && (was === undefined || typeof was === "string") ? t : null;
}
