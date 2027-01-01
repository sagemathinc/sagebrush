// A cloud volume's object (plans/cloud-drive-interfaces.md §1 and §3, the DEV subset of A1): one per volume, the only
// writer of its HEAD and of its canonical objects.  The volume is one restic-format repository (v2) at v/<vid>/ in the
// cloud bucket; a device writes only to its push's staging, up/<vid>/<push_id>/, and a commit verifies every staged
// object's SHA-256, copies them all to keys not yet there, and then moves HEAD by a conditional PUT (compare-and-swap),
// at generation base + 1.  A stale base, or a commit that lost the race, is answered 409 with HEAD as it is.
//
// The account's own object of this class ("own:<owner>") also holds its browsers' feed sockets, told of each commit
// (feed.ts).
//
// Behind CLOUD_VOLUMES, for the accounts that may have volumes (web/cloud/sync/cloud-route.ts).  Not here yet (A1's, later): the prune lease, the calls to sweep and
// purge, and billing beyond recording declared_bytes.
import { DurableObject } from "cloudflare:workers";
import { deleteBatch, deleteVolume } from "./r2-delete.mjs";
import { LOC_SHARD, R2_AUTH, r2Config } from "./r2-auth.mjs";
import { pastEnd, sessionEnd, SESSION_CHECK_DUE } from "./session-end.ts";
import { wireText } from "./wire.ts";
import { VolumeFeed, ofAccount } from "./feed.ts";
import { AccountUse, VolumeUse, limitsOf, type Full, type LimitsEnv, type More, type Told } from "./cloud-limits.ts";
import { testMode, type Namespace } from "../../sync/env.ts";
import type { MyFilesEnv } from "./my-files-on.ts";

/** The account object's methods called here (web/cloud/sync/account.ts; SyncEnv's SyncAccount type is core's) */
/** what a volume asks of its account's object: what a device is to it now (and, for the feed, its session; with
 *  `feed`, the account calls feedCheck here when either may have ended), to know a volume is gone, and to tell its sockets of a new HEAD */
type VolumeAccount = { cloudDevice(a: { device: string }): Promise<"session" | "current" | "none">; cloudKey(a: { owner: string; device: string; vid: string; number: number; since: number | null }): Promise<{ is: "session" | "current" | "none"; epoch: number | null; has: boolean; late: boolean }>; cloudFeed(a: { device: string; session: string; feed?: { vid: string; until: number } }): Promise<boolean>; volumeGone(a: { vid: string }): Promise<void>; volumeHead(a: { vid: string; generation: number; snapshot: string; device: string }): Promise<void> };

export const VOLUME = {
  /** a push's lease, renewed while it uploads */
  leaseMs: 15 * 60_000,
  /** a push's whole life, renewals included (below staging's 2-day lifecycle, §3) */
  leaseCapMs: 24 * 3600_000,
  /** how long what an account uses is waited for: after that a push goes on without */
  useMs: 5000,
  /** the repository's config, as the client sends it */
  configMax: 4096,
  /** the sealed metadata (name and settings, sealed under the volume key) */
  metaMax: 4096,
  /** index files one HEAD names */
  indexMax: 1000,
  /** a key file's bytes at most (restic's are about 450) */
  keyMax: 16 * 1024,
  /** the orphan sweep: a volume never committed to is swept only once it is this old... */
  sweepAgeMs: 24 * 3600_000,
  /** ...and no push to it started in this long (staging's lifecycle, §6) */
  sweepPushMs: 48 * 3600_000,
  /**
   * a purge's wait beyond an upload URL's whole life.  R2 checks a URL when its PUT begins, so one begun at the last
   * second lands as late as its sender is slow: this covers the largest object (64 MiB) at 150 kbit/s.  (Slower still,
   * and staging's 2-day lifecycle rule removes it.)  The Worker's own PUT ends well within it (CLOUD.putMs)
   */
  settleMs: 3600_000,
  /** a registry's next look at a volume its sweep kept, and at a job whose switch is off (CLOUD_DELETES, CLOUD_SWEEP) */
  sweepAgainMs: 24 * 3600_000,
  /** ...at a purge still waiting for the last upload to end, and at a delete with more to list */
  purgeAgainMs: 10 * 60_000,
  moreMs: 60_000,
  /** ...and after a failure: this, doubled each time, a day at most */
  retryMs: 3600_000,
  /** volumes an account may have, one whose creation didn't end and one still being deleted too */
  perAccount: 100,
  /** volumes one alarm handles */
  jobsMax: 10,
  /** key ids listed at most */
  keysListMax: 100,
  /** a commit's packs at most: the packs this push adds (each checked staged or stored; the base's are not relisted) */
  packsMax: 1000,
  /** locator shards one call stores at most */
  shardsMax: 200,
  /** a locator shard's bytes at most (about 256 entries, some 30 KB) */
  shardMax: 1 << 20,
  /** objects checked or copied at once (a Worker's R2 calls beyond six wait for one another) */
  atOnce: 5,
  /** feed sockets open at once on a volume: past it the oldest is closed */
  feedSockets: 64,
};
/** The feed's subprotocol (a browser's WebSocket sends no Authorization: its token is the second protocol it offers,
 *  never in the address, which is logged) */
export const FEED_PROTOCOL = "sagebrush-cloud";
/** Why the server closed a feed socket, beside SESSION_CHECK_DUE (connect again, with a fresh token) */
export const FEED_CLOSED = {
  /** the client sent something: the feed takes only "ping" */
  bad: 4400,
  /** the session ended, or the device was removed */
  ended: 4401,
  /** too many sockets on this volume: the oldest goes */
  many: 4408,
  /** the volume was deleted */
  deleted: 4410,
};
/** What a feed socket carries across hibernation: whose it is, when its token lapses, the generation it was last told
 *  (`told`: by this socket, not the one the client connected with), its place in the order they connected in, and
 *  whether the server closed it (the runtime still lists one whose client hasn't answered the close) */
type Feed = { account: string; owner: string; device: string; session: string; until: number; generation: number; told: boolean; n: number; ended?: true };
type FeedHead = Pick<Head, "generation" | "snapshot" | "device" | "time_ms">;
export const HEX64 = /^[0-9a-f]{64}$/;
/** a volume id: 26 lowercase base32 characters, random, never derived from a name (§1) */
export const VID = /^[a-z2-7]{26}$/;

/** A locator object: an index file's delta (its id), or a set, which a compaction makes of many (§3) */
const LOC_OBJECT = /^(?:[0-9a-f]{64}|set-[0-9a-f]{32})$/, LOC_SET = /^set-[0-9a-f]{32}$/;
/** HEAD's locator: the set, its shards' name length, and the index files whose blobs it holds */
export type Locator = { set: string; p: number; covers: string[] };

/** The R2 surface used here (the Workers binding's, narrowed). */
export interface R2Obj {
  key: string;
  etag: string;
  size: number;
  uploaded: Date;
  checksums?: { sha256?: ArrayBuffer };
}
export interface R2Body extends R2Obj {
  body: ReadableStream;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
  range?: { offset?: number; length?: number; suffix?: number };
}
export interface CloudBucket {
  head(key: string): Promise<R2Obj | null>;
  get(key: string, o?: { range?: { offset: number; length?: number } | { suffix: number } }): Promise<R2Body | null>;
  put(key: string, value: ReadableStream | ArrayBuffer | ArrayBufferView | string, o?: { sha256?: string; onlyIf?: Headers | { etagMatches?: string } }): Promise<R2Obj | null>;
  delete(keys: string | string[]): Promise<void>;
  list(o: { prefix: string; cursor?: string; limit?: number }): Promise<{ objects: R2Obj[]; truncated: boolean; cursor?: string }>;
  delete(keys: string | string[]): Promise<void>;
}
export interface VolumeEnv extends MyFilesEnv, LimitsEnv {
  CLOUD_BUCKET?: CloudBucket;
  /** "1": the deletion of an account deletes its volumes; otherwise its purge only waits */
  CLOUD_DELETES?: string;
  /** "1": a registry's alarm sweeps the volumes nothing was ever committed to; otherwise they stay */
  CLOUD_SWEEP?: string;
  SYNC_VOLUME?: Namespace<SyncVolume>;
  R2_ACCOUNT_ID?: string;
  R2_PARENT_ACCESS_KEY_ID?: string;
  R2_PARENT_SECRET_ACCESS_KEY?: string;
  /** the bucket those are for, where it isn't DEV's (r2-auth.mjs) */
  CLOUD_BUCKET_NAME?: string;
  /** From when on a save is refused under an older key than its account's epoch asks for (key_needed): a time,
   *  2027-01-31T12:00:00Z, and only epochs begun after it count. Unset: no save is refused for that. Not before the command line
   *  (sb-cloud) sends the number of its key too: a save that says none counts as under the first key, and would be refused in
   *  every account with a later epoch. */
  CLOUD_KEY_NEEDED_FROM?: string;
}
/** …in ms; null: off, also for what isn't such a time, which the log says. */
function keyNeededFrom(env: VolumeEnv): number | null {
  const t = env.CLOUD_KEY_NEEDED_FROM;
  if (t === undefined || t === "") return null;
  const ms = typeof t === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(t) ? Date.parse(t) : NaN;
  if (Number.isFinite(ms)) return ms;
  console.log("CLOUD_KEY_NEEDED_FROM isn't a time like 2027-01-31T12:00:00Z: off");
  return null;
}
/** The number of a volume's first key. The next ones are each an epoch's number and one more (web/sync/e2e-chain.ts). */
const FIRST_KEY = 1;

type CommitArgs = { owner: string; device: string; push_id: string; base_generation: number; snapshot: string; index: string[]; packs: string[]; locator: unknown; declared_bytes: number; on_conflict?: string; leave?: unknown; key_gen?: unknown; before?: unknown };
/** HEAD's JSON (§3); generation 0 has no snapshot yet. `key_gen`: the number of the key it is under, and `before`: the sealed list
 *  of what was before that key. Left out where there is nothing to say: the volume's first key, and no list. */
export type Head = { v: 1; snapshot: string | null; generation: number; device: string; time_ms: number; declared_bytes: number; index: string[]; locator: Locator | null; sealed_meta: string; key_gen?: number; before?: string };
/** what a refusal says of HEAD as it is now */
export type HeadNow = { snapshot: string | null; generation: number; key_gen?: number; before?: string };
export type VolErr = { error: { status: 400 | 403 | 404 | 409 | 410 | 413 | 429 | 503 | 507; code: string; message: string; head?: HeadNow; full?: Full; absent?: string[]; needed?: number } };
export type VolResult<T> = { ok: T } | VolErr;
/** a delete's progress: every object listed gone, or call again (stuck: a batch left an object; status: R2's answer to it) */
export type Deleted = { state: "deleted" } | { state: "deleting"; stuck: boolean; status?: number };
/** a sweep's answer: the volume kept, and why (forget: the caller's registry row names a volume that isn't its own) */
export type Swept = Deleted | { state: "kept"; why: "owner" | "creating" | "young" | "push" | "staged" | "committed" | "unreadable"; forget?: true };

const err = (status: VolErr["error"]["status"], code: string, message: string, head?: VolErr["error"]["head"]): VolErr => ({ error: { status, code, message, ...(head ? { head } : {}) } });
const b32 = "abcdefghijklmnopqrstuvwxyz234567";
export const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(26)), (x) => b32[x & 31]).join("");
/** whether `v` is a list of at most `max` object ids, each once */
const ids = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length <= max && v.every((x) => typeof x === "string" && HEX64.test(x)) && new Set(v).size === v.length;
/**
 * `f` of each of `items`, some at once: the first refusal in their order, or null.  After a refusal or a throw no more
 * are begun, and it answers only when those begun have ended, so that nothing still runs once its caller's turn is over.
 */
export async function firstRefused<T, R>(items: T[], f: (x: T) => Promise<R | null>): Promise<R | null> {
  let next = 0, end = items.length, bad: R | null = null, threw: { e: unknown } | null = null;
  const run = async () => {
    while (next < end && !threw) {
      const i = next++;
      try {
        const r = await f(items[i]);
        if (r !== null && i < end) [end, bad] = [i, r];
      } catch (e) {
        threw ??= { e };
      }
    }
  };
  await Promise.all(Array.from({ length: VOLUME.atOnce }, run));
  if (threw) throw (threw as { e: unknown }).e;
  return bad;
}
/** A key's number as a client sends it (none: the first), or null for what is none. */
const keyNumber = (v: unknown): number | null => (v === undefined ? FIRST_KEY : Number.isSafeInteger(v) && (v as number) >= FIRST_KEY ? (v as number) : null);
/** …and what HEAD says of its key, as it is answered: nothing for the first. */
const keyOf = (h: Head) => ({ ...(h.key_gen === undefined ? {} : { key_gen: h.key_gen }), ...(h.before === undefined ? {} : { before: h.before }) });
const headNow = (h: Head): HeadNow => ({ snapshot: h.snapshot, generation: h.generation, ...keyOf(h) });
/** The refusal of a save under a key older than `needed`, for a page; the command line has words of its own (cloud-route.ts). */
const olderKey = (code: "key_needed" | "key_lower", status: 400 | 403, needed: number): VolErr => ({ error: { status, code, message: "Reload this page, or update sb-cloud. My files have a new key, and what you changed here waits until then.", needed } });
const hexOf = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
export const keys = {
  volume: (vid: string) => `v/${vid}/`,
  head: (vid: string) => `v/${vid}/HEAD`,
  config: (vid: string) => `v/${vid}/config`,
  data: (vid: string, id: string) => `v/${vid}/data/${id.slice(0, 2)}/${id}`,
  index: (vid: string, id: string) => `v/${vid}/index/${id}`,
  snapshot: (vid: string, id: string) => `v/${vid}/snapshots/${id}`,
  before: (vid: string, id: string) => `v/${vid}/before/${id}`,
  staging: (vid: string, push: string) => `up/${vid}/${push}/`,
  key: (vid: string, id: string) => `v/${vid}/keys/${id}`,
  keys: (vid: string) => `v/${vid}/keys/`,
  locator: (vid: string) => `v/${vid}/sbx/loc/`,
};

export class SyncVolume extends DurableObject<VolumeEnv> {
  private sql: SqlStorage;
  private use: VolumeUse;
  constructor(ctx: DurableObjectState, env: VolumeEnv) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS pushes (push_id TEXT PRIMARY KEY, device TEXT NOT NULL, base_generation INTEGER NOT NULL, started INTEGER NOT NULL, expires INTEGER NOT NULL)");
    // (the one locator set a push may write, named by its first shards)
    // (p: the length of its shards' names, once one is stored; closed: a HEAD naming it was written, or tried)
    this.sql.exec("CREATE TABLE IF NOT EXISTS push_sets (push_id TEXT PRIMARY KEY, object TEXT NOT NULL, p INTEGER, closed INTEGER NOT NULL DEFAULT 0)");
    this.use = new VolumeUse(this.sql);
    // (a sweep that was still deciding when this object last stopped decided nothing: the volume works again)
    this.sql.exec("DELETE FROM meta WHERE k = 'deleting' AND v = 'deciding'");
  }
  private get(k: string): string | null {
    const r = this.sql.exec("SELECT v FROM meta WHERE k = ?", k).toArray()[0] as { v: string } | undefined;
    return r ? r.v : null;
  }
  private set(k: string, v: string) {
    this.sql.exec("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, v);
  }
  private bucket(): CloudBucket {
    const b = this.env.CLOUD_BUCKET;
    if (!b) throw new Error("no cloud bucket bound");
    return b;
  }
  /** This volume, owned by `owner` (an account hash); its id.  Every call starts here (§3: ownership on every call). */
  private own(owner: string): VolResult<string> {
    const o = this.get("owner"), vid = this.get("vid");
    if (!o || !vid) return err(404, "missing", "no such volume");
    if (o !== owner) return err(403, "forbidden", "not this account's volume");
    const d = this.get("deleting");
    // (its own code: "gone" is a lease or a staged object, and a device recreates a missing volume, never its files)
    if (d && d !== "deciding") return err(410, "deleted", "this volume was deleted");
    return { ok: vid };
  }
  /** Whether this volume is that account's, and not deleted: a key is stored for no other (server.ts). */
  async owned(a: { owner: string }): Promise<VolResult<true>> {
    const o = this.own(a.owner);
    return "error" in o ? o : { ok: true };
  }
  /** own(), for a call that writes: refused as well while a sweep decides. */
  private ownToWrite(owner: string): VolResult<string> {
    const o = this.own(owner);
    return "ok" in o && this.get("deleting") ? err(410, "gone", "this volume is being checked: try again") : o;
  }
  // (tests only, off outside test mode: the clock deletes go by, moved ahead)
  private ahead = 0;
  async testAhead(a: { ms: number }): Promise<void> {
    if (testMode(this.env)) this.ahead = a.ms;
  }
  // (tests only, off outside test mode: a named gate a commit waits at, just before its swap, so a test can move HEAD
  // under it and see the swap refuse)
  private gates = new Map<string, { wait: Promise<void>; open: () => void }>();
  async testHold(a: { name: string }): Promise<void> {
    if (!testMode(this.env)) return;
    let open!: () => void;
    this.gates.set(a.name, { wait: new Promise<void>((r) => (open = r)), open });
  }
  async testOpen(a: { name: string }): Promise<void> {
    this.gates.get(a.name)?.open();
    this.gates.delete(a.name);
  }
  /** (tests: a push's lease ended now, as if its time ran out) */
  async testEndLease(a: { push_id: string }): Promise<void> {
    if (!testMode(this.env)) return;
    this.sql.exec("UPDATE pushes SET expires = 0 WHERE push_id = ?", a.push_id);
  }
  /** (tests, of the account's object: the leases its volumes told of have run out) */
  async testRunOut(): Promise<void> {
    if (testMode(this.env)) this.sql.exec("UPDATE push_held SET until = 0");
  }
  /** (tests: counting fails here, or never answers, until told "") */
  private fault: "" | "throws" | "silent" = "";
  async testFault(a: { fault: "" | "throws" | "silent" }): Promise<void> {
    if (testMode(this.env)) this.fault = a.fault;
  }
  private async faulty(): Promise<void> {
    if (this.fault === "throws") throw new Error("a fault");
    if (this.fault === "silent") await new Promise((r) => setTimeout(r, 60_000));
  }
  /** (tests: as if nothing here had ever been counted) */
  async testUncounted(): Promise<void> {
    if (testMode(this.env)) this.sql.exec("DELETE FROM uses WHERE k = 'stored'");
  }
  async testWaiting(a: { name: string }): Promise<boolean> {
    return testMode(this.env) && this.waitingAt.has(a.name);
  }
  private waitingAt = new Set<string>();
  private async gate(name: string): Promise<void> {
    const g = this.gates.get(name);
    if (!g) return;
    this.waitingAt.add(name);
    await g.wait;
    this.waitingAt.delete(name);
  }
  private async readHead(vid: string): Promise<{ head: Head; etag: string } | null> {
    const r = await this.bucket().get(keys.head(vid));
    if (!r) return null;
    return { head: JSON.parse(await r.text()) as Head, etag: r.etag };
  }

  /** A new volume: its config (written here: config isn't content-addressed, so no device writes it, §3) and HEAD at generation 0. */
  async create(a: { owner: string; vid: string; device: string; sealed_meta: string; config: string; key_commitment: string; key?: string }): Promise<VolResult<{ vid: string; generation: number; key?: string }>> {
    if (!VID.test(a.vid)) return err(400, "invalid", "a volume id");
    if (this.get("owner") || this.get("deleting")) return err(409, "conflict", "this volume exists");
    if (typeof a.sealed_meta !== "string" || a.sealed_meta.length > VOLUME.metaMax) return err(400, "invalid", "sealed_meta");
    if (typeof a.key_commitment !== "string" || a.key_commitment.length > 256) return err(400, "invalid", "key_commitment");
    const config = b64bytes(a.config);
    if (!config || config.length === 0 || config.length > VOLUME.configMax) return err(400, "invalid", "config");
    // (the repository's key file, sealed by the passphrase on the page: at most one at creation this week, stored at
    // keys/<its SHA-256> as restic names key files)
    const keyFile = a.key === undefined ? null : b64bytes(a.key);
    if (a.key !== undefined && (!keyFile || keyFile.length === 0 || keyFile.length > VOLUME.keyMax)) return err(400, "invalid", "key");
    // (one create at a time: a volume id names this one object, so a second create of the same id waits for nothing and
    // writes nothing; it is refused before its first await, and the one in progress writes config, key and HEAD alone)
    if (this.creating) return err(409, "conflict", "this volume exists");
    this.creating = true;
    try {
      const b = this.bucket();
      // (a volume id is random and fresh: anything already at its HEAD means it isn't, refused)
      if (await b.head(keys.head(a.vid))) return err(409, "conflict", "this volume exists");
      // (HEAD last: it is what makes the volume exist. A write that fails before it removes what this create wrote, so
      // nothing is left unreachable and a retry of the same id starts clean)
      const keyId = keyFile ? hexOf(await crypto.subtle.digest("SHA-256", keyFile)) : undefined;
      // (each key named before its write: a write whose answer is lost may still have landed)
      const written: string[] = [];
      try {
        written.push(keys.config(a.vid));
        await b.put(keys.config(a.vid), config);
        if (keyFile && keyId) {
          written.push(keys.key(a.vid, keyId));
          await b.put(keys.key(a.vid, keyId), keyFile, { sha256: keyId });
        }
        const head: Head = { v: 1, snapshot: null, generation: 0, device: a.device, time_ms: Date.now(), declared_bytes: 0, index: [], locator: null, sealed_meta: a.sealed_meta };
        written.unshift(keys.head(a.vid));
        const put = await b.put(keys.head(a.vid), JSON.stringify(head), { onlyIf: new Headers({ "if-none-match": "*" }) });
        if (!put) return err(409, "conflict", "this volume exists");
      } catch (e) {
        await b.delete(written).catch(() => {});
        throw e;
      }
      this.set("owner", a.owner);
      this.set("vid", a.vid);
      this.set("key_commitment", a.key_commitment);
      this.set("created", String(Date.now()));
      this.use.count(config.length + (keyFile?.length ?? 0));
      return { ok: { vid: a.vid, generation: 0, ...(keyId ? { key: keyId } : {}) } };
    } finally {
      this.creating = false;
    }
  }
  private creating = false;

  // ---- an account's volumes (§1b), kept by the object named "own:<owner>" as its own volume is: a row for each volume
  // ever started, written before anything of it is stored, so one whose creation died partway is found by its id and no
  // scan of the bucket is ever needed. Ids and times only: no names, no paths. Here and not in the account's sync
  // object, whose data "Delete my synced data" drops: a volume outlives that. The ids are the server's own
  // (cloud-route.ts makes them); no request names one here.
  private volumesTable() {
    this.sql.exec("CREATE TABLE IF NOT EXISTS volumes (vid TEXT PRIMARY KEY, owner TEXT NOT NULL, created_ms INTEGER NOT NULL, state TEXT NOT NULL)");
    // (a job per volume: to sweep it if nothing was ever committed, or to purge it.  due: when next, null for never;
    // asked: the volume was asked to delete itself and hasn't said it was kept, so it can't be claimed)
    this.sql.exec("CREATE TABLE IF NOT EXISTS jobs (vid TEXT PRIMARY KEY, why TEXT NOT NULL, due INTEGER, tries INTEGER NOT NULL, asked INTEGER NOT NULL)");
    this.addJobs();
  }
  /** A sweep's job for every row without a job.  (Whoever calls this, or volumesTable, calls arm next) */
  private addJobs() {
    this.sql.exec("INSERT OR IGNORE INTO jobs (vid, why, due, tries, asked) SELECT vid, 'sweep', created_ms + ?, 0, 0 FROM volumes", VOLUME.sweepAgeMs);
  }
  /** A volume about to be made: its row, "creating", before its first write. */
  async volumeIntent(a: { owner: string; vid: string }): Promise<VolResult<null>> {
    if (this.get("closed")) return err(410, "deleted", "this account's volumes were deleted");
    this.volumesTable();
    // (counted in the step that adds the row: of two for the last place, one gets it)
    const n = Number((this.sql.exec("SELECT COUNT(*) AS n FROM volumes WHERE owner = ?", a.owner).toArray()[0] as { n: number }).n);
    if (n >= VOLUME.perAccount) return err(409, "limit", `this account has ${VOLUME.perAccount} cloud drives, as many as it can have`);
    this.sql.exec("INSERT INTO volumes (vid, owner, created_ms, state) VALUES (?, ?, ?, 'creating')", a.vid, a.owner, Date.now());
    this.addJobs();
    await this.arm();
    return { ok: null };
  }
  /** It exists now. */
  async volumeLive(a: { owner: string; vid: string }): Promise<void> {
    this.volumesTable();
    await this.arm();
    this.sql.exec("UPDATE volumes SET state = 'live' WHERE vid = ? AND owner = ?", a.vid, a.owner);
  }
  /** It was refused before anything was written (a malformed request): no row is kept. */
  async volumeRefused(a: { owner: string; vid: string }): Promise<void> {
    this.volumesTable();
    this.sql.exec("DELETE FROM volumes WHERE vid = ? AND owner = ? AND state = 'creating'", a.vid, a.owner);
    this.sql.exec("DELETE FROM jobs WHERE vid NOT IN (SELECT vid FROM volumes)");
    await this.arm();
  }
  /** The account's volumes, oldest first. */
  async volumeRows(a: { owner: string }): Promise<{ vid: string; created_ms: number; state: "creating" | "live" }[]> {
    this.volumesTable();
    await this.arm();
    return (this.sql.exec("SELECT vid, created_ms, state FROM volumes WHERE owner = ? ORDER BY created_ms, vid", a.owner).toArray() as { vid: string; created_ms: number; state: "creating" | "live" }[]).map((r) => ({ vid: r.vid, created_ms: Number(r.created_ms), state: r.state }));
  }

  // ---- deleting them: the sweep of volumes nothing was ever committed to, and an account's purge.  Driven here, by this
  // object's alarm, from its own rows; the volume itself decides a sweep, in turn with its commits (sweep(), below), and does
  // the deleting.  Nothing is asked to delete unless its own switch is "1": CLOUD_DELETES for a purge, CLOUD_SWEEP for a
  // sweep.
  private on(why: string): boolean {
    return (why === "purge" ? this.env.CLOUD_DELETES : why === "sweep" ? this.env.CLOUD_SWEEP : "") === "1";
  }
  /** When this object is next needed: for its earliest job, or for the first of the account's feeds to end (feed.ts),
   *  whichever comes first; null for neither.  It has one alarm for both, so it is only ever set from here. */
  private nextAlarm(): number | null {
    const jobs = this.sql.exec("SELECT why, MIN(due) AS due FROM jobs WHERE due IS NOT NULL GROUP BY why").toArray() as { why: string; due: number }[];
    const at = Math.min(this.accountFeed.nextEnd(), ...jobs.map((j) => Math.max(Number(j.due) - this.ahead, Date.now() + (this.on(j.why) ? 0 : VOLUME.sweepAgainMs))));
    return at === Infinity ? null : at;
  }
  /** The alarm set for then, unless it already comes sooner. */
  private async arm(): Promise<void> {
    const set = await this.ctx.storage.getAlarm(), at = this.nextAlarm();
    if (at !== null && (set === null || set > at)) await this.ctx.storage.setAlarm(at);
  }
  /** Whether this object is an account's registry ("own:<owner>"), not a volume: only a registry has this table. */
  private isRegistry(): boolean {
    return this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'volumes'").toArray().length > 0;
  }
  private async registryAlarm(): Promise<void> {
    this.volumesTable();
    this.accountFeed.closeEnded();
    if (this.on("purge") || this.on("sweep")) {
      // (one set before the work, so a run that is cut off, however often, is still followed by another)
      await this.ctx.storage.setAlarm(Math.min(Date.now() + VOLUME.retryMs, this.accountFeed.nextEnd()));
      await this.inTurn(() => this.runJobs());
    }
    // (from what there is now: a feed whose end came while this ran is closed, a job or a feed that came is in it)
    this.accountFeed.closeEnded();
    const at = this.nextAlarm();
    if (at === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(at);
  }
  /** The jobs that are due and switched on, one at a time (in turn: two runs at once could leave a kept volume claimable while the other
   *  run is still asking it to delete itself). */
  private async runJobs(): Promise<void> {
    const now = Date.now() + this.ahead;
    const due = this.sql.exec("SELECT v.vid, v.owner, v.created_ms FROM jobs j JOIN volumes v ON v.vid = j.vid WHERE j.due <= ? AND j.why IN (?, ?) ORDER BY j.due LIMIT ?", now, this.on("purge") ? "purge" : "", this.on("sweep") ? "sweep" : "", VOLUME.jobsMax).toArray() as { vid: string; owner: string; created_ms: number }[];
    for (const v of due) await this.runJob(String(v.vid), String(v.owner), Number(v.created_ms));
  }
  private async runJob(vid: string, owner: string, created_ms: number): Promise<void> {
    const job = () => this.sql.exec("SELECT why, tries FROM jobs WHERE vid = ?", vid).toArray()[0] as { why: string; tries: number } | undefined;
    const why = job()?.why;
    if (!why || !this.on(why)) return;
    // (the account's own volume is never swept, however long it stays empty: decided in the same step that marks a job
    // asked, and claimOwnVolume refuses a volume so marked, so one or the other wins)
    if (why === "sweep" && this.get("own_vid") === vid) {
      this.sql.exec("UPDATE jobs SET due = NULL WHERE vid = ?", vid);
      return;
    }
    this.sql.exec("UPDATE jobs SET asked = 1 WHERE vid = ?", vid);
    const ns = this.env.SYNC_VOLUME!, v = ns.get(ns.idFromName("vol:" + vid));
    let r: VolResult<Swept>;
    try {
      r = why === "purge" ? await v.purge({ vid, owner }) : await v.sweep({ vid, owner, created_ms });
    } catch {
      r = err(503, "unavailable", "the volume did not answer");
    }
    const now = Date.now() + this.ahead, j = job();
    // (a purge asked for while the sweep was deciding: the purge's own turn comes next, whatever the sweep said)
    if (!j || j.why !== why) return;
    // (gone, or another account's volume, which this row can't touch: the row goes)
    if ("ok" in r ? r.ok.state === "deleted" || (r.ok.state === "kept" && r.ok.forget) : r.error.status === 403) {
      this.sql.exec("DELETE FROM jobs WHERE vid = ?", vid);
      this.sql.exec("DELETE FROM volumes WHERE vid = ?", vid);
      this.accountFeed.forget(vid);
      this.noted("deleted", () => this.accountUse.forget(vid));
      return;
    }
    if ("ok" in r && r.ok.state === "kept") {
      // (committed: a person's data, never swept, so never looked at again)
      const done = r.ok.why === "committed";
      if (done) this.sql.exec("UPDATE volumes SET state = 'live' WHERE vid = ?", vid);
      this.sql.exec("UPDATE jobs SET asked = 0, tries = 0, due = ? WHERE vid = ?", done ? null : now + VOLUME.sweepAgainMs, vid);
      return;
    }
    if ("ok" in r && r.ok.state === "deleting" && !r.ok.stuck) {
      this.sql.exec("UPDATE jobs SET tries = 0, due = ? WHERE vid = ?", now + (why === "purge" ? VOLUME.purgeAgainMs : VOLUME.moreMs), vid);
      return;
    }
    const tries = Number(j.tries) + 1, status = "error" in r ? r.error.status : r.ok.state === "deleting" ? r.ok.status : undefined;
    this.sql.exec("UPDATE jobs SET tries = ?, due = ? WHERE vid = ?", tries, now + Math.min(VOLUME.retryMs * 2 ** (tries - 1), VOLUME.sweepAgainMs), vid);
    if (tries >= 3) console.log(JSON.stringify({ code: "cloud_delete_failing", why, tries, status }));
  }
  /**
   * An account's purge (sync/server.ts, for a deleted account): every volume it has a row for, and its own volume, are
   * deleted, whatever is in them, and it can have no more.  Resolves to how many are left: called again until none is,
   * and the alarm works on them between calls.
   */
  async purgeVolumes(a: { owner: string }): Promise<{ left: number }> {
    this.volumesTable();
    this.set("closed", "1");
    const own = this.get("own_owner") === a.owner ? this.get("own_vid") : null, now = Date.now() + this.ahead;
    // (one claimed before there were rows)
    if (own) this.addRow(own, a.owner);
    this.sql.exec("UPDATE jobs SET why = 'purge', due = ?, tries = 0 WHERE why <> 'purge'", now);
    // (a volume being deleted is no longer the account's own)
    this.sql.exec("DELETE FROM meta WHERE k = 'own_vid' AND v IN (SELECT vid FROM jobs WHERE why = 'purge')");
    await this.arm();
    if (this.on("purge")) await this.inTurn(() => this.runJobs());
    await this.arm();
    return { left: Number((this.sql.exec("SELECT COUNT(*) AS n FROM volumes").toArray()[0] as { n: number }).n) };
  }
  /** A row for a volume that exists and has none (made before there were rows): its age counts from now. */
  private addRow(vid: string, owner: string): void {
    this.sql.exec("INSERT OR IGNORE INTO volumes (vid, owner, created_ms, state) VALUES (?, ?, ?, 'live')", vid, owner, Date.now());
    this.addJobs();
  }

  // ---- an account's own volume, its "My files" (cloud-route.ts GET and POST own): kept by the object named
  // "own:<owner>", never by a volume's own object (it has no vid of its own), so it is one per account and one at a
  // time; set once, by the first claim, and never cleared here but when that volume is purged. It is changed only from one
  // whose key isn't in the account's key chain (`over`, as cloud-route.ts found it), which stays as it is, with a row
  /** The account's own volume, or null if none is claimed yet. */
  async ownVolume(a: { owner: string }): Promise<{ vid: string | null }> {
    const who = this.get("own_owner");
    // (every page asks this: rows from before there were jobs get theirs, and their alarm)
    this.volumesTable();
    await this.arm();
    return { vid: who === a.owner ? this.get("own_vid") : null };
  }
  /** Claims `vid` (already checked to be one of the account's volumes) as the account's own, if none is: the own
   *  volume as it is after, the first claim's whichever came first (two browsers making one at once agree on it). */
  async claimOwnVolume(a: { owner: string; vid: string; over?: string }): Promise<VolResult<{ vid: string }>> {
    if (!VID.test(a.vid)) return err(400, "invalid", "vid");
    const who = this.get("own_owner");
    if (who !== null && who !== a.owner) return err(403, "forbidden", "not this account's");
    // (rows from before there were jobs get theirs here too, and their alarm)
    this.volumesTable();
    await this.arm();
    const row = () => this.sql.exec("SELECT asked FROM jobs WHERE vid = ?", a.vid).toArray()[0] as { asked: number } | undefined;
    // (no row: made before there were rows, or swept since the caller looked. The volume itself says which)
    const free = [null, a.over ?? null].includes(this.get("own_vid"));
    if (free && !this.get("closed") && !row()) {
      const ns = this.env.SYNC_VOLUME!, h = await ns.get(ns.idFromName("vol:" + a.vid)).head({ owner: a.owner });
      if ("error" in h) return h;
      if (!this.get("closed")) this.addRow(a.vid, a.owner);
      await this.arm();
    }
    if (this.get("closed")) return err(410, "deleted", "this account's volumes were deleted");
    const had = this.get("own_vid");
    if (had && had !== a.over) return { ok: { vid: had } };
    if (row()?.asked) return err(410, "gone", "this volume is being checked: try again");
    // (one from before there were rows has none, and an account's purge finds it by that)
    if (had && had !== a.vid) this.addRow(had, a.owner);
    this.set("own_owner", a.owner);
    this.set("own_vid", a.vid);
    if (had) await this.arm();
    return { ok: { vid: a.vid } };
  }

  // ---- the account's feed (feed.ts), kept by the same "own:<owner>" object: its sockets are the only ones there, and a
  // volume's own object has only those of its change feed (below)
  private accountFeed_: VolumeFeed | null = null;
  private get accountFeed(): VolumeFeed { return (this.accountFeed_ ??= new VolumeFeed(this.ctx, this.env, async () => { this.volumesTable(); await this.arm(); })); }
  /** One of the account's volumes moved its HEAD (that volume's object, after a commit). */
  async accountFeedMoved(a: { vid: string; generation: number }): Promise<void> { return this.accountFeed.moved(a); }
  /** Sessions of the account signed out (server.ts): their feeds end. */
  async accountFeedEnd(a: { sessions: { session: string; expires: number }[] }): Promise<void> { this.accountFeed.end(a); }

  /** The ids of the volume's key files (keys/), for the page to try its passphrase on: the owner's only. */
  async keyIds(a: { owner: string }): Promise<VolResult<{ keys: string[] }>> {
    const o = this.own(a.owner);
    if ("error" in o) return o;
    const prefix = keys.keys(o.ok), ids: string[] = [];
    for (let cursor: string | undefined; ; ) {
      const page = await this.bucket().list({ prefix, cursor, limit: 1000 });
      for (const x of page.objects) {
        const id = x.key.slice(prefix.length);
        if (HEX64.test(id)) ids.push(id);
      }
      if (!page.truncated || ids.length >= VOLUME.keysListMax) break;
      cursor = page.cursor;
    }
    return { ok: { keys: ids.slice(0, VOLUME.keysListMax) } };
  }

  async head(a: { owner: string }): Promise<VolResult<{ snapshot: string | null; generation: number; etag: string; index: string[]; locator: unknown; sealed_meta: string; key_gen?: number; before?: string }>> {
    const o = this.own(a.owner);
    if ("error" in o) return o;
    const h = await this.readHead(o.ok);
    if (!h) return err(404, "missing", "no such volume");
    return { ok: { snapshot: h.head.snapshot, generation: h.head.generation, etag: h.etag, index: h.head.index, locator: locatorOf(h.head), sealed_meta: h.head.sealed_meta, ...keyOf(h.head) } };
  }

  /** What the volume takes in storage: every object of it, as stored (sealed), with the versions it keeps. Listed once for
   *  each HEAD, by its etag: a compaction stores other objects in the same generation (a page is 1000 objects); asked by
   *  many at once, listed once. */
  async usage(a: { owner: string }): Promise<VolResult<{ bytes: number; generation: number }>> {
    const o = this.own(a.owner);
    if ("error" in o) return o;
    const h = await this.readHead(o.ok);
    if (!h) return err(404, "missing", "no such volume");
    const { generation } = h.head;
    if (this.used?.etag !== h.etag) {
      const bytes = (async () => {
        let n = 0;
        for (let cursor: string | undefined; ; ) {
          const page = await this.bucket().list({ prefix: keys.volume(o.ok), cursor, limit: 1000 });
          for (const x of page.objects) n += x.size;
          if (!page.truncated) return n;
          cursor = page.cursor;
        }
      })();
      const used = (this.used = { etag: h.etag, bytes });
      bytes.catch(() => { if (this.used === used) this.used = null; });
    }
    return { ok: { bytes: await this.used!.bytes, generation } };
  }
  private used: { etag: string; bytes: Promise<number> } | null = null;

  private get accountUse(): AccountUse { return (this.accountUse_ ??= new AccountUse(this.sql)); }
  private accountUse_: AccountUse | null = null;
  /** (the account's object) A volume's numbers, told by it. */
  async volumeTold(a: { vid: string; told: Told }): Promise<void> {
    await this.faulty();
    this.accountUse.told(a.vid, a.told);
  }
  /** (the account's object) Whether `more` of `push`, held in `told`, has room; and what the account has stored. */
  async volumeAsks(a: { owner: string; vid: string; told: Told; push: string; more: More; deletes: boolean }): Promise<{ stored: number; full: Full | null }> {
    await this.faulty();
    // (a push of another volume's that ran out: what it sent is asked for. No answer: what it said counts for nothing until there is one)
    const ns = this.env.SYNC_VOLUME;
    if (ns) await Promise.all(this.accountUse.unheard(a.vid, Date.now()).map(async (vid) => {
      const told = await this.known("another volume", () => ns.get(ns.idFromName("vol:" + vid)).useNow({ owner: a.owner }), VOLUME.useMs / 2);
      if (told) this.accountUse.told(vid, told);
    }));
    return this.accountUse.ask(a.vid, a.told, a.push, a.more, a.deletes, limitsOf(this.env), Date.now());
  }
  /** This volume's numbers, for its account's object. */
  async useNow(a: { owner: string }): Promise<Told> {
    const o = this.own(a.owner);
    if ("error" in o) throw new Error("not this account's");
    await this.faulty();
    await this.pushesOver(o.ok);
    return this.use.tell(Date.now(), VOLUME.leaseCapMs);
  }
  private accountObject(owner: string) { const ns = this.env.SYNC_VOLUME!; return ns.get(ns.idFromName("own:" + owner)); }
  /** …told to it now. Not heard, it asks once this volume's pushes have run out, or is told at the next push. */
  private async tellUse(owner: string, vid: string): Promise<void> {
    await this.known("told", async () => this.accountObject(owner).volumeTold({ vid, told: this.use.tell(Date.now(), VOLUME.leaseCapMs) }));
  }
  /** What an account uses refuses a push only where it was counted.  Where counting fails, or takes too long, that is logged and
   *  null: whatever asked goes on. */
  private async known<T>(what: string, f: () => Promise<T>, ms = VOLUME.useMs): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(Object.assign(new Error(), { name: "Late" })), ms); });
      return await Promise.race([f(), late]);
    } catch (e) { return this.unknown(what, e); } finally { clearTimeout(timer); }
  }
  private noted<T>(what: string, f: () => T): T | null {
    try { return f(); } catch (e) { return this.unknown(what, e); }
  }
  private unknown(what: string, e: unknown): null {
    console.log(JSON.stringify({ code: "cloud_use_unknown", what, error: e instanceof Error ? e.name : "" }));
    return null;
  }
  /** What pushes whose time was over at `by` have uploaded is counted, and they are forgotten.  Throws where it can't be: such a
   *  push is kept, to be counted another time. */
  private async pushesOver(vid: string, by = Date.now()): Promise<void> {
    for (const push_id of this.use.over(by, VOLUME.leaseCapMs)) {
      const prefix = keys.staging(vid, push_id);
      for (let cursor: string | undefined; ; ) {
        const page = await this.bucket().list({ prefix, cursor, limit: 1000 });
        this.count(push_id, prefix, page.objects);
        if (!page.truncated) break;
        cursor = page.cursor;
      }
      this.use.forget(push_id);
    }
  }
  /**
   * What the pushes that ended without a commit uploaded is deleted: refused, given up, or their client gone.  Only what is in
   * such a push's own staging, once nothing can want it: its lease is over for settleMs, so no upload of it still comes, no
   * commit of it can be made, and one that was made has HEAD name its own copies, never staging's.  (What a push that did commit
   * left there is for staging's lifecycle.)  Counted before that, or it stays.
   */
  private async deleteLeft(): Promise<void> {
    const vid = this.get("vid");
    if (!vid) return;
    // (only those: of a younger one an upload may still come, to be counted then)
    const by = Date.now() - VOLUME.settleMs;
    await this.pushesOver(vid, by);
    const ended = this.sql.exec("SELECT push_id, started FROM pushes WHERE MIN(expires, started + ?) <= ? AND push_id NOT IN (SELECT push_id FROM push_may)", VOLUME.leaseCapMs, by).toArray() as { push_id: string; started: number }[];
    for (const { push_id, started } of ended) {
      for (let more = true; more; ) {
        const page = await this.bucket().list({ prefix: keys.staging(vid, push_id), limit: 1000 });
        if (page.objects.length) await this.bucket().delete(page.objects.map((x) => x.key));
        more = page.truncated;
      }
      // (the sweep asks when the last one was)
      this.set("last_push", String(Math.max(Number(started), Number(this.get("last_push") ?? 0))));
      this.endPush(push_id);
    }
  }
  /** When that is next due; Infinity: no push is left, or the volume is being deleted, with all of it. */
  private leftDue(): number {
    // (while the sweep is only deciding, it may be kept)
    if ((this.get("deleting") ?? "deciding") !== "deciding") return Infinity;
    const { t } = this.sql.exec("SELECT MIN(MIN(expires, started + ?)) AS t FROM pushes", VOLUME.leaseCapMs).toArray()[0] as { t: number | null };
    return t === null ? Infinity : Math.max(Number(t) + VOLUME.settleMs, Number(this.get("left_again") ?? 0));
  }
  private count(push: string, prefix: string, objects: Iterable<R2Obj>): void {
    const now = Date.now();
    this.use.arrived(push, [...objects].map((x) => ({ name: x.key.slice(prefix.length), size: x.size, at: x.uploaded?.getTime() ?? now })), now);
  }
  private arrived(push: string, prefix: string, objects: Iterable<R2Obj>): void { this.noted("sent", () => this.count(push, prefix, objects)); }
  /** One question to the account's object at a time, each with all that was answered before. */
  private asking<T>(f: () => Promise<T>): Promise<T> {
    const run = this.askTail.then(f);
    this.askTail = run.then(() => {}, () => {});
    return run;
  }
  private askTail: Promise<void> = Promise.resolve();
  /** Whether there is room for `more` of `push`: asked once what this volume's ended pushes sent is counted (known). */
  private async asks(what: string, owner: string, vid: string, push: string, more: More, deletes: boolean): Promise<{ stored: number; full: Full | null } | null> {
    await this.known("pushes", () => this.pushesOver(vid));
    return this.known(what, async () => this.accountObject(owner).volumeAsks({ owner, vid, told: this.use.tell(Date.now(), VOLUME.leaseCapMs), push, more, deletes }));
  }
  /** A push that another of its browser's was begun after asks for room again, before it adds anything: what refuses it, or null. */
  private async awake(owner: string, vid: string, push: string, device: string): Promise<VolErr | null> {
    if (!this.livePush(push, device)) return null;
    return this.asking(async () => {
      const m = this.noted("awake", () => this.use.wake(push));
      const answer = m && (await this.asks("awake", owner, vid, push, m.more, m.deletes));
      if (!answer?.full) return null;
      this.noted("awake", m!.undo);
      return this.refused(answer.full);
    });
  }
  /** What a push stores, one at a time in this volume: it has room for all of it, and keeps that while this runs. */
  private async stores<T>(a: { owner: string; device: string; push_id: string }, f: () => Promise<VolResult<T>>): Promise<VolResult<T>> {
    const o = this.ownToWrite(a.owner), n = (d: number) => { const l = (this.busy.get(a.push_id) ?? 0) + d; if (l) this.busy.set(a.push_id, l); else this.busy.delete(a.push_id); };
    if ("error" in o) return o;
    n(1);
    try {
      return (await this.awake(a.owner, o.ok, a.push_id, a.device)) ?? (await this.inTurn(f));
    } finally { n(-1); }
  }
  private busy = new Map<string, number>();
  private refused(full: Full): VolErr {
    return { error: { status: full.what === "stored" ? 507 : 429, code: "full", message: full.what === "stored" ? "this account's room in Cloud is used up" : "this account has sent as much as it may in one day", full } };
  }

  /** A push in progress (§3): its staging prefix is writable while its lease lives, at most leaseCapMs in all.  `bytes`: of all it
   *  will upload, and no more is taken; `deletes`: it only deletes files.  Refused when the account's limits (cloud-limits.ts)
   *  have no room for it; where what it uses can't be counted, it goes on.  `key_gen`: the number of the key it is sealed under
   *  (none: the first), so that one that would be refused as it is committed uploads nothing.
   *  `cli`: a command-line device asks. */
  async push(a: { owner: string; device: string; base_generation: number; bytes?: number; deletes?: boolean; key_gen?: unknown; cli?: boolean }): Promise<VolResult<{ push_id: string; lease_ms: number; stored?: number; stored_max?: number }>> {
    const o = this.ownToWrite(a.owner);
    if ("error" in o) return o;
    if (!Number.isSafeInteger(a.base_generation) || a.base_generation < 0) return err(400, "invalid", "base_generation");
    if (a.bytes !== undefined && (!Number.isSafeInteger(a.bytes) || a.bytes < 0)) return err(400, "invalid", "bytes");
    const device = a.device, said = a.bytes ?? null, deletes = a.deletes === true, number = keyNumber(a.key_gen), from = keyNeededFrom(this.env);
    if (number === null) return err(400, "invalid", "key_gen");
    // (one under a key older than HEAD's could never be committed: 409, as for any base that HEAD has left, and a page makes it
    // again under HEAD's; a command line that knows no later key can't, and is told so. HEAD is read only for that answer, and
    // what is noted here is never more than HEAD's own number: commit() decides)
    const under = Number(this.get("key_gen") ?? FIRST_KEY);
    if (number < under) {
      if (a.cli) return olderKey("key_lower", 400, under);
      const cur = await this.readHead(o.ok);
      return err(409, "conflict", "HEAD has moved, to a newer key", cur ? headNow(cur.head) : undefined);
    }
    if (from !== null) {
      const is = await this.accountKey(a.owner, device, o.ok, number, from);
      if ("error" in is) return is;
      if (is.ok.late) return is.ok.late;
    }
    return this.asking(async () => {
      // (a volume from before this was counted: once, and no commit beside it)
      if (!this.noted("counted", () => this.use.counted))
        await this.known("count", () => this.inTurn(async () => {
          await this.faulty();
          let n = 0;
          for (let cursor: string | undefined; !this.use.counted; ) {
            const page = await this.bucket().list({ prefix: keys.volume(o.ok), cursor, limit: 1000 });
            for (const x of page.objects) n += x.size;
            if (!page.truncated) this.use.count(n);
            cursor = page.cursor;
          }
        }));
      await this.known("pushes", () => this.pushesOver(o.ok));
      const still = this.ownToWrite(a.owner);
      if ("error" in still) return still;
      // (it is there before it is asked for, so that all that is told of this volume meanwhile holds it)
      const id = randomId(), now = Date.now();
      this.sql.exec("INSERT INTO pushes (push_id, device, base_generation, started, expires) VALUES (?, ?, ?, ?, ?)", id, device, a.base_generation, now, now + VOLUME.leaseMs);
      // (a set an ended push began is free again; its row stays till what it uploaded is deleted)
      this.sql.exec("DELETE FROM push_sets WHERE push_id NOT IN (SELECT push_id FROM pushes WHERE expires >= ?)", now);
      this.volumeAlarm();
      const answer = await this.known("push", async () => {
        // (its pushes from before are mostly given up, and ask again if not)
        this.use.sleep(device, this.busy);
        this.use.begin(id, device, said, deletes);
        return this.accountObject(a.owner).volumeAsks({ owner: a.owner, vid: o.ok, told: this.use.tell(now, VOLUME.leaseCapMs), push: id, more: { stored: said ?? 0, sent: said ?? 0, for: "begins" }, deletes });
      });
      const after = this.ownToWrite(a.owner);
      if (answer?.full || "error" in after) { this.noted("push", () => this.use.forget(id)); this.endPush(id); }
      if ("error" in after) return after;
      if (answer?.full) return this.refused(answer.full);
      return { ok: { push_id: id, lease_ms: VOLUME.leaseMs, ...(answer ? { stored: answer.stored, stored_max: limitsOf(this.env).stored } : {}) } };
    });
  }
  async renew(a: { owner: string; device: string; push_id: string }): Promise<VolResult<{ lease_ms: number }>> {
    const o = this.ownToWrite(a.owner);
    if ("error" in o) return o;
    const p = this.livePush(a.push_id, a.device);
    if (!p) return err(410, "gone", "this push's lease has ended");
    const now = Date.now(), until = Math.min(now + VOLUME.leaseMs, p.started + VOLUME.leaseCapMs);
    if (until <= now) return err(410, "gone", "this push's lease has ended");
    this.sql.exec("UPDATE pushes SET expires = ? WHERE push_id = ?", until, a.push_id);
    return { ok: { lease_ms: until - now } };
  }
  /** Whether `push_id` is a live lease of this device's on this account's volume (the proxy's PUT asks it first), for
   *  `objects`, about to be uploaded. */
  async lease(a: { owner: string; device: string; push_id: string; objects?: { name: string; size: number }[] }): Promise<VolResult<{ vid: string; until_ms: number }>> {
    const o = this.ownToWrite(a.owner);
    if ("error" in o) return o;
    const p = this.livePush(a.push_id, a.device);
    if (!p) return err(410, "gone", "this push's lease has ended");
    const full = a.objects && (await this.awake(a.owner, o.ok, a.push_id, a.device));
    if (full) return full;
    const more = a.objects && this.noted("sends", () => this.use.sends(a.push_id, a.objects!));
    if (more === "said") return err(413, "limit", "this is more than the push said it would upload");
    // (a client that doesn't say how much it will send: what it is about to is asked for each time)
    if (more && more.more > 0) {
      const answer = await this.asking(() => this.asks("upload", a.owner, o.ok, a.push_id, { stored: more.more, sent: more.more, for: "sends" }, more.deletes));
      if (answer?.full) { this.noted("sends", more.undo); return this.refused(answer.full); }
      if (!this.livePush(a.push_id, a.device)) return err(410, "gone", "this push's lease has ended");
    }
    // (until_ms: when the lease ends as it stands now, never past its 24-hour cap; A2's upload URLs expire by then)
    return { ok: { vid: o.ok, until_ms: p.until } };
  }
  // (tests only, off outside test mode: move a push's lease end, to check what's issued near it)
  async testLeaseUntil(a: { push_id: string; expires: number; started?: number }): Promise<void> {
    if (!testMode(this.env)) return;
    this.sql.exec("UPDATE pushes SET expires = ? WHERE push_id = ?", a.expires, a.push_id);
    if (a.started !== undefined) this.sql.exec("UPDATE pushes SET started = ? WHERE push_id = ?", a.started, a.push_id);
    this.volumeAlarm();
  }
  private livePush(id: string, device: string): { started: number; base_generation: number; until: number } | null {
    const r = this.sql.exec("SELECT started, base_generation, expires, device FROM pushes WHERE push_id = ?", id).toArray()[0] as
      | { started: number; base_generation: number; expires: number; device: string }
      | undefined;
    if (!r || r.device !== device || r.expires <= Date.now() || r.started + VOLUME.leaseCapMs <= Date.now()) return null;
    return { started: Number(r.started), base_generation: Number(r.base_generation), until: Math.min(Number(r.expires), Number(r.started) + VOLUME.leaseCapMs) };
  }

  /**
   * A commit (§3): every staged object's SHA-256 checked against its name, all copied to canonical keys not yet there,
   * then HEAD moved by compare-and-swap to generation base + 1.  A stale base, or a race lost at the swap, is 409 with
   * HEAD as it is; a push whose lease ended, or whose staging is missing what the commit names, fails with HEAD unchanged.
   */
  async commit(a: CommitArgs): Promise<VolResult<{ generation: number }>> {
    // (one commit at a time per volume: the object's R2 awaits don't hold its input gate, so two would otherwise
    // interleave, each copying packs of up to 64 MiB; one at a time also bounds the R2 calls in flight)
    return this.stores(a, () => this.commitNow(a));
  }
  /** Commits and deletes, one at a time: a delete never runs beside a commit. */
  private inTurn<T>(f: () => Promise<T>): Promise<T> {
    const run = this.commitTail.then(f);
    this.commitTail = run.then(() => {}, () => {});
    return run;
  }
  private commitTail: Promise<void> = Promise.resolve();
  /** (the site's object, "site:trims") Which life of the site's database this is, by the value its setting has now: every other value
   *  than the last one begins a new life, also one that was there before. It lives here, where setting the database back to an earlier
   *  time doesn't reach. */
  async siteLife(a: { value: string }): Promise<string> {
    if (this.get("life_of") !== a.value) {
      // (since when, in seconds: the first life has no beginning)
      this.set("life_at", this.get("life") === undefined ? "0" : String(Math.ceil(Date.now() / 1000)));
      this.set("life", String(Number(this.get("life") ?? 0) + 1));
      this.set("life_of", a.value);
      console.log(JSON.stringify({ code: "site_life", life: this.get("life"), value: a.value }));
    }
    return this.get("life")!;
  }
  /** …and since when, in seconds: what was asked for before that was asked for in another life. */
  async siteLifeSince(a: { value: string }): Promise<{ life: string; at: number }> {
    return { life: await this.siteLife(a), at: Number(this.get("life_at") ?? 0) };
  }

  private async commitNow(a: CommitArgs): Promise<VolResult<{ generation: number }>> {
    const o = this.ownToWrite(a.owner);
    if ("error" in o) return o;
    const vid = o.ok;
    if (typeof a.snapshot !== "string" || !HEX64.test(a.snapshot)) return err(400, "invalid", "snapshot");
    if (!ids(a.index, VOLUME.indexMax)) return err(400, "invalid", "index");
    if (!ids(a.packs, VOLUME.packsMax)) return err(400, "invalid", "packs");
    // (one object, one role: its canonical key is chosen by the role, so a name in two roles would be readable in one only)
    const number = keyNumber(a.key_gen), before = a.before ?? null;
    if (number === null) return err(400, "invalid", "key_gen");
    if (before !== null && (typeof before !== "string" || !HEX64.test(before))) return err(400, "invalid", "before");
    const roles = [a.snapshot, ...a.index, ...a.packs, ...(before === null ? [] : [before])];
    if (new Set(roles).size !== roles.length) return err(400, "invalid", "the snapshot, index files and packs name distinct objects");
    if (!Number.isSafeInteger(a.declared_bytes) || a.declared_bytes < 0) return err(400, "invalid", "declared_bytes");
    if (!Number.isSafeInteger(a.base_generation) || a.base_generation < 0) return err(400, "invalid", "base_generation");
    // (force needs the person's confirm or an agent grant, A1's; this subset rejects only)
    if ((a.on_conflict ?? "reject") !== "reject") return err(400, "invalid", "on_conflict: only reject here");
    // (the locator: this push's own set; null, none; "keep", HEAD's, below, as when nothing is said, so that a client
    // which knows nothing of locators doesn't drop one)
    const keep = a.locator === undefined || a.locator === "keep", own = keep || a.locator === null ? null : asLocator(a.locator);
    if (!keep && a.locator !== null && !own) return err(400, "invalid", "locator: {set, p, covers}");
    if (own && !own.covers.every((id) => a.index.includes(id))) return err(400, "invalid", "locator: covers an index file the commit doesn't name");
    const push = this.livePush(a.push_id, a.device);
    if (!push) return err(410, "gone", "this push's lease has ended: nothing was committed");
    const notIts = own && this.notItsSet(a.push_id, own);
    if (notIts) return notIts;
    const cur = await this.readHead(vid);
    if (!cur) return err(404, "missing", "no such volume");
    if (a.base_generation !== cur.head.generation) return err(409, "conflict", "HEAD has moved", headNow(cur.head));
    // (a push's base is the generation its snapshot was made from, said when it was opened, and it can't be renamed to
    // the newest one: the same objects sent again under HEAD's number after a 409 would replace the other device's
    // change with nothing said, #22836's loss for a whole volume. 409, as a stale base: pull, merge, open a push on HEAD)
    if (push.base_generation !== a.base_generation) return err(409, "conflict", "this push was opened on another generation", headNow(cur.head));
    // (the key: never an older one than HEAD's. A newer one is the account's, stored for this volume, and comes with the list of
    // what was before it, by which the older files are found; under the same key that list stays as it is)
    const under = cur.head.key_gen ?? FIRST_KEY, from = keyNeededFrom(this.env);
    if (number < under) return olderKey("key_lower", 400, under);
    const asks = number > under || from !== null;
    let late: VolErr | null = null;
    if (asks) {
      const is = await this.accountKey(a.owner, a.device, vid, number, from);
      if ("error" in is) return is;
      late = is.ok.late;
      if (number > under && !(is.ok.has && is.ok.epoch !== null && number <= is.ok.epoch + 1)) return err(400, "key_unknown", "the account has no such key for this volume: nothing was committed");
    }
    if (number > under && cur.head.snapshot !== null && before === null) return err(400, "before_missing", "a newer key comes with the list of what was before it: nothing was committed");
    if (number === under && before !== (cur.head.before ?? null)) return err(400, "before_differs", "under the same key the list of what was before it stays as it is: nothing was committed");
    if (late) return late;
    // ("keep": HEAD's set as it is now, which a compaction may have replaced since this push was opened, for the index
    // files this commit still names)
    const had = keep ? locatorOf(cur.head) : null, covers = (had?.covers ?? []).filter((id) => a.index.includes(id));
    const locator = own ?? (had && covers.length ? { ...had, covers } : null);

    // (what the commit names, and nothing else that is staged: a locator shard never stored is no pack, and is left for
    // staging's lifecycle. Each one's stored SHA-256 is its name: R2 checked it at the PUT, and it is checked again here)
    const b = this.bucket(), prefix = keys.staging(vid, a.push_id);
    const staged = new Map<string, R2Obj>();
    for (let cursor: string | undefined; ; ) {
      const page = await b.list({ prefix, cursor, limit: 1000 });
      for (const x of page.objects) staged.set(x.key.slice(prefix.length), x);
      if (!page.truncated) break;
      cursor = page.cursor;
    }
    this.arrived(a.push_id, prefix, staged.values());
    await this.gate("listed");
    const names = roles.filter((n) => staged.has(n));
    const wrong = await firstRefused(names, async (name) => {
      const h = await b.head(prefix + name);
      if (!h) return err(410, "gone", "a staged object expired during the commit; nothing was committed");
      const sha = h.checksums?.sha256 ? hexOf(h.checksums.sha256) : null;
      return sha === name ? null : err(400, "invalid", "a staged object isn't the object its name says");
    });
    if (wrong) return wrong;
    // (what the commit names: staged now, or already canonical)
    // (every pack the snapshot's index files name: the commit lists them, since the server can't read the sealed index)
    const named = [{ what: "the snapshot", id: a.snapshot, key: keys.snapshot(vid, a.snapshot) }, ...a.index.map((id) => ({ what: "an index file", id, key: keys.index(vid, id) })), ...a.packs.map((id) => ({ what: "a pack", id, key: keys.data(vid, id) })), ...(before === null || before === cur.head.before ? [] : [{ what: "the list of what was before", id: before, key: keys.before(vid, before) }])];
    // (index files, all of them that aren't here: one the store has lost is sent again by a browser that kept it)
    const lost: string[] = [];
    const absent = await firstRefused(named.filter((x) => !staged.has(x.id)), async (x) => {
      if (await b.head(x.key)) return null;
      if (x.what === "an index file") { lost.push(x.id); return null; }
      return err(410, "gone", `${x.what} isn't staged or stored: its staging may have expired; nothing was committed`);
    });
    if (absent) return absent;
    if (lost.length) return { error: { status: 410, code: "gone", message: "an index file isn't staged or stored: its staging may have expired; nothing was committed", absent: lost } };
    // (a pack the client forgot to name would be lost with staging, and HEAD would name an index file whose pack is gone.
    // What is left can't be told from a shard here, so it is refused, unless the client says it means to: the push goes on)
    const left = staged.size - names.length;
    if (left && a.leave !== true) return err(400, "unnamed", `${left} staged object${left === 1 ? " isn't" : "s aren't"} named by this commit: name every pack, or send leave: true; nothing was committed`);

    // (each of those staged to its canonical key, where none is yet: the same name is the same bytes; a few at a time, each
    // streamed)
    const index = new Set(a.index);
    try {
      const lost = await firstRefused(names, async (name) => {
        const to = name === a.snapshot ? keys.snapshot(vid, name) : index.has(name) ? keys.index(vid, name) : name === before ? keys.before(vid, name) : keys.data(vid, name);
        return (await copyStaged(b, prefix + name, to, name, (n) => void this.noted("copied", () => this.use.copied(a.push_id, n)))) ? null : err(410, "gone", "a staged object expired during the commit; nothing was committed");
      });
      if (lost) return lost;
    } catch {
      return err(503, "unavailable", "an object could not be copied; nothing was committed");
    }

    // (the swap: HEAD as read, or nothing)
    await this.gate("swap");
    // (the device again, at the swap: one removed while its commit was copying publishes nothing; and in the same answer
    // whether its key is still the one to save under, as a removal begins an epoch. Asked before the lease, so that nothing is
    // awaited between the lease's check and the swap)
    const still: VolResult<{ late: VolErr | null }> | null = asks ? await this.accountKey(a.owner, a.device, vid, number, from) : await this.stillDevice(a.owner, a.device);
    if (still && "error" in still) return still;
    if (still?.ok.late) return still.ok.late;
    // (the lease again, at the swap: a commit slower than its lease publishes nothing)
    if (!this.livePush(a.push_id, a.device)) return err(410, "gone", "this push's lease ended during the commit: nothing was committed");
    const next: Head = { v: 1, snapshot: a.snapshot, generation: a.base_generation + 1, device: a.device, time_ms: Date.now(), declared_bytes: a.declared_bytes, index: a.index, locator, sealed_meta: cur.head.sealed_meta, ...(number > FIRST_KEY ? { key_gen: number } : {}), ...(before === null ? {} : { before }) };
    if (own) this.closeSet(a.push_id);
    const put = await b.put(keys.head(vid), JSON.stringify(next), { onlyIf: { etagMatches: cur.etag } }).catch((e) => { this.feedLost(); throw e; });
    if (!put) {
      const again = await this.readHead(vid);
      return err(409, "conflict", "HEAD has moved", again ? headNow(again.head) : undefined);
    }
    this.pushEnds(a.push_id, a.device);
    this.noted("committed", () => this.use.committed(Date.now()));
    const told = this.tellUse(a.owner, vid);
    this.set("declared_bytes", String(a.declared_bytes));
    if (number > FIRST_KEY) this.set("key_gen", String(number));
    this.feedTell(next);
    // (the account's sockets are told; a failure to tell is a later pull's, never the commit's)
    try {
      const ns = this.accounts();
      if (ns) await ns.get(ns.idFromName("acct:" + a.owner)).volumeHead({ vid, generation: next.generation, snapshot: a.snapshot, device: a.device });
    } catch {}
    // (…and the account's open browsers, on their feeds, without keeping this commit's answer waiting for them)
    const feeds = this.env.SYNC_VOLUME;
    if (feeds) this.ctx.waitUntil(feeds.get(feeds.idFromName("own:" + a.owner)).accountFeedMoved({ vid, generation: next.generation }).catch(() => {}));
    // (…and what it uses now, before the answer: the next push may be another volume's)
    await told;
    return { ok: { generation: next.generation } };
  }

  /** …of one that lives: what it was given leave to upload can come until its lease would have ended. */
  private pushEnds(id: string, device: string) {
    const until = this.livePush(id, device)?.until ?? 0;
    this.noted("ended", () => this.use.end(id, until));
    this.endPush(id);
  }
  private endPush(id: string) {
    this.sql.exec("DELETE FROM pushes WHERE push_id = ?", id);
    this.sql.exec("DELETE FROM push_sets WHERE push_id = ?", id);
  }

  // ---- the locator (§3): which pack holds a blob, so that a reader needn't load the index files. A cache: readers
  // check every blob they read, and fall back to the index file, so a missing or wrong shard costs time, never bytes.
  //
  // A shard is staged under its SHA-256 like any object, then stored here under its own name, sbx/loc/<object>/<shard>:
  // some hundreds at a time, since a large volume's set has tens of thousands, too many for one commit. A push stores
  // only what is its own: the deltas of index files it has staged and HEAD doesn't have, and one new set. Never over a
  // shard already there: a delta's is as good as the one sent (the same index file's blobs, sealed another time), and is
  // kept; a set's is refused, since a set made again may hold other blobs.

  /** Store `shards`, staged by this push, as locator object `object`'s; `kept`: the names another shard had already.
   *  Safe to send again if the answer was lost. */
  async locatorShards(a: { owner: string; device: string; push_id: string; object: unknown; shards: unknown }): Promise<VolResult<{ stored: number; kept: string[] }>> {
    return this.stores(a, () => this.locatorShardsNow(a));
  }
  private async locatorShardsNow(a: { owner: string; device: string; push_id: string; object: unknown; shards: unknown }): Promise<VolResult<{ stored: number; kept: string[] }>> {
    const o = this.ownToWrite(a.owner);
    if ("error" in o) return o;
    const { object } = a, list = a.shards as { shard: string; sha256: string }[];
    if (typeof object !== "string" || !LOC_OBJECT.test(object)) return err(400, "invalid", "object: an index file's id, or set-<32 hex>");
    const good = (x: { shard?: unknown; sha256?: unknown } | null) => !!x && typeof x === "object" && typeof x.shard === "string" && LOC_SHARD.test(`${object}/${x.shard}`) && typeof x.sha256 === "string" && HEX64.test(x.sha256);
    if (!Array.isArray(list) || list.length < 1 || list.length > VOLUME.shardsMax || !list.every(good) || new Set(list.map((x) => x.shard)).size !== list.length) return err(400, "invalid", `shards: 1 to ${VOLUME.shardsMax} of {shard, sha256}, each shard once`);
    if (!this.livePush(a.push_id, a.device)) return err(410, "gone", "this push's lease has ended");
    const b = this.bucket(), staging = keys.staging(o.ok, a.push_id), to = `${keys.locator(o.ok)}${object}/`;
    if (LOC_SET.test(object)) {
      const its = this.pushSet(a.push_id);
      if (its && its.object !== object) return err(409, "conflict", "a push writes one set");
      if (its?.closed) return err(409, "conflict", "HEAD may name this set already: nothing more is added to it");
      // (a reader finds a blob's shard by its first p digits, so a shard of another width would never be read)
      const p = its?.p ?? list[0].shard.length;
      if (!list.every((x) => x.shard.length === p)) return err(400, "invalid", `a set's shards have names of one length, here ${p}`);
      // (new: nothing is there yet. One that is another push's, or was HEAD's, can't be added to)
      if (!its) {
        if ((await b.list({ prefix: to, limit: 1 })).objects.length || this.sql.exec("SELECT 1 FROM push_sets WHERE object = ?", object).toArray().length) return err(409, "conflict", "this set exists");
        this.sql.exec("INSERT INTO push_sets (push_id, object) VALUES (?, ?)", a.push_id, object);
      }
    } else {
      const cur = await this.readHead(o.ok);
      if (!cur) return err(404, "missing", "no such volume");
      if (cur.head.index.includes(object)) return err(409, "conflict", "HEAD has this index file already");
      if (!(await b.head(staging + object))) return err(410, "gone", "stage the index file before its locator's shards");
    }
    const kept: string[] = [];
    const store = async ({ shard, sha256 }: { shard: string; sha256: string }): Promise<VolErr | null> => {
      const sha = (x: R2Obj) => (x.checksums?.sha256 ? hexOf(x.checksums.sha256) : null);
      const there = await b.head(to + shard);
      if (there && sha(there) !== sha256) {
        if (LOC_SET.test(object)) return err(409, "conflict", `another shard has this name: ${shard}`);
        kept.push(shard);
      }
      if (there) return stored(shard);
      const from = await b.head(staging + sha256);
      if (!from) return err(410, "gone", "a shard isn't staged: its staging may have expired");
      if (sha(from) !== sha256) return err(400, "invalid", "a staged object isn't the object its name says");
      if (from.size > VOLUME.shardMax) return err(400, "invalid", "a shard is at most 1 MiB");
      return (await copyStaged(b, staging + sha256, to + shard, sha256, (n) => void this.noted("copied", () => this.use.copied(a.push_id, n)))) ? stored(shard) : err(410, "gone", "a shard's staging expired");
    };
    // (a set has something in it, and shards of this width, only once one is there)
    const stored = (shard: string) => {
      if (LOC_SET.test(object)) this.sql.exec("UPDATE push_sets SET p = ? WHERE push_id = ? AND p IS NULL", shard.length, a.push_id);
      return null;
    };
    try {
      const bad = await firstRefused(list, store);
      if (bad) return bad;
      // (out of staging. Not the index file, should a client name it as a shard)
      await b.delete(list.map((x) => x.sha256).filter((id) => id !== object).map((id) => staging + id));
    } catch {
      return err(503, "unavailable", "a shard could not be stored: send these again");
    }
    return { ok: { stored: list.length - kept.length, kept: kept.sort() } };
  }
  private pushSet(push: string): { object: string; p: number | null; closed: number } | null {
    return (this.sql.exec("SELECT object, p, closed FROM push_sets WHERE push_id = ?", push).toArray()[0] as { object: string; p: number | null; closed: number } | undefined) ?? null;
  }
  /** Nothing more is added to the push's set: a HEAD that names it is about to be written, and that write may land with
   *  its answer lost. */
  private closeSet(push: string) {
    this.sql.exec("UPDATE push_sets SET closed = 1 WHERE push_id = ?", push);
  }
  /** The refusal of a locator that isn't the set this push has stored shards of, named by as many digits as it says.
   *  Asked once the push is known to be live: an ended push's set is forgotten with it. */
  private notItsSet(push: string, l: Locator): VolErr | null {
    const its = this.pushSet(push);
    if (its?.object !== l.set || its.p === null) return err(400, "invalid", "locator: a set this push has stored");
    return its.p === l.p ? null : err(400, "invalid", `locator: p is ${its.p}, the length of the set's shards' names`);
  }

  /**
   * A compaction (§3): HEAD's locator becomes this push's set, by compare-and-swap, and nothing else in HEAD changes.
   * Its generation neither: that numbers the volume's contents, and a push made from the same snapshot is still based
   * on it.  HEAD may have moved since the set was begun: a set stays right for every index file it covers, so it is
   * taken for those HEAD still names.  409 if that is none, or fewer than HEAD's present set covers.
   */
  async setLocator(a: { owner: string; device: string; push_id: string; locator: unknown }): Promise<VolResult<{ generation: number }>> {
    return this.inTurn(async () => {
      const o = this.ownToWrite(a.owner);
      if ("error" in o) return o;
      if (!this.livePush(a.push_id, a.device)) return err(410, "gone", "this push's lease has ended");
      const l = asLocator(a.locator);
      if (!l) return err(400, "invalid", "locator: {set, p, covers}");
      const notIts = this.notItsSet(a.push_id, l);
      if (notIts) return notIts;
      const cur = await this.readHead(o.ok);
      if (!cur) return err(404, "missing", "no such volume");
      const has = new Set(cur.head.index), covers = l.covers.filter((id) => has.has(id));
      if (!covers.length || covers.length < (locatorOf(cur.head)?.covers.length ?? 0)) return err(409, "conflict", "HEAD's locator covers as much without this set", headNow(cur.head));
      await this.gate("swap");
      // (the device, then the lease, at the swap: as a commit's)
      const still = await this.stillDevice(a.owner, a.device);
      if (still) return still;
      if (!this.livePush(a.push_id, a.device)) return err(410, "gone", "this push's lease has ended");
      // (commits wait their turn, so nothing here moves HEAD meanwhile. Should it have moved all the same, the push and
      // its set are still good, and the client sends this again)
      this.closeSet(a.push_id);
      const put = await this.bucket().put(keys.head(o.ok), JSON.stringify({ ...cur.head, locator: { ...l, covers } } satisfies Head), { onlyIf: { etagMatches: cur.etag } });
      if (!put) return err(503, "unavailable", "HEAD moved during the compaction: send it again");
      this.pushEnds(a.push_id, a.device);
      return { ok: { generation: cur.head.generation } };
    });
  }

  private accounts() {
    return this.env.SYNC_ACCOUNT as Namespace<VolumeAccount> | undefined;
  }

  // ---- the change feed (§3): a socket is told each new HEAD, {type: "head", generation, snapshot, device, time_ms},
  // each generation at most once and never an older one after a newer. A client connects with the generation it has
  // (`since`); if HEAD is another, HEAD is the first thing it is told. HEAD alone, not the generations between: each is
  // the whole volume, so the newest is all there is to pull (and its snapshot's parents say what came before).
  //
  // What a socket is told, it is told in turn (feedTurn), in the order the commits made it: its first HEAD, read after it
  // was open, and each commit since. So a slow answer to one delays that socket's next, and never overtakes or loses one.
  // A first HEAD read only after a commit isn't told: it would pass over the commits still to be told, which say it all.
  //
  // Nothing is sent before asking that the device is still the account's and its session still live. Both are also asked
  // when the account says either may have ended (feedCheck). A socket ends with the token it came with (15 minutes): the
  // alarm closes a quiet one. A client pings when it connects, and to find a connection that died.

  /** The feed's upgrade, from the Worker, which checked the origin, the session, the token and the device. */
  async fetch(req: Request): Promise<Response> {
    if (req.headers.get("x-feed-account") !== null) return this.accountFeed.connect(req);
    const h = (k: string) => req.headers.get("x-cloud-" + k) ?? "";
    const no = (status: number, code: string) => Response.json({ error: { code, message: code } }, { status });
    const att: Feed = { account: h("account"), owner: h("owner"), device: h("device"), session: h("session"), until: Number(h("until")), generation: Number(h("since")), told: false, n: 0 };
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return no(426, "invalid");
    const o = this.own(att.owner);
    if ("error" in o) return no(o.error.status, o.error.code);
    // (the account keeps that this volume has a socket open until then: what may end one is told here at once)
    const ns = this.accounts();
    const live = ns ? await ns.get(ns.idFromName("acct:" + att.owner)).cloudFeed({ device: att.device, session: att.session, feed: { vid: o.ok, until: att.until } }).catch(() => null) : null;
    if (live === null) return no(503, "unavailable");
    if (!live) return no(403, "removed");
    const again = this.own(att.owner);
    if ("error" in again) return no(again.error.status, again.error.code);
    // ---- from here to acceptWebSocket, nothing awaits
    if (pastEnd(att.until)) return no(401, "forbidden");
    const open = this.feedOpen();
    if (open.length >= VOLUME.feedSockets) this.feedEnd(open[0], FEED_CLOSED.many, "too many sockets on this volume");
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    server.serializeAttachment({ ...att, n: open.length ? this.feedOf(open.at(-1)!).n + 1 : 1 } satisfies Feed);
    this.volumeAlarm();
    // (asked again now that the socket is among those feedCheck looks at: an end told before that is not missed)
    this.ctx.waitUntil(this.feedTurn(server, async () => {
      const head = (await this.readHead(o.ok))?.head ?? null, first = this.firstTell.get(server);
      return head && first !== undefined && head.generation >= first ? "told by its commits" : head;
    }));
    return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": FEED_PROTOCOL } });
  }
  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (ofAccount(ws)) return this.accountFeed.message(ws, raw);
    this.feedEnd(ws, FEED_CLOSED.bad, "the feed takes only ping");
  }
  async webSocketClose(ws: WebSocket) {
    try { ws.close(); } catch {}
  }
  /** An object has one alarm: a registry's is its deletes' and its account's feeds' (above); a volume's is its feed's,
   *  where the first socket to end has: it and any other past its token's end are closed; and its ended pushes' (deleteLeft). */
  async alarm(): Promise<void> {
    if (this.isRegistry()) return this.registryAlarm();
    for (const ws of this.feedOpen()) if (pastEnd(this.feedOf(ws).until)) this.feedEnd(ws, SESSION_CHECK_DUE, "connect again");
    if (this.leftDue() <= Date.now()) {
      // (not before then, if it fails. Set before the work, so a run that is cut off is still followed by another)
      this.set("left_again", String(Date.now() + VOLUME.retryMs));
      this.volumeAlarm();
      try { await this.deleteLeft(); this.set("left_again", "0"); } catch (e) { console.log(JSON.stringify({ code: "cloud_uploads_left", error: e instanceof Error ? e.name : "" })); }
    }
    this.volumeAlarm();
  }
  private volumeAlarm() {
    const at = Math.min(this.leftDue(), ...this.feedOpen().map((ws) => this.feedOf(ws).until));
    void (at === Infinity ? this.ctx.storage.deleteAlarm() : this.ctx.storage.setAlarm(at));
  }

  private feedOf(ws: WebSocket): Feed {
    return ws.deserializeAttachment() as Feed;
  }
  /** The sockets the server hasn't closed, the oldest first. */
  private feedOpen(): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === 1 && !this.feedOf(ws).ended).sort((a, b) => this.feedOf(a).n - this.feedOf(b).n);
  }
  private feedEnd(ws: WebSocket, code: number, why: string) {
    try {
      ws.serializeAttachment({ ...this.feedOf(ws), ended: true } satisfies Feed);
      ws.close(code, why);
    } catch {
      // (closed meanwhile)
    }
  }
  /** Whether a socket may be told something now; if not, it is closed. */
  private async feedLive(ws: WebSocket): Promise<boolean> {
    const f = this.feedOf(ws), ns = this.accounts();
    let is: "live" | "ended" | "unknown" = "unknown";
    if (!pastEnd(f.until) && ns)
      try {
        const [device, session] = await Promise.all([ns.get(ns.idFromName("acct:" + f.owner)).cloudFeed({ device: f.device, session: f.session }), sessionEnd(this.env, f.session, f.account, false)]);
        is = !device || session === "gone" ? "ended" : session === "unknown" ? "unknown" : "live";
      } catch {}
    if (is === "live" && !pastEnd(f.until)) return true;
    // (one that can't be asked about is told nothing: it connects again, and is asked about afresh)
    if (is === "ended") this.feedEnd(ws, FEED_CLOSED.ended, "this device or its session ended");
    else this.feedEnd(ws, SESSION_CHECK_DUE, "connect again");
    return false;
  }
  private turns = new WeakMap<WebSocket, Promise<void>>();
  /** the first commit's generation a socket was to be told since it opened */
  private firstTell = new WeakMap<WebSocket, number>();
  /** One thing told to one socket, after everything it is being told already.  `head`: what, read in its turn. */
  private feedTurn(ws: WebSocket, head: () => FeedHead | Promise<FeedHead | "told by its commits" | null>): Promise<void> {
    const turn = (this.turns.get(ws) ?? Promise.resolve()).then(async () => {
      if (this.feedOf(ws).ended || !(await this.feedLive(ws))) return;
      const h = await Promise.resolve().then(head).catch(() => null);
      const f = this.feedOf(ws);
      if (f.ended) return;
      // (HEAD couldn't be read, so the client connects again rather than wait for the next commit to learn of this one;
      // or the token lapsed during the read)
      if (!h || pastEnd(f.until)) return this.feedEnd(ws, SESSION_CHECK_DUE, "connect again");
      // (told already: HEAD, read in an earlier turn, had it. A client's own `since` is only what it says: one ahead of
      // HEAD is told HEAD as well)
      if (h === "told by its commits") return;
      if (f.told ? h.generation <= f.generation : h.generation === f.generation) return;
      try {
        wireText(ws, JSON.stringify({ type: "head", generation: h.generation, snapshot: h.snapshot, device: h.device, time_ms: h.time_ms }));
        ws.serializeAttachment({ ...f, generation: h.generation, told: true } satisfies Feed);
      } catch {
        // (closed meanwhile)
      }
    });
    this.turns.set(ws, turn);
    return turn;
  }
  /** Every socket is told of a new HEAD, in its turn. */
  private feedTell(h: FeedHead) {
    for (const ws of this.feedOpen()) {
      if (!this.firstTell.has(ws)) this.firstTell.set(ws, h.generation);
      this.ctx.waitUntil(this.feedTurn(ws, () => h));
    }
  }
  /** What HEAD is now isn't known (its write's answer was lost): each client connects again and is told what it finds. */
  private feedLost() {
    for (const ws of this.feedOpen()) this.feedEnd(ws, SESSION_CHECK_DUE, "connect again");
  }
  /** A device or a session of the account may have ended: the sockets it had here are closed. */
  async feedCheck(): Promise<void> {
    await Promise.all(this.feedOpen().map((ws) => this.feedLive(ws)));
  }

  /** What the account says of key `number` of volume `vid`, in the answer that says whether `device` is one of its own; or the
   *  refusal of one that isn't, or of an account that can't say. `late`: the refusal of a key older than the one that an epoch
   *  begun after `from` asks for. */
  private async accountKey(owner: string, device: string, vid: string, number: number, from: number | null): Promise<VolResult<{ epoch: number | null; has: boolean; late: VolErr | null }>> {
    const ns = this.accounts();
    const r = ns ? await ns.get(ns.idFromName("acct:" + owner)).cloudKey({ owner, device, vid, number, since: from }).catch(() => null) : null;
    if (r === null) return err(503, "unavailable", "the account's keys couldn't be checked; nothing was committed");
    if (r.is === "none") return err(403, "removed", "this device isn't one of the account's now: nothing was committed");
    const late: VolErr | null = !r.late || r.epoch === null ? null : olderKey("key_needed", 403, r.epoch + 1);
    return { ok: { epoch: r.epoch, has: r.has, late } };
  }
  /** Null if `device` is still one of account `owner`'s; else the refusal (also when its account can't say). */
  private async stillDevice(owner: string, device: string): Promise<VolErr | null> {
    const ns = this.accounts();
    const is = ns ? await ns.get(ns.idFromName("acct:" + owner)).cloudDevice({ device }).catch(() => null) : null;
    if (is === null) return err(503, "unavailable", "this device's membership couldn't be checked; nothing was committed");
    return is === "none" ? err(403, "removed", "this device isn't one of the account's now: nothing was committed") : null;
  }

  /**
   * The orphan sweep (§6): delete volume `vid` if nothing was ever committed to it.  Called for a row of account
   * `owner`'s registry, made at `created_ms`.  The row is only a hint: it can make this keep a volume, never delete one.
   * Kept unless the volume is that account's (or has no owner: a create that never finished), is a day old, has had no
   * push for two days, has nothing in staging, has HEAD as its create wrote it, and holds nothing a create doesn't write
   * (so what a failed first commit had copied keeps it: only a purge deletes that).  While it decides, no push, renewal
   * or commit starts.
   */
  async sweep(a: { vid: string; owner: string; created_ms: number }): Promise<VolResult<Swept>> {
    if (!Number.isSafeInteger(a.created_ms)) return err(400, "invalid", "created_ms");
    const bad = this.notThis(a);
    return bad ?? this.inTurn(() => this.sweepNow(a));
  }
  private async sweepNow(a: { vid: string; owner: string; created_ms: number }): Promise<VolResult<Swept>> {
    const kept = (why: Extract<Swept, { state: "kept" }>["why"], forget?: true): VolResult<Swept> => ({ ok: { state: "kept", why, ...(forget ? { forget } : {}) } });
    const owner = this.get("owner");
    if (owner && owner !== a.owner) return kept("owner", true);
    if (this.creating) return kept("creating");
    if (this.get("deleting")) return this.deleteNow(a.vid);
    const c = r2Config(this.env);
    if ("missing" in c) return err(503, "unavailable", `direct storage access isn't configured (${c.missing})`);
    this.set("deleting", "deciding");
    try {
      const now = Date.now() + this.ahead;
      // (the row's age too: its create may not have reached this object yet)
      if (now - Math.max(a.created_ms, owner ? Number(this.get("created")) : 0) < VOLUME.sweepAgeMs) return kept("young");
      const { t } = this.sql.exec("SELECT MAX(started) AS t FROM pushes").toArray()[0] as { t: number | null };
      if (now - Math.max(Number(t ?? 0), Number(this.get("last_push") ?? 0)) < VOLUME.sweepPushMs) return kept("push");
      const never = await this.neverCommitted(a.vid).catch(() => "unreadable" as const);
      if (never !== true) return kept(never);
      if (await this.staged(a.vid)) return kept("staged");
      const made = await this.asCreated(a.vid);
      if (made === null) return kept("unreadable");
      if (now - made < VOLUME.sweepAgeMs) return kept("young");
      await this.gate("sweep");
      this.set("deleting", String(now));
    } finally {
      this.sql.exec("DELETE FROM meta WHERE k = 'deleting' AND v = 'deciding'");
    }
    return this.deleteNow(a.vid);
  }

  /** Whether HEAD says nothing was ever committed: only generation 0 with nothing in it does, or no HEAD where no create
   *  finished.  Throws if R2 didn't answer (a HEAD that isn't JSON, or contradicts itself, is "unreadable"). */
  private async neverCommitted(vid: string): Promise<true | "committed" | "unreadable"> {
    const h = await this.readHead(vid).catch((e) => { if (e instanceof SyntaxError) return undefined; throw e; });
    // (a finished volume always has a HEAD: without one it is broken, not empty, and isn't touched)
    if (h === null) return this.get("owner") ? "unreadable" : true;
    const x: Partial<Head> | null | undefined = h?.head;
    if (typeof x?.generation !== "number") return "unreadable";
    if (x.generation !== 0) return "committed";
    // (what create() writes in every field a commit changes, but device and time)
    return x.v === 1 && x.snapshot === null && Array.isArray(x.index) && x.index.length === 0 && x.declared_bytes === 0 && x.locator === null ? true : "unreadable";
  }
  /**
   * The volume's objects, if a create, finished or cut short, explains every one: config, key files (each named by a
   * SHA-256), HEAD.  Locator shards as well, which a first push may store before its commit: they say only where blobs
   * are, and none was committed.  When the youngest was stored (0: there is none), or null if anything else is there.
   */
  private async asCreated(vid: string): Promise<number | null> {
    const loc = keys.locator(vid);
    const its = (k: string) => k === keys.head(vid) || k === keys.config(vid) || (k.startsWith(keys.keys(vid)) && HEX64.test(k.slice(keys.keys(vid).length))) || (k.startsWith(loc) && LOC_SHARD.test(k.slice(loc.length)));
    let youngest = 0;
    for (let cursor: string | undefined; ; ) {
      const l = await this.bucket().list({ prefix: `v/${vid}/`, cursor, limit: 1000 });
      if (!l.objects.every((o) => its(o.key))) return null;
      for (const o of l.objects) youngest = Math.max(youngest, o.uploaded.getTime());
      if (!l.truncated) return youngest;
      cursor = l.cursor;
    }
  }
  /** Whether anything is in the volume's staging (a page may be empty and not the last). */
  private async staged(vid: string): Promise<boolean> {
    const l = await this.bucket().list({ prefix: `up/${vid}/`, limit: 1 });
    return l.objects.length > 0 || l.truncated;
  }

  /**
   * Delete the volume with everything in it, whatever its generation: for an account's purge, or a person's own
   * confirmed delete, which the caller has checked.  Refused for another account's volume.  Call until it answers
   * "deleted"; once it has begun deleting, every other call on the volume answers 410.  Its objects go at once, but it
   * is "deleted" only when nothing more should land in staging (settleMs says how slow a PUT that allows for).  Of a
   * create that never finished it deletes what that wrote, and refuses if anything else is there, staging included; an
   * id with nothing at all is "deleted", and can't be created afterwards.
   */
  async purge(a: { vid: string; owner: string }): Promise<VolResult<Deleted>> {
    const bad = this.notThis(a);
    return bad ?? this.inTurn(async () => {
      const owner = this.get("owner");
      if (owner && owner !== a.owner) return err(403, "forbidden", "not this account's volume");
      let ours = true;
      if (!owner && !this.get("deleting"))
        try {
          ours = (await this.neverCommitted(a.vid)) === true && (await this.asCreated(a.vid)) !== null && !(await this.staged(a.vid));
        } catch {
          return err(503, "unavailable", "the volume could not be read: call again");
        }
      // (its create is writing now, or finished during those checks, and must not outlive the purge: the next call finds
      // it finished, or cut short)
      if (this.creating || this.get("owner") !== owner) return { ok: { state: "deleting", stuck: false } };
      if (!ours) return err(409, "conflict", "objects here belong to no recorded account: nothing was deleted");
      const c = r2Config(this.env);
      if ("missing" in c) return err(503, "unavailable", `direct storage access isn't configured (${c.missing})`);
      // (no upload URL is issued from here on, but one issued a moment ago can still fill staging for the rest of its
      // life, even after its push committed: the purge isn't done before then)
      if (!this.get("deleting")) this.set("deleting", String(Date.now() + this.ahead + R2_AUTH.putS * 1000 + VOLUME.settleMs));
      return this.deleteNow(a.vid);
    });
  }

  /** `vid` is this object's volume, and `owner` names an account: the caller is this Worker, but a delete checks. */
  private notThis(a: { vid: string; owner: string }): VolErr | null {
    const ns = this.env.SYNC_VOLUME;
    if (!ns || typeof a.vid !== "string" || !VID.test(a.vid) || typeof a.owner !== "string" || !a.owner) return err(400, "invalid", "a volume and its account");
    return String(ns.idFromName("vol:" + a.vid)) === String(this.ctx.id) ? null : err(400, "invalid", "not this volume");
  }

  /** The delete itself, decided already ("deleting" holds the time before which it isn't called done, see settleMs). */
  private async deleteNow(vid: string): Promise<VolResult<Deleted>> {
    for (const ws of this.feedOpen()) this.feedEnd(ws, FEED_CLOSED.deleted, "this volume was deleted");
    const c = r2Config(this.env);
    if ("missing" in c) return err(503, "unavailable", `direct storage access isn't configured (${c.missing})`);
    const quiet = Date.now() + this.ahead >= Number(this.get("deleting"));
    const b = this.bucket();
    try {
      const r = await deleteVolume(vid, (o) => b.list(o), (ks) => deleteBatch(c.ok, vid, ks));
      if (!r.done) return { ok: { state: "deleting", stuck: r.stuck, ...(r.stuck ? { status: r.status } : {}) } };
    } catch {
      return err(503, "unavailable", "the delete was cut short: call again");
    }
    if (!quiet) return { ok: { state: "deleting", stuck: false } };
    // (its wrapped keys last, and a key's PUT that found the volume before this began: nothing of it is left once this
    // says "deleted". A volume with no owner was never one a key could be stored for)
    const owner = this.get("owner"), accounts = this.env.SYNC_ACCOUNT as Namespace<VolumeAccount> | undefined;
    if (owner && accounts)
      try {
        await accounts.get(accounts.idFromName("acct:" + owner)).volumeGone({ vid });
      } catch {
        return err(503, "unavailable", "the volume's keys couldn't be deleted: call again");
      }
    return { ok: { state: "deleted" } };
  }
}

/**
 * One staged object copied to its canonical key, unless one is there already (the same name is the same bytes): false
 * if the staged object is gone.  The one place a commit copies, so A2's per-call copy credential (server-side
 * CopyObject) can replace it; here, through the binding, read and written back with its SHA-256 checked again.
 */
export async function copyStaged(b: CloudBucket, from: string, to: string, sha256: string, copied: (bytes: number) => void = () => {}): Promise<boolean> {
  if (await b.head(to)) return true;
  const body = await b.get(from);
  if (!body) return false;
  // (streamed, never held whole: a pack is up to 64 MiB and the object's memory is shared by everything it does; the
  // stream's known length is the staged object's size, and R2 checks the bytes against the name again)
  const { readable, writable } = new FixedLengthStream(body.size);
  const piping = body.body.pipeTo(writable);
  piping.catch(() => {}); // a failed put can cancel the stream before we await the pipe
  await b.put(to, readable, { sha256 });
  copied(body.size);
  await piping;
  return true;
}

/** `v` as a locator, or null if it isn't one. */
function asLocator(v: unknown): Locator | null {
  const l = v as Partial<Locator> | null;
  return typeof l === "object" && l !== null && typeof l.set === "string" && LOC_SET.test(l.set) && [2, 3, 4].includes(l.p as number) && ids(l.covers, VOLUME.indexMax) && l.covers.length ? { set: l.set, p: l.p as number, covers: l.covers } : null;
}
/** HEAD's locator. One written before there were sets was kept as the client gave it, whatever it was: that is none. */
const locatorOf = (h: Head) => asLocator(h.locator);

/** base64 to bytes, or null */
export function b64bytes(s: unknown): Uint8Array | null {
  if (typeof s !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;
  try {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}
