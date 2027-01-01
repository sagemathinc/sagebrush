// sb-store: the storage proxy in front of object storage for rustic-format repositories (hosts' volumes through
// sb-cloud, and CoCalc's VMs).
// Web APIs only (Request, Response, URL, crypto.subtle): the same code runs as a Cloudflare Worker (web/cloud/store/worker.ts,
// R2) and under Bun (web/cloud/store/serve.ts, a directory on disk).
//
//   POST <S>/v1/volumes   {}  -> {volume, ownerKey, endpoint, bucket, region}             (open; rate-limited per IP)
//   POST <S>/v1/tokens    {volume, mode, host?, role?, ttlSec?}  (host: needed to write bases/ records)  Authorization: SBOwner …   -> S3 credentials
//   POST <S>/v1/held      {volume, do, …}                       Authorization: SBAdmin …   -> a volume nobody may write or delete (held.ts)
//   GET  <S>/v1/usage?volume=…&day=YYYY-MM-DD                   Authorization: SBOwner …   -> the day's usage
//   <S>/s3/<bucket>/<key>  an S3 subset (SigV4): GET (Range), HEAD, PUT (If-None-Match: *, If-Match), DELETE,
//                          ListObjectsV2, DeleteObjects; every rule in web/cloud/store/policy.ts enforced here.
// The account side's requests are signed by the volume's owner key, or by the admin key when one is set.

import { BadBody, b64uDecode, b64uEncode, xmlEsc, xmlUnesc, type Backend, type GetResult, type Body, type RangeReq } from "./backend.ts";
import {
  amzDateSeconds, checkOwnerSigRing, checkToken, claimBucket, KEY_ID_RE, type Keyring, claimPrefixes, DEFAULT_BUCKET, hmac, mintToken, ownerKeyFor,
  parseAuthorization, safeEq, secretFor, sha256hex, sigV4, volumePrefix, type Claims, type Mode,
} from "./auth.ts";
import { decideDelete, decideWrite, isLegacyPrefix, validKey } from "./policy.ts";
import { RateLimiter, ReadCounts, emptyDay, usageKey, utcDay, type DayRecord } from "./usage.ts";
import { errorLine } from "./log.ts";
import { MemLedgers, type Ledger } from "./ledger.ts";
import { checkPlace, recordPlace, type Jurisdiction } from "./jurisdiction.ts";
import { heldDo, heldList, HOLD_RE, isHeldNow, isHeldOf } from "./held.ts";

export interface Env {
  /** base64url of 32 random bytes: signs every token and owner key */
  STORE_KEY: string;
  /** the store key's id (default "1"); and, during a rotation, the previous key and its id (verified, never minted) */
  STORE_KEY_ID?: string;
  STORE_KEY_PREV?: string;
  STORE_KEY_PREV_ID?: string;
  /** "1": anyone may create a volume (self-hosting, tests); otherwise only the admin (the hub) */
  OPEN_CREATE?: string;
  /** base64url; when set, SBAdmin requests (any bucket, prefixes, role) are accepted */
  ADMIN_KEY?: string;
  /** more admin keys, one per hub, each with its id: "id:base64url,id:base64url" (SBAdmin <id>:<signature>) */
  ADMIN_KEYS?: string;
  backend: Backend;
  /** (the Bun entry only, for a self-hosted store or a test: prune's age guard in ms; the Worker never takes this) */
  pruneGraceMs?: number;
  /** a volume's ledger (ledger.ts); default: in this process, in memory (tests) */
  ledger?: (bucket: string, volume: string) => Ledger;
  /** (the Worker) the jurisdiction of each bucket served; undefined: not served. Absent: a store with no jurisdictions */
  jurisdictionOf?: (bucket: string) => Jurisdiction | undefined;
  /** (the Worker) claim a volume's ledger, and find one that a volume with no record can't have (jurisdiction.ts) */
  claimLedger?: (bucket: string, volume: string, recorded?: boolean) => Promise<void>;
  strayLedger?: (bucket: string, volume: string) => Promise<string[]>;
  /** where the store records the volumes it made (_sb/volumes/, the default bucket's only); default "sb" */
  META_BUCKET?: string;
  /** the path the store is mounted at, e.g. "/sb-store" (requests may arrive with or without it) */
  BASE_PATH?: string;
  /** the store's public base URL S (default: the request's origin + BASE_PATH) */
  PUBLIC_URL?: string;
  /** "1": trust X-Forwarded-Host/-Proto/-For/-Prefix from a front proxy */
  TRUST_FORWARDED?: string;
  /** "1": a write may come without the SHA-256 of its body ("UNSIGNED-PAYLOAD"). Else it's refused: nothing would show that it arrived whole */
  UNSIGNED_BODIES?: string;
  MAX_BODY_BYTES?: string | number;
  QUOTA_BYTES?: string | number;
  QUOTA_OBJECTS?: string | number;
  /** per volume: requests per second and burst */
  RATE_RPS?: string | number;
  RATE_BURST?: string | number;
  /** volumes created per IP per minute; tokens minted per volume per minute */
  CREATE_PER_MIN?: string | number;
  MINT_PER_MIN?: string | number;
  /** (tests) the clock, in ms */
  now?: () => number;
}

export interface Ctx {
  waitUntil?(p: Promise<unknown>): void;
  clientIp?: string;
  /** the request came by a way that only the store's own site has (../folder-store/src/index.ts): the admin's, unsigned */
  admin?: boolean;
}
const adminsOwn = new WeakSet<Request>();

const num = (v: string | number | undefined, d: number) => (v === undefined || v === "" ? d : Number(v));
const conf = (env: Env) => ({
  maxBody: num(env.MAX_BODY_BYTES, 512 * 2 ** 20),
  quotaBytes: num(env.QUOTA_BYTES, 100 * 2 ** 30),
  quotaObjects: num(env.QUOTA_OBJECTS, 1_000_000),
  rps: num(env.RATE_RPS, 500),
  burst: num(env.RATE_BURST, 1000),
  createPerMin: num(env.CREATE_PER_MIN, 10),
  mintPerMin: num(env.MINT_PER_MIN, 120),
});

interface State {
  reads: ReadCounts; rl: RateLimiter; ring: Keyring; lastFlush: number; ledger: (bucket: string, volume: string) => Ledger;
  /** each volume's epoch, as last read from its ledger, for reads (at most EPOCH_CACHE_MS old) */
  epochs: Map<string, { epoch: number; at: number }>;
  /** volumes ("<bucket>/<volume>") whose recorded jurisdiction was found to be their bucket's */
  placed: Set<string>;
}

/** Prune deletes no repository object younger than this, by the store's own clock (a writer may still be using it). */
export const PRUNE_GRACE_MS = 48 * 3600_000;
/** A prune token's longest life. */
export const PRUNE_TTL_S = 3600;

/** A delete is sent only this soon after the ledger marked it: long before the mark lapses and writes are admitted again. */
const DELETE_SEND_MS = 60_000;

/**
 * Delete a key (one path for DELETE and DeleteObjects): its size, null if there was none, or why not. The ledger admits
 * no write on the key from its mark until the delete is answered, so the object whose age prune checked is the one deleted.
 */
async function removeKey(env: Env, led: Ledger, bucket: string, key: string, rel: string, claims: Claims): Promise<{ size: number | null } | { code: string; status: number; why: string }> {
  const now = env.now ?? Date.now, t0 = now();
  const guarded = claims.m === "prune" && rel.startsWith("repo/");
  const id = await led.deleting(key, claims.n ?? 0, guarded);
  if (id === false) return { code: "AccessDenied", status: 403, why: "the token predates the volume's current epoch; mint a new one" };
  if (id === "busy") return { code: "SlowDown", status: 503, why: "a write on this key is in progress; try again" };
  let sent = false, seen: number | undefined;
  try {
    if (guarded) {
      const grace = typeof env.pruneGraceMs === "number" && env.pruneGraceMs >= 0 ? env.pruneGraceMs : PRUNE_GRACE_MS;
      const h = await env.backend.head(bucket, key);
      if (h && now() - h.lastModified.getTime() < grace) {
        await led.undelete(key, id).catch(() => {});
        return { code: "AccessDenied", status: 403, why: `prune deletes no repository object younger than ${grace / 3600_000} h` };
      }
      seen = h?.size;
    }
    if (now() - t0 > DELETE_SEND_MS) throw new Error("the delete took too long to start");
    sent = true;
    const size = await env.backend.delete(bucket, key, seen);
    // (uncounted once, by the ledger's own record of its size; if this doesn't reach it, the mark settles it later)
    await led.deleted(key, id, claims.r).catch(() => {});
    return { size };
  } catch (e) {
    // (a delete that was sent and failed may still land: its mark stays until the grace)
    if (!sent) await led.undelete(key, id).catch(() => {});
    throw e;
  }
}

/** How long a read may rely on a volume's epoch as last read: a new epoch refuses old tokens' reads within this. */
export const EPOCH_CACHE_MS = 5000;

function keyring(env: Env): Keyring {
  const key = (v: string, name: string) => {
    const k = b64uDecode(v);
    if (k.length < 32) throw new Error(`${name} must be base64url of 32 bytes`);
    return k;
  };
  const id = env.STORE_KEY_ID ?? "1";
  if (!KEY_ID_RE.test(id)) throw new Error("STORE_KEY_ID: 1 to 8 letters or digits");
  const ring: Keyring = { current: { id, key: key(env.STORE_KEY, "STORE_KEY") } };
  if (env.STORE_KEY_PREV) {
    const pid = env.STORE_KEY_PREV_ID ?? "";
    if (!KEY_ID_RE.test(pid) || pid === id) throw new Error("STORE_KEY_PREV_ID: the previous key's id, not the current one's");
    ring.prev = { id: pid, key: key(env.STORE_KEY_PREV, "STORE_KEY_PREV") };
  }
  return ring;
}
const states = new WeakMap<Env, State>();
function state(env: Env): State {
  let s = states.get(env);
  if (!s) {
    const now = env.now ?? Date.now;
    const mem = env.ledger ? null : new MemLedgers(now);
    const ledger = env.ledger ?? ((b: string, v: string) => mem!.for(b, v));
    s = {
      reads: new ReadCounts(now, (b, v, days) => ledger(b, v).count(days)), rl: new RateLimiter(now), ring: keyring(env), lastFlush: now(),
      ledger,
      epochs: new Map(),
      placed: new Set(),
    };
    states.set(env, s);
  }
  return s;
}

// (what a volume's owner and its tokens are told; the admin gets the reason)
const NOT_HERE = "this store can't serve the volume now; its admin can find out why";

/** checkPlace, remembered once it holds (the record and this store's table don't change). Asked before any ledger is. */
async function misplaced(env: Env, st: State, bucket: string, volume: string, first: boolean): Promise<string | null> {
  const id = `${bucket}/${volume}`;
  if (st.placed.has(id)) return null;
  const why = await checkPlace(env, bucket, volume, first);
  if (why === null) {
    if (st.placed.size > 10_000) st.placed.clear();
    st.placed.add(id);
  }
  return why;
}

// ---------- responses ----------

function s3Error(status: number, code: string, message: string, method = "GET", extra: Record<string, string> = {}): Response {
  const headers: Record<string, string> = { "content-type": "application/xml", ...extra };
  if (method === "HEAD") return new Response(null, { status, headers: { ...headers, "x-sb-error": code } });
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>${code}</Code><Message>${xmlEsc(message)}</Message></Error>`, { status, headers });
}

function jsonResp(v: unknown, status = 200): Response {
  return new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
}
const jsonErr = (status: number, error: string, message: string) => jsonResp({ error, message }, status);

const quote = (etag: string) => `"${etag}"`;
const unquote = (s: string) => s.trim().replace(/^W\//, "").replace(/^"(.*)"$/, "$1");

// ---------- the entry ----------

export async function handle(req: Request, env: Env, ctx: Ctx = {}): Promise<Response> {
  const st = state(env);
  const now = env.now ?? Date.now;
  if (ctx.admin === true) adminsOwn.add(req);
  let resp: Response;
  try {
    resp = await route(req, env, ctx, st);
  } catch (e) {
    if (e instanceof BadBody) resp = s3Error(400, e.code, e.message, req.method);
    else {
      console.error("sb-store: " + errorLine(e));
      resp = s3Error(500, "InternalError", "internal error", req.method);
    }
  }
  // (the reads counted here are handed to their volumes' ledgers every 5 s while there are any)
  if (st.reads.hasPending() && now() - st.lastFlush > 5000) {
    st.lastFlush = now();
    // (sent off whether or not the runner has a waitUntil: Bun's has none)
    const sent = st.reads.flush();
    ctx.waitUntil?.(sent);
  }
  // (every response carries the server's clock: prune measures ages on it. Set in place: a re-wrapped body would lose
  //  its length)
  resp.headers.set("date", new Date(now()).toUTCString());
  resp.headers.set("x-amz-request-id", crypto.randomUUID());
  return resp;
}

export default { fetch: (req: Request, env: Env, ctx?: Ctx) => handle(req, env, ctx) };

/** Hand the reads counted in memory to the ledgers (a runner calls this on its way out). */
export function flushUsage(env: Env): Promise<void> {
  return state(env).reads.flush();
}

async function route(req: Request, env: Env, ctx: Ctx, st: State): Promise<Response> {
  const u = new URL(req.url);
  // (the mount path: BASE_PATH, else PUBLIC_URL's path; a request may arrive with it or with it stripped by a proxy)
  const base = (env.BASE_PATH ?? (env.PUBLIC_URL ? new URL(env.PUBLIC_URL).pathname : "")).replace(/\/+$/, "");
  let path = u.pathname;
  if (base && (path === base || path.startsWith(base + "/"))) path = path.slice(base.length) || "/";
  const trust = env.TRUST_FORWARDED === "1";
  const fwd = (n: string) => (trust ? req.headers.get(n) : null);
  const publicUrl = (env.PUBLIC_URL ?? `${fwd("x-forwarded-proto") ?? u.protocol.slice(0, -1)}://${fwd("x-forwarded-host") ?? u.host}${base}`).replace(/\/+$/, "");
  // (behind a trusted front proxy, its X-Forwarded-For names the client; otherwise the runner's peer address, which the
  //  Worker entry takes from Cloudflare's own header)
  const ip = ipKey((trust ? fwd("x-forwarded-for")?.split(",")[0].trim() : undefined) ?? ctx.clientIp ?? "?");

  if (path === "/s3" || path.startsWith("/s3/")) return s3(req, env, st, u, path, fwd);
  if (path === "/v1/volumes" && req.method === "POST") return createVolume(req, env, st, ip, publicUrl);
  if (path === "/v1/owner-key" && req.method === "POST") return reissueOwnerKey(req, env, st);
  if (path === "/v1/epoch" && req.method === "POST") return bumpEpoch(req, env, st);
  if (path === "/v1/budget" && req.method === "POST") return setBudget(req, env, st);
  if (path === "/v1/inventory" && req.method === "POST") return inventory(req, env, st);
  if (path === "/v1/compare" && req.method === "POST") return compare(req, env, st);
  if (path === "/v1/held" && req.method === "POST") return held(req, env, st);
  if (path === "/v1/tokens" && req.method === "POST") return mint(req, env, st, publicUrl);
  if (path === "/v1/usage" && req.method === "GET") return usage(req, env, st, u);
  if (path === "/" || path === "/v1/health") return jsonResp({ ok: true, service: "sb-store" });
  return jsonErr(404, "NotFound", "no such route");
}

/** A client address as a rate-limit key: IPv6 by its /64 (one host may hold the whole /64), IPv4 as it is. */
export function ipKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const full = ip.split("%")[0];
  const [head, tail = ""] = full.split("::");
  const h = head ? head.split(":") : [], t = tail ? tail.split(":") : [];
  const groups = full.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return groups.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

/**
 * A body made to be exactly `size` bytes: longer fails as it streams, shorter at its end, and on Workers it goes out as
 * a FixedLengthStream (its length known to R2). `wrong()` says whether it failed that way.
 */
export function exactLength(body: ReadableStream<Uint8Array> | null, size: number, deadline = Infinity, now: () => number = Date.now): { body: ReadableStream<Uint8Array> | null; wrong: () => boolean } {
  if (!body) return { body: null, wrong: () => false };
  let n = 0, bad = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const counted = body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    // (a write still arriving at its reservation's deadline is cut off: the ledger may settle it as absent after that)
    start(ctl) {
      if (deadline !== Infinity) {
        timer = setTimeout(() => { bad = true; ctl.error(new BadBody("RequestTimeout", "the upload took too long; send it again")); }, Math.max(0, deadline - now()));
      }
    },
    transform(chunk, ctl) {
      n += chunk.length;
      if (n > size) { bad = true; ctl.error(new BadBody("IncompleteBody", "the body is longer than its Content-Length")); return; }
      ctl.enqueue(chunk);
    },
    flush(ctl) {
      if (timer !== undefined) clearTimeout(timer);
      if (n !== size) { bad = true; ctl.error(new BadBody("IncompleteBody", `the body has ${n} bytes, not its Content-Length ${size}`)); }
    },
  }));
  const FLS = (globalThis as { FixedLengthStream?: new (n: number) => TransformStream<Uint8Array, Uint8Array> }).FixedLengthStream;
  return { body: FLS ? counted.pipeThrough(new FLS(size)) : counted, wrong: () => bad };
}

/** A request's body, read up to `max` bytes (a longer one, declared or sent, is refused before more is read). */
async function readCapped(req: Request, max: number): Promise<Uint8Array> {
  const len = req.headers.get("content-length");
  if (len !== null && (!/^\d+$/.test(len) || Number(len) > max)) {
    await req.body?.cancel().catch(() => {});
    throw new BadBody("EntityTooLarge", `the body is at most ${max} bytes`);
  }
  if (!req.body) return new Uint8Array(0);
  const parts: Uint8Array[] = [];
  let n = 0;
  const reader = req.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) {
      await reader.cancel().catch(() => {});
      throw new BadBody("EntityTooLarge", `the body is at most ${max} bytes`);
    }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---------- the account side: volumes, tokens, usage ----------

const VOLUME_RE = /^[A-Za-z0-9_-]{1,64}$/;
const B32 = "abcdefghijklmnopqrstuvwxyz234567";

/** The admin key a signature names: ADMIN_KEY with no id, or ADMIN_KEYS' entry for the id. */
function adminKey(env: Env, id: string | undefined): Uint8Array | null {
  try {
    if (id === undefined) return env.ADMIN_KEY ? b64uDecode(env.ADMIN_KEY) : null;
    for (const part of (env.ADMIN_KEYS ?? "").split(",")) {
      const i = part.indexOf(":");
      if (i > 0 && part.slice(0, i).trim() === id) return b64uDecode(part.slice(i + 1).trim());
    }
  } catch { /* a malformed key: none */ }
  return null;
}
const ADMIN_AUTH = /^SBAdmin (?:([A-Za-z0-9]{1,8}):)?([A-Za-z0-9_-]{43})$/;

/** An admin-signed request (`SBAdmin b64u(HMAC(ADMIN_KEY, "<what>\n<time>\n<hex SHA-256 of the body>"))`), or one of Ctx.admin: null if it holds. */
async function checkAdmin(req: Request, env: Env, what: string, raw: Uint8Array): Promise<Response | null> {
  if (adminsOwn.has(req)) return null;
  const t = req.headers.get("x-sb-time") ?? "";
  const now = Math.floor((env.now ?? Date.now)() / 1000);
  if (!/^\d{1,12}$/.test(t) || Math.abs(now - Number(t)) > 300) return jsonErr(403, "AccessDenied", "X-SB-Time missing or more than 300 s from the store's clock");
  const m = ADMIN_AUTH.exec(req.headers.get("authorization") ?? "");
  const key = m ? adminKey(env, m[1]) : null;
  if (!m || !key) return jsonErr(403, "AccessDenied", "this needs the admin's signature");
  const want = b64uEncode(await hmac(key, `${what}\n${t}\n${await sha256hex(raw)}`));
  return safeEq(m[2], want) ? null : jsonErr(403, "AccessDenied", "bad admin signature");
}

async function createVolume(req: Request, env: Env, st: State, ip: string, publicUrl: string): Promise<Response> {
  const c = conf(env);
  const raw = await readCapped(req, 65536);
  let byAdmin = false;
  if (env.OPEN_CREATE !== "1" || ADMIN_AUTH.test(req.headers.get("authorization") ?? "")) {
    const bad = await checkAdmin(req, env, "sb-admin-volume", raw);
    if (bad) return bad;
    byAdmin = true;
  }
  let opts: any = {};
  try { if (raw.length) opts = JSON.parse(new TextDecoder().decode(raw)); } catch { return jsonErr(400, "InvalidArgument", "body is not JSON"); }
  // (a volume the admin made has no owner key unless it asks for one: the admin mints every token itself)
  const withOwnerKey = !byAdmin || opts?.ownerKey === true;
  if (!st.rl.take(`create/${ip}`, c.createPerMin / 60, c.createPerMin)) return jsonErr(429, "SlowDown", "too many volumes created from here; wait a minute");
  const r = crypto.getRandomValues(new Uint8Array(22));
  const volume = "v_" + [...r].map((x) => B32[x & 31]).join("");
  const rec = new TextEncoder().encode(JSON.stringify({ volume, created: new Date((env.now ?? Date.now)()).toISOString() }));
  await recordPlace(env, DEFAULT_BUCKET, volume);
  const put = await env.backend.put(env.META_BUCKET ?? DEFAULT_BUCKET, `_sb/volumes/${volume}.json`, rec, { size: rec.length, ifNoneMatch: true, contentType: "application/json" });
  if (!put.ok) return jsonErr(500, "InternalError", "volume id collision; try again");
  return jsonResp({ volume, ...(withOwnerKey ? { ownerKey: await ownerKeyFor(st.ring.current.key, volume) } : {}), endpoint: publicUrl + "/s3", bucket: DEFAULT_BUCKET, region: "auto" });
}

/** The admin starts a volume's new epoch: every token minted before it writes and deletes nothing from now on. */
async function bumpEpoch(req: Request, env: Env, st: State): Promise<Response> {
  const raw = await readCapped(req, 65536);
  const bad = await checkAdmin(req, env, "sb-admin-epoch", raw);
  if (bad) return bad;
  let b: any;
  try { b = JSON.parse(new TextDecoder().decode(raw)); } catch { return jsonErr(400, "InvalidArgument", "body is not JSON"); }
  const volume = b?.volume, bucket = b?.bucket ?? DEFAULT_BUCKET;
  if (typeof volume !== "string" || !VOLUME_RE.test(volume)) return jsonErr(400, "InvalidArgument", "volume: letters, digits, - and _ (at most 64)");
  if (typeof bucket !== "string" || !/^[a-z0-9][a-z0-9.-]{0,61}[a-z0-9]$/.test(bucket) || (env.backend.hasBucket && !env.backend.hasBucket(bucket))) return jsonErr(400, "NoSuchBucket", "this store doesn't serve that bucket");
  const wrong = await misplaced(env, st, bucket, volume, true);
  if (wrong) return jsonErr(409, "WrongJurisdiction", wrong);
  const epoch = await st.ledger(bucket, volume).fence();
  return jsonResp({ volume, bucket, epoch });
}

/**
 * The admin sets a volume's budget: q (the logical size it's authorized for), b (the funded physical ceiling), l (the
 * current snapshot's logical size, as the admin measured it) and snapshot (that snapshot's id). Each is optional; null
 * clears it. Answers the budget, the ceiling admission uses, and what's stored (with `open`: the writes admitted whose
 * outcome isn't settled yet; `line` and `n`: which count this is, n rising with each change of it; `unsettled`: open, and
 * the keys still to be looked at, as after a delete. 0: nothing is on its way).
 */
async function setBudget(req: Request, env: Env, st: State): Promise<Response> {
  const raw = await readCapped(req, 65536);
  const bad = await checkAdmin(req, env, "sb-admin-budget", raw);
  if (bad) return bad;
  let b: any;
  try { b = JSON.parse(new TextDecoder().decode(raw)); } catch { return jsonErr(400, "InvalidArgument", "body is not JSON"); }
  const volume = b?.volume, bucket = b?.bucket ?? DEFAULT_BUCKET;
  if (typeof volume !== "string" || !VOLUME_RE.test(volume)) return jsonErr(400, "InvalidArgument", "volume: letters, digits, - and _ (at most 64)");
  if (typeof bucket !== "string" || !/^[a-z0-9][a-z0-9.-]{0,61}[a-z0-9]$/.test(bucket) || (env.backend.hasBucket && !env.backend.hasBucket(bucket))) return jsonErr(400, "NoSuchBucket", "this store doesn't serve that bucket");
  const size = (v: unknown) => v === undefined || v === null || (Number.isSafeInteger(v) && (v as number) >= 0);
  if (!size(b.q) || !size(b.b) || !size(b.l)) return jsonErr(400, "InvalidArgument", "q, b and l: whole numbers of bytes, or null");
  if (b.snapshot !== undefined && b.snapshot !== null && (typeof b.snapshot !== "string" || !/^[0-9a-f]{8,64}$/.test(b.snapshot))) return jsonErr(400, "InvalidArgument", "snapshot: a hex id");
  const wrong = await misplaced(env, st, bucket, volume, true);
  if (wrong) return jsonErr(409, "WrongJurisdiction", wrong);
  const led = st.ledger(bucket, volume);
  const budget = await led.setBudget({ q: b.q, b: b.b, l: b.l, snapshot: b.snapshot });
  const s = await led.state();
  return jsonResp({ volume, bucket, budget, ceiling: s.ceiling, stored: { bytes: s.bytes, objects: s.objects, outstanding: s.outstanding, open: s.open, line: s.line, n: s.n, unsettled: s.open + s.checking } });
}

/**
 * The admin counts a volume's objects that the ledger has no record of (those written before it existed): one page of
 * up to 1000 keys under vols/<volume>/ (or lock/vols/<volume>/ with legacy: true) per call, from `cursor`. Answers how
 * many it saw and counted, and the next cursor while there's more. Run it once per volume when the ledger is new.
 */
async function inventory(req: Request, env: Env, st: State): Promise<Response> {
  const raw = await readCapped(req, 65536);
  const bad = await checkAdmin(req, env, "sb-admin-inventory", raw);
  if (bad) return bad;
  let b: any;
  try { b = JSON.parse(new TextDecoder().decode(raw)); } catch { return jsonErr(400, "InvalidArgument", "body is not JSON"); }
  const volume = b?.volume, bucket = b?.bucket ?? DEFAULT_BUCKET;
  if (typeof volume !== "string" || !VOLUME_RE.test(volume)) return jsonErr(400, "InvalidArgument", "volume: letters, digits, - and _ (at most 64)");
  if (typeof bucket !== "string" || !/^[a-z0-9][a-z0-9.-]{0,61}[a-z0-9]$/.test(bucket) || (env.backend.hasBucket && !env.backend.hasBucket(bucket))) return jsonErr(400, "NoSuchBucket", "this store doesn't serve that bucket");
  if (b.cursor !== undefined && typeof b.cursor !== "string") return jsonErr(400, "InvalidArgument", "cursor: a string");
  const wrong = await misplaced(env, st, bucket, volume, true);
  if (wrong) return jsonErr(409, "WrongJurisdiction", wrong);
  const prefix = (b.legacy === true ? "lock/" : "") + volumePrefix(volume);
  const asked = (env.now ?? Date.now)();
  const page = await env.backend.list(bucket, { prefix, max: 1000, ...(b.cursor ? { cursor: b.cursor } : {}) });
  // (the ledger remembers a delete of an object it never knew for ten minutes: an older page could bring one back)
  if ((env.now ?? Date.now)() - asked > 300_000) return jsonErr(503, "SlowDown", "the listing took too long; run this page again");
  const adopted = await st.ledger(bucket, volume).adopt(page.objects.map((o) => ({ key: o.key, etag: o.etag, size: o.size })));
  return jsonResp({ volume, bucket, prefix, seen: page.objects.length, adopted, ...(page.truncated && page.cursor ? { cursor: page.cursor } : {}) });
}

/**
 * The admin compares a volume's records with a listing of its bucket, a part at a time: {volume, line, n, after?, items:
 * [[key, size], …], last}. The keys are those after vols/<volume>/, at most 1000, in the order of their bytes, and all there
 * are from `after` (the last key of the part before) to the last of them, or with `last` to the volume's end. What differs is
 * looked at by the ledger itself within minutes; no total is ever set from here. Answers {marked}; 409 "Changed", with nothing
 * marked, when the count isn't (line, n) any more.
 */
async function compare(req: Request, env: Env, st: State): Promise<Response> {
  const raw = await readCapped(req, 2 ** 21);
  const bad = await checkAdmin(req, env, "sb-admin-compare", raw);
  if (bad) return bad;
  let b: any;
  try { b = JSON.parse(new TextDecoder().decode(raw)); } catch { return jsonErr(400, "InvalidArgument", "body is not JSON"); }
  const volume = b?.volume, bucket = b?.bucket ?? DEFAULT_BUCKET;
  if (typeof volume !== "string" || !VOLUME_RE.test(volume)) return jsonErr(400, "InvalidArgument", "volume: letters, digits, - and _ (at most 64)");
  if (typeof bucket !== "string" || !/^[a-z0-9][a-z0-9.-]{0,61}[a-z0-9]$/.test(bucket) || (env.backend.hasBucket && !env.backend.hasBucket(bucket))) return jsonErr(400, "NoSuchBucket", "this store doesn't serve that bucket");
  if (typeof b.line !== "string" || !Number.isSafeInteger(b.n)) return jsonErr(400, "InvalidArgument", "line and n: as the budget's answer gave them");
  if (typeof b.last !== "boolean" || (b.after !== undefined && !validKey(b.after)) || !Array.isArray(b.items) || b.items.length > 1000 || (!b.last && !b.items.length)) return jsonErr(400, "InvalidArgument", "after, items (at most 1000) and last: a part of a listing");
  const bytes = (s: string) => new TextEncoder().encode(s), before = (x: Uint8Array, y: Uint8Array) => { for (let i = 0; ; i++) { if (i >= x.length || i >= y.length) return x.length < y.length; if (x[i] !== y[i]) return x[i] < y[i]; } };
  let prev = b.after === undefined ? null : bytes(b.after);
  for (const it of b.items) {
    if (!Array.isArray(it) || typeof it[0] !== "string" || !validKey(it[0]) || !Number.isSafeInteger(it[1]) || it[1] < 0) return jsonErr(400, "InvalidArgument", "items: [key, size] each");
    const k = bytes(it[0]);
    if (prev && !before(prev, k)) return jsonErr(400, "InvalidArgument", "items: in the order of the keys' bytes, each once");
    prev = k;
  }
  const wrong = await misplaced(env, st, bucket, volume, true);
  if (wrong) return jsonErr(409, "WrongJurisdiction", wrong);
  const prefix = volumePrefix(volume);
  const marked = await st.ledger(bucket, volume).compare({ line: b.line, n: b.n, prefix, last: b.last, ...(b.after === undefined ? {} : { after: prefix + b.after }), items: b.items.map(([key, size]: [string, number]) => ({ key: prefix + key, size })) });
  if (marked === null) return jsonErr(409, "Changed", "the volume has changed since that count: list it again");
  return jsonResp({ volume, bucket, marked });
}

/**
 * The admin holds a volume, makes that final, takes it back, or looks (held.ts): {volume, bucket?, do, hold?, head?, of?, from?}.
 * Answers {held}: what is written of it, or null; with do: "list" {volumes, cursor?}, a page of all that something is written of. 409 with the reason in `error`, and `held` beside it, when it can't be.
 */
async function held(req: Request, env: Env, st: State): Promise<Response> {
  const raw = await readCapped(req, 65536);
  const bad = await checkAdmin(req, env, "sb-admin-held", raw);
  if (bad) return bad;
  let b: any;
  try { b = JSON.parse(new TextDecoder().decode(raw)); } catch { return jsonErr(400, "InvalidArgument", "body is not JSON"); }
  const volume = b?.volume, bucket = b?.bucket ?? DEFAULT_BUCKET;
  if (typeof bucket !== "string" || !/^[a-z0-9][a-z0-9.-]{0,61}[a-z0-9]$/.test(bucket) || (env.backend.hasBucket && !env.backend.hasBucket(bucket))) return jsonErr(400, "NoSuchBucket", "this store doesn't serve that bucket");
  if (b?.do === "list") return b.cursor === undefined || typeof b.cursor === "string" ? jsonResp({ bucket, ...(await heldList(env.backend, bucket, b.cursor)) }) : jsonErr(400, "InvalidArgument", "cursor: a string");
  if (typeof volume !== "string" || !VOLUME_RE.test(volume)) return jsonErr(400, "InvalidArgument", "volume: letters, digits, - and _ (at most 64)");
  if (!["look", "hold", "final", "take", "drop"].includes(b.do)) return jsonErr(400, "InvalidArgument", 'do: "look", "hold", "final", "take" or "drop"');
  if (["hold", "final", "take"].includes(b.do) && (typeof b.hold !== "string" || !HOLD_RE.test(b.hold))) return jsonErr(400, "InvalidArgument", "hold: 32 hex digits");
  if (b.do === "hold" && (typeof b.head !== "string" || !b.head || b.head.length > 128 || !isHeldOf(b.of))) return jsonErr(400, "InvalidArgument", "head: the HEAD's ETag; of: host, folder, account, created and signs");
  if (b.do === "take" && b.from !== "begun" && b.from !== "final") return jsonErr(400, "InvalidArgument", 'from: "begun" or "final"');
  const wrong = await misplaced(env, st, bucket, volume, true);
  if (wrong) return jsonErr(409, "WrongJurisdiction", wrong);
  const led = st.ledger(bucket, volume);
  const r = await heldDo(env.backend, { fence: () => led.fence(), unsettled: async () => { const s = await led.state(); return s.open + s.checking; } }, bucket, volume, b, (env.now ?? Date.now)());
  return jsonResp({ volume, bucket, ...("no" in r ? { error: r.no, message: HELD_NO[r.no] } : {}), held: r.held }, "no" in r ? 409 : 200);
}
const HELD_NO = {
  Held: "the volume is held by another hold, or still held", Ended: "that hold has ended", NotHeld: "the volume isn't held by that",
  State: "the hold isn't in that state", Head: "the volume's HEAD isn't the one that was named", Unsettled: "writes or deletes from before are still on their way; try again",
  Changed: "it was changed at the same moment; look again", Unclear: "what is written of the hold can't be read: it stays held",
};
const HELD = "the volume is held: nothing of it is written or deleted";

/** The admin re-issues a volume's owner key under the current store key (after a rotation). */
async function reissueOwnerKey(req: Request, env: Env, st: State): Promise<Response> {
  const raw = await readCapped(req, 65536);
  const bad = await checkAdmin(req, env, "sb-admin-owner", raw);
  if (bad) return bad;
  let b: any;
  try { b = JSON.parse(new TextDecoder().decode(raw)); } catch { return jsonErr(400, "InvalidArgument", "body is not JSON"); }
  const volume = b?.volume;
  if (typeof volume !== "string" || !VOLUME_RE.test(volume)) return jsonErr(400, "InvalidArgument", "volume: letters, digits, - and _ (at most 64)");
  if (!(await volumeExists(env, volume))) return jsonErr(404, "NoSuchVolume", "no such volume");
  const wrong = await misplaced(env, st, DEFAULT_BUCKET, volume, false);
  if (wrong) return jsonErr(409, "WrongJurisdiction", wrong);
  return jsonResp({ volume, ownerKey: await ownerKeyFor(st.ring.current.key, volume), keyId: st.ring.current.id });
}

/** The owner's (or admin's) signed request, or one of Ctx.admin: whose it is, else the refusal. */
async function checkSigned(req: Request, env: Env, st: State, volume: string, ownerMsg: (t: string) => string, adminMsg: (t: string) => string): Promise<{ admin: boolean } | Response> {
  if (adminsOwn.has(req)) return { admin: true };
  const t = req.headers.get("x-sb-time") ?? "";
  const now = Math.floor((env.now ?? Date.now)() / 1000);
  if (!/^\d{1,12}$/.test(t) || Math.abs(now - Number(t)) > 300) return jsonErr(403, "AccessDenied", "X-SB-Time missing or more than 300 s from the store's clock");
  const auth = req.headers.get("authorization") ?? "";
  const a = ADMIN_AUTH.exec(auth);
  if (a) {
    const key = adminKey(env, a[1]);
    if (!key || !safeEq(a[2], b64uEncode(await hmac(key, adminMsg(t))))) return jsonErr(403, "AccessDenied", "bad admin signature");
    return { admin: true };
  }
  const m = /^SBOwner ([A-Za-z0-9_-]{43})$/.exec(auth);
  if (!m) return jsonErr(403, "AccessDenied", "Authorization: SBOwner <signature> needed");
  if (!(await checkOwnerSigRing(st.ring, volume, ownerMsg(t), m[1]))) return jsonErr(403, "AccessDenied", "bad owner signature");
  return { admin: false };
}

async function volumeExists(env: Env, volume: string) {
  return !!(await env.backend.head(env.META_BUCKET ?? DEFAULT_BUCKET, `_sb/volumes/${volume}.json`));
}

async function mint(req: Request, env: Env, st: State, publicUrl: string): Promise<Response> {
  const raw = await readCapped(req, 65536);
  const text = new TextDecoder().decode(raw);
  const bodyHash = await sha256hex(raw);
  let b: any;
  try { b = JSON.parse(text); } catch { return jsonErr(400, "InvalidArgument", "body is not JSON"); }
  if (!b || typeof b !== "object") return jsonErr(400, "InvalidArgument", "body is not an object");
  const { volume, mode } = b;
  if (typeof volume !== "string" || !VOLUME_RE.test(volume)) return jsonErr(400, "InvalidArgument", "volume: letters, digits, - and _ (at most 64)");
  if (!["ro", "rw", "prune", "cleanup"].includes(mode)) return jsonErr(400, "InvalidArgument", 'mode: "ro", "rw", "prune" or "cleanup"');
  if (b.host !== undefined && (typeof b.host !== "string" || b.host.length > 255)) return jsonErr(400, "InvalidArgument", "host: a string");
  if (b.role !== undefined && (typeof b.role !== "string" || !/^[A-Za-z0-9_.-]{1,32}$/.test(b.role))) return jsonErr(400, "InvalidArgument", "role: letters, digits, . - _ (at most 32)");
  const who = await checkSigned(req, env, st, volume, (t) => `sb-mint\n${volume}\n${mode}\n${t}\n${bodyHash}`, (t) => `sb-admin\n${t}\n${text}`);
  if (who instanceof Response) return who;
  // (cleanup: deletes everything of a volume being deleted; the hub's (SBAdmin) only, never an owner's or a host's)
  if (mode === "cleanup" && !who.admin) return jsonErr(403, "AccessDenied", "a cleanup token is minted only by the hub (SBAdmin)");
  const c = conf(env);
  if (!st.rl.take(`mint/${volume}`, c.mintPerMin / 60, c.mintPerMin)) return jsonErr(429, "SlowDown", "too many tokens minted for this volume; wait a minute");

  let bucket = DEFAULT_BUCKET, prefixes = [volumePrefix(volume)];
  if (who.admin) {
    if (b.bucket !== undefined) {
      if (typeof b.bucket !== "string" || !/^[a-z0-9][a-z0-9.-]{0,61}[a-z0-9]$/.test(b.bucket)) return jsonErr(400, "InvalidArgument", "bucket: an S3 bucket name");
      if (env.backend.hasBucket && !env.backend.hasBucket(b.bucket)) return jsonErr(400, "NoSuchBucket", "this store doesn't serve that bucket");
      bucket = b.bucket;
    }
    if (b.prefixes !== undefined) {
      const allowed = [volumePrefix(volume), "lock/" + volumePrefix(volume)];
      if (!Array.isArray(b.prefixes) || !b.prefixes.length || b.prefixes.length > 2 || new Set(b.prefixes).size !== b.prefixes.length ||
          !b.prefixes.every((p: unknown) => typeof p === "string" && allowed.includes(p))) {
        return jsonErr(400, "InvalidArgument", "prefixes: the volume's vols/<volume>/ and lock/vols/<volume>/ only");
      }
      prefixes = b.prefixes;
    }
  } else if (!(await volumeExists(env, volume))) {
    return jsonErr(404, "NoSuchVolume", "no such volume");
  }
  // (an owner's volume exists, so its first mint may record it as well as the admin's)
  const wrong = await misplaced(env, st, bucket, volume, true);
  if (wrong) return who.admin ? jsonErr(409, "WrongJurisdiction", wrong) : jsonErr(409, "Unavailable", NOT_HERE);
  const maxTtl = mode === "ro" ? 7 * 86400 : mode === "prune" ? PRUNE_TTL_S : 6 * 3600;
  const ttl = Math.max(60, Math.min(maxTtl, b.ttlSec === undefined ? 3600 : Math.floor(Number(b.ttlSec)) || 3600));
  const expires = Math.floor((env.now ?? Date.now)() / 1000) + ttl;
  const claims: Claims = { v: volume, m: mode as Mode, e: expires };
  // (the host as a short hash: a token's access key id stays short enough for S3 clients)
  if (b.host) claims.h = b64uEncode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(b.host))).subarray(0, 9));
  if (b.role) claims.r = b.role;
  if (bucket !== DEFAULT_BUCKET) claims.b = bucket;
  const epoch = (await st.ledger(bucket, volume).state()).epoch;
  if (epoch > 0) claims.n = epoch;
  // (after the epoch was read, held.ts: one that is held from now on is of a later epoch)
  if (mode !== "ro" && (await isHeldNow(env.backend, bucket, volume))) return jsonErr(409, "Held", HELD);
  if (prefixes.length !== 1 || prefixes[0] !== volumePrefix(volume)) claims.p = prefixes;
  const t = await mintToken(st.ring, claims);
  return jsonResp({ ...t, endpoint: publicUrl + "/s3", bucket, region: "auto", prefix: prefixes[0], prefixes, expires, ...(b.role ? { role: b.role } : {}) });
}

async function usage(req: Request, env: Env, st: State, u: URL): Promise<Response> {
  const volume = u.searchParams.get("volume") ?? "";
  const bucket = u.searchParams.get("bucket") ?? DEFAULT_BUCKET;
  const day = u.searchParams.get("day") ?? utcDay((env.now ?? Date.now)());
  if (!VOLUME_RE.test(volume) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^[a-z0-9][a-z0-9.-]{0,61}[a-z0-9]$/.test(bucket)) return jsonErr(400, "InvalidArgument", "volume, day (YYYY-MM-DD) and bucket");
  const who = await checkSigned(req, env, st, volume, (t) => `sb-usage\n${volume}\n${t}`, (t) => `sb-admin-usage\n${volume}\n${t}`);
  if (who instanceof Response) return who;
  if (!who.admin && bucket !== DEFAULT_BUCKET) return jsonErr(403, "AccessDenied", "an owner sees its own bucket's usage only");
  const wrong = await misplaced(env, st, bucket, volume, false);
  if (wrong) return who.admin ? jsonErr(409, "WrongJurisdiction", wrong) : jsonErr(409, "Unavailable", NOT_HERE);
  const c = conf(env);
  await st.reads.flush();
  const led = st.ledger(bucket, volume);
  let rec = await led.usage(day);
  if (!rec?.seeded) {
    // (a day from before the ledger kept usage, or partly so: the record in the volume's bucket)
    const g = await env.backend.get(bucket, usageKey(bucket, volume, day));
    const old: DayRecord | null = g?.body ? JSON.parse(await new Response(g.body as BodyInit).text()) : null;
    rec = (await led.usage(day, old)) ?? old ?? emptyDay();
  }
  delete rec.seeded;
  const l = await led.state();
  return jsonResp({ volume, bucket, day, ...rec, stored: { bytes: l.bytes, objects: l.objects, outstanding: l.outstanding }, epoch: l.epoch, budget: l.budget, quota: { bytes: l.ceiling ?? c.quotaBytes, objects: c.quotaObjects } });
}

// ---------- the S3 endpoint ----------

function parseQuery(raw: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const p of raw.split("&")) {
    if (!p) continue;
    const i = p.indexOf("=");
    const dec = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
    m.set(dec(i < 0 ? p : p.slice(0, i)), dec(i < 0 ? "" : p.slice(i + 1)));
  }
  return m;
}

function parseRange(h: string | null): RangeReq | undefined {
  const m = h && /^bytes=(\d*)-(\d*)$/.exec(h.trim());
  if (!m || (m[1] === "" && m[2] === "")) return undefined;
  if (m[1] === "") return { suffix: Number(m[2]) };
  // (a range that ends before it starts is ignored, as S3 does: the whole object)
  if (m[2] !== "" && Number(m[2]) < Number(m[1])) return undefined;
  return { start: Number(m[1]), ...(m[2] !== "" ? { end: Number(m[2]) } : {}) };
}

async function s3(req: Request, env: Env, st: State, u: URL, routed: string, fwd: (n: string) => string | null): Promise<Response> {
  const method = req.method;
  const rest = routed.slice(3);
  const m = /^\/([^/]+)(?:\/(.*))?$/.exec(rest);
  if (!m) return s3Error(400, "InvalidRequest", "path-style requests only: /s3/<bucket>/<key>", method);
  const bucket = m[1];
  let key: string;
  try { key = decodeURIComponent(m[2] ?? ""); } catch { return s3Error(400, "InvalidURI", "bad percent-encoding", method); }
  const rawQuery = u.search.slice(1);
  const q = parseQuery(rawQuery);

  // (the one unauthenticated request: a HEAD of the bucket, for the server's Date; no body)
  const authz = req.headers.get("authorization");
  if (!authz) {
    if (method === "HEAD" && !key) return new Response(null, { status: 200 });
    if (q.has("X-Amz-Signature")) return s3Error(501, "NotImplemented", "presigned URLs aren't supported", method);
    return s3Error(403, "AccessDenied", "a signed request (SigV4) is needed", method);
  }

  // ---- SigV4 ----
  const pa = parseAuthorization(authz);
  if (!pa || pa.service !== "s3") return s3Error(400, "AuthorizationHeaderMalformed", "AWS4-HMAC-SHA256 for service s3 expected", method);
  const amzDate = req.headers.get("x-amz-date") ?? "";
  const nowS = Math.floor((env.now ?? Date.now)() / 1000);
  const t = amzDateSeconds(amzDate);
  if (!Number.isFinite(t) || pa.date !== amzDate.slice(0, 8)) return s3Error(403, "AccessDenied", "x-amz-date missing or not the credential's date", method);
  if (Math.abs(nowS - t) > 900) return s3Error(403, "RequestTimeTooSkewed", "the request's time is more than 15 minutes from the store's", method);
  const payloadHash = req.headers.get("x-amz-content-sha256") ?? "";
  const sessionToken = req.headers.get("x-amz-security-token");
  const conditional = ["if-match", "if-none-match"].filter((h) => req.headers.has(h));
  for (const need of ["host", "x-amz-date", "x-amz-content-sha256", ...(sessionToken ? ["x-amz-security-token"] : []), ...conditional]) {
    if (!pa.signedHeaders.includes(need)) return s3Error(403, "AccessDenied", `${need} must be signed`, method);
  }
  const tc = await checkToken(st.ring, pa.accessKeyId, sessionToken, nowS);
  if (!tc.ok) return s3Error(403, tc.code, tc.msg, method);
  const claims = tc.claims;
  const fwdHost = fwd("x-forwarded-host"), fwdPrefix = fwd("x-forwarded-prefix") ?? "";
  // (signed for the URL as it arrived, or for the store's public URL when a front proxy changed the Host or the path)
  const seen: [string, string][] = [[fwdHost ?? req.headers.get("host") ?? u.host, fwdPrefix.replace(/\/+$/, "") + u.pathname]];
  if (env.PUBLIC_URL) {
    const pub = new URL(env.PUBLIC_URL);
    seen.push([pub.host, pub.pathname.replace(/\/+$/, "") + routed]);
  }
  const secret = await secretFor(tc.key, pa.accessKeyId);
  let good = false;
  for (const [host, path] of seen) {
    const sig = await sigV4({
      method, path, rawQuery, signedHeaders: pa.signedHeaders, payloadHash, amzDate, region: pa.region, service: "s3", secret,
      header: (n) => (n === "host" ? host : req.headers.get(n)),
    });
    if (safeEq(sig, pa.signature)) { good = true; break; }
  }
  if (!good) return s3Error(403, "SignatureDoesNotMatch", "the request signature doesn't match", method);

  // ---- scope ----
  if (bucket !== claimBucket(claims)) return s3Error(403, "AccessDenied", "this token is for another bucket", method);
  const c = conf(env);
  const vol = claims.v;
  if (!st.rl.take(`s3/${bucket}/${vol}`, c.rps, c.burst)) return s3Error(503, "SlowDown", "request rate too high for this volume; slow down", method, { "retry-after": "1" });
  const prefixes = claimPrefixes(claims);
  const scoped = (k: string) => prefixes.find((p) => k.startsWith(p));
  // (reads and lists only: a write or a delete is counted by the ledger as it settles it)
  const count = (cls: "A" | "B") => st.reads.count(bucket, vol, claims.r, cls);

  // (before the volume's ledger is asked for: in another jurisdiction it would be another, empty one)
  const wrong = await misplaced(env, st, bucket, vol, false);
  if (wrong) return s3Error(403, "AccessDenied", NOT_HERE, method);

  // (reads are fenced too: a token from before the volume's epoch reads nothing, within EPOCH_CACHE_MS of the new epoch)
  const readable = async () => {
    const id = `${bucket}/${vol}`, now = (env.now ?? Date.now)();
    let e = st.epochs.get(id);
    if (!e || now - e.at > EPOCH_CACHE_MS) {
      e = { epoch: await st.ledger(bucket, vol).epoch(), at: now };
      if (st.epochs.size > 10_000) st.epochs.clear();
      st.epochs.set(id, e);
    }
    return (claims.n ?? 0) >= e.epoch;
  };
  const fenced = () => s3Error(403, "AccessDenied", "the token predates the volume's current epoch; mint a new one", method);

  if (!key) {
    if (method === "HEAD") return new Response(null, { status: 200 });
    if (method === "GET" && q.get("list-type") === "2") return (await readable()) ? list(env, q, bucket, scoped, count) : fenced();
    if (method === "GET") return s3Error(501, "NotImplemented", "ListObjectsV2 (list-type=2) only", method);
    if (method === "POST" && q.has("delete")) {
      const led = st.ledger(bucket, vol);
      if (!(await led.current(claims.n ?? 0))) return s3Error(403, "AccessDenied", "the token predates the volume's current epoch; mint a new one", method);
      if (await isHeldNow(env.backend, bucket, vol)) return s3Error(403, "AccessDenied", HELD, method);
      return deleteObjects(req, env, claims, bucket, scoped, payloadHash, led);
    }
    return s3Error(405, "MethodNotAllowed", "not on the bucket", method);
  }
  if (!validKey(key)) return s3Error(400, "InvalidArgument", "the key has an empty, . or .. segment, or control characters", method);
  // (an object request takes no subresource: ?tagging, ?acl, ?versionId and the like would otherwise act on the object)
  for (const k of q.keys()) {
    if (k !== "x-id" && !(method === "PUT" && ["uploads", "uploadId", "partNumber"].includes(k))) return s3Error(501, "NotImplemented", `the ?${k} subresource isn't supported`, method);
  }
  const prefix = scoped(key);
  if (!prefix) return s3Error(403, "AccessDenied", "outside this token's volume", method);
  const rel = key.slice(prefix.length);

  if (method === "GET" || method === "HEAD") {
    if (!(await readable())) return fenced();
    count("B");
    return read(req, env, bucket, key, method);
  }
  if (method === "PUT") {
    for (const p of ["uploads", "uploadId", "partNumber"]) if (q.has(p)) return s3Error(501, "NotImplemented", "multipart uploads aren't supported: one PUT per object", method);
    if (req.headers.has("x-amz-copy-source")) return s3Error(501, "NotImplemented", "server-side copy isn't supported", method);
    const inm = req.headers.get("if-none-match");
    if (inm !== null && inm.trim() !== "*") return s3Error(501, "NotImplemented", "If-None-Match: * only", method);
    const ifMatchH = req.headers.get("if-match");
    const ifMatch = ifMatchH === null ? undefined : unquote(ifMatchH);
    const d = decideWrite(claims.m, rel, { ifMatch, ifNoneMatch: inm !== null }, isLegacyPrefix(prefix));
    if (!d.ok) return s3Error(403, "AccessDenied", d.why, method);
    const lenH = req.headers.get("content-length");
    if (lenH === null || !/^\d+$/.test(lenH)) return s3Error(411, "MissingContentLength", "Content-Length is required", method);
    const size = Number(lenH);
    if (size > c.maxBody) return s3Error(400, "EntityTooLarge", `bodies are at most ${c.maxBody} bytes`, method);
    let sha256: string | undefined;
    if (/^[0-9a-f]{64}$/.test(payloadHash)) sha256 = payloadHash;
    else if (payloadHash.startsWith("STREAMING-")) return s3Error(501, "NotImplemented", "aws-chunked uploads aren't supported", method);
    else if (payloadHash !== "UNSIGNED-PAYLOAD") return s3Error(400, "InvalidArgument", "x-amz-content-sha256: a hex SHA-256 or UNSIGNED-PAYLOAD", method);
    else if (env.UNSIGNED_BODIES !== "1") return s3Error(400, "InvalidArgument", "a write says the SHA-256 of its body here (x-amz-content-sha256)", method);
    // (what replaces another; a new object beside the others takes nothing away)
    if (d.as !== "create" && (await isHeldNow(env.backend, bucket, vol))) { await req.body?.cancel().catch(() => {}); return s3Error(403, "AccessDenied", HELD, method); }
    // (admitted by the volume's ledger before any byte is sent: its stored bytes, every write on its way, and this one)
    const led = st.ledger(bucket, vol);
    // (a bases/<client>.json record belongs to the host that first wrote it)
    const bind = /^bases\/[^/]+\.json$/.test(rel) ? { bindH: claims.h ?? null } : {};
    const res = await led.reserve({ key, bytes: size, epoch: claims.n ?? 0, ...(claims.r ? { role: claims.r } : {}), limits: { bytes: c.quotaBytes, objects: c.quotaObjects }, ...bind, ...(claims.m === "prune" && (rel === "prune.lock" || rel === "forgotten.json" || rel.startsWith("repo/index/")) ? { pruning: true } : {}) });
    if (!res.ok) {
      await req.body?.cancel().catch(() => {});
      if (res.why === "busy") return s3Error(503, "SlowDown", res.message, method);
      return res.why === "epoch" || res.why === "owner" ? s3Error(403, "AccessDenied", res.message, method) : s3Error(403, "QuotaExceeded", res.message, method);
    }
    const exact = exactLength(size ? req.body : null, size, res.deadline, env.now ?? Date.now);
    let r;
    try {
      r = await env.backend.put(bucket, key, exact.body, {
        size, sha256, contentType: req.headers.get("content-type") ?? undefined,
        ...(d.as === "cas" ? { ifMatch } : d.as === "create" ? { ifNoneMatch: true } : {}),
      });
    } catch (e) {
      // (a body that wasn't what it declared surely wasn't stored: released. Any other failure's outcome is unknown, so
      //  the reservation stays open until the ledger's reconcile looks at the key)
      if (e instanceof BadBody || exact.wrong()) {
        await led.abandon(res.id).catch(() => {});
        throw e instanceof BadBody ? e : new BadBody("IncompleteBody", "the body isn't its Content-Length");
      }
      throw e;
    }
    if (!r.ok) {
      await led.abandon(res.id, true).catch(() => {});
      return s3Error(412, "PreconditionFailed", d.as === "create" ? "the key exists (create-only)" : "the object's ETag doesn't match", method);
    }
    // (a commit that doesn't reach the ledger is settled by its reconcile: the object is there)
    await led.commit({ id: res.id, etag: r.etag, size: r.size, ...(claims.h ? { h: claims.h } : {}), ...(claims.r ? { role: claims.r } : {}) }, key).catch(() => {});
    return new Response(null, { status: 200, headers: { etag: quote(r.etag) } });
  }
  if (method === "DELETE") {
    const d = decideDelete(claims.m, rel, isLegacyPrefix(prefix));
    if (!d.ok) return s3Error(403, "AccessDenied", d.why, method);
    if (await isHeldNow(env.backend, bucket, vol)) return s3Error(403, "AccessDenied", HELD, method);
    const led = st.ledger(bucket, vol);
    const d2 = await removeKey(env, led, bucket, key, rel, claims);
    if ("why" in d2) return s3Error(d2.status, d2.code, d2.why, method);
    return new Response(null, { status: 204 });
  }
  return s3Error(405, "MethodNotAllowed", `${method} isn't supported`, method);
}

async function read(req: Request, env: Env, bucket: string, key: string, method: string): Promise<Response> {
  const range = method === "GET" ? parseRange(req.headers.get("range")) : undefined;
  const g = method === "HEAD" ? await env.backend.head(bucket, key) : await env.backend.get(bucket, key, range);
  if (!g) return s3Error(404, "NoSuchKey", "no such key", method);
  const body = "body" in g ? (g.body as Body | null) : null;
  const cancel = () => (body instanceof ReadableStream ? body.cancel().catch(() => {}) : undefined);
  const im = req.headers.get("if-match"), inm = req.headers.get("if-none-match");
  const headers: Record<string, string> = {
    etag: quote(g.etag), "last-modified": g.lastModified.toUTCString(), "accept-ranges": "bytes",
    "content-type": g.contentType ?? "application/octet-stream",
  };
  if (im !== null && !im.split(",").some((e) => e.trim() === "*" || unquote(e) === g.etag)) {
    await cancel();
    return s3Error(412, "PreconditionFailed", "the object's ETag doesn't match", method);
  }
  if (inm !== null && inm.split(",").some((e) => e.trim() === "*" || unquote(e) === g.etag)) {
    await cancel();
    return new Response(null, { status: 304, headers });
  }
  if ("unsatisfiable" in g && g.unsatisfiable) return s3Error(416, "InvalidRange", "the range isn't satisfiable", method, { "content-range": `bytes */${g.size}` });
  const r: GetResult["range"] = "range" in g ? (g as GetResult).range : undefined;
  if (r) {
    headers["content-range"] = `bytes ${r.start}-${r.end}/${g.size}`;
    headers["content-length"] = String(r.end - r.start + 1);
  } else headers["content-length"] = String(g.size);
  return new Response(method === "HEAD" ? null : body, { status: r ? 206 : 200, headers });
}

async function list(env: Env, q: Map<string, string>, bucket: string, scoped: (k: string) => string | undefined, count: (cls: "A" | "B") => void): Promise<Response> {
  const prefix = q.get("prefix") ?? "";
  if (!scoped(prefix)) return s3Error(403, "AccessDenied", "list only within this token's volume (prefix " + "vols/<volume>/)", "GET");
  const delimiter = q.get("delimiter") || undefined;
  const max = Math.max(1, Math.min(1000, Number(q.get("max-keys") ?? 1000) || 1000));
  const token = q.get("continuation-token") || undefined;
  const startAfter = q.get("start-after") || undefined;
  const urlEnc = q.get("encoding-type") === "url";
  const k = (s: string) => xmlEsc(urlEnc ? encodeURIComponent(s).replace(/%2F/g, "/") : s);
  count("A");
  const r = await env.backend.list(bucket, { prefix, delimiter, max, startAfter, cursor: token });
  const x = [`<?xml version="1.0" encoding="UTF-8"?>`, `<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">`,
    `<Name>${xmlEsc(bucket)}</Name><Prefix>${k(prefix)}</Prefix><KeyCount>${r.objects.length + r.prefixes.length}</KeyCount><MaxKeys>${max}</MaxKeys>`,
    delimiter ? `<Delimiter>${xmlEsc(delimiter)}</Delimiter>` : "", urlEnc ? `<EncodingType>url</EncodingType>` : "",
    `<IsTruncated>${r.truncated}</IsTruncated>`,
    token ? `<ContinuationToken>${xmlEsc(token)}</ContinuationToken>` : "",
    startAfter ? `<StartAfter>${k(startAfter)}</StartAfter>` : "",
    r.truncated && r.cursor ? `<NextContinuationToken>${xmlEsc(r.cursor)}</NextContinuationToken>` : "",
    ...r.objects.map((o) => `<Contents><Key>${k(o.key)}</Key><LastModified>${o.lastModified.toISOString()}</LastModified><ETag>${xmlEsc(quote(o.etag))}</ETag><Size>${o.size}</Size><StorageClass>STANDARD</StorageClass></Contents>`),
    ...r.prefixes.map((p) => `<CommonPrefixes><Prefix>${k(p)}</Prefix></CommonPrefixes>`),
    `</ListBucketResult>`];
  return new Response(x.join(""), { status: 200, headers: { "content-type": "application/xml" } });
}

async function deleteObjects(req: Request, env: Env, claims: Claims, bucket: string, scoped: (k: string) => string | undefined,
    payloadHash: string, led: Ledger): Promise<Response> {
  const buf = await readCapped(req, 2 ** 20);
  if (/^[0-9a-f]{64}$/.test(payloadHash) && (await sha256hex(buf)) !== payloadHash) return s3Error(400, "XAmzContentSHA256Mismatch", "the body doesn't match x-amz-content-sha256", "POST");
  const xml = new TextDecoder().decode(buf);
  const keys = [...xml.matchAll(/<Key>([\s\S]*?)<\/Key>/g)].map((x) => xmlUnesc(x[1]));
  if (keys.length > 1000) return s3Error(400, "MalformedXML", "at most 1000 keys", "POST");
  const quiet = /<Quiet>\s*true\s*<\/Quiet>/i.test(xml);
  const out: string[] = [];
  for (const key of keys) {
    const prefix = validKey(key) ? scoped(key) : undefined;
    const d = prefix === undefined ? { ok: false as const, why: "outside this token's volume" } : decideDelete(claims.m, key.slice(prefix.length), isLegacyPrefix(prefix));
    if (!d.ok) { out.push(`<Error><Key>${xmlEsc(key)}</Key><Code>AccessDenied</Code><Message>${xmlEsc(d.why)}</Message></Error>`); continue; }
    try {
      const r = await removeKey(env, led, bucket, key, key.slice(prefix!.length), claims);
      if ("why" in r) {
        out.push(`<Error><Key>${xmlEsc(key)}</Key><Code>${r.code}</Code><Message>${xmlEsc(r.why)}</Message></Error>`);
        continue;
      }
    } catch {
      // (one key's failure is that key's answer; the rest of the batch goes on)
      out.push(`<Error><Key>${xmlEsc(key)}</Key><Code>InternalError</Code><Message>the delete failed; try again</Message></Error>`);
      continue;
    }
    if (!quiet) out.push(`<Deleted><Key>${xmlEsc(key)}</Key></Deleted>`);
  }
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<DeleteResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">${out.join("")}</DeleteResult>`,
    { status: 200, headers: { "content-type": "application/xml" } });
}
