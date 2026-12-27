// The way out for a site that has lost files and has no backup (cli.ts forget-files): the rows of files that aren't there
// are taken out, so that the site can be served again with what it still has.  Never done by itself.
// - Only rows go: of share.sqlite, a shared file's (holdings), and a share version's whose list of files is gone and that
//   has none of its files left; of the store's index, those whose file isn't there.  No file is removed.
// - A version whose list is gone but that still has files keeps its row: without it nothing would use those files, and
//   the daily job would delete them.
import { Database } from "bun:sqlite";
import { chmodSync, existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { bucketFiles, fsyncPath, onlyItsLog, openDatabase } from "./disk-gate.ts";

export interface Lost {
  /** the keys of shared files, and the hashes of share versions, whose rows would go */
  files: string[];
  versions: string[];
  /** share versions whose list is gone, but not all their files: left as they are */
  kept: number;
  /** the keys the store's index lists without their file */
  indexed: Uint8Array[];
  /** how many files that is, each counted once */
  count: number;
}

const has = (db: Database, table: string) => !!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);

/** What is lost, or why nobody can say (a store with files and no index of them).  Only read */
export function lostFiles(shareDb: string, bucket: string): Lost | string {
  const index = join(bucket, "index.sqlite"), data = join(bucket, "data");
  const there = new Set<string>(), gone: Uint8Array[] = [];
  let table = false;
  if (existsSync(index) && !onlyItsLog(index)) {
    const db = new Database(index, { readonly: true });
    try {
      table = has(db, "objects");
      if (table) for (const r of db.query("SELECT key, id FROM objects").iterate() as Iterable<{ key: Uint8Array; id: string }>) {
        if (statSync(join(data, r.id), { throwIfNoEntry: false })?.isFile()) there.add(new TextDecoder().decode(r.key));
        else gone.push(r.key);
      }
    } finally {
      db.close();
    }
  }
  const unnamed = table ? 0 : bucketFiles(data).length;
  if (unnamed) return `${bucket} has ${unnamed} files, and no index that says what they are. Move that folder out of the site's directory and keep it, then run this again`;
  const lost: Lost = { files: [], versions: [], kept: 0, indexed: gone, count: 0 };
  const keys = new Set(gone.map((k) => new TextDecoder().decode(k)));
  const db = new Database(shareDb, { readonly: true });
  try {
    if (has(db, "holdings") && has(db, "versions") && has(db, "version_blobs")) {
      for (const r of db.query("SELECT key FROM holdings").all() as { key: string }[]) if (!there.has(r.key)) lost.files.push(r.key);
      const its = db.query("SELECT h.key FROM version_blobs b JOIN holdings h ON h.sha256 = b.sha256 AND h.account_id = ?2 WHERE b.version = ?1");
      for (const r of db.query("SELECT hash, owner, manifest_key FROM versions").all() as { hash: string; owner: string; manifest_key: string }[]) {
        if (there.has(r.manifest_key)) continue;
        if ((its.all(r.hash, r.owner) as { key: string }[]).some((h) => there.has(h.key))) lost.kept++;
        else {
          lost.versions.push(r.hash);
          keys.add(r.manifest_key);
        }
      }
    }
  } finally {
    db.close();
  }
  for (const k of lost.files) keys.add(k);
  lost.count = keys.size;
  return lost;
}

/** Take the rows of `lost` out, a copy of each database made beside it first (`stamp` in its name).  The caller holds the
 * site's locks and its disk gate.  Returns the copies */
export function forgetFiles(shareDb: string, bucket: string, lost: Lost, stamp: string): string[] {
  const index = join(bucket, "index.sqlite");
  const todo = [
    ...(lost.indexed.length ? [index] : []),
    ...(lost.files.length + lost.versions.length ? [shareDb] : []),
  ];
  // (both copies before the first change: a full disk then changes nothing)
  const copies = todo.map((f) => {
    const to = `${f}.before-${stamp}`;
    const db = new Database(f, { readonly: true });
    // (never readable by others, not while it is written either)
    const mask = process.umask(0o077);
    try {
      db.query("VACUUM INTO ?").run(to);
    } finally {
      process.umask(mask);
      db.close();
    }
    chmodSync(to, 0o600);
    fsyncPath(to);
    fsyncPath(dirname(to));
    return to;
  });
  const change = (f: string, work: (db: Database) => void) => {
    const db = openDatabase(f);
    db.run("PRAGMA synchronous=FULL");
    db.run("PRAGMA secure_delete=ON");
    db.transaction(() => work(db))();
  };
  // (the index first: cut short after it, the site's own check at its next start finds nothing wrong in the store)
  if (todo.includes(index)) change(index, (db) => { for (const k of lost.indexed) db.query("DELETE FROM objects WHERE key = ?").run(k); });
  if (todo.includes(shareDb)) change(shareDb, (db) => {
    for (const k of lost.files) db.query("DELETE FROM holdings WHERE key = ?").run(k);
    for (const h of lost.versions) {
      db.query("DELETE FROM version_blobs WHERE version = ?").run(h);
      db.query("DELETE FROM versions WHERE hash = ?").run(h);
    }
  });
  return copies;
}
