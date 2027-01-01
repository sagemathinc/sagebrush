// The browser's side of /api/cloud/v1 (web/cloud/sync/cloud-route.ts; plans/cloud-drive-interfaces.md §1–§3, the DEV
// subset of A1): one volume's HEAD, a push's lease and its staged objects, the commit, and reads.  A thin wrapper: no
// retries beyond one fresh token after a 401, no caching of anything but the token; VolumeSync (cloud-volume.ts) owns
// every decision about what to send.
//
// The token is the route's own (GET token: the session cookie, same-origin), sent as a Bearer on every other call and
// fetched again a minute before it lapses.  For an account with a key chain that GET answers with a challenge instead, and
// this browser's device signs it (POST token).  Errors are CloudError: the HTTP status, the route's code, and on a 409 from
// commit the volume's current generation and snapshot (ConflictHead), so a caller knows what to pull before it merges.

/** `key_gen`: the number of the key it is under (none: the volume's first), and `before` the list of what was before that key */
export type Head = { snapshot: string | null; generation: number; etag: string; index: string[]; locator: unknown; sealed_meta: string; key_gen?: number; before?: string };
/** What a stale commit's 409 carries: the volume's current generation and snapshot, and nothing more (pull it whole
 *  with head() for the rest). */
export type ConflictHead = { generation: number; snapshot: string | null };
export type ObjectKind = "data" | "index" | "snapshots" | "keys" | "before";
export type Commit = {
  push_id: string;
  base_generation: number;
  snapshot: string;
  index: string[];
  /** the packs this push adds (64-hex ids, each staged or already stored); distinct from the snapshot and index ids */
  packs: string[];
  locator?: unknown;
  declared_bytes: number;
  on_conflict?: string;
  key_gen?: number;
  before?: string;
};

export type Full = { what: "stored" | "commits" | "day"; used: number; max: number; again_ms?: number };
export class CloudError extends Error {
  readonly status: number;
  readonly code: string;
  readonly head: ConflictHead | undefined;
  /** the refusal was the token route's (getting access), not the call's own: a 404 here says nothing of a volume */
  fromToken = false;
  /** the account's limits have no room for this push (code "full"): which one, what is used of it, and when a day's begins anew */
  full?: Full;
  /** the index files a commit named that Cloud hasn't got (code "gone") */
  absent?: string[];
  constructor(status: number, code: string, message: string, head?: ConflictHead) {
    super(message);
    this.name = "CloudError";
    this.status = status;
    this.code = code;
    this.head = head;
  }
}

const PREFIX = "/api/cloud/v1/";
const HEX64 = /^[0-9a-f]{64}$/;
const VID = /^[a-z2-7]{26}$/;
// (fetch the token again this long before it lapses, so a call never carries one that expires in flight)
const REFRESH_MS = 60_000;

/** This browser's device in the account's key chain (e2e/device-keys.ts DeviceKeys) */
export type CloudDevice = { cloudProof(challenge: string): Promise<{ device: string; sig: string }> };

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export class CloudClient {
  private readonly origin: string;
  private readonly fetchFn: Fetch;
  private readonly now: () => number;
  private readonly device: (() => Promise<CloudDevice | null>) | undefined;
  private token: { value: string; expires: number } | null = null;
  private tokenLoad: Promise<string> | null = null;
  /** the account this page is for (its hash): said with every request, which the route refuses (403 "account") when
   *  another one's session is signed in; null: whichever is */
  account: string | null = null;

  /** origin: "" for this page's own; device: this browser's device, asked for only when the token needs one;
   *  fetchFn and now: for tests (a test front's headers; a fake clock). */
  constructor(origin = "", o: { fetch?: Fetch; now?: () => number; device?: () => Promise<CloudDevice | null> } = {}) {
    this.device = o.device;
    this.origin = origin.replace(/\/$/, "");
    this.fetchFn = o.fetch ?? ((i, n) => fetch(i, n));
    this.now = o.now ?? Date.now;
  }

  // ---- the token
  /** The token to send.  failed: the token a 401 refused; a fresh one is loaded only if that is still the current one
   *  (another call may have replaced it meanwhile, and then its replacement is used). */
  private async bearer(failed?: string): Promise<string> {
    // (one load at a time: a call that starts while one is in flight shares it, whatever token it holds)
    if (this.tokenLoad) return this.tokenLoad;
    const t = this.token;
    if (t && t.value !== failed && t.expires - REFRESH_MS > this.now()) return t.value;
    this.tokenLoad = (async () => {
      try {
        const url = this.origin + PREFIX + "token";
        type Got = { token: string; expires_ms: number };
        let v: Got | { challenge: string };
        try {
          v = (await this.parse(await this.fetchFn(url, { credentials: "same-origin" }))) as typeof v;
          if ("challenge" in v) {
            // (no device in this browser, or one the account's key chain no longer has: removed from another of them, or
            // reset here in another tab. Either way the person sets this browser up)
            let proof: Awaited<ReturnType<CloudDevice["cloudProof"]>> | undefined;
            try { proof = await (await this.device?.())?.cloudProof(v.challenge); } catch (e) { if ((e as { code?: unknown } | null)?.code !== "no_device") throw e; }
            if (!proof) throw new CloudError(403, "device", "this account's drive opens only on its own devices: set up this browser from another of them (Storage panel)");
            v = (await this.parse(await this.fetchFn(url, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ challenge: v.challenge, ...proof }) }))) as Got;
          }
        } catch (e) { if (e instanceof CloudError) e.fromToken = true; throw e; }
        this.token = { value: v.token, expires: v.expires_ms };
        return v.token;
      } finally {
        this.tokenLoad = null;
      }
    })();
    return this.tokenLoad;
  }

  /** The token forgotten: this browser is another device of the account now, or none. */
  forget() { this.token = null; }

  private async parse(r: Response): Promise<unknown> {
    if (r.ok) return r.json();
    let e: { error?: { code?: string; message?: string; full?: Full; absent?: unknown }; head?: Head } = {};
    try {
      e = (await r.json()) ?? {};     // (`null` is JSON too: #13440)
    } catch {
      // (not the route's JSON: a proxy's page; the status alone)
    }
    const error = new CloudError(r.status, e.error?.code ?? "http", e.error?.message ?? `HTTP ${r.status}`, e.head);
    if (e.error?.full) error.full = e.error.full;
    if (Array.isArray(e.error?.absent)) error.absent = e.error.absent.filter((x) => typeof x === "string");
    throw error;
  }

  /** One call with the token; on a 401, once more with a fresh one (the token lapsed, or the session's changed). */
  private async call(method: string, path: string, o: { json?: unknown; body?: Uint8Array; headers?: Record<string, string> } = {}): Promise<Response> {
    let used = "";
    const send = async (failed?: string) => {
      used = await this.bearer(failed);
      const headers: Record<string, string> = { authorization: "Bearer " + used, ...(this.account ? { "x-sagebrush-account": this.account } : {}), ...(o.headers ?? {}) };
      let body: BodyInit | undefined;
      if (o.json !== undefined) {
        body = JSON.stringify(o.json);
        headers["content-type"] = "application/json";
      } else if (o.body) body = o.body as BodyInit;
      return this.fetchFn(this.origin + PREFIX + path, { method, headers, credentials: "same-origin", ...(body !== undefined ? { body } : {}) });
    };
    const r = await send();
    if (r.status !== 401) return r;
    // (drain the refused body before retrying, so its connection is free)
    await r.arrayBuffer().catch(() => {});
    return send(used);
  }

  private static vid(vid: string): string {
    if (!VID.test(vid)) throw new CloudError(0, "invalid", "not a volume id: " + vid);
    return vid;
  }

  // ---- the feed of the account's volumes (web/cloud/sync/feed.ts)
  private feedToken: string | undefined;
  /** Where to connect for it, and the subprotocols that say as whom.  fresh: with a token other than the last one given
   *  here, for a refused upgrade says nothing of why. */
  async feed(fresh = false): Promise<{ url: string; protocols: string[] }> {
    if (!this.account) throw new CloudError(0, "invalid", "the feed is an account's: none is said");
    const token = (this.feedToken = await this.bearer(fresh ? this.feedToken : undefined));
    const url = new URL(this.origin + PREFIX + "feed", location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return { url: url.href, protocols: ["sagebrush-drive-feed", "token." + token, "account." + this.account] };
  }

  // ---- volumes
  /** A new volume, at generation 0 with no snapshot.  config: the repository's sealed config, base64. */
  async createVolume(v: { sealed_meta: string; config: string; key_commitment: string; key?: string }): Promise<{ vid: string; generation: number; key?: string }> {
    return (await this.parse(await this.call("POST", "volumes", { json: v }))) as { vid: string; generation: number; key?: string };
  }

  /** The volume an answer of `own` names, which must be this page's account's. */
  private owned(r: unknown): unknown {
    const { vid, account } = r as { vid?: unknown; account?: unknown };
    if (this.account && account !== this.account) throw new CloudError(403, "account", "another account is signed in here now: reload this page");
    return vid;
  }
  /** The account's own volume (its My files), or null if it has none yet (GET own). */
  async ownVolume(): Promise<string | null> {
    const v = this.owned(await this.parse(await this.call("GET", "own")));
    if (v === null) return null;
    if (typeof v !== "string" || !VID.test(v)) throw new CloudError(0, "invalid", "the account's own volume: not a volume id");
    return v;
  }
  /** Claims `vid` as the account's own volume if it has none: the own volume after (the first claim's, if another browser
   *  claimed one first). */
  async claimOwnVolume(vid: string): Promise<string> {
    const v = this.owned(await this.parse(await this.call("POST", "own", { json: { vid: CloudClient.vid(vid) } })));
    if (typeof v !== "string" || !VID.test(v)) throw new CloudError(0, "invalid", "the account's own volume: not a volume id");
    return v;
  }

  /** The ids of the volume's key files (one this week, written at creation), for the passphrase to be tried on. */
  async keys(vid: string): Promise<string[]> {
    return ((await this.parse(await this.call("GET", `volumes/${CloudClient.vid(vid)}/keys`))) as { keys: string[] }).keys;
  }

  async head(vid: string): Promise<Head> {
    return (await this.parse(await this.call("GET", `volumes/${CloudClient.vid(vid)}/head`))) as Head;
  }

  /** What the volume takes in Cloud's storage: its objects as they are stored (sealed), with the versions it keeps. */
  async usage(vid: string): Promise<{ bytes: number; generation: number }> {
    const u = (await this.parse(await this.call("GET", `volumes/${CloudClient.vid(vid)}/usage`))) as { bytes?: unknown; generation?: unknown };
    if (!Number.isSafeInteger(u?.bytes) || (u.bytes as number) < 0 || !Number.isSafeInteger(u.generation)) throw new CloudError(0, "invalid", "a volume's usage: not a number of bytes");
    return u as { bytes: number; generation: number };
  }

  // ---- a push: its lease, its staged objects, its commit
  /** A lease to stage objects against base_generation.  The route grants it whatever the volume's generation is: a stale
   *  base is found at commit (a 409 carrying the current generation and snapshot). */
  async push(vid: string, base_generation: number, o: { bytes?: number; deletes?: boolean; key_gen?: number } = {}): Promise<{ push_id: string; lease_ms: number; stored?: number; stored_max?: number }> {
    return (await this.parse(await this.call("POST", `volumes/${CloudClient.vid(vid)}/pushes`, { json: { base_generation, ...o } }))) as { push_id: string; lease_ms: number; stored?: number; stored_max?: number };
  }

  async renew(vid: string, push_id: string): Promise<{ lease_ms: number }> {
    // (an explicit empty body: the route requires a length on every JSON route, and a bodyless POST may not send one)
    return (await this.parse(await this.call("POST", `volumes/${CloudClient.vid(vid)}/pushes/${encodeURIComponent(push_id)}/renew`, { body: new Uint8Array(0) }))) as { lease_ms: number };
  }

  /** One staged object; name is its bytes' SHA-256 (hex), which the route checks. */
  async putObject(vid: string, push_id: string, name: string, bytes: Uint8Array): Promise<void> {
    if (!HEX64.test(name)) throw new CloudError(0, "invalid", "an object's name is its SHA-256: " + name);
    const path = `volumes/${CloudClient.vid(vid)}/pushes/${encodeURIComponent(push_id)}/objects/${name}`;
    await this.parse(await this.call("PUT", path, { body: bytes, headers: { "content-type": "application/octet-stream" } }));
  }

  /** The commit: the new HEAD's generation, or a CloudError 409 whose head is the volume's current one (pull, merge, push
   *  again), or 410 when a staged or named object is missing (stage the same objects again and commit). */
  async commit(vid: string, c: Commit): Promise<{ generation: number }> {
    // (names refused before any request: the snapshot, every index and every pack is a 64-hex id)
    const names = [c.snapshot, ...(Array.isArray(c.index) ? c.index : [null]), ...(Array.isArray(c.packs) ? c.packs : [null])];
    for (const n of names) if (typeof n !== "string" || !HEX64.test(n)) throw new CloudError(0, "invalid", "an object id is 64 hex digits: " + n);
    return (await this.parse(await this.call("POST", `volumes/${CloudClient.vid(vid)}/commit`, { json: c }))) as { generation: number };
  }

  // ---- reads
  /** The repository's config, or one data, index or snapshot object; range: [start, end] inclusive.  A range's shape is
   *  checked here; one past the object's end is the route's to refuse (416: only it knows the size). */
  async read(vid: string, kind: ObjectKind | "config", id?: string, range?: [number, number]): Promise<Uint8Array> {
    if (kind !== "config" && !HEX64.test(id ?? "")) throw new CloudError(0, "invalid", "an object id is 64 hex digits: " + id);
    if (range && !(Number.isSafeInteger(range[0]) && Number.isSafeInteger(range[1]) && 0 <= range[0] && range[0] <= range[1]))
      throw new CloudError(0, "invalid", "a range is [start, end] with 0 <= start <= end");
    const path = `volumes/${CloudClient.vid(vid)}/objects/` + (kind === "config" ? "config" : `${kind}/${id}`);
    const r = await this.call("GET", path, range ? { headers: { range: `bytes=${range[0]}-${range[1]}` } } : {});
    if (!r.ok) await this.parse(r);
    const bytes = new Uint8Array(await r.arrayBuffer());
    // (whoever answers may give the whole object all the same, as HTTP allows: 200. A 206 is what was asked for, or wrong)
    return range && r.status === 200 ? bytes.slice(range[0], range[1] + 1) : bytes;
  }
  /** Whether an object is in the store and `bytes` long, by the answer to its last byte. An answer to anything else is an error. */
  async isLong(vid: string, kind: ObjectKind, id: string, bytes: number): Promise<boolean> {
    const last = bytes - 1, r = await this.call("GET", `volumes/${CloudClient.vid(vid)}/objects/${kind}/${id}`, { headers: { range: `bytes=${last}-${last}` } });
    if (r.status === 404 || r.status === 410 || r.status === 416) { void r.body?.cancel().catch(() => {}); return false; }
    if (!r.ok) await this.parse(r);
    const said = r.status === 206 ? /^bytes (\d+)-(\d+)\/(\d+)$/.exec(r.headers.get("content-range") ?? "") : null;
    if (!said) { void r.body?.cancel().catch(() => {}); throw new CloudError(0, "invalid", "an object's length wasn't said"); }
    if ((await r.arrayBuffer()).byteLength !== 1) throw new CloudError(0, "invalid", "one byte was asked for");
    return Number(said[1]) === last && Number(said[2]) === last && Number(said[3]) === bytes;
  }
}
