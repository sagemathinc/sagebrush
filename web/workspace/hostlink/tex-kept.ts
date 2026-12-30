// What was typed in a .tex and isn't in its file yet, as another version of the LaTeX editor keeps it in this browser: two
// databases, one of the texts of a host's files or of an account's, one of the texts of nobody's own. This page makes neither,
// and writes nothing new there: it finds what is in them (latex/kept.ts puts it in the editor), says that it's there before a
// sign-out, and takes it out.

/** Up to when a draft's text is in its file, or let go (agents/page/kept-files.ts notes it). */
export const SETTLED = "sb-draft-settled:";
const settledAt = (id: string) => { try { return Number(localStorage.getItem(SETTLED + id) ?? 0); } catch { return 0; } };
/** What the page keeps of typed text in localStorage: this, then the place, the path and the draft's id as JSON (sign-out.ts). */
export const FILE_KEPT = "sb-host-file-kept:";
export const TEX_DB = "sagebrush-tex-kept", TEX_OWN_DB = TEX_DB + "-own";
/** `file`: the place and the file's id there, or its path, as JSON. `id`: the draft's; `at`: when it was typed; `was`: the drafts
 *  it was typed on from, each up to when; `base`: the SHA-256 of the file's bytes it was typed on (null: none it can be put
 *  over); `sent`: a write of it on its way; `old`: not the last text typed; `down`: the person took it out of the file. */
export type TexRow = { file: string; id: string; at: number; place: string; of?: string; seen?: any; text: string; was?: { id: string; at: number }[]; base?: string | null; sent?: { text: string; on: string | null } | null; old?: number | boolean; down?: 1 };
export type TexFound = { db: string; row: TexRow };

/** `f` in database `name`; undefined: there is none (it isn't made). Closed after it, so that nobody's deletion waits. */
function within<T>(name: string, mode: IDBTransactionMode, f: (st: IDBObjectStore, out: (v: T) => void) => void): Promise<T | undefined> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(name);
    let none = false;
    r.onupgradeneeded = () => { none = true; r.transaction!.abort(); };
    r.onerror = () => (none ? ok(undefined) : no(r.error));
    r.onsuccess = () => {
      const db = r.result;
      let out: T | undefined;
      try {
        const t = db.transaction("drafts", mode), end = (g: () => void) => () => { db.close(); g(); };
        t.oncomplete = end(() => ok(out));
        t.onerror = t.onabort = end(() => no(t.error));
        f(t.objectStore("drafts"), (v) => { out = v; });
      } catch (e) { db.close(); no(e); }
    };
  });
}
const isRow = (r: any): r is TexRow => !!r && [r.file, r.id, r.place, r.text].every((x) => typeof x === "string") && typeof r.at === "number";
/** Every such text that isn't known to be in its file, or let go. Rejects where that can't be told. */
export async function texKept(): Promise<TexFound[]> {
  const all = await Promise.all([TEX_DB, TEX_OWN_DB].map(async (db) => ((await within<unknown[]>(db, "readonly", (st, out) => { const q = st.getAll(); q.onsuccess = () => out(q.result); })) ?? []).filter(isRow).map((row) => ({ db, row }))));
  return all.flat().filter(({ row }) => !(settledAt(row.id) >= row.at));
}
/** Of how many files; null: that can't be told. */
export const texFiles = (place?: string): Promise<number | null> => Promise.race([texKept().then((l) => new Set(l.filter((x) => place === undefined || x.row.place === place).map((x) => x.row.file)).size, () => null), new Promise<null>((ok) => setTimeout(ok, 3000, null))]);
/** Draft `id` of `file` goes, unless something was typed in it after `at`. */
export const dropTex = (db: string, file: string, id: string, at: number) => within<void>(db, "readwrite", (st) => { const q = st.get([file, id]); q.onsuccess = () => { if (q.result && !(q.result.at > at)) st.delete([file, id]); }; });
/** The person took it out of the file: noted in its place, with all it says. */
export const texDown = (db: string, file: string, id: string) => within<boolean>(db, "readwrite", (st, out) => { const q = st.get([file, id]); q.onsuccess = () => { if (q.result) { st.put({ ...q.result, down: 1 }); out(true); } }; });
/** Those of a place's files go, as it's forgotten here. */
export const forgetTex = (place: string) => Promise.all([TEX_DB, TEX_OWN_DB].map((db) => within<void>(db, "readwrite", (st) => { const q = st.openCursor(); q.onsuccess = () => { const c = q.result; if (!c) return; if (c.value?.place === place) c.delete(); c.continue(); }; }).catch(() => {})));

const files = (n: number) => (n === 1 ? "a .tex file" : `${n} .tex files`), itThem = (n: number) => (n === 1 ? "it" : "them");
/** …said before it goes (null: it can't be told whether there is any); "": there is none. */
export const texSaid = (n: number | null): string => (n === null ? "This browser can't tell now whether text you typed in .tex files is only here, not saved in them." : n ? `What you typed in ${files(n)} is only in this browser, not saved in ${itThem(n)}.` : "");
/** …and that it goes. */
export const texGoes = (n: number | null): string => (n === 0 ? "" : `${texSaid(n)} ${n === null ? "Any such text goes too." : "It goes too."}`);
