// The R2 bucket API on a local directory, for development and tests only (a
// production server uses an S3-compatible service, r2-s3.ts).  The same
// contract tests run against both; differences are listed here.
//
// Layout: <dir>/index.sqlite (WAL, synchronous=FULL) maps each key to its
// metadata and its data file <dir>/data/<id>.  A put writes a new data file
// (temp name, fsync, rename, directory fsync) and only then commits its index
// row, so a crash leaves at most an unreferenced data file, which sweep()
// removes; a key always names complete bytes.  Keys are ordered by their
// UTF-8 bytes, as in R2 and S3.
//
// Differences from R2: list cursors are the last key returned (not opaque to a
// reader who looks); ETags are the MD5 of the bytes, as for R2's single-part
// uploads.

import { Database } from "bun:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { DiskPoisoned, emptyLog, gate, indexLost, openDatabase } from "./disk-gate";
import { writeAll } from "./write-all";
import {
  PortableR2Object,
  PortableR2ObjectBody,
  R2ChecksumError,
  bodyBytes,
  resolveRange,
  type PortableR2Bucket,
  type PortableR2Objects,
  type R2Conditional,
  type R2GetOptions,
  type R2ListOptions,
  type R2PutOptions,
} from "./r2";

type Row = { key: string; id: string; size: number; etag: string; uploaded: number; http: string; custom: string; sha256?: string | null };

/**
 * Every filesystem operation of a site's bucket, through the site's disk gate (disk-gate.ts): a mutation arms the
 * record first, and any failure once it has begun stops the site (what it left on disk is unknown); a read is refused
 * once the site has stopped, and a disk error in it stops the site.  `op` names it for the gate's test seam.
 */
function onDisk<T>(op: string, mutation: boolean, f: () => T): T {
  const g = gate();
  if (!g) return f();
  if (mutation) g.enter("bucket", op);
  else {
    if (g.poisoned) throw new DiskPoisoned(g.reason);
    try {
      g.hooks.fault?.("bucket", op);
    } catch (e) {
      throw g.observe(e);
    }
  }
  try {
    return f();
  } catch (e) {
    throw mutation ? g.poison(`a bucket ${op} failed: ${(e as Error).message}`, e) : g.observe(e);
  }
}

/** What a failed read of the file the index names says of the site.  It is the disk's, whatever the error, and stops it;
 * only a limit of this process's (too many files open, no memory) fails the one read */
function readFailed(key: string, e: unknown): unknown {
  const g = gate();
  if (!g || e instanceof DiskPoisoned || /^(EMFILE|ENFILE|ENOMEM)$/.test(String((e as { code?: unknown } | null | undefined)?.code))) return e;
  // (a stream may fail with no reason at all)
  return g.poison(`a bucket read (${key}) failed: ${(e as Error | null | undefined)?.message ?? String(e)}`, e);
}
const notItsSize = (length: number, has: string) => new Error(`${length} bytes were stored, and its file has ${has}: it is damaged`);

/** An object's bytes as they are read: refused once the site has stopped, and any read error stops it, as do more or
 * fewer bytes than `length`, or a file that isn't its size any more (`sized` throws) when the last of them is read.  Only the read itself: handing its bytes on can fail for the reader's reasons (it left),
 * and those are never the disk's */
export function guardedBody(key: string, s: ReadableStream<Uint8Array>, length?: number, sized: () => void = () => {}): ReadableStream<Uint8Array> {
  const g = gate();
  if (!g) return s;
  const r = s.getReader();
  let left = false, n = 0;
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      let x: Awaited<ReturnType<typeof r.read>>;
      try {
        if (g.poisoned) throw new DiskPoisoned(g.reason);
        g.hooks.fault?.("bucket", `read ${key}`);
        x = await r.read();
        // (again after the read: another read may have stopped the site while this one waited on the disk, and its
        // bytes are then not served)
        if (g.poisoned) throw new DiskPoisoned(g.reason);
      } catch (e) {
        const err = readFailed(key, e);
        r.cancel().catch(() => {});
        c.error(err);
        return;
      }
      // (the reader left while this read was on its way: the stream is closed, and takes nothing more)
      if (left) return;
      // (the file was cut or grew since it was opened)
      n += x.value?.byteLength ?? 0;
      if (length !== undefined && (x.done ? n !== length : n > length)) {
        r.cancel().catch(() => {});
        c.error(readFailed(key, notItsSize(length, x.done ? `${n}` : "more")));
        return;
      }
      // (before the last bytes go out: a reader who has as many as it was told of may not look further)
      if (length !== undefined && n === length) {
        try {
          sized();
        } catch (e) {
          r.cancel().catch(() => {});
          c.error(readFailed(key, e));
          return;
        }
      }
      if (x.done) c.close();
      else c.enqueue(x.value);
    },
    cancel(reason) {
      left = true;
      return r.cancel(reason);
    },
  });
}

function fsyncDir(dir: string): void {
  const fd = openSync(dir, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

export class PortableDiskBucket implements PortableR2Bucket {
  private readonly db: Database;
  private readonly data: string;
  /**
   * `readonly`: an existing bucket, sealed (seal()), opened without any write at all (a self-hosted server's engines,
   * in an install directory the service can't write): put and delete refuse.
   */
  /**
   * `deterministic` (a build, assemble.ts): each data file named from its key and its content (sha256), every object's
   * upload time the one given, so that the same puts make the same bucket, byte for byte, whatever the run.
   */
  constructor(readonly dir: string, private readonly opts: { readonly?: boolean; deterministic?: { uploaded: number } } = {}) {
    this.data = join(dir, "data");
    if (opts.readonly) {
      this.db = openDatabase(join(dir, "index.sqlite"), { readonly: true });
      this.db.run("PRAGMA query_only = ON");
      if (Number((this.db.query("PRAGMA query_only").get() as { query_only: number }).query_only) !== 1) throw new Error(`${dir}: query_only not in effect`);
      return;
    }
    const lost = onDisk("look at the index", false, () => indexLost(dir));
    if (lost) throw new Error(`${lost}. Restore the site from a backup (RUNBOOK.md)`);
    onDisk("mkdir", true, () => mkdirSync(this.data, { recursive: true }));
    this.db = openDatabase(join(dir, "index.sqlite"));
    this.db.run("PRAGMA journal_mode=WAL");
    // (as disk-gate.ts syncNew)
    onDisk("sync-new", true, () => fsyncDir(dir));
    this.db.run("PRAGMA synchronous=FULL");
    // (what is deleted is overwritten in the file, not left in its free pages: actor.ts)
    this.db.run("PRAGMA secure_delete=ON");
    {
      // (read back: a setting SQLite didn't take is refused, never assumed)
      const r = this.db.query("SELECT * FROM pragma_journal_mode(), pragma_synchronous(), pragma_secure_delete()").get() as { journal_mode: string; synchronous: number; secure_delete: number };
      if (r.journal_mode !== "wal" || Number(r.synchronous) !== 2 || Number(r.secure_delete) !== 1) throw new Error(`${dir}/index.sqlite: pragmas not in effect: ${JSON.stringify(r)}`);
    }
    this.db.run("CREATE TABLE IF NOT EXISTS objects (key BLOB PRIMARY KEY, id TEXT NOT NULL, size INTEGER NOT NULL, etag TEXT NOT NULL, uploaded INTEGER NOT NULL, http TEXT NOT NULL, custom TEXT NOT NULL, sha256 TEXT)");
    // (a bucket made before it had this column)
    const has = () => !!this.db.query("SELECT 1 FROM pragma_table_info('objects') WHERE name = 'sha256'").get();
    if (!has()) try {
      this.db.run("ALTER TABLE objects ADD COLUMN sha256 TEXT");
    } catch (e) {
      // (another process that opened it at the same moment added it)
      if (!has()) throw e;
    }
  }
  /** Done writing: the WAL checkpointed into the database and the journal back to a plain file, then closed, so the
   * bucket can be opened read-only with nothing beside index.sqlite (no -wal, no -shm) */
  seal(): void {
    if (this.opts.readonly) throw new Error("this bucket is read-only");
    this.db.run("PRAGMA wal_checkpoint(TRUNCATE)");
    this.db.run("PRAGMA journal_mode=DELETE");
    this.db.close();
  }

  private object(r: Row, range?: { offset: number; length: number }): PortableR2Object {
    return new PortableR2Object(new TextDecoder().decode(r.key as unknown as Uint8Array), r.size, r.etag, new Date(r.uploaded), JSON.parse(r.http), JSON.parse(r.custom), range, this.checked(r));
  }
  /** The SHA-256 its put was given.  Kept with its data file's name, "<id> <sha256>": an earlier release of the server
   * replaces an object and leaves this column as it was, which then says nothing of the new bytes. */
  private checked(r: Row): string | undefined {
    const [id, sha] = (r.sha256 ?? "").split(" ");
    return sha && id === r.id ? sha : undefined;
  }
  private row(key: string): Row | null {
    return this.db.query("SELECT * FROM objects WHERE key = ?").get(new TextEncoder().encode(key)) as Row | null;
  }
  /** Whether an object (or its absence) meets R2's preconditions. */
  private meets(r: Row | null, c?: R2Conditional): boolean {
    if (!c) return true;
    const etag = r?.etag;
    const norm = (e: string) => e.replace(/^"|"$/g, "");
    if (c.etagMatches !== undefined && !(r && (c.etagMatches === "*" || norm(c.etagMatches) === etag))) return false;
    if (c.etagDoesNotMatch !== undefined && r && (c.etagDoesNotMatch === "*" || norm(c.etagDoesNotMatch) === etag)) return false;
    if (c.uploadedBefore && r && !(r.uploaded < c.uploadedBefore.getTime())) return false;
    if (c.uploadedAfter && r && !(r.uploaded > c.uploadedAfter.getTime())) return false;
    return true;
  }

  async put(key: string, body: Parameters<PortableR2Bucket["put"]>[1], opts: R2PutOptions = {}): Promise<PortableR2Object | null> {
    if (this.opts.readonly) throw new Error("this bucket is read-only");
    const bytes = await bodyBytes(body);
    if (opts.sha256 !== undefined && opts.sha256.toLowerCase() !== createHash("sha256").update(bytes).digest("hex")) throw new R2ChecksumError(key);
    const etag = createHash("md5").update(bytes).digest("hex");
    if (opts.md5 !== undefined && opts.md5.toLowerCase() !== etag) throw new R2ChecksumError(key);
    if (!this.meets(this.row(key), opts.onlyIf)) return null;
    const id = this.opts.deterministic
      ? createHash("sha256").update(key).update("\0").update(createHash("sha256").update(bytes).digest("hex")).digest("hex").slice(0, 32)
      : randomBytes(16).toString("hex");
    const tmp = join(this.data, `${id}.tmp`);
    // (the site's gate armed first; any error writing the bytes or making them durable is the disk's: the site stops)
    onDisk(`write ${key}`, true, () => {
      const fd = openSync(tmp, "w");
      try {
        writeAll(fd, bytes);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      renameSync(tmp, join(this.data, id));
      fsyncDir(this.data);
    });
    const uploaded = this.opts.deterministic?.uploaded ?? Date.now();
    const http = JSON.stringify(opts.httpMetadata ?? {}), custom = JSON.stringify(opts.customMetadata ?? {}), sha256 = opts.sha256?.toLowerCase();
    const k = new TextEncoder().encode(key);
    const old = this.db.transaction(() => {
      // (the precondition again, in the transaction that replaces the row)
      const prev = this.db.query("SELECT * FROM objects WHERE key = ?").get(k) as Row | null;
      if (!this.meets(prev, opts.onlyIf)) return false;
      this.db.query("INSERT INTO objects (key, id, size, etag, uploaded, http, custom, sha256) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET id = excluded.id, size = excluded.size, etag = excluded.etag, uploaded = excluded.uploaded, http = excluded.http, custom = excluded.custom, sha256 = excluded.sha256").run(k, id, bytes.byteLength, etag, uploaded, http, custom, sha256 === undefined ? null : `${id} ${sha256}`);
      return prev?.id ?? null;
    })();
    if (old === false) {
      onDisk(`unlink-unmet ${key}`, true, () => unlinkSync(join(this.data, id)));
      return null;
    }
    // (the file just written is never the one removed: a deterministic name repeats when the same bytes are put again)
    if (old && old !== id) onDisk(`rm-old ${key}`, true, () => rmSync(join(this.data, old), { force: true }));
    return new PortableR2Object(key, bytes.byteLength, etag, new Date(uploaded), { ...(opts.httpMetadata ?? {}) }, { ...(opts.customMetadata ?? {}) }, undefined, sha256);
  }

  async get(key: string, opts: R2GetOptions = {}): Promise<PortableR2ObjectBody | PortableR2Object | null> {
    const r = this.row(key);
    if (!r) return null;
    if (!this.meets(r, opts.onlyIf)) return this.object(r);
    if (opts.range) {
      if ((opts.range.offset ?? 0) > r.size) throw new Error(`get: range outside ${key} (InvalidRange)`);
      const rg = resolveRange(opts.range, r.size);
      return new PortableR2ObjectBody(this.object(r, rg), this.body(key, r, rg));
    }
    return new PortableR2ObjectBody(this.object(r), this.body(key, r));
  }
  /** The bytes of `r`'s file, which must be there at the size stored: a damaged file is never served, not even its good
   * part.  (All of it before get() returns, so no delete comes between the row and the file's opening.) */
  private body(key: string, r: Row, rg?: { offset: number; length: number }): ReadableStream<Uint8Array> {
    const path = join(this.data, r.id);
    // (`gone`: deleted or replaced while it was read, which is no damage)
    const sized = (gone: boolean) => {
      const st = statSync(path, { throwIfNoEntry: !gone });
      if (st && st.size !== r.size) throw notItsSize(r.size, `${st.size}`);
    };
    try {
      sized(false);
      const file = Bun.file(path);
      return guardedBody(key, (rg ? file.slice(rg.offset, rg.offset + rg.length) : file).stream(), rg ? rg.length : r.size, () => sized(true));
    } catch (e) {
      throw readFailed(key, e);
    }
  }

  async head(key: string): Promise<PortableR2Object | null> {
    const r = this.row(key);
    return r ? this.object(r) : null;
  }

  async delete(keys: string | string[]): Promise<void> {
    if (this.opts.readonly) throw new Error("this bucket is read-only");
    const list = typeof keys === "string" ? [keys] : keys;
    const ids = this.db.transaction(() => list.map((key) => {
      const k = new TextEncoder().encode(key);
      const r = this.db.query("SELECT id FROM objects WHERE key = ?").get(k) as { id: string } | null;
      this.db.query("DELETE FROM objects WHERE key = ?").run(k);
      return r?.id;
    }))();
    for (const id of ids) if (id) onDisk(`delete-rm ${id}`, true, () => rmSync(join(this.data, id), { force: true }));
  }

  async list(opts: R2ListOptions = {}): Promise<PortableR2Objects> {
    const limit = Math.min(1000, Math.max(1, opts.limit ?? 1000));
    const prefix = new TextEncoder().encode(opts.prefix ?? "");
    const after = opts.cursor ?? opts.startAfter;
    const from = after === undefined ? prefix : new TextEncoder().encode(after);
    const objects: PortableR2Object[] = [];
    const delimited = new Set<string>();
    let last: string | undefined;
    let truncated = false;
    // (keys in byte order from the cursor; a delimiter folds a key's rest into one prefix)
    // (without a delimiter no more rows than one page and the one that says there is another; with one, any number may
    // fold into one prefix: all after the cursor are read, then cut at the prefix's end and the limit)
    const rows = this.db.query(`SELECT * FROM objects WHERE key ${after === undefined ? ">=" : ">"} ? ORDER BY key LIMIT ?`).all(from, opts.delimiter ? -1 : limit + 1) as Row[];
    for (const r of rows) {
      const key = new TextDecoder().decode(r.key as unknown as Uint8Array);
      if (!key.startsWith(opts.prefix ?? "")) break;
      if (objects.length + delimited.size >= limit) {
        truncated = true;
        break;
      }
      const rest = key.slice((opts.prefix ?? "").length);
      const cut = opts.delimiter ? rest.indexOf(opts.delimiter) : -1;
      if (cut >= 0) {
        const p = (opts.prefix ?? "") + rest.slice(0, cut + opts.delimiter!.length);
        if (!delimited.has(p)) delimited.add(p);
      } else objects.push(this.object(r));
      last = key;
    }
    return { objects, truncated, ...(truncated && last !== undefined ? { cursor: last } : {}), delimitedPrefixes: [...delimited] };
  }

  /** The index's log emptied (disk-gate.ts emptyLog); false: not now */
  emptyLog(): boolean {
    return emptyLog(this.db);
  }

  /** Remove data files no row names (left by a crash between a data file and its row, or between a deleted row and its
   * file), durably; returns how many.  A put's file and row are made in one go, so none under way is taken for one.
   * Only files named as this bucket names them: anything else there (a disk's lost+found, a copy made by hand) isn't
   * its own, and is left. */
  sweep(): number {
    const live = new Set((this.db.query("SELECT id FROM objects").all() as { id: string }[]).map((r) => r.id));
    let n = 0;
    for (const e of onDisk("sweep-readdir", false, () => readdirSync(this.data, { withFileTypes: true }))) {
      const f = e.name;
      if (!e.isFile() || !/^[0-9a-f]{32}(\.tmp)?$/.test(f)) continue;
      const id = f.replace(/\.tmp$/, "");
      if (!live.has(id) || f.endsWith(".tmp")) {
        onDisk(`sweep-rm ${f}`, true, () => rmSync(join(this.data, f), { force: true }));
        n++;
      }
    }
    onDisk("sweep-sync", true, () => fsyncDir(this.data));
    return n;
  }

  close(): void {
    this.db.close();
  }

  static exists(dir: string): boolean {
    return existsSync(join(dir, "index.sqlite"));
  }
}
