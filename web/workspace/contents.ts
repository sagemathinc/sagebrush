// Where a file of My files has its contents, and the only place that takes them out of this browser, puts them in, or lists
// a file without them (cloud-marks.ts): every change is one transaction of the entry with what it says of its contents,
// made holding the workspace's lock, and only if the entry is still as the caller saw it. (Workspace.cloudFiles() gives
// this module, loaded once a sync asks for it: no other page needs it.) What reads contents goes through
// Workspace.contents(), what saves them through write(); so contents kept encrypted later are this module's and theirs to
// know of, nobody else's.
import type { Entry, Op, Workspace } from "./api";
import { tokenOf, type Mark, type Marked } from "./cloud-marks";
import { inTx, req } from "./db";
import { newIdent } from "./ident";
import { kindOf, parentOf, within, TRASH } from "./paths";
import { pinOfCurrent } from "./sync-pins";
import { entriesOf, fenceCheck } from "./sync-rewrite";
import { WorkspaceError, nkeyOf, subtree, withSync } from "./api";
import { sha256Hex } from "./sha256-hex";

/** `here`; `away`: in the account's Cloud, listed here without its contents; `lost`: this browser should have them, and
 *  hasn't. Never asked by reading contents and finding none: that says only that they can't be read now. */
export type Where = "here" | "away" | "lost";
export const whereIs = (e: Pick<Entry, "remote" | "cloud" | "missing">): Where => (e.remote && e.cloud ? "away" : e.missing || e.remote ? "lost" : "here");

/** Entries changed in one transaction: some hundreds take no longer than a few of their own. */
const AT_ONCE = 200;
const same = (e: Entry | undefined, m: Mark) => !!e?.cloud && e.cloud.vid === m.vid && tokenOf(e.cloud) === tokenOf(m) && e.cloud.sha === m.sha && e.cloud.out === m.out;
const changed = (e: Entry, op: string): Op => ({ t: e.updated, device: "", by: "my files", op, path: e.path, kind: e.kind });

/** Each of `files` listed at its path without its contents, where what is there is still what the caller saw: nothing
 *  (`now` null), or such a file with the mark `now` (its token). Whether each was. */
export async function place(ws: Workspace, vid: string, files: { path: string; mark: Omit<Mark, "vid">; now: string | null }[]): Promise<boolean[]> {
  const out: boolean[] = [];
  for (let i = 0; i < files.length; i += AT_ONCE) {
    const some = files.slice(i, i + AT_ONCE);
    out.push(...(await placeSome(ws, vid, some).catch(async (e) => {
      if (!(e instanceof WorkspaceError && e.code === "exists")) throw e;
      // (a name that is taken, or looks the same as one that is: that one alone isn't placed)
      if (some.length === 1) return [false];
      const each: boolean[] = [];
      for (const f of some) each.push(...(await place(ws, vid, [f])));
      return each;
    })));
  }
  return out;
}
async function placeSome(ws: Workspace, vid: string, files: { path: string; mark: Omit<Mark, "vid">; now: string | null }[]): Promise<boolean[]> {
  return ws.locked(async () => {
    const told: Op[] = [];
    const done = await inTx(ws.ws, withSync("entries", "ops"), "readwrite", async (tx) => {
      const ev = await fenceCheck(tx, files.map((f) => f.path)), st = tx.objectStore("entries"), t = Date.now();
      const folders = new Set<string>(["/"]), full = new Map<string, number>(), { maxEntries, maxFolderEntries } = ws.limits;
      let total: number | null = null;
      // (the folders made for a file count too, as they're made)
      const made = async (folder: string) => {
        const from = told.length;
        await ws.folders(tx, folder, told);
        for (const { path } of told.slice(from)) {
          if (total !== null) total++;
          const up = parentOf(path);
          if (full.has(up)) full.set(up, full.get(up)! + 1);
        }
      };
      const inside = async (folder: string) => ((await req(st.getAllKeys(subtree(folder)))) as string[]).filter((k) => k.indexOf("/", folder === "/" ? 1 : folder.length + 1) === -1).length;
      const room = async (folder: string) => {
        total ??= await ev.count();
        if (++total > maxEntries) throw new WorkspaceError("limit", `a workspace holds at most ${maxEntries} entries`);
        if (!full.has(folder)) {
          let n = folder === "/" ? total : await req(st.count(subtree(folder)));
          if (n + files.length > maxFolderEntries) n = await inside(folder);
          full.set(folder, n);
        }
        full.set(folder, full.get(folder)! + 1);
        if (full.get(folder)! > maxFolderEntries) full.set(folder, 1 + (await inside(folder))); // (counted by the subtree until here)
        if (full.get(folder)! > maxFolderEntries) throw new WorkspaceError("limit", `a folder holds at most ${maxFolderEntries} entries: ${folder} is full`, { folderFull: folder });
      };
      const done: boolean[] = [];
      for (const { path, mark, now } of files) {
        const e: Entry | undefined = await req(st.get(path)), cloud: Mark = { vid, ...mark };
        if (now !== null) {
          if (!e?.remote || !e.cloud || e.cloud.vid !== vid || tokenOf(e.cloud) !== now) { done.push(false); continue; }
          const next: Entry = { ...e, size: mark.size, updated: t, cloud };
          st.put(next);
          told.push(changed(next, "write"));
          done.push(true);
          continue;
        }
        if (e) { done.push(false); continue; }
        const folder = parentOf(path);
        if (!folders.has(folder)) { await made(folder); folders.add(folder); }
        await ws.lookalike(st, path);
        await room(folder);
        const kind = kindOf(path), id = newIdent(kind);
        const next: Entry = { path, kind, created: t, updated: t, size: mark.size, ...(kind === "file" ? { ref: path, fid: id, rev: 0, migrated: true } : { ref: id }), ident: id, nkey: nkeyOf(path), remote: true, cloud };
        st.put(next);
        told.push(changed(next, "adopt"));
        done.push(true);
      }
      return done;
    });
    ws.tell({ ops: told });
    return done;
  });
}

/** The mark of each of these entries, wherever it is by now, if it is still the one given: another, or (null) none any
 *  more, which only one whose contents are here can have. Whether each was changed. */
export async function mark(ws: Workspace, changes: { was: Marked; mark: Mark | null }[]): Promise<boolean[]> {
  const out: boolean[] = [];
  for (let i = 0; i < changes.length; i += AT_ONCE) out.push(...(await ws.locked(() => inTx(ws.ws, ["entries", "meta"], "readwrite", async (tx) => {
    const ev = await entriesOf(tx), st = tx.objectStore("entries"), found: [Entry, Mark | null][] = [], done: boolean[] = [];
    for (const { was, mark } of changes.slice(i, i + AT_ONCE)) {
      const e = await ev.byIdent(was.id);
      const is = !!e && same(e, was.mark) && (!!mark || !e.remote);
      if (is) found.push([e!, mark]);
      done.push(is);
    }
    await fenceCheck(tx, found.map(([e]) => e.path));
    for (const [e, mark] of found) {
      const { cloud: _, ...rest } = e;
      st.put(mark ? { ...rest, cloud: mark } : rest);
    }
    return done;
  }))));
  return out;
}

/** Each of these entries goes, if it is still the one listed without its contents, with the mark `now`: there is nothing of
 *  it to keep in Trash. Whether each did. */
export async function unlist(ws: Workspace, vid: string, files: { path: string; now: string }[]): Promise<boolean[]> {
  const out: boolean[] = [];
  for (let i = 0; i < files.length; i += AT_ONCE) {
    const some = files.slice(i, i + AT_ONCE), told: Op[] = [];
    await ws.locked(async () => {
      out.push(...(await inTx(ws.ws, ["entries", "meta"], "readwrite", async (tx) => {
        await fenceCheck(tx, some.map((f) => f.path));
        const st = tx.objectStore("entries"), done: boolean[] = [];
        for (const { path, now } of some) {
          const e: Entry | undefined = await req(st.get(path)), is = !!e?.remote && !!e.cloud && !within(path, TRASH) && e.cloud.vid === vid && tokenOf(e.cloud) === now;
          if (is) { st.delete(path); told.push(changed(e!, "forget")); }
          done.push(is);
        }
        return done;
      })));
      ws.tell({ ops: told });
    });
  }
  return out;
}

/** The contents of each of these data files go from this browser, if they are still these (SHA-256), and nothing but the
 *  volume is to have them yet; the file stays listed, with this mark. Whether each went. (Its versions here stay.) */
export async function letGo(ws: Workspace, vid: string, files: { path: string; sha: string; mark: Pick<Mark, "at" | "v"> }[]): Promise<boolean[]> {
  const out: boolean[] = [];
  for (let i = 0; i < files.length; i += AT_ONCE) {
    const some = files.slice(i, i + AT_ONCE), told: Op[] = [];
    await ws.locked(async () => {
      out.push(...(await inTx(ws.ws, ["entries", "fileBytes", "meta", "pins"], "readwrite", async (tx) => {
        await fenceCheck(tx, some.map((f) => f.path));
        const st = tx.objectStore("entries"), done: boolean[] = [];
        for (const { path, sha, mark } of some) {
          const e: Entry | undefined = await req(st.get(path));
          const is = !!e && e.kind === "file" && !!e.migrated && e.blob === undefined && !!e.fid && e.sha256 === sha && !e.remote && !e.missing && !e.cloud && !e.trashed && !within(path, TRASH) && !(await pinOfCurrent(tx, e.fid, sha));
          if (is) {
            const { sha256: _, ...rest } = e, next: Entry = { ...rest, remote: true, cloud: { vid, ...mark, size: e.size ?? 0 } };
            tx.objectStore("fileBytes").delete(e.fid!);
            st.put(next);
            told.push(changed(next, "let-go"));
          }
          done.push(is);
        }
        return done;
      })));
      ws.tell({ ops: told });
    });
  }
  return out;
}

/** `bytes`, read from the volume for the data file `id` when it had the mark `was`, are its contents here from now on, if it
 *  still has that mark, wherever it is by now, in Trash too. Whether they are. The mark stays, with what they are, until the
 *  sync has them in its record. */
export async function install(ws: Workspace, id: string, was: Mark, given: Uint8Array): Promise<boolean> {
  if (given.length > ws.limits.maxFileBytes) throw new WorkspaceError("limit", `a file is at most ${ws.limits.maxFileBytes} bytes`);
  // (its own copy: what the caller does with the buffer meanwhile isn't the file's)
  const bytes = given.slice(), sha256 = await sha256Hex(bytes);
  return ws.locked(async () => {
    const next = await inTx(ws.ws, ["entries", "fileBytes", "meta"], "readwrite", async (tx): Promise<Entry | null> => {
      const e = await (await entriesOf(tx)).byIdent(id);
      if (!e || e.kind !== "file" || !e.remote || !e.fid || !e.cloud || e.cloud.vid !== was.vid || tokenOf(e.cloud) !== tokenOf(was)) return null;
      await fenceCheck(tx, [e.path]);
      const { remote: _, ...rest } = e, next: Entry = { ...rest, sha256, size: bytes.length, rev: (e.rev ?? 0) + 1, cloud: { ...e.cloud, sha: sha256 } };
      tx.objectStore("fileBytes").put(bytes, e.fid);
      tx.objectStore("entries").put(next);
      return next;
    });
    if (next) ws.tell({ ops: [changed(next, "write")] });
    return next !== null;
  });
}
