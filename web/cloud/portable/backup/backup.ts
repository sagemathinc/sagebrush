// sagebrush-server backup: a cold copy of a stopped site (the caller holds the server and init locks), as one tar
// stream encrypted as one age file, streamed to its store (no plaintext ever written), then its record.
//   1. Refuse what can't be copied faithfully: an object refused before (its marker in state/: copying it would decide
//      an ambiguous write nobody has), an unfinished restore, a symlink or any file type but regular files and
//      directories, an unexpected top-level entry.
//   2. Checkpoint and close every SQLite database (wal_checkpoint(TRUNCATE)); none may then keep a -wal with frames or
//      a -journal.
//   3. Pass 1: every file's length and sha256, into MANIFEST.json (the tar's first entry).  Pass 2: stream each file
//      into the tar, hashing again; any change since pass 1 aborts the backup (and the upload).
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { closeSync, existsSync, lstatSync, openSync, readSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { BackupError, encrypt, newId, sealRecord, type BackupRecord, type BackupSource } from "./archive.ts";
import { restoreMarkers } from "./markers.ts";
import { onlyItsLog, openDatabase, readRecord } from "../disk-gate.ts";
import { ONLY_ITS_LOG, storeCounts, storeLost, syncedCounts } from "../store-check.ts";
import type { Store } from "./store.ts";
import { END, header, padding, tarSize, type TarEntry } from "./tar.ts";

/** What a backup holds from the data directory: these, and everything under the three directories */
const INCLUDE = new Set(["config.json", "data", "state", "bucket"]);
/** ...and what it leaves: the locks (and their SQLite side files) and the control socket */
const EXCLUDE = /^(?:(?:init|server)\.lock(?:-journal|-wal|-shm)?|control\.sock)$/;
/** ...and, in state/, the disk gate's record and reserve (disk-gate.ts): a restore makes its own */
const EXCLUDE_STATE = /^state\/(?:disk-state\.json(?:\.tmp)?|reserve(?:\.tmp)?)$/;

export interface ManifestRow extends TarEntry {
  sha256?: string;
}
export interface BackupManifest {
  v: 1;
  format: "sagebrush-server-backup";
  id: string;
  created: string;
  source: BackupSource;
  files: ManifestRow[];
}

/** Every entry to copy, parents before children, in a fixed order; refuses anything that isn't a file or directory */
function walk(dir: string): ManifestRow[] {
  const rows: ManifestRow[] = [];
  const top = readdirSync(dir).sort();
  for (const n of top) {
    if (EXCLUDE.test(n)) continue;
    if (!INCLUDE.has(n)) throw new BackupError(`an unexpected entry in the data directory: ${n} (move it elsewhere; a backup copies only config.json, data/, state/ and bucket/)`);
  }
  const visit = (rel: string) => {
    if (EXCLUDE_STATE.test(rel)) return;
    const st = lstatSync(join(dir, rel));
    if (st.isSymbolicLink()) throw new BackupError(`a symlink in the data directory: ${rel}`);
    if (st.isDirectory()) {
      rows.push({ path: rel, type: "dir", mode: st.mode & 0o7777, size: 0 });
      for (const n of readdirSync(join(dir, rel)).sort()) visit(`${rel}/${n}`);
    } else if (st.isFile()) {
      // (a database's shared-memory index is rebuilt on open; an empty WAL is nothing)
      if (rel.endsWith("-shm") || (rel.endsWith("-wal") && st.size === 0)) return;
      if (rel.endsWith("-wal")) throw new BackupError(`${rel} still holds frames after its checkpoint`);
      if (rel.endsWith("-journal")) throw new BackupError(`${rel}: a database with an unfinished transaction`);
      rows.push({ path: rel, type: "file", mode: st.mode & 0o7777, size: st.size });
    } else throw new BackupError(`not a file or a directory: ${rel}`);
  };
  for (const n of top) if (INCLUDE.has(n)) visit(n);
  return rows;
}

/** Checkpoint and close every SQLite database under the directory; each must end with no frames left in its WAL */
function checkpointAll(dir: string): number {
  // (every database found first: closing one removes its -wal, which a listing taken before would still name)
  const found: string[] = [];
  const visit = (p: string) => {
    for (const name of readdirSync(p)) {
      const f = join(p, name);
      const st = lstatSync(f);
      if (st.isDirectory()) visit(f);
      else if (st.isFile() && name.endsWith(".sqlite")) found.push(f);
    }
  };
  for (const top of ["data", "state", "bucket"]) if (existsSync(join(dir, top))) visit(join(dir, top));
  for (const f of found) if (onlyItsLog(f)) throw new BackupError(ONLY_ITS_LOG(f));
  for (const f of found) {
    // (through the caller's disk gate: armed before the checkpoint writes, a disk error poisons, cli.ts backup)
    const db = openDatabase(f);
    try {
      db.exec("PRAGMA busy_timeout = 0");
      const r = db.query("PRAGMA wal_checkpoint(TRUNCATE)").get() as { busy: number; log: number; checkpointed: number } | null;
      if (r && r.busy !== 0) throw new BackupError(`${f.slice(dir.length + 1)} is in use (is something else open on the data directory?)`);
    } finally {
      db.close();
    }
  }
  return found.length;
}

async function sha256File(f: string): Promise<string> {
  const h = createHash("sha256");
  for await (const c of Bun.file(f).stream()) h.update(c);
  return h.digest("hex");
}

/** The tar stream of the manifest and every row, re-hashing each file as it goes; a change since pass 1 errors it */
function tarStream(dir: string, manifestBytes: Uint8Array, rows: ManifestRow[]): ReadableStream<Uint8Array> {
  const CHUNK = 1 << 20;
  // (next: the row whose header comes next; body: the file whose bytes are being read, if any)
  let next = 0, started = false;
  let body: { row: ManifestRow; fd: number; left: number; h: ReturnType<typeof createHash> } | null = null;
  const close = () => {
    if (body) closeSync(body.fd);
    body = null;
  };
  return new ReadableStream<Uint8Array>({
    pull(c) {
      try {
        if (!started) {
          started = true;
          c.enqueue(header({ path: "MANIFEST.json", type: "file", mode: 0o600, size: manifestBytes.length }));
          c.enqueue(manifestBytes);
          const pad = padding(manifestBytes.length);
          if (pad.length) c.enqueue(pad);
          return;
        }
        if (body) {
          const b = body;
          const buf = new Uint8Array(Math.min(CHUNK, b.left));
          const k = readSync(b.fd, buf, 0, buf.length, null);
          if (k === 0) throw new BackupError(`${b.row.path} got shorter during the backup`);
          b.h.update(buf.subarray(0, k));
          b.left -= k;
          c.enqueue(buf.subarray(0, k));
          if (b.left === 0) {
            const extra = readSync(b.fd, new Uint8Array(1), 0, 1, null);
            close();
            if (extra) throw new BackupError(`${b.row.path} got longer during the backup`);
            if (b.h.digest("hex") !== b.row.sha256) throw new BackupError(`${b.row.path} changed during the backup`);
            const pad = padding(b.row.size);
            if (pad.length) c.enqueue(pad);
          }
          return;
        }
        if (next === rows.length) {
          next++;
          c.enqueue(END);
          c.close();
          return;
        }
        const r = rows[next++];
        c.enqueue(header(r));
        if (r.type === "file") {
          if (r.size === 0) {
            if (statSync(join(dir, r.path)).size !== 0) throw new BackupError(`${r.path} changed during the backup`);
          } else body = { row: r, fd: openSync(join(dir, r.path), "r"), left: r.size, h: createHash("sha256") };
        }
      } catch (e) {
        close();
        throw e;
      }
    },
    cancel() {
      close();
    },
  });
}

export interface BackupResult {
  record: BackupRecord;
  files: number;
  databases: number;
  /** files that the site itself has lost, or that have another size than they were stored with: missing here too */
  without: number;
}

/** The backup itself; the caller holds the server and init locks for its whole length */
export async function runBackup(dir: string, opts: { recipient: string; macKey: Uint8Array; source: Omit<BackupSource, "migrations">; store: Store; now?: Date }): Promise<BackupResult> {
  const markers = restoreMarkers(dir);
  if (markers.length) throw new BackupError(`a restore into this directory didn't finish (${markers.join(", ")}): finish or redo the restore first`);
  // (a site whose last writes have an unknown outcome on disk is never copied, nor its databases checkpointed)
  const disk = readRecord(join(dir, "state"));
  if (disk?.state !== "clean") throw new BackupError(`this site's disk-state record isn't "clean" (${disk ? disk.state : "none"}): start the server first, which checks it (RUNBOOK.md, "After a disk error")`);
  if (existsSync(join(dir, "state"))) {
    const refused = readdirSync(join(dir, "state")).filter((n) => /^refused-[0-9a-f]+\.json$/.test(n));
    if (refused.length) throw new BackupError(`${refused.length} object(s) were refused by the server (state/${refused[0]}${refused.length > 1 ? ", …" : ""}): a backup would copy an undecided write; run check, and resolve them first`);
  }
  // (the schema it came from: restore refuses a backup whose migrations this release doesn't know)
  let migrations: string[] = [];
  const share = join(dir, "data", "share.sqlite");
  if (!existsSync(share)) throw new BackupError("no database here yet (data/share.sqlite): nothing to back up");
  if (onlyItsLog(share)) throw new BackupError(ONLY_ITS_LOG(share));
  // (a copy without the site's files would pass for a whole one)
  const lost = storeLost(share, join(dir, "bucket"));
  if (lost) throw new BackupError(`${lost}: a backup would be without them`);
  // (some of them: the rest is worth a copy, and the command says so)
  const counts = storeCounts(share, join(dir, "bucket"));
  let synced: number;
  try {
    synced = syncedCounts(share, join(dir, "bucket")).missing;
  } catch (e) {
    throw new BackupError(`what people synced on an earlier release can't be read: ${(e as Error).message}`);
  }
  const databases = checkpointAll(dir);
  {
    const db = new Database(share, { readonly: true });
    migrations = (db.query("SELECT name FROM portable_migrations ORDER BY name").all() as { name: string }[]).map((r) => r.name);
    db.close();
  }
  const rows = walk(dir);
  for (const r of rows) if (r.type === "file") r.sha256 = await sha256File(join(dir, r.path));
  const { id, created } = newId(opts.now);
  const source: BackupSource = { ...opts.source, migrations };
  const manifest: BackupManifest = { v: 1, format: "sagebrush-server-backup", id, created, source, files: rows };
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest) + "\n");
  const plainSize = tarSize([{ path: "MANIFEST.json", type: "file", mode: 0o600, size: manifestBytes.length }, ...rows]);
  const { stream, size } = await encrypt(opts.recipient, tarStream(dir, manifestBytes, rows), plainSize);
  const put = await opts.store.putArchive(id, stream, size);
  if (put.bytes !== size) throw new BackupError(`the archive came to ${put.bytes} bytes, not the ${size} expected`);
  const record = sealRecord({ v: 1, id, created, source, bytes: put.bytes, sha256: put.sha256, drill: opts.store.drill }, opts.macKey);
  await opts.store.putRecord(id, JSON.stringify(record, null, 1) + "\n");
  return { record, files: rows.filter((r) => r.type === "file").length, databases, without: counts.missing + counts.damaged + synced };
}
