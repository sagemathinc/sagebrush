// What was typed in the .tex files of computers and isn't in them yet: the LaTeX editor keeps it in this browser as drafts of its own
// (latex/drafts.ts), each under an id made of the account, the place and the path (agents/page/place-views.ts hello), so that only
// who knows all three finds them. Here they're found, for the question before a sign-out (going.ts), and removed: at a sign-out, and for computers the account has no
// more here (sign-out.ts).
import { draftOf, LS_PREFIX } from "../../latex/drafts";
import { sha256Hex } from "../../../src/runtime/sha256";

const DB = "sagebrush-tex-drafts";

const enc = new TextEncoder();
/** Of which computer of `ids` it's a draft that one of `accounts` (their hashes; "": nobody known) typed, and whose; null: that can't be told. */
function whoseDraft(v: unknown, ids: string[], accounts: string[]): { id: string; of: string; path: string; t: number } | null {
  const fid = (v as { fid?: unknown } | null)?.fid, d = typeof fid === "string" ? draftOf(v, fid) : null;
  if (d) for (const id of ids) for (const of of accounts) if (sha256Hex(enc.encode(`${of}\0machine:${id}\0${d.path}`)).slice(0, 16) === d.fid) return { id, of, path: d.path, t: d.t };
  return null;
}
/** Each large draft given to `f`: a database only a browser that had one has, never made here. Whether all could be gone through within
 *  MS: nothing is done after that. */
const MS = 3000;
const large = (mode: IDBTransactionMode, f: (c: IDBCursorWithValue) => void) => new Promise<boolean>((done) => {
  let none = false, over = false;
  let t: IDBTransaction | null = null;
  const end = (whole: boolean) => { if (over) return; over = true; clearTimeout(late); done(whole); }, late = setTimeout(() => { end(false); try { t?.abort(); } catch {} }, MS);
  try {
    const r = indexedDB.open(DB);
    r.onupgradeneeded = () => { none = true; r.transaction!.abort(); };
    r.onerror = (e) => { e.preventDefault(); end(none); };
    r.onsuccess = () => {
      const db = r.result, shut = (whole: boolean) => { db.close(); end(whole); };
      if (over) return db.close();
      try {
        t = db.transaction("drafts", mode); const q = t.objectStore("drafts").openCursor();
        q.onsuccess = () => { const c = q.result; if (c) { f(c); c.continue(); } };
        t.oncomplete = () => shut(true); t.onerror = t.onabort = () => shut(false);
      } catch { shut(false); }
    };
  } catch { end(false); }
});

/** The .tex files of computers `ids` with such drafts, by whom ("": nobody known). Throws where they can't all be looked at. */
export async function texTyped(ids: string[], accounts: string[]): Promise<{ id: string; of: string; path: string }[]> {
  const out = new Map<string, { id: string; of: string; path: string }>(), add = (v: unknown) => { const x = whoseDraft(v, ids, accounts); if (x) out.set(JSON.stringify([x.id, x.path, x.of]), x); };
  if (!ids.length || !accounts.length) return [];
  for (const k of Object.keys(localStorage)) if (k.startsWith(LS_PREFIX)) { let v: unknown; try { v = JSON.parse(localStorage.getItem(k) ?? "null"); } catch { continue; } add(v); }
  if (!(await large("readonly", (c) => add(c.value)))) throw new Error("the drafts of .tex files can't be read");
  return [...out.values()];
}

/** Removes the drafts typed for computers `ids` by one of `accounts` (their hashes; "": typed by nobody known). One that can't be told
 *  to be theirs stays, and one typed after `until`. Done once the large ones are gone too, or after MS: where that isn't
 *  enough for all of them, all the large ones stay. */
export async function texTypedGone(ids: string[], accounts: string[], until = Infinity): Promise<void> {
  if (!ids.length || !accounts.length) return;
  const its = (v: unknown): boolean => { const x = whoseDraft(v, ids, accounts); return !!x && x.t <= until; };
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(LS_PREFIX)) try { if (its(JSON.parse(localStorage.getItem(k) ?? "null"))) localStorage.removeItem(k); } catch {} } catch {}
  await large("readwrite", (c) => { if (its(c.value)) c.delete(); });
}
