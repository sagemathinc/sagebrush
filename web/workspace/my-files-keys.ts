// My files' keys in this browser (my-files.ts MyFilesKeys): the account's key chain, with this browser as one of its
// devices (e2e/device-keys.ts), and the drive's key sealed for the account's browsers under it (e2e/volume-keys.ts). The
// keychain's code is the E2E chunk's (sagebrush-e2e.js), fetched when it's first needed.
//
// - Opening asks this browser's own copy of the chain what it is: one of the account's browsers, removed, or never one.
// - In with the recovery code, a browser opens nothing until the person has said which of the others stay: a mark in this
//   browser (e2e/others-stay.ts), from before the code is used, so that a reload, or another tab, doesn't open it either.
// - A new drive is claimed as the account's only once its key is stored under the chain.
// - A removal, or a recovery, isn't finished until the drive's key is sealed for the epoch it began. `finish` does that,
//   and is tried again by whichever of the account's browsers sees it isn't done.
import { accountHash } from "../sync-protocol/protocol";
import type { CloudClient, CloudDevice } from "./cloud-client";
import { b64, keepParts, sha256, volumeFetch } from "./cloud-volume";
import type { Bytes, Core, Repo } from "./cloud-core";
import type { Lost } from "./e2e/device-keys";
import type { FileLocation, FolderWalk } from "./locations";
import { e2eAccountOf } from "./e2e-here";
import { othersUnsaid, setOthersUnsaid } from "./e2e/others-stay";
import { NeedsKeys, NoKeys, type MyFilesKeys, type Need } from "./my-files";

export type Chunk = typeof import("./e2e-start");
type Device = NonNullable<Awaited<ReturnType<Chunk["DeviceKeys"]["load"]>>>;
export type { Device };
export type Unfinished = "sign_in" | "unseen" | "failed";
/** My files to look at and copy, nothing else: what a download takes (place-download.ts). */
export type OlderFiles = Pick<FileLocation, "label"> & Required<Pick<FileLocation, "readInParts" | "walk">>;

const REFUSED = new Set(["forked", "chain_fork", "chain_reset", "chain_unanchored", "unsupported_op"]);
const codeOf = (e: unknown) => (e as { code?: string } | null)?.code;
const whyOf = (e: unknown) => (e as { why?: string } | null)?.why;
/** The person's sign-in isn't recent enough for a change of keys. */
export const wantsSignIn = (e: unknown) => codeOf(e) === "sign_in" || codeOf(e) === "fresh_auth_required" || (e instanceof NeedsKeys && e.need === "sign_in");

export const DRIVE_KEYS = {
  /** an unfinished change tried again this long after it failed */
  finishMs: 60_000,
};

export class DriveKeys implements MyFilesKeys {
  private device_: Device | null = null;
  /** the looks at this browser's keys begun so far, the last of them that answered, and what it said */
  private asked = 0;
  private answered = 0;
  private said: Need | null = null;
  /** the device this browser was, found removed */
  private gone: string | null = null;
  /** the key here that can't be read, as the look that stands found it; null: it found none */
  private lost_: Lost | null = null;
  get lost(): Lost | null { return this.lost_; }
  private readonly subs = new Set<() => void>();
  private finishing: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private made: { vid: string; config: Bytes; key: Bytes } | null = null;
  /** why a removal's last step isn't done yet, null when there is none */
  unfinished: Unfinished | null = null;

  /** `account`: the account's id; `hash`: its hash, for a page that knows only that. `reads`: only to read by: a change of
   *  keys that isn't finished is left to My files. */
  constructor(private readonly o: ({ account: string } | { hash: string }) & { reads?: boolean; core: Core; client: CloudClient; chunk?: () => Promise<Chunk> }) {}

  chunk(): Promise<Chunk> { return (this.o.chunk ?? (() => import(/* @vite-ignore */ new URL("/sagebrush-e2e.js", location.href).href) as Promise<Chunk>))(); }
  async id(): Promise<string> { return e2eAccountOf("hash" in this.o ? this.o.hash : await accountHash(this.o.account)); }
  /** Told when what this browser's keys say changed. */
  onChange(f: () => void): () => void { this.subs.add(f); return () => this.subs.delete(f); }
  private tell() { for (const f of this.subs) try { f(); } catch (e) { console.warn("my files: keys", e); } }

  /** This browser as one of the account's, once it was found to be. */
  get current(): Device | null { return this.device_; }
  /** …taken as such: just set up, approved or recovered here. */
  use(d: Device) { this.answered = this.asked; this.said = null; this.lost_ = null; this.device_ = d; this.tell(); }
  /** Whether which of the account's other browsers stay is still to be said here, since a recovery. */
  async undecided(): Promise<boolean> { return othersUnsaid(await this.id()); }
  /** …it is from now on (before a recovery code is used), or isn't any more. */
  async undecide(on: boolean): Promise<void> { await setOthersUnsaid(await this.id(), on); }
  /** `d`'s recovery code was saved, or a new one is: read again if another look has given this browser's device since, which
   *  may still say that it wasn't. */
  async codeSaved(d: Device): Promise<void> {
    if (this.device_ && this.device_ !== d) await this.need().catch((e) => console.warn("my files: keys", e));
    else this.answered = this.asked;
    this.tell();
  }
  /** For the cloud token (cloud-client.ts). */
  async device(): Promise<CloudDevice | null> {
    if (!this.device_ && (await this.need())) return null;
    return this.device_;
  }

  async need(): Promise<Need | null> {
    // (two looks at once: the later one's answer stands)
    const n = ++this.asked, m = await this.chunk(), id = await this.id();
    let need: Need | null = null, device: Device | null = null, lost: Lost | null = null;
    try {
      device = await m.DeviceKeys.load(id);
      if (!device) {
        const s = await m.DeviceKeys.standing(id);
        need = s === "none" ? "setup" : s === "gone" ? "gone" : "approve";
      }
    } catch (e) {
      const c = codeOf(e), status = (e as { status?: number }).status;
      if (c === "no_device") {
        const { removed, device: was } = e as { removed?: boolean; device?: string };
        need = removed ? "removed" : "approve";
        if (removed) this.gone = was ?? null;
      }
      else if (c === "key_lost") { need = "lost"; lost = (e as { lost?: Lost }).lost ?? null; }
      else if (c === "enroll_pending") need = "finishing";
      else if (c === "no_chain") need = "gone";
      else if (c === "plaintext_log") need = "earlier";
      else if (c && REFUSED.has(c)) need = "refused";
      else if (status === 404 || status === 403) throw new NoKeys("this site has no keys for My files");
      else throw e;
    }
    // (looked for once the keys are there: the mark is older than they are)
    const unsaid = await othersUnsaid(id), all = (x: Need | null): Need | null => x ?? (this.device_ && unsaid ? "others" : null);
    if (n <= this.answered) return all(this.said);
    const was = this.device_;
    this.answered = n;
    this.said = need;
    this.lost_ = lost;
    this.device_ = device;
    if (!was !== !device) this.tell();
    return all(need);
  }

  async open(own: string | null): Promise<{ vid: string; repo: Repo }> {
    const need = await this.need();
    if (need) throw new NeedsKeys(need);
    const m = await this.chunk(), { core, client } = this.o, keys = new m.VolumeKeys(this.device_!);
    if (own === null) {
      const { vid, config, key } = await this.make();
      const mk = await keys.store(vid, key).catch((e) => { throw wantsSignIn(e) ? new NeedsKeys("sign_in") : e; });
      try {
        own = await client.claimOwnVolume(vid);
        // (another browser made the account's My files a moment before: that one is opened)
        if (own === vid) {
          return { vid, repo: await core.openWithKey(config, mk) };
        }
      } finally { mk.fill(0); key.fill(0); this.made = null; }
    }
    let got: { mk: Uint8Array; current: boolean };
    // (`own` is the server's word: whose it is, its key says, which has to be sealed under this account's own chain. Another's
    //  isn't, so it is never opened here, nor made this browser's My files)
    try { got = await keys.open(own); } catch (e) {
      if (whyOf(e) === "no_row_for_epoch" || whyOf(e) === "older_epoch_unseen") throw new NeedsKeys("unseen");
      if (whyOf(e) === "wont_open" || whyOf(e) === "wrong_key") throw new Error("what Cloud calls your My files isn't sealed with your account's keys, so it wasn't opened");
      throw e;
    }
    try {
      const repo = await core.openWithKey(await client.read(own, "config"), got.mk);
      if (!got.current && !this.o.reads) void this.finish();
      return { vid: own, repo };
    } finally { got.mk.fill(0); }
  }
  /**
   * My files while a removal isn't finished, in a browser that never opened them (volume-keys.ts openOlder): as they are in
   * Cloud now, to look at and copy. It is no drive: nothing here is bound to it, and nothing goes up.
   */
  async older(): Promise<OlderFiles> {
    const need = this.device_ ? null : await this.need();
    if (need) throw new NeedsKeys(need);
    const { core, client } = this.o, vid = await client.ownVolume();
    if (!vid) throw new Error("the account has no My files");
    const mk = await new (await this.chunk()).VolumeKeys(this.device_!).openOlder(vid);
    let repo: Repo;
    try { repo = await core.openWithKey(await client.read(vid, "config"), mk); } finally { mk.fill(0); }
    const head = await client.head(vid), fetch = keepParts(volumeFetch(client, vid), 32 << 20);
    await repo.loadIndex(head.index, fetch);
    const snap = head.snapshot ? await repo.snapshot(head.snapshot, fetch) : null;
    // (each file's size as it is listed: told before any of it is read, so one that is too large isn't read at all)
    const sizes = new Map<string, number>();
    const older: OlderFiles = {
      label: "My files",
      // (stopped: nothing more is read, and what comes of a read under way is dropped)
      async readInParts(path, part, o = {}) {
        const on = <T>(x: T): T => { if (o.signal?.aborted) throw Object.assign(new Error("stopped"), { code: "stopped" }); return x; };
        part(on(new Uint8Array(0)), sizes.get(path) ?? 0);
        const b = await repo.read(snap!, path.slice(1), async (key, range) => on(await fetch(on(key), range)));
        part(on(b), b.length);
      },
      async walk(dir, max, o = {}) {
        const out: FolderWalk = { files: [], folders: [], bytes: 0, left: { links: 0, others: 0, first: [] } }, todo = [dir === "/" ? "" : dir.slice(1)];
        for (let d; snap && (d = todo.shift()) !== undefined; ) {
          o.signal?.throwIfAborted();
          for (const n of await repo.list(snap, d, fetch)) {
            const path = d ? `${d}/${n.name}` : n.name;
            if (n.type === "symlink") out.left.links++;
            else if (n.type === "dir") { out.folders.push("/" + path); todo.push(path); }
            else { sizes.set("/" + path, n.size); out.files.push({ path: "/" + path, size: n.size, mtime_ms: n.mtime_ms }); out.bytes += n.size; }
            if (out.files.length > max.files || out.folders.length > max.folders || out.bytes > max.bytes) throw Object.assign(new Error("too much to download at once"), { code: "too_large" });
          }
          o.found?.(out.files.length);
        }
        return out;
      },
    };
    // (whatever one ends with, but for its files: nothing that came is kept)
    const done = (e: unknown) => { fetch.clear(); throw e; };
    return { label: older.label, readInParts: (...x) => older.readInParts(...x).catch(done), walk: (...x) => older.walk(...x).catch(done) };
  }
  /** A new volume, one for all the tries to store its key. */
  private async make() {
    if (this.made) return this.made;
    const { config, key } = await this.o.core.newVolume();
    const { vid } = await this.o.client.createVolume({ sealed_meta: "", config: b64(config), key_commitment: await sha256(config) });
    return (this.made = { vid, config, key });
  }

  /** Does what is left of a removal or a recovery (volume-keys.ts sealAgain), if anything is. */
  finish(): Promise<void> {
    return (this.finishing ??= (async () => {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      const d = this.device_;
      if (!d) return;
      const r = await (await this.chunk()).sealAgain(d), was = this.unfinished;
      if (r.error) console.warn("my files: keys", r.error);
      this.unfinished = r.left ? r.why ?? "failed" : null;
      if (this.unfinished && this.unfinished !== "sign_in") this.timer = setTimeout(() => void this.finish(), DRIVE_KEYS.finishMs);
      if (was !== this.unfinished) this.tell();
    })().finally(() => { this.finishing = null; }));
  }

  /** Whether something begun here may still make this browser one of the account's (device-keys.ts begunHere). */
  async begun(): Promise<boolean> { return (await this.chunk()).begunHere(await this.id()); }

  close() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.device_ = null;
    this.unfinished = null;
    this.made?.key.fill(0);
    this.made = null;
    this.tell();
  }
  /** Whether this browser could be added again, once its lost key is forgotten. */
  async canBeAdded(): Promise<boolean> { return (await this.chunk()).DeviceKeys.canBe(await this.id()); }
  /** The key `l` that couldn't be read forgotten, at the person's word, if it's still that one and still can't be: nothing else
   *  goes with it. (A look since then may have found it good.) */
  async forgetLost(l: Lost): Promise<boolean> {
    const now = this.lost_;
    if (!now || now.device !== l.device || !now.approval !== !l.approval || now.other !== l.other) return false;
    return (await this.chunk()).forgetLost(await this.id(), l);
  }
  /** `removed`: only those of the device found removed; another tab may have had this browser approved again since. (What a
   *  recovery left to be said stays: e2e/others-stay.ts.) */
  async forget(removed = false): Promise<void> {
    const m = await this.chunk();
    this.close();
    if (!removed) await m.forgetKeys(await this.id());
    else if (this.gone) await m.forgetKeys(await this.id(), this.gone);
  }
}
