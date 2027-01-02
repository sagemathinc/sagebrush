// A small part of a folder's copy brought back over the line, before the folder may go (host/docs/drive.md, "Put away"): by the program that
// brings folders back (restore.ts), into an empty place of this host's own, and compared there with the folder. It shows what nothing
// else does: that this computer may read the copy, that the store hands over these bytes, and that they open and come out as files.
// No proof for a single bad piece: that's what the second copy's word is for (away-word.ts).
import { closeSync, constants, fstatSync, mkdtempSync, openSync, readSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { ownGone } from "./away-place.ts";
import { sha256 } from "./away-store.ts";
import { partsOf } from "../../../web/workspace/cloud-core.ts";
import { PIECE } from "./large.ts";
import { restore, type RestoreOptions } from "./restore.ts";
import { openWith, parseHead, SaveError } from "./save.ts";
import type { Picked } from "./away-compare.ts";

export type SampleJob = { folder: string; password: string; version: string; /** chosen here after the save, and told to nobody before (away-compare.ts) */ picked: Picked["bring"]; /** a folder of this host's own, for the time that it takes */ place: string };
export type Sampled = { same: boolean; files: number; bytes: number; differs: string[] };

/** Whether two files have the same bytes; one that can't be read hasn't. */
function alike(a: string, b: string): boolean {
  const fds: number[] = [];
  try {
    for (const p of [a, b]) fds.push(openSync(p, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)));
    const [x, y] = [Buffer.alloc(PIECE), Buffer.alloc(PIECE)], fill = (fd: number, to: Buffer, at: number) => { let n = 0; while (n < to.length) { const k = readSync(fd, to, n, to.length - n, at + n); if (k <= 0) break; n += k; } return n; };
    if (fstatSync(fds[0]).size !== fstatSync(fds[1]).size) return false;
    for (let at = 0; ; ) { const n = fill(fds[0], x, at); if (n !== fill(fds[1], y, at) || !x.subarray(0, n).equals(y.subarray(0, n))) return false; if (n < PIECE) return true; at += n; }
  } catch { return false; } finally { for (const fd of fds) closeSync(fd); }
}

export async function sampleAway(job: SampleJob, o: Pick<RestoreOptions, "store" | "core" | "over" | "progress"> & { signal?: AbortSignal }): Promise<Sampled> {
  const dir = mkdtempSync(join(job.place, "sample-")), out: Sampled = { same: false, files: 0, bytes: 0, differs: [] };
  try {
    // (a disk that is nearly full is when people put folders away: then it's fewer files, and one at least)
    const s = statfsSync(dir), free = (s.bavail * s.bsize) / 2, files: { path: string; size: number }[] = [];
    let n = 0;
    for (const f of [...job.picked.files].sort((a, b) => a.size - b.size)) { if (files.length && n + f.size > free) break; files.push(f); n += f.size; }
    if (files.length) {
      await restore({ folder: join(dir, "it"), password: job.password, never: [], homes: [], generation: 0, whole: { version: job.version }, only: files.map((f) => f.path) }, { store: o.store, core: o.core, over: o.over, progress: o.progress });
      for (const f of files) { o.signal?.throwIfAborted(); if (alike(join(job.folder, f.path), join(dir, "it", f.path))) { out.files++; out.bytes += f.size; } else out.differs.push(f.path); }
    }
    const big = job.picked.ends;
    if (big) {
      const head = await o.store.get("HEAD"), config = await o.store.get("repo/config");
      if (!head || !config || parseHead(head.body).snapshot !== job.version) throw new SaveError("moved", "something else saved there meanwhile");
      const { repo } = await openWith(o.store, o.core, config.body, job.password), fetch = partsOf(async (k) => { const r = await o.store.get(`repo/${k}`); if (!r) throw Object.assign(new Error("not there"), { status: 404 }); return r.body; });
      await repo.loadIndex(parseHead(head.body).index, fetch);
      const l = await repo.parts!.pieces(await repo.snapshot(job.version, fetch), big.path, fetch), fd = openSync(join(job.folder, big.path), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      try {
        for (const i of new Set([0, l.length - 1])) {
          const b = await repo.parts!.part([l[i].id], fetch), mine = Buffer.alloc(b.length), k = readSync(fd, mine, 0, mine.length, i * PIECE);
          if (k === b.length && b.length === l[i].bytes && sha256(b) === sha256(mine)) out.bytes += k; else { out.differs.push(big.path); break; }
        }
      } finally { closeSync(fd); }
    }
    out.same = !out.differs.length;
    return out;
  } finally { try { ownGone(dir); } catch {} }
}
