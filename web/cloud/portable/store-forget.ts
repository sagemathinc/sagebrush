// The way out for a site that has lost files and has no backup (cli.ts forget-files): the rows of files that aren't there
// are taken out, so that the site can be served again with what it still has.  Never done by itself.
// - Only rows go: of share.sqlite, a shared file's (holdings), and a share version's whose list of files is gone and that
//   has none of its files left (and with its last version the share, as when its owner deletes it); of the store's index, those whose file isn't there.  No file is removed.
// - A version whose list is gone but that still has files keeps its row: without it nothing would use those files, and
//   the daily job would delete them.
// - Gone is only what the disk says isn't there; what can't be looked at stops this.
// - Nothing goes while the store has files that its index doesn't name: the index may be older than they are (a copy
//   without its log, an older one put back), and the "gone" ones among them.  Without their rows the site would delete them.
import { Database } from "bun:sqlite";
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { bucketFiles, fileSize, fsyncPath, isThere, onlyItsLog, openDatabase } from "./disk-gate.ts";
import { ONLY_ITS_LOG, openIndex } from "./store-check.ts";

export interface Lost {
  /** the keys of shared files, and the hashes of share versions, whose rows would go */
  files: string[];
  versions: string[];
  /** share versions (their hashes) whose list is gone, but not all their files: left as they are */
  kept: string[];
  /** the keys the store's index lists without their file */
  indexed: Uint8Array[];
  /** files that are there with another size than they were stored with: left as they are */
  cut: string[];
  /** how many files that is, each counted once */
  count: number;
}

const has = (db: Database, table: string) => !!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);

/** What is lost, or why nobody can say (a store with files that no index names).  Only read; throws when something can't be */
export function lostFiles(shareDb: string, bucket: string): Lost | string {
  const data = join(bucket, "data");
  const there = new Set<string>(), ids = new Set<string>(), gone: Uint8Array[] = [], cut: string[] = [];
  // (looked at itself: of a link that leads nowhere, what is inside is only "not there")
  isThere(bucket);
  if (onlyItsLog(shareDb)) throw new Error(ONLY_ITS_LOG(shareDb));
  const db0 = openIndex(bucket), table = db0 !== null;
  if (db0) {
    try {
      for (const r of db0.query("SELECT key, id, size FROM objects").iterate() as Iterable<{ key: Uint8Array; id: string; size: number }>) {
        const size = fileSize(join(data, r.id));
        ids.add(r.id);
        if (size === null) gone.push(r.key);
        else {
          there.add(new TextDecoder().decode(r.key));
          if (size !== r.size) cut.push(join(data, r.id));
        }
      }
    } finally {
      db0.close();
    }
  }
  const unnamed = bucketFiles(data).filter((f) => !ids.has(f));
  if (unnamed.length && !table) return `${bucket} has ${unnamed.length} files, and no index that says what they are. Move that folder out of the site's directory and keep it, then run this again`;
  const lost: Lost = { files: [], versions: [], kept: [], indexed: gone, cut, count: 0 };
  const keys = new Set(gone.map((k) => new TextDecoder().decode(k)));
  const db = new Database(shareDb, { readonly: true });
  try {
    if (has(db, "holdings") && has(db, "versions") && has(db, "version_blobs")) {
      for (const r of db.query("SELECT key FROM holdings").all() as { key: string }[]) if (!there.has(r.key)) lost.files.push(r.key);
      const its = db.query("SELECT h.key FROM version_blobs b JOIN holdings h ON h.sha256 = b.sha256 AND h.account_id = ?2 WHERE b.version = ?1");
      for (const r of db.query("SELECT hash, owner, manifest_key FROM versions").all() as { hash: string; owner: string; manifest_key: string }[]) {
        if (there.has(r.manifest_key)) continue;
        if ((its.all(r.hash, r.owner) as { key: string }[]).some((h) => there.has(h.key))) lost.kept.push(r.hash);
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
  // (a version's list alone too: nothing would go here, but the list may be there)
  const none = lost.count + lost.kept.length;
  if (none && unnamed.length) return `${none} file(s) of this site aren't where its index says, or not in it, and ${data} has ${unnamed.length} file(s) that the index doesn't name: they may be the same ones, with an index that is older than they are. Nothing was changed.
Put the right index.sqlite back (with its index.sqlite-wal, if there was one), or restore a backup. If there is none, move these files to a folder outside the site's directory, keep them, and run this again:
${unnamed.slice(0, 20).map((f) => `  ${join(data, f)}`).join("\n")}${unnamed.length > 20 ? `\n  … and ${unnamed.length - 20} more` : ""}`;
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
  // (both copies before the first change: a full disk then changes nothing, and leaves no copy)
  const copies: string[] = [];
  const copy = (f: string) => {
    const to = `${f}.before-${stamp}`;
    if (isThere(to)) throw new Error(`${to} exists`);
    copies.push(to);
    const db = new Database(f, { readonly: true });
    // (never readable by others, not while it is written either)
    const mask = process.umask(0o077);
    try {
      db.query("VACUUM INTO ?").run(to);
    } finally {
      process.umask(mask);
      db.close();
    }
    fsyncPath(to);
    fsyncPath(dirname(to));
  };
  try {
    todo.forEach(copy);
  } catch (e) {
    for (const to of copies) for (const x of ["", "-journal"]) rmSync(to + x, { force: true });
    throw e;
  }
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
    // (as the site's own deletion of a share does: web/cloud/share/server.ts deleteCollection.  An upload's receipt that
    // names a version that is gone would answer a retry with its dead link)
    const now = Math.floor(Date.now() / 1000), shares = new Set<string>(), receipts = has(db, "upload_receipts");
    for (const h of lost.versions) {
      const v = db.query("SELECT collection FROM versions WHERE hash = ?").get(h) as { collection: string } | null;
      if (v) shares.add(v.collection);
      if (receipts) db.query("UPDATE upload_receipts SET state = 'retired', retired = ?2 WHERE version = ?1 AND state = 'committed'").run(h, now);
      db.query("DELETE FROM version_blobs WHERE version = ?").run(h);
      db.query("DELETE FROM versions WHERE hash = ?").run(h);
    }
    for (const c of shares) {
      const left = (db.query("SELECT hash FROM versions WHERE collection = ? ORDER BY created DESC, rowid DESC").all(c) as { hash: string }[]).map((r) => r.hash);
      if (left.length) db.query("UPDATE collections SET latest = ?2, title = COALESCE((SELECT title FROM versions WHERE hash = ?2), title), updated = (SELECT created FROM versions WHERE hash = ?2) WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM versions WHERE hash = latest)").run(c, left.find((h) => !lost.kept.includes(h)) ?? left[0]);
      else {
        db.query("DELETE FROM collections WHERE id = ?").run(c);
        if (receipts) db.query("UPDATE upload_receipts SET state = 'retired', retired = ?2 WHERE collection = ?1 AND state = 'committed'").run(c, now);
      }
    }
  });
  return copies;
}
