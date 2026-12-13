// The browser's side of /api/cloud/v1 (web/cloud/sync/cloud-route.ts; plans/cloud-drive-interfaces.md §1–§3, the DEV
// subset of A1): one volume's HEAD, a push's lease and its staged objects, the commit, and reads.  A thin wrapper: no
// retries beyond one fresh token after a 401, no caching of anything but the token; VolumeSync (cloud-volume.ts) owns
// every decision about what to send.
//
// The token is the route's own (GET token: the session cookie, same-origin), sent as a Bearer on every other call and
// fetched again a minute before it lapses.  Errors are CloudError: the HTTP status, the route's code, and on a 409 from
// commit the volume's current HEAD, so a caller can pull and merge without another round trip.

export type Head = { snapshot: string | null; generation: number; etag: string; index: string[]; locator: unknown; sealed_meta: string };
export type ObjectKind = "data" | "index" | "snapshots" | "keys";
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
};

export class CloudError extends Error {
  readonly status: number;
  readonly code: string;
  readonly head: Head | undefined;
  constructor(status: number, code: string, message: string, head?: Head) {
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

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export class CloudClient {
  private readonly origin: string;
  private readonly fetchFn: Fetch;
  private readonly now: () => number;
  private token: { value: string; expires: number } | null = null;
  private tokenLoad: Promise<string> | null = null;

  /** origin: "" for this page's own; fetchFn and now: for tests (a test front's headers; a fake clock). */
  constructor(origin = "", o: { fetch?: Fetch; now?: () => number } = {}) {
    this.origin = origin.replace(/\/$/, "");
    this.fetchFn = o.fetch ?? ((i, n) => fetch(i, n));
    this.now = o.now ?? Date.now;
  }

  // ---- the token
  private async bearer(fresh = false): Promise<string> {
    if (!fresh && this.token && this.token.expires - REFRESH_MS > this.now()) return this.token.value;
    // (one load at a time: calls that start while it is in flight share it)
    this.tokenLoad ??= (async () => {
      try {
        const r = await this.fetchFn(this.origin + PREFIX + "token", { credentials: "same-origin" });
        const v = (await this.parse(r)) as { token: string; expires_ms: number };
        this.token = { value: v.token, expires: v.expires_ms };
        return v.token;
      } finally {
        this.tokenLoad = null;
      }
    })();
    return this.tokenLoad;
  }

  private async parse(r: Response): Promise<unknown> {
    if (r.ok) return r.json();
    let e: { error?: { code?: string; message?: string }; head?: Head } = {};
    try {
      e = await r.json();
    } catch {
      // (not the route's JSON: a proxy's page; the status alone)
    }
    throw new CloudError(r.status, e.error?.code ?? "http", e.error?.message ?? `HTTP ${r.status}`, e.head);
  }

  /** One call with the token; on a 401, once more with a fresh one (the token lapsed, or the session's changed). */
  private async call(method: string, path: string, o: { json?: unknown; body?: Uint8Array; headers?: Record<string, string> } = {}): Promise<Response> {
    const send = async (fresh: boolean) => {
      const headers: Record<string, string> = { authorization: "Bearer " + (await this.bearer(fresh)), ...(o.headers ?? {}) };
      let body: BodyInit | undefined;
      if (o.json !== undefined) {
        body = JSON.stringify(o.json);
        headers["content-type"] = "application/json";
      } else if (o.body) body = o.body as BodyInit;
      return this.fetchFn(this.origin + PREFIX + path, { method, headers, credentials: "same-origin", ...(body !== undefined ? { body } : {}) });
    };
    const r = await send(false);
    if (r.status !== 401) return r;
    // (drain the refused body before retrying, so its connection is free)
    await r.arrayBuffer().catch(() => {});
    return send(true);
  }

  private static vid(vid: string): string {
    if (!VID.test(vid)) throw new CloudError(0, "invalid", "not a volume id: " + vid);
    return vid;
  }

  // ---- volumes
  /** A new volume, at generation 0 with no snapshot.  config: the repository's sealed config, base64. */
  async createVolume(v: { sealed_meta: string; config: string; key_commitment: string; key?: string }): Promise<{ vid: string; generation: number; key?: string }> {
    return (await this.parse(await this.call("POST", "volumes", { json: v }))) as { vid: string; generation: number; key?: string };
  }

  /** The ids of the volume's key files (one this week, written at creation), for the passphrase to be tried on. */
  async keys(vid: string): Promise<string[]> {
    return ((await this.parse(await this.call("GET", `volumes/${CloudClient.vid(vid)}/keys`))) as { keys: string[] }).keys;
  }

  async head(vid: string): Promise<Head> {
    return (await this.parse(await this.call("GET", `volumes/${CloudClient.vid(vid)}/head`))) as Head;
  }

  // ---- a push: its lease, its staged objects, its commit
  /** A lease to stage objects against base_generation; 409 with the current head if the base is already stale. */
  async push(vid: string, base_generation: number): Promise<{ push_id: string; lease_ms: number }> {
    return (await this.parse(await this.call("POST", `volumes/${CloudClient.vid(vid)}/pushes`, { json: { base_generation } }))) as { push_id: string; lease_ms: number };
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
    return (await this.parse(await this.call("POST", `volumes/${CloudClient.vid(vid)}/commit`, { json: c }))) as { generation: number };
  }

  // ---- reads
  /** The repository's config, or one data, index or snapshot object; range: [start, end] inclusive. */
  async read(vid: string, kind: ObjectKind | "config", id?: string, range?: [number, number]): Promise<Uint8Array> {
    if (kind !== "config" && !HEX64.test(id ?? "")) throw new CloudError(0, "invalid", "an object id is 64 hex digits: " + id);
    if (range && !(Number.isSafeInteger(range[0]) && Number.isSafeInteger(range[1]) && 0 <= range[0] && range[0] <= range[1]))
      throw new CloudError(0, "invalid", "a range is [start, end] with 0 <= start <= end");
    const path = `volumes/${CloudClient.vid(vid)}/objects/` + (kind === "config" ? "config" : `${kind}/${id}`);
    const r = await this.call("GET", path, range ? { headers: { range: `bytes=${range[0]}-${range[1]}` } } : {});
    if (!r.ok) await this.parse(r);
    return new Uint8Array(await r.arrayBuffer());
  }
}
