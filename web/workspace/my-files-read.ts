// Which of this browser's copies are in Cloud for certain (my-files.ts): the files this browser has read back from the
// volume. They are the only ones it may delete here (a sign-out, a browser removed). That an upload was answered doesn't
// make one: a file counts once a snapshot read from the volume names it with exactly these bytes.
//
// - A file a pull brought was read from the volume.
// - Of what was sent, each is looked up in the volume's present snapshot, read afresh by a repository of its own: its list
//   of chunks against the bytes here (cloud-core.ts holds), so nothing is downloaded again.
// - Kept between page loads as the generation it was all looked at for, and what wasn't read back of it: at the end of each
//   sync too, and once its pull is done, so that a pull's files count however soon the page is closed after it, and
//   whatever comes of what was still to be sent.
import type { CloudClient } from "./cloud-client";
import type { Bytes, Repo } from "./cloud-core";
import { keepParts, sha256, volumeFetch, type BaseStore, type VolumeSync } from "./cloud-volume";
import type { Copy } from "./my-files-ws";

/** Cloud hasn't got all that opens the files here. */
export class NotWhole extends Error {}
export const READ_BACK = {
  /** no longer than this is waited for one answer of Cloud's (ms) */
  waitMs: 15_000,
  /** packs asked about at once */
  atOnce: 8,
};
type Kept = { generation: number; not: string[] };

export class ReadBack {
  /** what was read back, by path, as its SHA-256 */
  private readonly seen = new Map<string, string>();
  private running: Promise<void> | null = null;
  /** the generation it was last kept at; null: there is more to keep */
  private keptAt: number | null = null;

  constructor(private readonly o: { sync: VolumeSync; files: Copy; client: CloudClient; store: BaseStore | null; open(): Promise<Repo> }) {}
  /** What this browser has read back so far, whichever tab did, as it's kept. */
  private known() {
    const base = this.o.sync.agreed(), kept = this.kept();
    if (base && kept?.generation === base.generation) {
      const not = new Set(kept.not);
      for (const [p, sha] of Object.entries(base.files)) if (!not.has(p)) this.seen.set(p, sha);
    }
  }
  /** Once what another tab kept just before it let go is seen here too: a page sees another's storage a moment late. Not
   *  waited for longer than a second, for that tab may have been closed before it kept anything. */
  async caughtUp(): Promise<void> {
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 50));
      await this.o.sync.fresh();
      if (this.kept()?.generation === this.o.sync.agreed()?.generation) return;
    }
  }
  /** This tab syncs from now on: what the one before it read back is known here, before a sync moves on from there. The
   *  sync's record is read first, as that tab left it; this page may see what it kept beside it a moment later. */
  async takeOver(): Promise<void> {
    await this.o.sync.fresh();
    const kept = this.kept();
    if (kept && kept.generation !== this.o.sync.agreed()?.generation) await this.caughtUp();
    this.known();
  }
  // (beside the sync's own record, whose generation it names: another workspace's copy of the volume read back other files)
  private key() { return `sagebrush-myfiles-read:${this.o.sync.baseKey()}`; }
  private kept(): Kept | null {
    try {
      const v = JSON.parse(this.o.store?.get(this.key()) ?? "null") as Kept | null;
      return v && typeof v.generation === "number" && Array.isArray(v.not) ? v : null;
    } catch { return null; }
  }

  /** A pull wrote these bytes of the volume's at `path`. */
  async pulled(path: string, bytes: Bytes) { this.seen.set(path, await sha256(bytes)); this.keptAt = null; }

  /** Kept for the next page as it is now. */
  keep() {
    if (this.seen.size && this.o.sync.agreed()?.generation !== this.keptAt) this.save();
  }
  private save() {
    const base = this.o.sync.agreed();
    if (!base) return;
    const kept: Kept = { generation: base.generation, not: Object.entries(base.files).filter(([p, sha]) => this.seen.get(p) !== sha).map(([p]) => p) };
    try { this.o.store?.set(this.key(), JSON.stringify(kept)); this.keptAt = base.generation; } catch {} // (not kept: read back again by the next page)
  }

  /** The files here that are in the volume: path -> SHA-256, as this browser and the volume agreed on. */
  async files(): Promise<Map<string, string>> {
    await this.o.sync.fresh();
    this.known();
    return new Map(Object.entries(this.o.sync.agreed()?.files ?? {}).filter(([p, sha]) => this.seen.get(p) === sha));
  }

  /** Reads back what wasn't yet. Throws when the volume can't be read; what was found until then counts. */
  check(): Promise<void> {
    return (this.running ??= this.look().finally(() => { this.running = null; }));
  }
  private async look(): Promise<void> {
    const { sync, files, client, open } = this.o;
    await sync.fresh();
    this.known();
    const base = sync.agreed();
    if (!base) return;
    const todo = Object.entries(base.files).filter(([p, sha]) => this.seen.get(p) !== sha);
    if (todo.length) {
      const head = await client.head(sync.vid);
      if (!head.snapshot) return;
      const repo = await open(), fetch = keepParts(volumeFetch(client, sync.vid));
      await repo.loadIndex(head.index, fetch, head);
      const snap = await repo.snapshot(head.snapshot, fetch);
      for (const [p, sha] of todo) {
        const here = await files.peek(p);
        if (!here || here.sha !== sha) continue; // (changed here since, or not here: not a copy)
        // (a document only pulled, by an earlier page: its text here isn't the volume's bytes, which are read)
        const there = (await sha256(here.bytes)) === sha ? await repo.holds(snap, p, here.bytes, fetch) : (await repo.read(snap, p, fetch).then(sha256, (e: { kind?: string }) => { if (e?.kind === "MissingBlob") return null; throw e; })) === sha;
        if (there) this.seen.set(p, sha);
      }
    }
    this.save();
  }

  /** Those of `files` that Cloud can give back now, asked of its store itself, whatever was read back or is kept here: HEAD, no
   *  older than this browser has seen it, the index files and the snapshot it names, read and opened; in that each file with
   *  its bytes; and every pack that holds it, there and as long as the index says. One of these isn't there: NotWhole. Cloud
   *  didn't answer, or not with that: any other error. `at`: told how many of them were looked at. */
  async inCloud(files: ReadonlyMap<string, string>, at?: (n: number) => void): Promise<Map<string, string>> {
    const { sync, client, open } = this.o, base = sync.agreed(), out = new Map<string, string>();
    if (!base) return out;
    let late: ReturnType<typeof setTimeout> | undefined, over = false, stop = (_: Error) => {};
    const again = () => { clearTimeout(late); if (!over) late = setTimeout(() => stop(new Error("Cloud didn't answer")), READ_BACK.waitMs); };
    const answer = async <T>(p: Promise<T>): Promise<T> => { const v = await p; if (over) throw new Error("no longer asked"); again(); return v; };
    const named = async () => {
      const head = await answer(client.head(sync.vid));
      if (!Number.isSafeInteger(head?.generation) || !Array.isArray(head.index)) throw new Error("HEAD wasn't said");
      return head;
    };
    const look = async (tries = 3): Promise<void> => {
      const head = await named();
      out.clear();
      if (head.generation < base.generation || (head.generation === base.generation && head.snapshot !== base.snapshot)) throw new NotWhole("an older HEAD");
      if (!head.snapshot || !head.index.length) { if (base.snapshot || files.size) throw new NotWhole("HEAD names nothing"); return; }
      const read = volumeFetch(client, sync.vid), fetch = keepParts((key, range) => answer(read(key, range)));
      const repo = await answer(open());
      await repo.loadIndex(head.index, fetch, head);
      const snap = await repo.snapshot(head.snapshot, fetch), sizes = new Map<string, number>();
      let n = 0;
      for (const [p, sha] of files) {
        again(); // (what this browser has to do itself takes its time: again after each step)
        at?.(n++);
        const here = await this.o.files.peek(p), packs = here?.sha === sha ? await repo.packs(snap, p, fetch) : null;
        if (!here || !packs) continue;
        again();
        const same = (await sha256(here.bytes)) === sha;
        again();
        // (a document's text here isn't the volume's bytes, which are read)
        if (!(same ? await repo.holds(snap, p, here.bytes, fetch) : (await sha256(await repo.read(snap, p, fetch))) === sha)) continue;
        for (const x of packs) sizes.set(x.id, x.bytes);
        out.set(p, sha);
      }
      const all = [...sizes];
      await Promise.all(Array.from({ length: READ_BACK.atOnce }, async () => {
        for (let x = all.pop(); x && !over; x = all.pop()) if (!(await answer(client.isLong(sync.vid, "data", ...x)))) throw new NotWhole("a pack isn't there, or not as long");
      }));
      // (what was looked at is what HEAD names still)
      const last = await named();
      if (last.generation === head.generation && last.snapshot === head.snapshot && last.index.join() === head.index.join()) return;
      if (tries === 1) throw new Error("HEAD moves on");
      return look(tries - 1);
    };
    try {
      await Promise.race([look(), new Promise<never>((_, no) => { stop = no; again(); })]);
      return out;
    } catch (e) {
      const { status, kind } = e as { status?: number; kind?: string };
      throw status === 404 || status === 410 || status === 416 || kind === "MissingBlob" || kind === "CorruptBlob" ? new NotWhole(String((e as Error).message)) : e;
    } finally { over = true; clearTimeout(late); }
  }

  forget() {
    this.seen.clear();
    this.keptAt = null;
    try { this.o.store?.set(this.key(), ""); } catch {}
  }
}
