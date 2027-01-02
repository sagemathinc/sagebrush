// My files' keys in this browser (my-files.ts MyFilesKeys): the account's key chain, with this browser as one of its
// devices (e2e/device-keys.ts), and the drive's key sealed for the account's browsers under it (e2e/volume-keys.ts). The
// keychain's code is the E2E chunk's (sagebrush-e2e.js), fetched when it's first needed.
//
// - Opening asks this browser's own copy of the chain what it is: one of the account's browsers, removed, or never one.
// - In with the recovery code, a browser opens nothing until the person has said which of the others stay: a mark in this
//   browser (e2e/others-stay.ts), from before the code is used, so that a reload, or another tab, doesn't open it either.
// - A new drive is claimed as the account's only once its key is stored under the chain.
// - A removal, a recovery or a new recovery code isn't finished until the drive's key is sealed for the epoch it began. `finish` does that,
//   and is tried again by whichever of the account's browsers sees it isn't done.
import { accountHash } from "../sync-protocol/protocol";
import type { CloudClient, CloudDevice } from "./cloud-client";
import { b64, keepParts, sha256, volumeFetch } from "./cloud-volume";
import type { Bytes, Core, Repo } from "./cloud-core";
import type { Lost } from "./e2e/device-keys";
import type { FileLocation, FolderWalk } from "./locations";
import { e2eAccountOf } from "./e2e-here";
import type { CopyWaits } from "./e2e/volume-keys";
import type { Behind } from "./e2e/device-keys";
import { othersUnsaid, setOthersUnsaid } from "./e2e/others-stay";
import { following, KeyWaits } from "./volume-following";
import { NeedsKeys, NoKeys, type MyFilesKeys, type Need } from "./my-files";

export type Chunk = typeof import("./e2e-start");
type Device = NonNullable<Awaited<ReturnType<Chunk["DeviceKeys"]["load"]>>>;
export type { Device };
type Keys = InstanceType<Chunk["VolumeKeys"]>;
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
  /** …by its name, and by a browser that was one of the account's for a while (e2e/removed-by.ts) */
  byOlder = false;
  /** the key here that can't be read, as the look that stands found it; null: it found none */
  private lost_: Lost | null = null;
  get lost(): Lost | null { return this.lost_; }
  private readonly subs = new Set<() => void>();
  private finishing: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private made: { vid: string; config: Bytes; key: Bytes } | null = null;
  /** why a removal's last step isn't done yet, null when there is none */
  unfinished: Unfinished | null = null;
  /** …and that it is a new recovery code's, not a removal's or a recovery's */
  ofCode = false;
  /** …for hosts' saved copies, each by itself: My files are whole without them (hostlink/copy-waits.ts) */
  copies: CopyWaits[] = [];
  /** …for what it's still to be done, where that is known, and the browser that has to stay until then */
  left: Behind | null = null;
  keep: { name: string; current: boolean } | null = null;
  /** looked for once in each page: a computer's folder may be left behind where My files' own isn't */
  private looked = false;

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
        const { removed, device: was, older } = e as { removed?: boolean; device?: string; older?: boolean };
        need = removed ? "removed" : "approve";
        if (removed) { this.gone = was ?? null; this.byOlder = older === true; }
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
          return { vid, repo: this.follow(m, keys, vid, await core.openWithKey(config, mk)) };
        }
      } finally { mk.fill(0); key.fill(0); this.made = null; }
    }
    let got: { mk: Uint8Array; current: boolean; number: number; print: string };
    // (`own` is the server's word: whose it is, its key says, which has to be sealed under this account's own chain. Another's
    //  isn't, so it is never opened here, nor made this browser's My files)
    try {
      got = await keys.open(own);
      // (the files may be under an earlier one still, which is the one that has to open)
      if (got.number > 1) {
        const n = (await client.head(own).catch((e) => { got.mk.fill(0); throw e; })).key_gen ?? 1;
        if (n !== got.number) { got.mk.fill(0); got = await keys.open(own, n); }
      }
    } catch (e) {
      if (whyOf(e) === "no_row_for_epoch" || whyOf(e) === "older_epoch_unseen") throw new NeedsKeys("unseen");
      if (whyOf(e) === "wont_open" || whyOf(e) === "wrong_key") throw new Error("what Cloud calls your My files isn't sealed with your account's keys, so it wasn't opened");
      throw e;
    }
    try {
      const repo = this.follow(m, keys, own, await core.openWithKey(await client.read(own, "config"), got.mk, this.which(keys, own, got)));
      if ((!got.current || this.device_?.codeUnfinished || !this.looked) && !this.o.reads) void this.finish();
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
    const head = await client.head(vid), keys = new (await this.chunk()).VolumeKeys(this.device_!), got = await keys.openOlder(vid, head.key_gen ?? 1);
    let repo: Repo;
    try { repo = await core.openWithKey(await client.read(vid, "config"), got.mk, this.which(keys, vid, got)); } finally { got.mk.fill(0); }
    const fetch = keepParts(volumeFetch(client, vid), 32 << 20);
    await repo.loadIndex(head.index, fetch, head);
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
  /** Which key the files are under (volume-keys.ts KeyInUse): HEAD's snapshot opened here with the key that Cloud names, by the
   *  core, which finds the same number and print sealed inside. An empty volume has none that says so. */
  private async inUse(m: Chunk, d: Device, vid: string): Promise<{ number: number; before: { number: number; print: string }[] }> {
    const { core, client } = this.o, keys = new m.VolumeKeys(d), head = await client.head(vid), number = head.key_gen ?? 1;
    const got = await keys.open(vid, number);
    if (!head.snapshot) { got.mk.fill(0); throw new Error("there is nothing in My files yet that says which key it is under"); }
    let before: { number: number; print: string }[] = [], repo: Repo;
    try {
      repo = await core.openWithKey(await client.read(vid, "config"), got.mk, { number, print: got.print, known: async (older, under) => { await keys.known(vid, older, under); before = older; } });
    } finally { got.mk.fill(0); }
    const fetch = volumeFetch(client, vid);
    await repo.loadIndex([], fetch, head);
    await repo.snapshot(head.snapshot, fetch);
    return { number, before };
  }
  private which(keys: Keys, vid: string, k: { number: number; print: string }) {
    return { number: k.number, print: k.print, known: (older: { number: number; print: string }[], under: number) => keys.known(vid, older, under) };
  }
  /** `repo`, by whichever key the volume is under, and written under the one the account's browsers have now. */
  private follow(m: Chunk, keys: Keys, vid: string, repo: Repo): Repo {
    const { core, client } = this.o;
    return following(repo, {
      turns: m.TURNS?.on === true,
      open: async (number) => {
        const got = await keys.open(vid, number);
        try { return await core.openWithKey(await client.read(vid, "config"), got.mk, this.which(keys, vid, got)); } finally { got.mk.fill(0); }
      },
      needed: async () => (m.TURNS?.on ? keys.needed() : null),
      key: async (number) => {
        if (!(await keys.numbers(vid)).includes(number)) await this.finish(true);
        if (!(await keys.numbers(vid)).includes(number)) throw new KeyWaits(this.unfinished ?? "failed", this.ofCode);
        const got = await keys.open(vid, number).catch((e) => {
          // (stored so that no browser can open it. The next change of keys makes another)
          if (whyOf(e) === "wont_open" || whyOf(e) === "wrong_key") throw new Error("the new key of My files can't be opened, so nothing goes up. A new recovery code makes another key. Nothing here is lost");
          throw e;
        });
        return { number, print: got.print, key: got.mk };
      },
      print: async (number) => { const got = await keys.open(vid, number); got.mk.fill(0); return got.print; },
    });
  }
  /** A new volume, one for all the tries to store its key. */
  private async make() {
    if (this.made) return this.made;
    const { config, key } = await this.o.core.newVolume();
    const { vid } = await this.o.client.createVolume({ sealed_meta: "", config: b64(config), key_commitment: await sha256(config) });
    return (this.made = { vid, config, key });
  }

  /** Does what is left of a removal, a recovery or a new recovery code (volume-keys.ts sealAgain), if anything is. `after` a
   *  change made just now: not by a try that began before it, which may not have seen it. */
  finish(after = false): Promise<void> {
    if (after && this.finishing) return this.finishing.catch(() => {}).then(() => this.finish());
    return (this.finishing ??= (async () => {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      const d = this.device_;
      if (!d) return;
      const m = await this.chunk();
      const said = () => JSON.stringify([this.unfinished, this.left, this.keep, this.copies]), before = said();
      const r = await m.sealAgain(d, undefined, undefined, (vid) => this.inUse(m, d, vid));
      this.looked = true;
      this.copies = r.copies ?? [];
      if (r.error) console.warn("my files: keys", r.error);
      this.unfinished = r.left ? r.why ?? "failed" : null;
      this.left = r.behind ?? null;
      this.keep = r.keep ?? null;
      // (as sealAgain read the chain: another browser may have replaced the code since)
      this.ofCode = !!r.left && d.ofCode;
      if ((this.unfinished && this.unfinished !== "sign_in") || this.copies.some((c) => c.why === "failed")) this.timer = setTimeout(() => void this.finish(), DRIVE_KEYS.finishMs);
      if (before !== said()) this.tell();
    })().finally(() => { this.finishing = null; }));
  }

  /** Whether something begun here may still make this browser one of the account's (device-keys.ts begunHere). */
  async begun(): Promise<boolean> { return (await this.chunk()).begunHere(await this.id()); }

  close() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.device_ = null;
    this.unfinished = null;
    this.copies = [];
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
