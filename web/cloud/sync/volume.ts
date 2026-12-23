// A cloud volume's object (plans/cloud-drive-interfaces.md §1 and §3, the DEV subset of A1): one per volume, the only
// writer of its HEAD and of its canonical objects.  The volume is one restic-format repository (v2) at v/<vid>/ in the
// cloud bucket; a device writes only to its push's staging, up/<vid>/<push_id>/, and a commit verifies every staged
// object's SHA-256, copies them all to keys not yet there, and then moves HEAD by a conditional PUT (compare-and-swap),
// at generation base + 1.  A stale base, or a commit that lost the race, is answered 409 with HEAD as it is.
//
// DEV only, behind CLOUD_VOLUMES (web/cloud/sync/cloud-route.ts).  Not here yet (A1's, later): the feed WebSocket and its
// replay, locator objects and their compaction, the prune lease, the calls to sweep and
// purge, and billing beyond recording declared_bytes.
import { DurableObject } from "cloudflare:workers";
import { deleteBatch, deleteVolume } from "./r2-delete.mjs";
import { R2_AUTH, r2Config } from "./r2-auth.mjs";
import { testMode, type Namespace, type SyncEnv } from "../../sync/env.ts";

/** The account object's one method a commit calls (web/cloud/sync/account.ts; SyncEnv's SyncAccount type is core's) */
type VolumeHeadNotice = { volumeHead(a: { vid: string; generation: number; snapshot: string; device: string }): Promise<void> };

export const VOLUME = {
  /** a push's lease, renewed while it uploads */
  leaseMs: 15 * 60_000,
  /** a push's whole life, renewals included (below staging's 2-day lifecycle, §3) */
  leaseCapMs: 24 * 3600_000,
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
  /** a registry's next look at a volume its sweep kept, and at everything while CLOUD_DELETES is off */
  sweepAgainMs: 24 * 3600_000,
  /** ...at a purge still waiting for the last upload to end, and at a delete with more to list */
  purgeAgainMs: 10 * 60_000,
  moreMs: 60_000,
  /** ...and after a failure: this, doubled each time, a day at most */
  retryMs: 3600_000,
  /** volumes one alarm handles */
  jobsMax: 10,
  /** key ids listed at most */
  keysListMax: 100,
  /** a commit's packs at most: the packs this push adds (each checked staged or stored; the base's are not relisted) */
  packsMax: 1000,
  /** a HEAD's locator, kept as given (no locator objects in this subset) */
  locatorMax: 64 * 1024,
};
export const HEX64 = /^[0-9a-f]{64}$/;
/** a volume id: 26 lowercase base32 characters, random, never derived from a name (§1) */
export const VID = /^[a-z2-7]{26}$/;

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
export interface VolumeEnv extends SyncEnv {
  CLOUD_BUCKET?: CloudBucket;
  CLOUD_VOLUMES?: string;
  /** "1": the registry's sweep and an account's purge may delete; otherwise they only wait */
  CLOUD_DELETES?: string;
  SYNC_VOLUME?: Namespace<SyncVolume>;
  R2_ACCOUNT_ID?: string;
  R2_PARENT_ACCESS_KEY_ID?: string;
  R2_PARENT_SECRET_ACCESS_KEY?: string;
}

type CommitArgs = { owner: string; device: string; push_id: string; base_generation: number; snapshot: string; index: string[]; packs: string[]; locator: unknown; declared_bytes: number; on_conflict?: string };
/** HEAD's JSON (§3); generation 0 has no snapshot yet */
export type Head = { v: 1; snapshot: string | null; generation: number; device: string; time_ms: number; declared_bytes: number; index: string[]; locator: unknown; sealed_meta: string };
export type VolErr = { error: { status: 400 | 403 | 404 | 409 | 410 | 503; code: string; message: string; head?: { snapshot: string | null; generation: number } } };
export type VolResult<T> = { ok: T } | VolErr;
/** a delete's progress: every object listed gone, or call again (stuck: a batch left an object; status: R2's answer to it) */
export type Deleted = { state: "deleted" } | { state: "deleting"; stuck: boolean; status?: number };
/** a sweep's answer: the volume kept, and why (forget: the caller's registry row names a volume that isn't its own) */
export type Swept = Deleted | { state: "kept"; why: "owner" | "creating" | "young" | "push" | "staged" | "committed" | "unreadable"; forget?: true };

const err = (status: VolErr["error"]["status"], code: string, message: string, head?: VolErr["error"]["head"]): VolErr => ({ error: { status, code, message, ...(head ? { head } : {}) } });
const b32 = "abcdefghijklmnopqrstuvwxyz234567";
export const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(26)), (x) => b32[x & 31]).join("");
const hexOf = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
export const keys = {
  head: (vid: string) => `v/${vid}/HEAD`,
  config: (vid: string) => `v/${vid}/config`,
  data: (vid: string, id: string) => `v/${vid}/data/${id.slice(0, 2)}/${id}`,
  index: (vid: string, id: string) => `v/${vid}/index/${id}`,
  snapshot: (vid: string, id: string) => `v/${vid}/snapshots/${id}`,
  staging: (vid: string, push: string) => `up/${vid}/${push}/`,
  key: (vid: string, id: string) => `v/${vid}/keys/${id}`,
  keys: (vid: string) => `v/${vid}/keys/`,
};

export class SyncVolume extends DurableObject<VolumeEnv> {
  private sql: SqlStorage;
  constructor(ctx: DurableObjectState, env: VolumeEnv) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS pushes (push_id TEXT PRIMARY KEY, device TEXT NOT NULL, base_generation INTEGER NOT NULL, started INTEGER NOT NULL, expires INTEGER NOT NULL)");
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
  // the deleting.  Nothing is asked to delete unless CLOUD_DELETES is "1".
  private deletes(): boolean {
    return this.env.CLOUD_DELETES === "1";
  }
  /** The alarm set for the earliest job, unless it already comes sooner. */
  private async arm(): Promise<void> {
    const due = (this.sql.exec("SELECT MIN(due) AS due FROM jobs").toArray()[0] as { due: number | null }).due;
    if (due === null) return;
    const now = Date.now(), at = Math.max(Number(due) - this.ahead, now + (this.deletes() ? 0 : VOLUME.sweepAgainMs)), set = await this.ctx.storage.getAlarm();
    if (set === null || set > at) await this.ctx.storage.setAlarm(at);
  }
  async alarm(): Promise<void> {
    this.volumesTable();
    if (this.deletes()) {
      // (one set before the work, so a run that is cut off, however often, is still followed by another)
      await this.ctx.storage.setAlarm(Date.now() + VOLUME.retryMs);
      await this.inTurn(() => this.runJobs());
      await this.ctx.storage.deleteAlarm();
    }
    await this.arm();
  }
  /** The jobs that are due, one at a time (in turn: two runs at once could leave a kept volume claimable while the other
   *  run is still asking it to delete itself). */
  private async runJobs(): Promise<void> {
    const now = Date.now() + this.ahead;
    const due = this.sql.exec("SELECT v.vid, v.owner, v.created_ms FROM jobs j JOIN volumes v ON v.vid = j.vid WHERE j.due <= ? ORDER BY j.due LIMIT ?", now, VOLUME.jobsMax).toArray() as { vid: string; owner: string; created_ms: number }[];
    for (const v of due) await this.runJob(String(v.vid), String(v.owner), Number(v.created_ms));
  }
  private async runJob(vid: string, owner: string, created_ms: number): Promise<void> {
    const job = () => this.sql.exec("SELECT why, tries FROM jobs WHERE vid = ?", vid).toArray()[0] as { why: string; tries: number } | undefined;
    const why = job()?.why;
    if (!why) return;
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
    if (this.deletes()) await this.inTurn(() => this.runJobs());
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
  // time; set once, by the first claim, and never changed; cleared only when that volume is purged (no route moves or
  // drops it)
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
  async claimOwnVolume(a: { owner: string; vid: string }): Promise<VolResult<{ vid: string }>> {
    if (!VID.test(a.vid)) return err(400, "invalid", "vid");
    const who = this.get("own_owner");
    if (who !== null && who !== a.owner) return err(403, "forbidden", "not this account's");
    // (rows from before there were jobs get theirs here too, and their alarm)
    this.volumesTable();
    await this.arm();
    const row = () => this.sql.exec("SELECT asked FROM jobs WHERE vid = ?", a.vid).toArray()[0] as { asked: number } | undefined;
    // (no row: made before there were rows, or swept since the caller looked. The volume itself says which)
    if (!this.get("own_vid") && !this.get("closed") && !row()) {
      const ns = this.env.SYNC_VOLUME!, h = await ns.get(ns.idFromName("vol:" + a.vid)).head({ owner: a.owner });
      if ("error" in h) return h;
      if (!this.get("closed")) this.addRow(a.vid, a.owner);
      await this.arm();
    }
    if (this.get("closed")) return err(410, "deleted", "this account's volumes were deleted");
    const had = this.get("own_vid");
    if (had) return { ok: { vid: had } };
    if (row()?.asked) return err(410, "gone", "this volume is being checked: try again");
    this.set("own_owner", a.owner);
    this.set("own_vid", a.vid);
    return { ok: { vid: a.vid } };
  }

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

  async head(a: { owner: string }): Promise<VolResult<{ snapshot: string | null; generation: number; etag: string; index: string[]; locator: unknown; sealed_meta: string }>> {
    const o = this.own(a.owner);
    if ("error" in o) return o;
    const h = await this.readHead(o.ok);
    if (!h) return err(404, "missing", "no such volume");
    return { ok: { snapshot: h.head.snapshot, generation: h.head.generation, etag: h.etag, index: h.head.index, locator: h.head.locator, sealed_meta: h.head.sealed_meta } };
  }

  /** A push in progress (§3): its staging prefix is writable while its lease lives, at most leaseCapMs in all. */
  async push(a: { owner: string; device: string; base_generation: number }): Promise<VolResult<{ push_id: string; lease_ms: number }>> {
    const o = this.ownToWrite(a.owner);
    if ("error" in o) return o;
    if (!Number.isSafeInteger(a.base_generation) || a.base_generation < 0) return err(400, "invalid", "base_generation");
    const now = Date.now(), id = randomId();
    this.sql.exec("DELETE FROM pushes WHERE expires < ?", now);
    this.sql.exec("INSERT INTO pushes (push_id, device, base_generation, started, expires) VALUES (?, ?, ?, ?, ?)", id, a.device, a.base_generation, now, now + VOLUME.leaseMs);
    return { ok: { push_id: id, lease_ms: VOLUME.leaseMs } };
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
  /** Whether `push_id` is a live lease of this device's on this account's volume (the proxy's PUT asks it first). */
  async lease(a: { owner: string; device: string; push_id: string }): Promise<VolResult<{ vid: string; until_ms: number }>> {
    const o = this.ownToWrite(a.owner);
    if ("error" in o) return o;
    const p = this.livePush(a.push_id, a.device);
    if (!p) return err(410, "gone", "this push's lease has ended");
    // (until_ms: when the lease ends as it stands now, never past its 24-hour cap; A2's upload URLs expire by then)
    return { ok: { vid: o.ok, until_ms: p.until } };
  }
  // (tests only, off outside test mode: move a push's lease end, to check what's issued near it)
  async testLeaseUntil(a: { push_id: string; expires: number; started?: number }): Promise<void> {
    if (!testMode(this.env)) return;
    this.sql.exec("UPDATE pushes SET expires = ? WHERE push_id = ?", a.expires, a.push_id);
    if (a.started !== undefined) this.sql.exec("UPDATE pushes SET started = ? WHERE push_id = ?", a.started, a.push_id);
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
    return this.inTurn(() => this.commitNow(a));
  }
  /** Commits and deletes, one at a time: a delete never runs beside a commit. */
  private inTurn<T>(f: () => Promise<T>): Promise<T> {
    const run = this.commitTail.then(f);
    this.commitTail = run.then(() => {}, () => {});
    return run;
  }
  private commitTail: Promise<void> = Promise.resolve();
  private async commitNow(a: CommitArgs): Promise<VolResult<{ generation: number }>> {
    const o = this.ownToWrite(a.owner);
    if ("error" in o) return o;
    const vid = o.ok;
    if (typeof a.snapshot !== "string" || !HEX64.test(a.snapshot)) return err(400, "invalid", "snapshot");
    const ids = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length <= max && v.every((x) => typeof x === "string" && HEX64.test(x)) && new Set(v).size === v.length;
    if (!ids(a.index, VOLUME.indexMax)) return err(400, "invalid", "index");
    if (!ids(a.packs, VOLUME.packsMax)) return err(400, "invalid", "packs");
    // (one object, one role: its canonical key is chosen by the role, so a name in two roles would be readable in one only)
    const roles = [a.snapshot, ...a.index, ...a.packs];
    if (new Set(roles).size !== roles.length) return err(400, "invalid", "the snapshot, index files and packs name distinct objects");
    if (!Number.isSafeInteger(a.declared_bytes) || a.declared_bytes < 0) return err(400, "invalid", "declared_bytes");
    if (!Number.isSafeInteger(a.base_generation) || a.base_generation < 0) return err(400, "invalid", "base_generation");
    // (force needs the person's confirm or an agent grant, A1's; this subset rejects only)
    if ((a.on_conflict ?? "reject") !== "reject") return err(400, "invalid", "on_conflict: only reject here");
    const locator = a.locator ?? null;
    if (JSON.stringify(locator).length > VOLUME.locatorMax) return err(400, "invalid", "locator");
    const push = this.livePush(a.push_id, a.device);
    if (!push) return err(410, "gone", "this push's lease has ended: nothing was committed");
    const cur = await this.readHead(vid);
    if (!cur) return err(404, "missing", "no such volume");
    const now = (h: Head) => ({ snapshot: h.snapshot, generation: h.generation });
    if (a.base_generation !== cur.head.generation) return err(409, "conflict", "HEAD has moved", now(cur.head));
    // (a push's base is the generation its snapshot was made from, said when it was opened, and it can't be renamed to
    // the newest one: the same objects sent again under HEAD's number after a 409 would replace the other device's
    // change with nothing said, #22836's loss for a whole volume. 409, as a stale base: pull, merge, open a push on HEAD)
    if (push.base_generation !== a.base_generation) return err(409, "conflict", "this push was opened on another generation", now(cur.head));

    // (the staging, all of it: each name 64 hex, its stored SHA-256 its name (R2 checked it at the PUT; checked again here))
    const b = this.bucket(), prefix = keys.staging(vid, a.push_id);
    const staged = new Map<string, R2Obj>();
    for (let cursor: string | undefined; ; ) {
      const page = await b.list({ prefix, cursor, limit: 1000 });
      for (const x of page.objects) staged.set(x.key.slice(prefix.length), x);
      if (!page.truncated) break;
      cursor = page.cursor;
    }
    await this.gate("listed");
    for (const [name] of staged) {
      if (!HEX64.test(name)) return err(400, "invalid", "a staged object's name");
      const h = await b.head(prefix + name);
      if (!h) return err(410, "gone", "a staged object expired during the commit; nothing was committed");
      const sha = h.checksums?.sha256 ? hexOf(h.checksums.sha256) : null;
      if (sha !== name) return err(400, "invalid", "a staged object isn't the object its name says");
    }
    // (what the commit names: staged now, or already canonical)
    const where = async (id: string, canonical: string) => (staged.has(id) ? "staged" : (await b.head(canonical)) ? "canonical" : null);
    if (!(await where(a.snapshot, keys.snapshot(vid, a.snapshot)))) return err(410, "gone", "the snapshot isn't staged or stored: its staging may have expired; nothing was committed");
    for (const id of a.index) if (!(await where(id, keys.index(vid, id)))) return err(410, "gone", "an index file isn't staged or stored: its staging may have expired; nothing was committed");
    // (every pack the snapshot's index files name: the commit lists them, since the server can't read the sealed index)
    for (const id of a.packs) if (!(await where(id, keys.data(vid, id)))) return err(410, "gone", "a pack isn't staged or stored: its staging may have expired; nothing was committed");

    // (every staged object to its canonical key, where none is yet: the same name is the same bytes; one at a time, each
    // streamed)
    const index = new Set(a.index);
    for (const [name] of staged) {
      const to = name === a.snapshot ? keys.snapshot(vid, name) : index.has(name) ? keys.index(vid, name) : keys.data(vid, name);
      try {
        if (!(await copyStaged(b, prefix + name, to, name))) return err(410, "gone", "a staged object expired during the commit; nothing was committed");
      } catch {
        return err(503, "unavailable", "an object could not be copied; nothing was committed");
      }
    }

    // (the swap: HEAD as read, or nothing)
    await this.gate("swap");
    // (the lease again, at the swap: a commit slower than its lease publishes nothing)
    if (!this.livePush(a.push_id, a.device)) return err(410, "gone", "this push's lease ended during the commit: nothing was committed");
    const next: Head = { v: 1, snapshot: a.snapshot, generation: a.base_generation + 1, device: a.device, time_ms: Date.now(), declared_bytes: a.declared_bytes, index: a.index, locator, sealed_meta: cur.head.sealed_meta };
    const put = await b.put(keys.head(vid), JSON.stringify(next), { onlyIf: { etagMatches: cur.etag } });
    if (!put) {
      const again = await this.readHead(vid);
      return err(409, "conflict", "HEAD has moved", again ? now(again.head) : undefined);
    }
    this.sql.exec("DELETE FROM pushes WHERE push_id = ?", a.push_id);
    this.set("declared_bytes", String(a.declared_bytes));
    // (the account's sockets are told; a failure to tell is a later pull's, never the commit's)
    try {
      const ns = this.env.SYNC_ACCOUNT as Namespace<VolumeHeadNotice> | undefined;
      if (ns) await ns.get(ns.idFromName("acct:" + a.owner)).volumeHead({ vid, generation: next.generation, snapshot: a.snapshot, device: a.device });
    } catch {}
    return { ok: { generation: next.generation } };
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
      const last = this.sql.exec("SELECT MAX(started) AS t FROM pushes").toArray()[0] as { t: number | null };
      if (last.t !== null && now - Number(last.t) < VOLUME.sweepPushMs) return kept("push");
      const never = await this.neverCommitted(a.vid).catch(() => "unreadable" as const);
      if (never !== true) return kept(never);
      if (await this.staged(a.vid)) return kept("staged");
      const made = await this.asCreated(a.vid);
      if (!made) return kept("unreadable");
      if (made.some((o) => now - o.uploaded.getTime() < VOLUME.sweepAgeMs)) return kept("young");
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
   * SHA-256), HEAD.  Null if anything else is there.
   */
  private async asCreated(vid: string): Promise<R2Obj[] | null> {
    const l = await this.bucket().list({ prefix: `v/${vid}/`, limit: 1000 });
    const its = (k: string) => k === keys.head(vid) || k === keys.config(vid) || (k.startsWith(keys.keys(vid)) && HEX64.test(k.slice(keys.keys(vid).length)));
    return l.truncated || !l.objects.every((o) => its(o.key)) ? null : l.objects;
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
          ours = (await this.neverCommitted(a.vid)) === true && !!(await this.asCreated(a.vid)) && !(await this.staged(a.vid));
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
    return { ok: quiet ? { state: "deleted" } : { state: "deleting", stuck: false } };
  }
}

/**
 * One staged object copied to its canonical key, unless one is there already (the same name is the same bytes): false
 * if the staged object is gone.  The one place a commit copies, so A2's per-call copy credential (server-side
 * CopyObject) can replace it; here, through the binding, read and written back with its SHA-256 checked again.
 */
export async function copyStaged(b: CloudBucket, from: string, to: string, sha256: string): Promise<boolean> {
  if (await b.head(to)) return true;
  const body = await b.get(from);
  if (!body) return false;
  // (streamed, never held whole: a pack is up to 64 MiB and the object's memory is shared by everything it does; the
  // stream's known length is the staged object's size, and R2 checks the bytes against the name again)
  const { readable, writable } = new FixedLengthStream(body.size);
  const piping = body.body.pipeTo(writable);
  piping.catch(() => {}); // a failed put can cancel the stream before we await the pipe
  await b.put(to, readable, { sha256 });
  await piping;
  return true;
}

/** base64 to bytes, or null */
export function b64bytes(s: unknown): Uint8Array | null {
  if (typeof s !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;
  try {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}
