// A saved folder that is about to be put away, read while it still arrives, so that its disk is free soon after the last piece:
//   - The site says so by a name in the nights' store, `soon/VOLUME/TIME` (writeSoon).  It gives nothing and ends nothing:
//     a false one only has the copier read what the next night brings it anyway.
//   - The copier reads each piece that is named by its own hash, compares it by the bytes that came, and stores it (readSoon).
//     What it found right it keeps in mind with how it lay in the store: its length, its ETag and its time.
//   - Once the folder is held and its list is written, a piece counts only if it lies there as it lay before (stillRight);
//     every other is read again, and HEAD, the configuration and whatever isn't named by its hash always is (folder.ts).

import { differs, isShut, kept, names, store, type Copy, type Hash, type Nights } from "./copier.ts";
import { again, Failing, hashIn, isFolder, listed, volumePlace, waiting, type Buckets, type FileLine, type Wait } from "./files.ts";
import { NightError, outside, sha256, type Store } from "./night.ts";
import { each } from "./releases.ts";

/** Of each folder: when its first piece was read, and what was right, by its name after the folder's beginning.  Kept for a day (`until`), also when the
 * folder is done: the site may list it once more, and then only what isn't as it was is read again */
export type Early = Map<string, { from: string; until: number; sums: Map<string, { sum: string; line: FileLine }> }>;
const NAME = /^soon\/([^/]+)\/(\d{13})$/, DAY = 24 * 3600_000, NAMED = 3600_000;

/** The site's half: this folder is about to be put away.  Said again and again while it's saved, there's one name for each hour */
export const writeSoon = async (store: Store, volume: string, now = Date.now()): Promise<void> => {
  if (!isFolder(volume)) throw new NightError("that isn't a saved folder");
  const name = `soon/${volume}/${String(now - (now % NAMED)).padStart(13, "0")}`;
  // (the store takes no name twice: one that is there is what was wanted)
  await outside("it couldn't be stored", () => store.add(name, new Uint8Array(0)).catch(async (e) => { if (!(await store.names(name)).includes(name)) throw e; }));
};

const as = (f: { key: string; size: number; etag: string; uploaded: Date }, own: string): FileLine => [f.key.slice(own.length), f.size, f.etag, f.uploaded.getTime()];
const alike = (a: FileLine, b: FileLine) => a.every((x, i) => x === b[i]);

/** The copier's half, for as long as `go` says yes: what has come since the last time.  How many pieces were read.  One that fails is
 * for the next time, or for the folder's own turn, which says why */
export async function readSoon(o: { buckets: Buckets; nights: Nights; files: Copy; hash: Hash; shut: () => Promise<boolean>; now: () => Date; early: Early; go?: () => boolean; wait?: Wait }): Promise<number> {
  const wait = o.wait ?? waiting, go = o.go ?? (() => true), from = o.buckets.folders, now = o.now().getTime(), said = new Map<string, number>();
  for (const n of await outside("the site's folders couldn't be listed", () => again(wait, () => o.nights.names("soon/")))) {
    const m = NAME.exec(n);
    if (m && isFolder(m[1]) && Math.abs(now - Number(m[2])) < DAY) said.set(m[1], Math.max(said.get(m[1]) ?? 0, Number(m[2]) + DAY));
  }
  for (const [v, e] of o.early) if (e.until <= now) o.early.delete(v);
  if (!from || !said.size || (await isShut(o))) return 0;
  let read = 0;
  for (const [volume, until] of said) {
    if (!go()) break;
    const own = volumePlace(volume), was = o.early.get(volume) ?? { from: o.now().toISOString(), until, sums: new Map() }, left: { f: FileLine; size: number }[] = [], failing = new Failing("a folder that is still arriving");
    was.until = Math.max(was.until, until); o.early.set(volume, was);
    for await (const x of listed(from, `${own}repo/`, wait)) { const f = as(x, own), had = was.sums.get(f[0]); if (hashIn(f[0]) && !(had && alike(had.line, f))) left.push({ f, size: f[1] }); }
    if (!left.length) continue;
    const have = await names(o.files, own, wait);
    await each((function* () { for (const x of left) { if (!go()) return; yield x; } })(), async ({ f }) => {
      try {
        const x = (await from.get(own + f[0])) as { arrayBuffer(): Promise<ArrayBuffer> } | null, bytes = x && new Uint8Array(await x.arrayBuffer()), to = kept(own, f).name;
        if (!bytes || (await differs(o.hash, own, f, bytes))) return;
        if (have.get(to) !== f[1]) await store(o.files, to, bytes, wait);
        was.sums.set(f[0], { sum: await sha256(bytes), line: f });
        read++; failing.one(true);
      } catch { failing.one(false); }
    });
  }
  return read;
}

/** Of what was read early, what still lies in the store as it lay then: asked anew, once the folder is held */
export async function stillRight(o: { buckets: Buckets; wait?: Wait }, volume: string, early: Early): Promise<{ from: string; sums: Map<string, [sum: string, size: number]> } | null> {
  const was = early.get(volume), own = volumePlace(volume), sums = new Map<string, [string, number]>();
  if (!was?.sums.size) return null;
  for await (const x of listed(o.buckets.folders!, `${own}repo/`, o.wait)) { const f = as(x, own), had = was.sums.get(f[0]); if (had && alike(had.line, f)) sums.set(f[0], [had.sum, f[1]]); }
  return { from: was.from, sums };
}
/** All of a folder that was read and found right, by its list: kept in mind for a day, for the next list of it */
export function keepRight(early: Early, volume: string, from: string, files: FileLine[], sums: Map<string, [sum: string, size: number]>, now: number): void {
  early.set(volume, { from, until: now + DAY, sums: new Map(files.flatMap((line) => { const s = sums.get(line[0]); return s && hashIn(line[0]) ? [[line[0], { sum: s[0], line }]] : []; })) });
}
