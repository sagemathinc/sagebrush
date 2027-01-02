// The names in a folder that's put away, read from its copy without bringing the folder back (host/docs/drive.md): its lists alone are fetched,
// no file's contents. One file is brought back by restore.ts (`only`), and put where nothing lies (away-place.ts).
import { partsOf } from "../../../web/workspace/cloud-core.ts";
import type { RestoreOptions } from "./restore.ts";
import { openWith, parseHead, SaveError } from "./save.ts";

/** `find`: a part of the path, whatever its capitals. `after`: the last name of the page before. `most`: how many at once */
export type NamesJob = { password: string; version: string; find?: string; after?: string; most: number };
/** by their paths in it, in order. link: a symbolic link. found: how many fit `find`, on all pages; more: there are some after these */
export type AwayNames = { names: { path: string; size: number; mtime: number; link?: true }[]; found: number; files: number; more: boolean };

export async function namesAway(job: NamesJob, o: Pick<RestoreOptions, "store" | "core">): Promise<AwayNames> {
  const head = await o.store.get("HEAD"), config = await o.store.get("repo/config");
  if (!head || !config || parseHead(head.body).snapshot !== job.version) throw new SaveError("broken", "the saved copy isn't the version that was put away");
  const { repo } = await openWith(o.store, o.core, config.body, job.password), fetch = partsOf(async (k) => { const r = await o.store.get(`repo/${k}`); if (!r) throw Object.assign(new Error("not there"), { status: 404 }); return r.body; });
  await repo.loadIndex(parseHead(head.body).index, fetch);
  const snap = await repo.snapshot(job.version, fetch), dirs = [""], want = job.find?.toLowerCase(), order = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : 1);
  const out: AwayNames = { names: [], found: 0, files: 0, more: false };
  // (never more of them in memory than a few pages)
  const cut = () => { out.names.sort(order); if (out.names.length > job.most) { out.names.length = job.most; out.more = true; } };
  while (dirs.length) {
    const d = dirs.pop()!;
    for (const n of await repo.list(snap, d, fetch)) {
      const path = d ? `${d}/${n.name}` : n.name;
      if (n.type === "dir") { dirs.push(path); continue; }
      out.files++;
      if (want && !path.toLowerCase().includes(want)) continue;
      out.found++;
      if (job.after !== undefined && path <= job.after) continue;
      out.names.push({ path, size: n.size ?? 0, mtime: n.mtime_ms, ...(n.type === "symlink" ? { link: true as const } : {}) });
      if (out.names.length >= job.most * 4) cut();
    }
  }
  cut();
  return out;
}
