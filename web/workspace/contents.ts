// Where a file of My files has its contents, and the only place that takes them out of this browser, puts them in, or lists
// a file without them (cloud-marks.ts): every change is one transaction of the entry with what it says of its contents,
// made holding the workspace's lock, and only if the entry is still as the caller saw it. (Workspace.cloudFiles() gives
// this module, loaded once a sync asks for it: no other page needs it.) What reads contents goes through
// Workspace.contents(), what saves them through write(); so contents kept encrypted later are this module's and theirs to
// know of, nobody else's. Each transaction asks whether these are still this page's to write (Workspace.own): another account
// may have come in since the lock was had. (Not what only notes when a file was used: that goes with a read.)
import type { Entry, Op, Workspace } from "./api";
import type { Placed } from "./cloud-volume";
import { EMPTIED, tokenOf, type Mark, type Marked } from "./cloud-marks";
import { inTx, req } from "./db";
import { FIRST_REV, newIdent } from "./ident";
import { kindOf, parentOf, within, TRASH } from "./paths";
import { pinOfCurrent } from "./sync-pins";
import { entriesOf, fenceCheck } from "./sync-rewrite";
import { WorkspaceError, boardRowWrite, nkeyOf, subtree, withBoard, withSync, type PlainBoardRecord } from "./api";
import { sha256Hex } from "./sha256-hex";

/** `here`; `away`: in the account's Cloud, listed here without its contents; `lost`: this browser should have them, and
 *  hasn't. (Whether there may be files that aren't listed here at all is the sync's to say: Base.over.) Never asked by reading contents and finding none: that says only that they can't be read now. */
export type Where = "here" | "away" | "lost";
export const whereIs = (e: Pick<Entry, "remote" | "cloud" | "missing">): Where => (e.remote && e.cloud ? "away" : e.missing || e.remote ? "lost" : "here");

/** Entries changed in one transaction: some hundreds take no longer than a few of their own. */
const AT_ONCE = 200;
const same = (e: Entry | undefined, m: Mark) => !!e?.cloud && e.cloud.vid === m.vid && tokenOf(e.cloud) === tokenOf(m) && e.cloud.sha === m.sha && e.cloud.as === m.as && e.cloud.out === m.out;
const changed = (e: Entry, op: string): Op => ({ t: e.updated, device: "", by: "my files", op, path: e.path, kind: e.kind });

/** When the file was last changed, as the volume says; no later than now. */
const when = (m: Pick<Mark, "mtime">, now: number) => Math.min(m.mtime ?? now, now);

/** Each of `files` listed at its path without its contents, where what is there is still what the caller saw: nothing
 *  (`now` null), or such a file with the mark `now` (its token). Whether each was, or that there is no room. */
export async function place(ws: Workspace, vid: string, files: { path: string; mark: Omit<Mark, "vid">; now: string | null }[]): Promise<Placed[]> {
  const out: Placed[] = [], known = new Map<string, number>();
  for (let i = 0; i < files.length; i += AT_ONCE) {
    const some = files.slice(i, i + AT_ONCE);
    out.push(...(await placeSome(ws, vid, some, i + AT_ONCE < files.length, known).catch(async (e) => {
      if (!(e instanceof WorkspaceError && e.code === "exists")) throw e;
      // (a name that is taken, or looks the same as one that is: that one alone isn't placed)
      if (some.length === 1) return [false];
      const each: Placed[] = [];
      known.clear();
      for (const f of some) each.push(...(await place(ws, vid, [f])));
      return each;
    })));
  }
  return out;
}
/** How many entries are only listed where `most` fit: some places are left to the person, for new files, and Trash. */
const listMost = (most: number) => most - Math.max(1, Math.floor(most / 100));
/** Counted once for all the files of one call, with those listed since, but where there are nearly as many as fit: to count
 *  the entries takes longer the more there are. */
const NEARLY = 1000;
async function placeSome(ws: Workspace, vid: string, files: { path: string; mark: Omit<Mark, "vid">; now: string | null }[], more = false, known = new Map<string, number>()): Promise<Placed[]> {
  return ws.locked(async () => {
    const told: Op[] = [];
    const done = await inTx(ws.ws, withSync("entries", "ops"), "readwrite", async (tx) => {
      const ev = await fenceCheck(tx, files.map((f) => f.path)), st = tx.objectStore("entries"), t = Date.now();
      ws.own();
      const maxEntries = listMost(ws.limits.maxEntries), maxFolderEntries = listMost(ws.limits.maxFolderEntries);
      const folders = new Set<string>(["/"]), full = new Map<string, number>(), counted = new Set<string>();
      let total: number | null = null;
      // (what was counted for those before these, unless so near to full that what the person made since matters)
      const lately = (what: string, most: number) => { const n = known.get(what); return n !== undefined && n + NEARLY < most ? n : undefined; };
      // (one more in `up`)
      const more = (up: string) => { if (total !== null) total++; if (full.has(up)) full.set(up, full.get(up)! + 1); };
      const inside = async (folder: string) => ((await req(st.getAllKeys(subtree(folder)))) as string[]).filter((k) => k.indexOf("/", folder === "/" ? 1 : folder.length + 1) === -1).length;
      // (whether there is no room for one more in `folder`, `n` in all)
      const lacks = async (folder: string, n: number): Promise<"full" | "all" | null> => {
        total ??= lately("", maxEntries) ?? (await ev.count());
        if (total + n > maxEntries) return "all";
        if (!full.has(folder)) full.set(folder, lately(folder, maxFolderEntries) ?? (folder === "/" ? total : await req(st.count(subtree(folder)))));
        // (counted with all that is in its folders until it matters)
        if (full.get(folder)! >= maxFolderEntries && !counted.has(folder)) { full.set(folder, await inside(folder)); counted.add(folder); }
        return full.get(folder)! >= maxFolderEntries ? "full" : null;
      };
      const done: Placed[] = [];
      for (const { path, mark, now } of files) {
        const e: Entry | undefined = await req(st.get(path)), cloud: Mark = { vid, ...mark };
        if (now !== null) {
          if (!e?.remote || !e.cloud || e.cloud.vid !== vid || tokenOf(e.cloud) !== now) { done.push(false); continue; }
          // (what was here last is still what a page may have read)
          const { had } = e.cloud, next: Entry = { ...e, size: mark.size, updated: when(mark, t), cloud: had === undefined ? cloud : { ...cloud, had } };
          st.put(next);
          told.push(changed(next, "write"));
          done.push(true);
          continue;
        }
        if (e) { done.push(false); continue; }
        // (each folder of its path that isn't there takes a place too, the first of them in the one above it)
        const folder = parentOf(path), make: string[] = [];
        for (let f = folder; !folders.has(f) && !(await req(st.get(f))); f = parentOf(f)) make.push(f);
        const no = await lacks(make.length ? parentOf(make.at(-1)!) : folder, make.length + 1);
        if (no) { done.push(no); continue; }
        if (!folders.has(folder)) {
          const from = told.length;
          await ws.folders(tx, folder, told);
          for (const { path: f } of told.slice(from)) more(parentOf(f));
          folders.add(folder);
        }
        await ws.lookalike(st, path);
        const kind = kindOf(path), id = newIdent(kind);
        const next: Entry = { path, kind, created: when(mark, t), updated: when(mark, t), size: mark.size, ...(kind === "file" ? { ref: path, fid: id, rev: 0, migrated: true } : { ref: id }), ident: id, nkey: nkeyOf(path), remote: true, cloud };
        st.put(next);
        more(folder);
        told.push(changed(next, "adopt"));
        done.push(true);
      }
      if (total !== null) known.set("", total);
      for (const [f, n] of full) known.set(f, n);
      return done;
    });
    ws.tell({ ops: told });
    return done;
  }, undefined, { quiet: more });
}

/** Whether `folder` (null: the workspace) holds about as many entries as are listed in one: so near to it that a look for
 *  more isn't worth it (one in a hundred).
 *  One that isn't there: whether the folder it would be made in does. */
export async function isFull(ws: Workspace, folder: string | null): Promise<boolean> {
  const { maxEntries, maxFolderEntries } = ws.limits;
  while (folder !== null && folder !== "/" && !(await ws.stat(folder))) folder = parentOf(folder);
  const n = folder === null ? await inTx(ws.ws, ["entries", "meta"], "readonly", async (tx) => (await entriesOf(tx)).count()) : (await ws.list(folder, { trash: true }).catch(() => [])).length;
  const most = folder === null ? maxEntries : maxFolderEntries;
  return n >= listMost(most) - Math.floor(most / 100);
}

/** The entry `id` is now, in Trash too. */
export const byIdent = (ws: Workspace, id: string): Promise<Entry | undefined> => inTx(ws.ws, ["entries", "meta"], "readonly", async (tx) => (await entriesOf(tx)).byIdent(id));

/** The marks of the entries that are gone from Trash too, and that the volume may still have (EMPTIED). */
export const emptied = (ws: Workspace): Promise<Marked[]> => inTx(ws.ws, "meta", "readonly", (tx) => req(tx.objectStore("meta").getAll(IDBKeyRange.bound(EMPTIED, EMPTIED + "\uffff"))));

/** The mark of each of these entries, wherever it is by now, if it is still the one given: another, or (null) none any
 *  more, which only one whose contents are here can have. Whether each was changed. (Of one gone from Trash too only its
 *  mark is left: that goes once it stands for nothing in the volume.) */
export async function mark(ws: Workspace, changes: { was: Marked; mark: Mark | null }[]): Promise<boolean[]> {
  const out: boolean[] = [];
  for (let i = 0; i < changes.length; i += AT_ONCE) out.push(...(await ws.locked(() => inTx(ws.ws, ["entries", "meta"], "readwrite", async (tx) => {
    const ev = await entriesOf(tx), st = tx.objectStore("entries"), meta = tx.objectStore("meta"), found: [Entry, Mark | null][] = [], done: boolean[] = [];
    for (const { was, mark } of changes.slice(i, i + AT_ONCE)) {
      const e = await ev.byIdent(was.id), left: Marked | undefined = e ? undefined : await req(meta.get(EMPTIED + was.id));
      if (left) {
        const is = same({ cloud: left.mark } as Entry, was.mark);
        if (is && mark && !mark.out) meta.put({ ...left, mark } satisfies Marked, EMPTIED + was.id);
        else if (is) meta.delete(EMPTIED + was.id);
        done.push(is);
        continue;
      }
      const is = !!e && same(e, was.mark) && (!!mark || !e.remote);
      if (is) found.push([e!, mark]);
      done.push(is);
    }
    await fenceCheck(tx, found.map(([e]) => e.path));
    ws.own();
    for (const [e, mark] of found) {
      const { cloud: _, ...rest } = e;
      st.put(mark ? { ...rest, cloud: mark } : rest);
    }
    return done;
  }))));
  return out;
}

/** Each of these entries goes, if it is still the one listed without its contents, with the mark `now`: there is nothing of
 *  it to keep in Trash, and its old versions here go with it. Whether each did. */
export async function unlist(ws: Workspace, vid: string, files: { path: string; now: string }[]): Promise<boolean[]> {
  const out: boolean[] = [];
  for (let i = 0; i < files.length; i += AT_ONCE) {
    const some = files.slice(i, i + AT_ONCE), told: Op[] = [], gone: Entry[] = [];
    await ws.locked(async () => {
      out.push(...(await inTx(ws.ws, ["entries", "meta"], "readwrite", async (tx) => {
        await fenceCheck(tx, some.map((f) => f.path));
        ws.own();
        const st = tx.objectStore("entries"), done: boolean[] = [];
        for (const { path, now } of some) {
          const e: Entry | undefined = await req(st.get(path)), is = !!e?.remote && !!e.cloud && !within(path, TRASH) && e.cloud.vid === vid && tokenOf(e.cloud) === now;
          if (is) { st.delete(path); told.push(changed(e!, "forget")); gone.push(e!); }
          done.push(is);
        }
        return done;
      })));
      const old = await withHistory(ws, gone);
      if (old.length) await ws.dropContents(old);
      ws.tell({ ops: told });
    });
  }
  return out;
}

/** Those of these files that are data files with old versions here. */
async function withHistory(ws: Workspace, files: Entry[]): Promise<Entry[]> {
  const some = files.filter((e) => e.kind === "file" && e.fid);
  return some.length ? inTx(ws.ws, "versions", "readonly", async (tx) => {
    const by = tx.objectStore("versions").index("byFile"), n = await Promise.all(some.map((e) => req(by.count(IDBKeyRange.bound([e.fid, -Infinity], [e.fid, Infinity])))));
    return some.filter((_, i) => n[i]);
  }) : [];
}

/** A file that another sync (the notebook page's, ended here) listed without its contents, which never came, gives its name
 *  up: there is nothing of it to keep in Trash. Whether it did. (The caller looked whether its contents are here; an older
 *  version of a data file that is here still keeps its entry.) */
export async function unname(ws: Workspace, path: string, id: string): Promise<boolean> {
  return ws.locked(async () => {
    // (a notebook's or a board's contents, come since it was looked at: more than a name)
    const at = await ws.stat(path);
    if (at?.ref && (at.kind === "notebook" || at.kind === "board")) {
      const here = await ws.contentIds();
      // (or, for a notebook, it can't be known)
      if (here[at.kind].has(at.ref) || (here.unread && at.kind === "notebook")) return false;
    }
    const gone = await inTx(ws.ws, ["entries", "meta", "fileBytes"], "readwrite", async (tx) => {
      await fenceCheck(tx, [path]);
      const st = tx.objectStore("entries"), e: Entry | undefined = await req(st.get(path));
      if (e?.kind === "file" && e.fid && (await req(tx.objectStore("fileBytes").getKey(e.fid))) !== undefined) return null;
      if (!e?.remote || e.cloud || e.kind === "folder" || within(path, TRASH) || (e.ident ?? e.fid ?? e.ref) !== id) return null;
      st.delete(path);
      return e;
    });
    if (gone) ws.tell({ ops: [changed(gone, "forget")] });
    return !!gone;
  });
}

/** The contents of each of these data files go from this browser, if they are still these (SHA-256), and nothing but the
 *  volume is to have them yet; the file stays listed, with this mark. One used at `since` or later stays, and one kept on
 *  this device by now. Whether each went. (Its versions here stay.) */
export async function letGo(ws: Workspace, vid: string, files: { path: string; sha: string; mark: Pick<Mark, "at" | "v"> }[], since = Infinity): Promise<boolean[]> {
  const out: boolean[] = [];
  for (let i = 0; i < files.length; i += AT_ONCE) {
    const some = files.slice(i, i + AT_ONCE), told: Op[] = [];
    await ws.locked(async () => {
      out.push(...(await inTx(ws.ws, ["entries", "fileBytes", "meta", "pins"], "readwrite", async (tx) => {
        await fenceCheck(tx, some.map((f) => f.path));
        ws.own();
        const st = tx.objectStore("entries"), done: boolean[] = [], keeps = new Map<string, boolean>([["/", false]]);
        const kept = async (p: string): Promise<boolean> => { if (!keeps.has(p)) keeps.set(p, !!((await req(st.get(p))) as Entry | undefined)?.keep || (await kept(parentOf(p)))); return keeps.get(p)!; };
        const usedSince = async (id: string) => Number(await req(tx.objectStore("meta").get(USED + id))) >= since;
        for (const { path, sha, mark } of some) {
          const e: Entry | undefined = await req(st.get(path));
          const is = !!e && e.kind === "file" && !!e.migrated && e.blob === undefined && !!e.fid && e.sha256 === sha && !e.remote && !e.missing && !e.cloud && !e.trashed && !within(path, TRASH) && !(await pinOfCurrent(tx, e.fid, sha)) && !(await kept(path)) && !(e.ident && (await usedSince(e.ident)));
          if (is) {
            const { sha256: _, ...rest } = e, next: Entry = { ...rest, remote: true, cloud: { vid, ...mark, size: e.size ?? 0, had: sha } };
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

/** The old versions here of these data files go, which are only listed. (One that is another by now keeps its own.) */
export async function dropHistory(ws: Workspace, files: Entry[]): Promise<void> {
  for (const e of await withHistory(ws, files)) await ws.dropVersions(e.path, { expect: { fid: e.fid! } }).catch((x) => { if (!(x instanceof WorkspaceError && ["conflict", "missing"].includes(x.code))) throw x; });
}

/** A document's contents as this browser keeps them: `content`, and the text it writes of a record of them (what a sync
 *  would send). */
export type Doc = { content: unknown; text: (record: unknown) => Uint8Array };

/** `bytes`, read from the volume for the file `id` when it had the mark `was`, are its contents here from now on, if it
 *  still has that mark, wherever it is by now, in Trash too. Whether they are. The mark stays, with what they are, until the
 *  sync has them in its record. `doc`: a notebook's or a board's, read from those bytes. */
export async function install(ws: Workspace, id: string, was: Mark, given: Uint8Array, doc?: Doc): Promise<boolean> {
  if (given.length > ws.limits.maxFileBytes) throw new WorkspaceError("limit", `a file is at most ${ws.limits.maxFileBytes} bytes`);
  // (its own copy: what the caller does with the buffer meanwhile isn't the file's)
  const bytes = given.slice(), sha = await sha256Hex(bytes);
  return ws.locked(async () => {
    const find = async (tx: IDBTransaction): Promise<Entry | null> => {
      const e = await (await entriesOf(tx)).byIdent(id);
      if (!e?.remote || !e.cloud || e.cloud.vid !== was.vid || tokenOf(e.cloud) !== tokenOf(was) || (e.kind === "file" ? !e.fid || doc : !e.ref || !doc)) return null;
      await fenceCheck(tx, [e.path]);
      ws.own();
      return e;
    };
    const { remote: _r, cloud: _c, size: _s, ...found } = (await inTx(ws.ws, ["entries", "meta"], "readonly", find)) ?? {} as Entry;
    if (!found.path) return false;
    // (a document's record first, then its entry: a page closed in between leaves a record that nothing reads, for the entry
    //  still says that the contents aren't here, and the next fetch writes it again)
    let mode: string | undefined, as: string | undefined;
    const text = async (record: unknown) => { const x = await sha256Hex(doc!.text(record)); if (x !== sha) as = x; };
    if (found.kind === "notebook") {
      if ((await ws.contents(found)) !== undefined) await ws.deleteNotebook(found.ref!);
      mode = await ws.keepNotebook(found.ref!, found.path, doc!.content);
      await text(await ws.contents(found));
    } else if (found.kind === "board") {
      ws.checkBoard(doc!.content);
      mode = (doc!.content as { mode?: string }).mode ?? "python";
      await text({ doc: doc!.content });
    }
    const next = await inTx(ws.ws, found.kind === "board" ? withBoard("meta") : ["entries", "fileBytes", "meta"], "readwrite", async (tx) => {
      const e = await find(tx);
      if (!e) return null;
      const { remote: _, size: __, ...rest } = e, { had, ...mark } = e.cloud!, cloud: Mark = { ...mark, sha, ...(as ? { as } : {}) };
      // (what was let go of here, back as it was: a page that has it open since before saves on)
      const next: Entry = e.kind === "file" ? { ...rest, sha256: sha, size: bytes.length, rev: (e.rev ?? 0) + (had === sha ? 0 : 1), cloud } : { ...rest, mode, cloud };
      tx.objectStore("entries").put(next);
      if (e.kind === "file") tx.objectStore("fileBytes").put(bytes, e.fid);
      if (e.kind === "board") await boardRowWrite(tx, e.ref!, { id: e.ref!, doc: doc!.content, rev: FIRST_REV, updated: e.updated } satisfies PlainBoardRecord, FIRST_REV);
      return next;
    });
    if (next) ws.tell({ ops: [changed(next, "write")] });
    return next !== null;
  });
}

// ---- which files stay: "Keep on this device" (Entry.keep, on a file or a folder: this device's alone, a rename takes it
//      along), and when each was last used here (my-files-room.ts)

/** Keep `path`, and what is in it, on this device, or no more. */
export async function keep(ws: Workspace, path: string, on: boolean): Promise<void> {
  const by = await keptBy(ws, path);
  if (by !== null && by !== path && !on) throw new WorkspaceError("invalid", `kept with ${by}: stop keeping that`);
  await ws.locked(async () => {
    const op = await inTx(ws.ws, ["entries", "meta"], "readwrite", async (tx) => {
      await fenceCheck(tx, [path]);
      const st = tx.objectStore("entries"), e: Entry | undefined = await req(st.get(path));
      if (!e || within(path, TRASH)) throw new WorkspaceError("missing", `${path} isn't there any more`);
      ws.own();
      const { keep: _, ...rest } = e, next: Entry = on ? { ...rest, keep: true } : rest;
      st.put(next);
      return changed(next, "keep");
    });
    ws.tell({ ops: [op] });
  });
}
/** What keeps `path` on this device: itself, or a folder it is in; null: nothing does. */
export async function keptBy(ws: Workspace, path: string): Promise<string | null> {
  for (let p = path; p !== "/"; p = parentOf(p)) if ((await ws.stat(p))?.keep) return p;
  return null;
}

const USED = "myfiles:used:", usedRange = () => IDBKeyRange.bound(USED, USED + "\uffff");
/** Record a use of a file whose contents are kept elsewhere. */
export const used = (ws: Workspace, id: string, t: number): Promise<void> =>
  inTx(ws.ws, "meta", "readwrite", async (tx) => { tx.objectStore("meta").put(t, USED + id); });
/** Read the bytes and record the use together. Even a tab that already chose the file checks this record
 *  in the transaction that lets go of it. */
export const readUsed = (ws: Workspace, fid: string, id: string): Promise<Uint8Array | undefined> =>
  inTx(ws.ws, ["fileBytes", "meta"], "readwrite", async (tx) => {
    const bytes = await req(tx.objectStore("fileBytes").get(fid));
    if (bytes !== undefined) tx.objectStore("meta").put(Date.now(), USED + id);
    return bytes;
  });
/** When each file was used, by its identity; what is noted of files that aren't `here` any more goes. */
export const usedAt = (ws: Workspace, here: ReadonlySet<string>): Promise<Map<string, number>> => inTx(ws.ws, "meta", "readwrite", async (tx) => {
  const st = tx.objectStore("meta"), [keys, at] = await Promise.all([req(st.getAllKeys(usedRange())), req(st.getAll(usedRange()))]), out = new Map<string, number>();
  keys.forEach((k, i) => { const id = String(k).slice(USED.length); if (here.has(id)) out.set(id, Number(at[i]) || 0); else st.delete(k); });
  return out;
});
