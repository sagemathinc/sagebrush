// A lower bound for restore time: a server's data directory copied to an empty one (files fsynced, then the
// directories), then every SQLite database opened read-write and checked (PRAGMA quick_check), as the server would
// open it, before anything would serve.  Opening a database copied in a crash state checkpoints its WAL and removes
// the -wal and -shm files, so after the checks every database file left and every directory is fsynced again: the
// state the checks leave is the durable one.  This is the local half of a restore; fetching a generation from S3
// comes before it and is not measured here.
//   bun web/cloud/portable/bench/restore-time.ts <data dir> <new or empty target, whose parent exists>
// Nothing is ever deleted; a target that isn't empty, overlaps the source or has no parent is refused.

import { Database } from "bun:sqlite";
import { closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const [src0, dst0] = process.argv.slice(2);
const src = resolve(src0), dst = resolve(dst0);
// (the target must be new or empty, and neither inside the other: nothing of the caller's is ever deleted)
if (dst === src || dst.startsWith(src + "/") || src.startsWith(dst + "/")) throw new Error("restore-time: source and target overlap");
if (existsSync(dst) && readdirSync(dst).length > 0) throw new Error(`restore-time: ${dst} is not empty`);
// (the parent must exist already: then the parent is the one existing directory gaining a name, and it is fsynced)
const parent = dst.slice(0, dst.lastIndexOf("/")) || "/";
if (!existsSync(parent)) throw new Error(`restore-time: ${parent} does not exist`);
mkdirSync(dst, { recursive: true });
const files: string[] = [];
const walk = (d: string) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.isFile()) files.push(p);
  }
};
walk(src);
const fsyncPath = (p: string, dir = false) => {
  const fd = openSync(p, dir ? "r" : "r+");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
};
const t0 = performance.now();
let bytes = 0;
const dirs = new Set<string>();
for (const f of files) {
  const to = join(dst, relative(src, f));
  const d = to.slice(0, to.lastIndexOf("/"));
  if (!dirs.has(d)) {
    mkdirSync(d, { recursive: true });
    dirs.add(d);
  }
  copyFileSync(f, to);
  fsyncPath(to);
  bytes += statSync(f).size;
}
// (every directory made, its ancestors up to the target, the target itself and its parent: the new names are durable)
const all = new Set<string>([dst, parent]);
for (const d of dirs) for (let x = d; x.length >= dst.length; x = x.slice(0, x.lastIndexOf("/"))) all.add(x);
const syncDirs = () => {
  for (const d of [...all].sort((a, b) => b.length - a.length)) fsyncPath(d, true);
};
syncDirs();
const copied = performance.now();
let dbs = 0, bad = 0, resynced = 0;
const dbFiles = files.filter((f) => f.endsWith(".sqlite")).map((f) => join(dst, relative(src, f)));
for (const f of dbFiles) {
  const db = new Database(f);
  const r = db.query("PRAGMA quick_check").get() as { quick_check: string };
  if (r.quick_check !== "ok") bad++;
  db.close();
  dbs++;
}
// (the checks may have rewritten the databases and removed their -wal/-shm: fsync what is left, then the directories)
for (const f of dbFiles)
  for (const g of [f, f + "-wal", f + "-shm"])
    if (existsSync(g)) {
      fsyncPath(g);
      resynced++;
    }
if (dbs > 0) syncDirs();
const checked = performance.now();
console.log(JSON.stringify({ phase: "restore-time", files: files.length, directoriesSynced: all.size, bytes, databases: dbs, quickCheckFailures: bad, filesSyncedAfterCheck: resynced, directoriesSyncedAfterCheck: dbs > 0 ? all.size : 0, copyAndFsyncMs: Math.round(copied - t0), checkMs: Math.round(checked - copied), totalMs: Math.round(checked - t0) }));
