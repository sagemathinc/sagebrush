// sagebrush-server restore: a backup into a new data directory, in an order that never puts in place a site still
// holding the backup's sessions, pending sessions, account generations or signing keys, at any crash point:
//   0. The record (COMPLETE.json): its MAC under the key file's MAC key, then its id, then its schema (every migration
//      one this release knows).  Nothing has been written yet.
//   1. The markers: <parent>/<name>.RESTORE-INCOMPLETE, then a private staging tree beside the target with its own.
//   2. The ciphertext, copied into staging (still encrypted), its length and sha256 checked against the record, so
//      the MAC covers exactly the bytes decrypted; then decrypted and untarred into staging, every entry checked
//      against the manifest (the tar's first entry, which must repeat the record's id, time and source) as it comes,
//      every file's sha256 at its end, and the age stream to its authenticated end.
//   3. In staging: every session and pending session deleted and every account's generations advanced (one
//      transaction); the session, control and file-link keys rotated; quick_check on every database; everything
//      fsynced.
//   4. Staging renamed onto the target (absent, or an empty directory); the parent fsynced.
//   5. The inner marker removed, then the outer one (the last durable step).
// A failure before 4 removes staging and the outer marker: the target is untouched.  A crash leaves the markers:
// serve, check and restore refuse, and print the commands that clear them (markers.ts): before 4, remove staging and
// restore again; after it, the site is complete, so remove the markers and check it.
import { Database } from "bun:sqlite";
import { freshSite } from "../disk-gate.ts";
import { writeAll } from "../write-all.ts";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { BackupError, decrypt, openRecord, type BackupKey, type BackupRecord } from "./archive.ts";
import type { BackupManifest, ManifestRow } from "./backup.ts";
import { INNER, outerMarker, restoreLeftovers, stagingPrefix, unfinishedMessage } from "./markers.ts";
import type { Store } from "./store.ts";
import { TarError, TarReader, pathProblem } from "./tar.ts";

const TOPS = new Set(["config.json", "data", "state", "bucket"]);

const fsyncPath = (p: string) => {
  const fd = openSync(p, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
};
/** A small file, created exclusively, fsynced, its directory too; if any of that fails, not left behind */
function writeNew(f: string, text: string) {
  const fd = openSync(f, "wx", 0o600);
  try {
    try {
      writeAll(fd, text);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    fsyncPath(dirname(f));
  } catch (e) {
    throw cleanUp(e, () => rmSync(f, { force: true }));
  }
}
/** `e`, once each of `steps` is done; one that fails is said behind it, never in its place */
function cleanUp(e: unknown, ...steps: (() => void)[]): unknown {
  for (const s of steps) {
    try {
      s();
    } catch (x) {
      if (e instanceof Error) e.message += ` (and cleaning up after it failed: ${(x as Error).message})`;
    }
  }
  return e;
}
/** An error of this machine's (a full disk, an I/O error), not of the archive's: it says itself what is wrong */
const ofSystem = (e: unknown) => /^E[A-Z0-9]+$/.test(String((e as { code?: unknown } | null)?.code));

/** Test-only: exit (86) after a step, so a test can see each crash point.  Ignored unless SAGEBRUSH_TEST=1. */
function crashPoint(step: string) {
  if (process.env.SAGEBRUSH_TEST === "1" && process.env.SAGEBRUSH_TEST_RESTORE_EXIT_AT === step) process.exit(86);
}

/** The manifest's rows, checked: forms, top-level entries, parents before children, no repeats */
function checkRows(rows: ManifestRow[]) {
  if (!Array.isArray(rows)) throw new BackupError("the manifest has no file list");
  const dirs = new Set<string>(), seen = new Set<string>();
  for (const r of rows) {
    if (!r || typeof r.path !== "string") throw new BackupError("a malformed manifest row");
    const bad = pathProblem(r.path);
    if (bad) throw new BackupError(`the manifest has ${bad}`);
    const parts = r.path.split("/");
    if (!TOPS.has(parts[0]) || (parts[0] === "config.json" && parts.length > 1)) throw new BackupError(`the manifest names something a backup never has: ${r.path.slice(0, 80)}`);
    if (parts.length > 1 && !dirs.has(parts.slice(0, -1).join("/"))) throw new BackupError(`the manifest lists ${r.path.slice(0, 80)} before its directory`);
    if (parts.at(-1) === INNER) throw new BackupError("the manifest names a restore marker");
    if (seen.has(r.path)) throw new BackupError(`the manifest repeats ${r.path.slice(0, 80)}`);
    seen.add(r.path);
    if (r.type === "dir") {
      if (r.size !== 0 || "sha256" in r) throw new BackupError(`a malformed directory row: ${r.path.slice(0, 80)}`);
      dirs.add(r.path);
    } else if (r.type === "file") {
      if (!Number.isSafeInteger(r.size) || r.size < 0 || typeof r.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(r.sha256)) throw new BackupError(`a malformed file row: ${r.path.slice(0, 80)}`);
    } else throw new BackupError(`an entry type a backup never has: ${r.path.slice(0, 80)}`);
    if (!Number.isInteger(r.mode) || r.mode < 0 || r.mode > 0o7777) throw new BackupError(`a malformed mode: ${r.path.slice(0, 80)}`);
  }
  if (!seen.has("config.json") || !seen.has("data/share.sqlite")) throw new BackupError("the manifest has no config.json or no data/share.sqlite");
}

/** Every file and directory under `root`, deepest first, fsynced */
function fsyncTree(root: string) {
  for (const n of readdirSync(root)) {
    const p = join(root, n);
    if (lstatSync(p).isDirectory()) fsyncTree(p);
    else fsyncPath(p);
  }
  fsyncPath(root);
}

function sqliteFiles(root: string): string[] {
  const out: string[] = [];
  const visit = (p: string) => {
    for (const n of readdirSync(p)) {
      const f = join(p, n);
      if (lstatSync(f).isDirectory()) visit(f);
      else if (n.endsWith(".sqlite")) out.push(f);
    }
  };
  visit(root);
  return out;
}

export interface RestoreResult {
  record: BackupRecord;
  files: number;
  sessionsEnded: number;
  accounts: number;
}

export async function runRestore(opts: { store: Store; id: string | null; into: string; key: BackupKey; knownMigrations: Set<string> }): Promise<RestoreResult> {
  const into = resolve(opts.into);
  const parent = dirname(into);
  // ---- 0: the target and the record; nothing written yet
  const pst = lstatSync(parent);
  if (!pst.isDirectory() || pst.isSymbolicLink()) throw new BackupError(`${parent} isn't a directory`);
  if (typeof process.getuid === "function" && pst.uid !== process.getuid()) throw new BackupError(`${parent} isn't owned by this user`);
  if ((pst.mode & 0o022) !== 0) throw new BackupError(`${parent} is writable by other users`);
  if (restoreLeftovers(into).length) throw new BackupError(unfinishedMessage(into));
  if (existsSync(into)) {
    const st = lstatSync(into);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new BackupError(`${into} exists and isn't a directory`);
    if (readdirSync(into).length) throw new BackupError(`${into} isn't empty: restore only into a new or empty directory`);
    if (typeof process.getuid === "function" && st.uid !== process.getuid()) throw new BackupError(`${into} isn't owned by this user`);
  }
  const id = opts.id ?? (await opts.store.latest());
  if (!id) throw new BackupError(`no finished backup at ${opts.store.where}`);
  const text = await opts.store.getRecord(id);
  if (text === null) throw new BackupError(`${id} has no COMPLETE.json at ${opts.store.where}: not a finished backup`);
  const record = openRecord(text, opts.key.mac);
  if (record.id !== id) throw new BackupError(`the record at ${id} is another backup's (${record.id})`);
  const unknown = record.source.migrations.filter((m) => !opts.knownMigrations.has(m));
  if (unknown.length) throw new BackupError(`this backup's database has migrations this release doesn't know (made by a newer release?): ${unknown.slice(0, 5).join(", ")}`);

  // ---- 1: the markers, then staging
  const outer = outerMarker(into);
  try {
    writeNew(outer, JSON.stringify({ restoring: id, into, at: new Date().toISOString() }) + "\n");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new BackupError(`another restore into ${into} is running, or didn't finish (${outer})`);
    throw e;
  }
  const staging = join(parent, stagingPrefix(into) + randomBytes(6).toString("hex"));
  let promoted = false;
  try {
    mkdirSync(staging, { mode: 0o700 });
    fsyncPath(parent);
    writeNew(join(staging, INNER), JSON.stringify({ restoring: id, into }) + "\n");
    crashPoint("1");

    // ---- 2: the ciphertext, copied and checked against the authenticated record; only then decrypted
    const src = await opts.store.getArchive(id);
    if (!src) throw new BackupError(`${id}'s archive is missing at ${opts.store.where}`);
    const copy = join(staging, ".archive.age");
    {
      const fd = openSync(copy, "wx", 0o600);
      const h = createHash("sha256");
      let n = 0;
      try {
        for await (const c of src) {
          n += c.length;
          if (n > record.bytes) throw new BackupError(`the archive is longer than its record says (${record.bytes} bytes)`);
          h.update(c);
          writeAll(fd, c);
        }
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      if (n !== record.bytes || h.digest("hex") !== record.sha256) throw new BackupError(`the archive isn't the one its record authenticates (${n} bytes${n === record.bytes ? ", another sha256" : `, not ${record.bytes}`})`);
    }
    crashPoint("2a");
    let plain: ReadableStream<Uint8Array>;
    try {
      plain = await decrypt(opts.key.identity, Bun.file(copy).stream());
    } catch (e) {
      if (ofSystem(e)) throw e;
      throw new BackupError(`the archive doesn't decrypt with this key: ${(e as Error).message}`);
    }
    const tar = new TarReader(plain);
    let files = 0;
    try {
      const first = await tar.next();
      // (no cap on its size: it is inside the archive, whose bytes the authenticated record has already matched)
      if (!first || first.path !== "MANIFEST.json" || first.type !== "file") throw new BackupError("the archive doesn't start with its manifest");
      const parts: Uint8Array[] = [];
      await tar.body((c) => void parts.push(c.slice()));
      let m: BackupManifest;
      try {
        m = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(parts)));
      } catch {
        throw new BackupError("the manifest isn't JSON");
      }
      if (m.v !== 1 || m.format !== "sagebrush-server-backup") throw new BackupError("not a sagebrush-server backup manifest");
      if (m.id !== record.id || m.created !== record.created || JSON.stringify(m.source) !== JSON.stringify(record.source)) throw new BackupError("the manifest's id, time or source isn't its record's");
      checkRows(m.files);
      for (const row of m.files) {
        const e = await tar.next();
        if (!e || e.path !== row.path || e.type !== row.type || e.mode !== row.mode || e.size !== row.size) throw new BackupError(`the archive's entry ${e ? e.path.slice(0, 80) : "(end)"} isn't the manifest's ${row.path.slice(0, 80)}`);
        const dest = join(staging, row.path);
        if (row.type === "dir") {
          mkdirSync(dest, { mode: 0o700 });
          continue;
        }
        const fd = openSync(dest, "wx", 0o600);
        const h = createHash("sha256");
        try {
          await tar.body((c) => {
            h.update(c);
            writeAll(fd, c);
          });
        } finally {
          closeSync(fd);
        }
        if (h.digest("hex") !== row.sha256) throw new BackupError(`${row.path.slice(0, 80)} isn't the bytes its manifest lists`);
        files++;
      }
      if ((await tar.next()) !== null) throw new BackupError("the archive has entries its manifest doesn't list");
    } catch (e) {
      await tar.cancel(e);
      if (e instanceof BackupError || ofSystem(e)) throw e;
      if (e instanceof TarError) throw new BackupError(`the archive's tar stream is malformed: ${e.message}`);
      throw new BackupError(`the archive doesn't decrypt to its end with this key: ${(e as Error).message}`);
    }
    unlinkSync(copy);
    crashPoint("2");

    // ---- 3: no old authority survives; every database checked; everything durable
    const db = new Database(join(staging, "data", "share.sqlite"), { readwrite: true, create: false });
    let sessionsEnded = 0, accounts = 0;
    try {
      db.exec("PRAGMA busy_timeout = 0");
      const has = (t: string) => !!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
      db.transaction(() => {
        sessionsEnded = db.query("DELETE FROM sessions").run().changes;
        if (has("selfhost_pending")) sessionsEnded += db.query("DELETE FROM selfhost_pending").run().changes;
        accounts = db.query("UPDATE accounts SET generation = generation + 1").run().changes;
        if (has("selfhost_accounts")) db.query("UPDATE selfhost_accounts SET credential_generation = credential_generation + 1").run();
        if (has("selfhost_audit")) db.query("INSERT INTO selfhost_audit (at, actor, action, target) VALUES (?, 'restore', 'restore', ?)").run(Math.floor(Date.now() / 1000), record.id);
      })();
      db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    } finally {
      db.close();
    }
    {
      const f = join(staging, "config.json");
      const c = JSON.parse(readFileSync(f, "utf8")) as Record<string, unknown>;
      for (const k of ["session_key", "control_secret", "url_key"]) c[k] = randomBytes(32).toString("base64url");
      const tmp = f + ".tmp";
      const fd = openSync(tmp, "wx", 0o600);
      try {
        writeAll(fd, JSON.stringify(c, null, 2) + "\n");
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      renameSync(tmp, f);
    }
    for (const f of sqliteFiles(staging)) {
      let r: { quick_check: string }[];
      try {
        const d = new Database(f, { readonly: true });
        try {
          r = d.query("PRAGMA quick_check").all() as { quick_check: string }[];
        } finally {
          d.close();
        }
      } catch (e) {
        throw new BackupError(`${f.slice(staging.length + 1)} fails quick_check: ${(e as Error).message}`);
      }
      if (r.length !== 1 || r[0].quick_check !== "ok") throw new BackupError(`${f.slice(staging.length + 1)} fails quick_check: ${r.map((x) => x.quick_check.replace(/\s*\n\s*/g, " ")).slice(0, 3).join("; ")}`);
    }
    // (a restored site's disk-state record, "clean", and its reserve: every database just passed quick_check)
    freshSite(join(staging, "state"));
    fsyncTree(staging);
    crashPoint("3");

    // ---- 4: promoted
    if (existsSync(into)) rmdirSync(into);
    renameSync(staging, into);
    promoted = true;
    fsyncPath(parent);
    crashPoint("4");

    // ---- 5: done
    unlinkSync(join(into, INNER));
    fsyncPath(into);
    crashPoint("5a");
    unlinkSync(outer);
    fsyncPath(parent);
    return { record, files, sessionsEnded, accounts };
  } catch (e) {
    if (promoted) throw e;
    throw cleanUp(e, () => rmSync(staging, { recursive: true, force: true }), () => rmSync(outer, { force: true }), () => fsyncPath(parent));
  }
}

