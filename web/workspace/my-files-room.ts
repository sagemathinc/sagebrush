// What of My files this browser holds (my-files.ts): the recent files, not all of them. Files used last stay; once those
// here take more than their share of this browser's storage, the ones not used for longest are let go of, and stay listed,
// to be fetched when they are opened. What the person keeps on this device (contents.ts keep) stays whatever it takes, and
// is fetched as soon as it is listed.
//
// Let go of, a few at a time, by the one tab that syncs: only a file that was read back from Cloud with just these bytes
// (my-files-read.ts), that no tab or page has open, and that wasn't used in the last half hour (VolumeSync.letGo looks at
// the file once more as it does it: used, or kept, since it was chosen, it stays). Never a notebook or a board: their pages save them without looking whether they are
// still here. They count for nothing, then: what they take can't be had back.
import { USED_EVERY_MS, type Entry, type Workspace } from "./api";
import type { BaseStore, VolumeSync } from "./cloud-volume";
import type { ReadBack } from "./my-files-read";
import { DRIVE_FOLDER, identOf } from "./my-files-ws";

const MB = 2 ** 20, GB = 2 ** 30;
export const ROOM = {
  /** by itself: this part of what the browser offers, at most `most`; on a phone, or where the browser doesn't say, `small` */
  part: 10, most: 2 * GB, small: 200 * MB,
  /** what the person may choose instead */
  choices: [200 * MB, GB, 2 * GB, 5 * GB, 20 * GB],
  /** a file used since this long ago stays: half an hour, and as long as a use of it may not have been written down */
  restMs: 30 * 60_000 + USED_EVERY_MS,
  /** let go of until this part of the room is taken, so that it isn't done again for each file */
  until: 0.9,
  atOnce: 50,
  /** kept files fetched at a time; none once this part of the browser's storage is taken */
  fetches: 4, full: 0.9,
};
/** Bytes; "all": every file stays, and is fetched; null: as much as the browser has room for. */
export type Setting = number | "all" | null;
const KEY = "sagebrush-myfiles-room";
export const setting = (store: BaseStore | null): Setting => { const v = store?.get(KEY); return v === "all" ? v : Number(v) > 0 ? Number(v) : null; };
export const choose = (store: BaseStore | null, s: Setting) => store?.set(KEY, s === null ? "" : String(s));

export const isPhone = (n = globalThis.navigator as (Navigator & { userAgentData?: { mobile?: boolean } }) | undefined) => n?.userAgentData?.mobile ?? /Mobi|Android|iPhone|iPad/i.test(n?.userAgent ?? "");
/** The bytes the files here may take. */
export const roomOf = (s: Setting, quota: number | undefined, phone: boolean): number =>
  s === "all" ? Infinity : s ?? Math.min(quota ? quota / ROOM.part : Infinity, phone || !quota ? ROOM.small : ROOM.most);

export type Here = { path: string; size: number; used: number };
const sizeOf = (l: { size: number }[]) => l.reduce((n, f) => n + f.size, 0);
/** Which of `may`, the files that may be let go of, go for the rest, with `others` bytes that can't, to fit in `room`: those
 *  used longest ago. */
export function oldest(may: Here[], others: number, room: number, now: number): string[] {
  let all = sizeOf(may) + others;
  const out: string[] = [];
  if (all <= room) return out;
  for (const f of [...may].sort((a, b) => a.used - b.used)) {
    if (all <= room * ROOM.until || f.used > now - ROOM.restMs) break;
    if (!f.size) continue;
    all -= f.size;
    out.push(f.path);
  }
  return out;
}

/** What is kept on this device and isn't here yet: how many files; `full`: there is no room for them. */
export type Coming = { files: number; full?: true };

export class Room {
  private running: Promise<void> | null = null;
  private again = false;
  constructor(private readonly o: {
    ws: Workspace; sync: VolumeSync; read: ReadBack; store: BaseStore | null;
    /** whether this tab still syncs, and Cloud can be asked */
    going(): boolean;
    /** the paths any tab or page has open; null: not known */
    open(): Promise<string[] | null>;
    bring?(e: Entry): Promise<void>;
    coming(c: Coming | undefined): void;
    /** whether a file is the account's */
    owned(entries: Entry[]): Promise<(e: Entry) => boolean>;
  }) {}

  /** Fetches what is kept and lets go of what there is no room for. */
  run(): Promise<void> {
    if (this.running) { this.again = true; return this.running; }
    return (this.running = (async () => {
      do {
        this.again = false;
        await this.fetchKept();
        await this.letGo();
      } while (this.again && this.o.going());
    })().catch((e) => console.warn("my files: room", e)).finally(() => { this.running = null; }));
  }

  /** The bytes of the data files here, those kept too. */
  async taken(): Promise<number> { const { here, kept } = await this.look(); return sizeOf(here) + kept; }
  private async look() {
    const { ws, store, sync } = this.o, entries = await ws.list("/", { recursive: true }), all = setting(store) === "all", ours = await this.o.owned(entries);
    const folders = new Set(entries.filter((e) => e.keep && e.kind === "folder").map((e) => e.path));
    const stays = (e: Entry) => { if (all || e.keep) return true; if (folders.size) for (let i = e.path.lastIndexOf("/"); i > 0; i = e.path.lastIndexOf("/", i - 1)) if (folders.has(e.path.slice(0, i))) return true; return false; };
    const files = entries.filter((e) => e.kind !== "folder" && !DRIVE_FOLDER.test(e.path.slice(1))), used = await (await ws.cloudFiles()).usedAt(ws, new Set(files.map(identOf)));
    const missing: Entry[] = [], here: (Here & { sha?: string })[] = [];
    let kept = 0;
    for (const e of files) {
      if (e.remote) { if (e.cloud?.vid === sync.vid && !e.cloud.out && stays(e)) missing.push(e); continue; }
      if (e.kind !== "file" || e.missing) continue;
      if (stays(e) || !ours(e)) kept += e.size ?? 0;
      else here.push({ path: e.path, size: e.size ?? 0, used: Math.max(e.updated, used.get(identOf(e)) ?? 0), sha: e.sha256 });
    }
    return { missing, here, kept };
  }

  private async fetchKept() {
    const { bring, coming, going } = this.o;
    const { missing } = await this.look();
    let left = missing.length, bad = 0, full = false;
    if (bring) for (let i = 0; i < missing.length && going() && bad < 3; i += ROOM.fetches) {
      const some = missing.slice(i, i + ROOM.fetches), est = await estimate();
      if (est?.quota && (est.usage ?? 0) + sizeOf(some.map((e) => e.cloud!)) > est.quota * ROOM.full) { full = true; break; }
      coming({ files: left });
      // (one that can't be had doesn't keep the others from coming; several, and Cloud is out of reach: later)
      const got = await Promise.all(some.map((e) => bring(e).then(() => true, (x) => { console.warn("my files: kept", x); return false; })));
      left -= got.filter(Boolean).length;
      bad = got.includes(true) ? 0 : bad + 1;
    }
    coming(left ? { files: left, ...(full ? { full: true as const } : {}) } : undefined);
  }

  private async letGo() {
    const { store, sync, read, going } = this.o, est = await estimate();
    const room = roomOf(setting(store), est?.quota, isPhone());
    if (room === Infinity || !going()) return;
    const since = Date.now(), { here } = await this.look(), sure = await read.files(), rel = (p: string) => p.slice(1).normalize("NFC");
    const may = here.filter((f) => f.sha && sure.get(rel(f.path)) === f.sha);
    if (!oldest(may, sizeOf(here) - sizeOf(may), room, Date.now()).length) return;
    const said = await this.o.open();
    if (!said) return;
    const open = new Set(said), free = may.filter((f) => !open.has(f.path)), go = oldest(free, sizeOf(here) - sizeOf(free), room, Date.now());
    const shaOf = new Map(may.map((f) => [f.path, f.sha!]));
    for (let i = 0; i < go.length && going(); i += ROOM.atOnce) await sync.letGo(new Map(go.slice(i, i + ROOM.atOnce).map((p) => [rel(p), shaOf.get(p)!])), since);
  }
}
const estimate = async () => { try { return await globalThis.navigator?.storage?.estimate?.(); } catch { return undefined; } };
