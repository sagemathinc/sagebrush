// The open reference server for sync's protocol (plan-cloud-split-r1 §3;
// plan-sync-slice2-client-r4 §2.0): one in-memory process that answers what
// design/sync-server.md and plan-sync-slice2-r9.md say a server answers, so
// core can test its client without the cloud's server.  It is for tests only,
// is never deployed, and has no limits beyond the protocol's own: no D1, no R2,
// no plans, quotas or purges in steps.  Every message goes through
// protocol.ts's and doc-protocol.ts's checks, as the real server's do.
//
// What it speaks:
// - the account socket, slice 1: hello/welcome (with the client's binding),
//   index and pull_index, ops (decided in dseq order, once each), index_changed;
// - the account socket, slice 2's documents: doc_claim and doc_fence (for the document's current epoch, else
//   stale_epoch), batch (with
//   fgen), pull (with upto, recv and chain), clear (its root bootstraps the
//   clearing client's new-epoch row), changed;
// - HTTP: the test sign-in, status, enable, delete, blobs/check, blob PUT/GET;
// - the force-reload floors (plan force-reload r7.2 §2): hello's `release`, every write admitted against the floors
//   (`stale_build`: told, then the socket closed, so no request of the page's is ever answered with it), the blob PUT's
//   `x-sync-release`, GET /api/client-floor and GET /api/sync/v1/compat.  It has no caches, so a floor holds at once.
// Document sockets, tickets and snapshots come with their stages
// (2c-5, 2d); until then a ticket is refused as `invalid`.
//
// Test controls (`server.controls`): the clock, holding a batch's forward
// before its commit, dropping or faking the next answers of a kind, a session's
// revocation, and a document's clients as stored.
//   bun web/sync-protocol/test-reference-server.mjs

import {
  LIMITS, NO_RELEASE, PERSON_ONLY, SyncError, VERSION, accountHash, checkBatch, checkHead, checkOp, checkRelease, clientOf, enc, fields,
  has, isAddress, isDevice, isDocId, isHash, isNat, isSha, parseMessage, releaseRefusal, sha256Hex, toB64, type Batch, type Env, type Floors, type Head,
  type Op, type Release,
} from "./protocol.ts";
import { PULL_FIELDS, batchHash, chainNext, chainSeed, checkDocClaim, checkDocFence, checkFgen, checkPullStart, checkUpto, hex } from "./doc-protocol.ts";
import { EMPTY_LOG, MAX_MARKS, checkMarks, commonOf, nextDigest } from "./marks.ts";
import { checkSealedOp, isChainGeneration, isChainHead } from "./protocol.ts";
import { sealedOpMessage } from "../workspace/e2e/sealed-op.mjs";
import { e2eCore } from "../workspace/e2e/core-ready.ts";
import * as prims from "../workspace/e2e/core/sealed-prims.mjs";
import { SyncIndex, reduce, type SyncOp } from "../workspace/sync-reduce.ts";

/** The cookie a test session rides on: the same name as the site's, so a test front can pass it along. */
export const SESSION_COOKIE = "__Host-sb_session";
/** The largest blob a single PUT takes (design/sync-server.md §5.4). */
const MAX_PUT = 95 * 2 ** 20;
/** Unused claims a writer may hold on one document (plan-sync-slice2-2b-r4 §2.6, the default). */
const UNUSED_CLAIMS = 16;

type Json = Record<string, unknown>;
const J = JSON.stringify;

interface Session { account: string; expires: number }
interface Client { writer: string; next_cseq: number; last_id: string; fgen: number; claimed_at: number }
interface Range { first_cseq: number; last_cseq: number; first_id: string; last_id: string; seq: number; ids: string[] }
interface Stored { seq: number; epoch: number; author: string; writer: string; device: string; recv: number; envs: string; body: Uint8Array; chain: string }
const TAKEN = 200;
interface Doc {
  doc: string;
  kind?: string;
  epoch: number;
  /** the last seq stored, in any epoch: seqs are never reused (r9 §5.1) */
  seq: number;
  /** the current epoch's head seq (0 before its first batch) */
  head: number;
  batches: Stored[];
  clients: Map<string, Client>;
  ranges: Map<string, Range[]>;
  recvLast: number;
  recvFloor: number;
  chain: Uint8Array;
}
interface Device { next_dseq: number; answers: Map<number, { seq: number; env_sha256?: string } | { code: string }>; refused: number }
/** An account's key chain as the server holds it (e2e PR 2c's store, reduced to what sealed ops read): the E2E account,
 * the current head and generation, and each current device's Ed25519 key. */
export interface RefChain { account: string; head: string; generation: string; signers: Map<string, Uint8Array> }
/** A sealed op's answer (e2e PR 5b): decided (accepted with its envelope's hash, or refused), or undecided. */
type SealedAck = { dseq: number; seq: number; env_sha256?: string } | { dseq: number; code: string } | { dseq: number; undecided: true };
interface IndexOp extends Json { seq: number }
interface Account {
  id: string;
  hash: string;
  state: "off" | "active" | "deleting";
  generation: number;
  ops: IndexOp[];
  devices: Map<string, Device>;
  blobs: Map<string, Uint8Array>;
  docs: Map<string, Doc>;
  sockets: Set<RefSocket>;
  /** e2e PR 5b: the key chain sealed ops are checked against (none: no_chain), the references sealed ops hold, and
   * how many sealed ops the log holds */
  chain?: RefChain;
  refs: Map<string, number>;
  /** the index's own references (as web/sync/account.ts index_refs): `address:add_seq` -> the seq of the op that
   * released it, or null while live. A release must name a live add, and ends it once */
  indexRefs: Map<string, number | null>;
  sealed: number;
  /** what the account synced in the clear before its key chain, as the server marks it at the chain's first entry (web/cloud/
   * sync/account.ts plainSeq, notPlain): the log's last such seq, and each such document, true if it was deleted for
   * good by then. Still stored; never served or written again */
  plain?: { seq: number; docs: Map<string, boolean> };
}

/** What a test answers instead of the server, for the next messages of a kind. */
type Fake = { drop: true } | { error: { code: string; detail?: Json } };

/**
 * One side of a socket, as a page sees it: `send` goes to the server; the
 * server's messages arrive at `onmessage`, each on its own turn, in order.
 */
export class RefSocket {
  onmessage: ((text: string) => void) | null = null;
  onclose: ((code: number, reason: string) => void) | null = null;
  closed = false;
  /** set by hello */
  device: string | null = null;
  /** set by hello: the release the page declared (none: NO_RELEASE) */
  release: Release = NO_RELEASE;
  inflight = 0;
  constructor(private server: ReferenceServer, readonly account: Account, readonly session: string) {}
  /** From the page to the server: each message starts in arrival order and runs until it awaits, as the real
   * object's requests interleave at their awaits (a fence can run while a batch's forward is held, r9 §5.8). */
  send(text: string) {
    if (this.closing) return;
    this.server.message(this, text).catch((e) => console.warn("reference server:", e));
  }
  /** set by close(): nothing more is sent or taken, and what was sent before it still arrives first */
  private closing = false;
  /** From the server to the page. */
  deliver(v: unknown) {
    if (this.closing) return;
    const text = JSON.stringify(v);
    setTimeout(() => !this.closed && this.onmessage?.(text), 0);
  }
  close(code = 1000, reason = "closed") {
    if (this.closing) return;
    this.closing = true;
    this.account.sockets.delete(this);
    setTimeout(() => {
      this.closed = true;
      this.onclose?.(code, reason);
    }, 0);
  }
}

export class ReferenceServer {
  private accounts = new Map<string, Account>();
  /** an account being made: concurrent first accesses wait for the same one (CORR-173-4) */
  private making = new Map<string, Promise<Account>>();
  private sessions = new Map<string, Session>();
  private holds = new Map<string, { wait: Promise<void>; release: () => void }>();
  /** batches that took a hold and are waiting for its release (the test's entered-hold boundary) */
  private holding = 0;
  private fakes = new Map<string, Fake[]>();
  private nowMs: number | null = null;
  private sealedCap: number = LIMITS.sealedLog;
  private plainTaken = false;
  private sealedHold: Promise<void> | null = null;
  private refuseSealedAt: { dseq: number; code: string } | null = null;
  private sealedFirst = false;
  /** The force-reload floors and the release registry (n -> core sha); none by default, so every build may write. */
  private floors: Floors = { reload: 0, compat: 0, served: 0 };
  private registry = new Map<number, string>();
  /** The compat floor's publication (r7.2 §2): raised as pending, then finalized with its time, in seconds. */
  private compatRow: { epoch: number; state: "pending" | "final"; set_at: number | null } = { epoch: 0, state: "final", set_at: 0 };
  /** Who may sync (the allowlist); everyone by default. */
  constructor(private opts: { allow?: (account: string) => boolean } = {}) {}

  // ---- test controls

  readonly controls = {
    /** The server's clock (ms); null: the real one. */
    setNow: (ms: number | null) => { this.nowMs = ms; },
    /** Hold the next batch for `doc` (and `client`, if given) after its checks and before its commit; returns the release. */
    holdForward: (doc: string, client?: string): (() => void) => {
      let release!: () => void;
      const wait = new Promise<void>((r) => (release = r));
      this.holds.set(`${doc}:${client ?? "*"}`, { wait, release });
      return () => release();
    },
    /** How many batches have taken a hold and wait for its release now. */
    holding: (): number => this.holding,
    /** The next `n` answers to messages of type `t` dropped, or refused with `error`. */
    fake: (t: string, f: Fake, n = 1) => { this.fakes.set(t, [...(this.fakes.get(t) ?? []), ...Array(n).fill(f)]); },
    /** A session ended: its sockets get `revoked` and close 4401. */
    revoke: (session: string) => {
      this.sessions.delete(session);
      for (const a of this.accounts.values()) for (const s of [...a.sockets]) if (s.session === session) { s.deliver({ t: "revoked" }); s.close(4401, "session ended"); }
    },
    /** A document's clients as stored, for assertions. */
    clients: (account: string, doc: string) => {
      const d = this.accounts.get(account)?.docs.get(doc);
      return d ? Object.fromEntries([...d.clients].map(([k, c]) => [k, { ...c }])) : null;
    },
    /** The floors in force now, a copy. */
    floors: (): Floors => ({ ...this.floors }),
    /** The floors in force (any not given keep theirs). */
    setFloors: (f: Partial<Floors>) => { this.floors = { ...this.floors, ...f }; },
    /** The release registry: [n, core sha] pairs. */
    setRegistry: (pairs: [number, string][]) => { this.registry = new Map(pairs); },
    /** The compat floor's Raise: strict (a raise to the same or a lower value changes nothing), pending until finalized. */
    raiseCompat: (v: number): number | null => {
      if (!(v > this.floors.compat)) return null;
      this.floors.compat = v;
      this.compatRow = { epoch: this.compatRow.epoch + 1, state: "pending", set_at: null };
      return this.compatRow.epoch;
    },
    /** Its Finalize: the pending epoch `e`, stamped with the server's time in seconds; anything else changes nothing. */
    finalizeCompat: (e: number): boolean => {
      if (this.compatRow.epoch !== e || this.compatRow.state !== "pending") return false;
      this.compatRow = { epoch: e, state: "final", set_at: this.now() / 1000 };
      return true;
    },
    /** An account's state as one string (its ops, devices, blobs and documents with their clients), for "nothing
     * changed" assertions. */
    snapshot: (account: string): string | null => {
      const a = this.accounts.get(account);
      if (!a) return null;
      return J({
        state: a.state, generation: a.generation, ops: a.ops,
        devices: [...a.devices].map(([k, d]) => [k, d.next_dseq, d.refused, d.answers.size]),
        blobs: [...a.blobs.keys()].sort(),
        docs: [...a.docs].map(([k, d]) => [k, d.epoch, d.seq, d.head, d.batches.length, [...d.clients].map(([c, v]) => [c, v.fgen, v.next_cseq])]),
      });
    },
    /** e2e PR 5b: an account's key chain as the server holds it (null: none), its sealed log's cap, and a sealed
     * message's hold between its checks and its commit (the real object's verification awaits). */
    setChain: (account: string, chain: RefChain | null) => {
      const a = this.accounts.get(account);
      if (!a) throw new Error("no such account yet");
      if (chain) {
        if (!a.chain && !a.plain) this.markPlain(a);
        a.chain = { ...chain, signers: new Map(chain.signers) };
      } else delete a.chain;
    },
    /** Changes in the clear taken from an account with a key chain too, as no server does: what a device does with one. */
    takePlain: (on: boolean) => { this.plainTaken = on; },
    setSealedCap: (n: number) => { this.sealedCap = n; },
    /** The next sealed op at `dseq` (any device) refused with `code`, once, as a server's per-op check would. */
    refuseSealed: (dseq: number, code: string) => { this.refuseSealedAt = { dseq, code }; },
    /** Ops of the first signed form (no `after`) taken, as before each op named the one it follows. */
    sealedFirst: (on: boolean) => { this.sealedFirst = on; },
    holdSealed: (): (() => void) => {
      let release!: () => void;
      this.sealedHold = new Promise<void>((r) => (release = r));
      return () => { this.sealedHold = null; release(); };
    },
    /** A blob's sealed references, for assertions. */
    refs: (account: string, address: string): number => this.accounts.get(account)?.refs.get(address) ?? 0,
    /** the index's references: each add, `address:add_seq`, with the seq that released it or null */
    indexRefs: (account: string): [string, number | null][] => [...(this.accounts.get(account)?.indexRefs ?? new Map())],
    /** A document's head and stored batches, for assertions. */
    doc: (account: string, doc: string) => {
      const d = this.accounts.get(account)?.docs.get(doc);
      return d ? { epoch: d.epoch, head: d.head, seq: d.seq, batches: d.batches.map((b) => ({ ...b })) } : null;
    },
  };

  private now() {
    return this.nowMs ?? Date.now();
  }

  // ---- sessions and accounts

  /** A session for `account` (the test sign-in), as the cookie value. */
  signIn(account: string, ttlMs = 24 * 3600_000): string {
    const token = crypto.randomUUID();
    this.sessions.set(token, { account, expires: this.now() + ttlMs });
    return token;
  }
  private sessionOf(cookie: string | null): { token: string; account: string } | null {
    const m = (cookie ?? "").match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
    const s = m ? this.sessions.get(m[1]) : undefined;
    if (!m || !s || s.expires <= this.now()) return null;
    return { token: m[1], account: s.account };
  }
  private accountOf(id: string): Promise<Account> {
    const a = this.accounts.get(id);
    if (a) return Promise.resolve(a);
    let p = this.making.get(id);
    if (!p) {
      p = accountHash(id).then((hash) => {
        const made: Account = { id, hash, state: "off", generation: 0, ops: [], devices: new Map(), blobs: new Map(), docs: new Map(), sockets: new Set(), refs: new Map(), indexRefs: new Map(), sealed: 0 };
        this.accounts.set(id, made);
        this.making.delete(id);
        return made;
      });
      this.making.set(id, p);
    }
    return p;
  }

  // ---- HTTP (design/sync-server.md §5.1, §5.4)

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url), p = url.pathname, m = req.method;
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
    const err = (status: number, code: string, detail: Json = {}) => json({ error: code, ...detail }, status);
    if (p === "/auth/dev" && m === "POST") {
      const b = (await req.json().catch(() => null)) as { account_id?: unknown } | null;
      if (typeof b?.account_id !== "string" || !b.account_id) return err(400, "invalid");
      const token = this.signIn(b.account_id);
      return new Response(null, { status: 204, headers: { "set-cookie": `${SESSION_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax` } });
    }
    const files = p.match(/^\/__files\/((?:a1:)?[0-9a-f]{64})$/);
    if (files && m === "GET") {
      for (const a of this.accounts.values()) {
        const bytes = a.blobs.get(files[1]);
        if (bytes) return new Response(bytes.slice(), { status: 200, headers: { "content-type": "application/octet-stream", "content-length": String(bytes.length) } });
      }
      return err(404, "missing");
    }
    // (the floors, to anyone: integers only, no text; cached briefly at the edge on the real server)
    if (p === "/api/client-floor" && m === "GET") return new Response(JSON.stringify(this.floors), { status: 200, headers: { "content-type": "application/json", "cache-control": "public, max-age=30", "x-content-type-options": "nosniff" } });
    if (!p.startsWith("/api/sync/")) return err(404, "not found");
    const who = this.sessionOf(req.headers.get("cookie"));
    if (!who) return err(401, "sign in first");
    const a = await this.accountOf(who.account);
    const allowed = this.opts.allow?.(who.account) ?? true;
    if (p === "/api/sync/v1/status" && m === "GET") {
      if (!allowed) return json({ available: false, reason: "not_allowlisted", state: "off", account: a.hash, ...this.floors });
      return json({ available: true, state: a.state, ...(a.generation ? { generation: a.generation } : {}), account: a.hash, marks: MAX_MARKS, ...this.floors });
    }
    // (the authoritative compat read: uncached, one clock, seconds (r7.2 §2))
    if (p === "/api/sync/v1/compat" && m === "GET") {
      return new Response(JSON.stringify({ compat: this.floors.compat, ...this.compatRow, d1now: this.now() / 1000 }), { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } });
    }
    if (!allowed) return err(403, "forbidden", { message: "sync isn't enabled for this account" });
    if (p === "/api/sync/v1/enable" && m === "POST") {
      if (a.state === "deleting") return err(409, "deleting");
      if (a.state === "off") {
        a.state = "active";
        a.generation++;
      }
      return json({ state: a.state, generation: a.generation });
    }
    if (p === "/api/sync/v1/delete" && m === "POST") {
      const b = (await req.json().catch(() => null)) as { confirm?: unknown; generation?: unknown } | null;
      if (b?.confirm !== "delete" || !isNat(b.generation) || b.generation < 1) return err(400, "invalid");
      if (b.generation !== a.generation || a.state === "off") return json({ state: "stale", request_id: crypto.randomUUID() }, 202);
      // (the sockets hear it first, then everything is gone at once: the reference has no steps)
      a.state = "deleting";
      for (const s of [...a.sockets]) { s.deliver({ t: "error", code: "deleting", detail: { message: "this account's synced data is being deleted" } }); s.close(4410, "deleting"); }
      // (the key chain is the account's identity: it survives "Delete my synced data"; the sealed log doesn't)
      Object.assign(a, { state: "off", ops: [], devices: new Map(), blobs: new Map(), docs: new Map(), refs: new Map(), indexRefs: new Map(), sealed: 0, plain: undefined });
      return json({ state: "deleting", request_id: crypto.randomUUID(), generation: b.generation }, 202);
    }
    const bound = bindingRefusal(a, req.headers.get("x-sync-account"), req.headers.get("x-sync-generation"));
    if (bound) return err(bound.status, bound.code, { reason: bound.reason });
    if (p === "/api/sync/v1/blobs/check" && m === "POST") {
      if (a.state !== "active") return err(409, a.state === "deleting" ? "deleting" : "readonly");
      let blobs: { address: string; ct_sha256: string; size: number }[];
      try {
        const b = fields(JSON.parse(await req.text()), ["blobs"], "check");
        if (!Array.isArray(b.blobs) || b.blobs.length > LIMITS.checkItems) throw new SyncError("limit", "at most " + LIMITS.checkItems, { limit: "check_items", max: LIMITS.checkItems });
        blobs = b.blobs.map((x) => {
          const o = fields(x, ["address", "ct_sha256", "size"], "blob");
          if (!isAddress(o.address) || !isSha(o.ct_sha256) || !isNat(o.size)) throw new SyncError("invalid", "blob");
          return { address: o.address as string, ct_sha256: o.ct_sha256 as string, size: o.size as number };
        });
      } catch (e) {
        return err(e instanceof SyncError && e.code === "limit" ? 413 : 400, e instanceof SyncError ? e.code : "invalid");
      }
      // (held is "there" only as exactly these bytes; held otherwise is a conflict naming what is held)
      const missing: string[] = [], conflicts: Held[] = [];
      for (const b of blobs) {
        const h = await held(a, b.address);
        if (!h) missing.push(b.address);
        else if (h.ct_sha256 !== b.ct_sha256 || h.size !== b.size) conflicts.push(h);
      }
      return json({ missing, ...(conflicts.length ? { conflicts } : {}) });
    }
    const g = p.match(/^\/api\/sync\/v1\/blob\/((?:a1:)?[0-9a-f]{64})$/);
    if (g && m === "PUT") {
      if (a.state !== "active") return err(409, a.state === "deleting" ? "deleting" : "readonly");
      // (the release at the request's start: a stale build's bytes are refused with a retry, never as final (a build
      // from before the floors treats 400/413 as final and anything else as "later"))
      const stale = releaseRefusal(releaseHeader(req.headers.get("x-sync-release")), this.floors, this.registry);
      if (stale) return err(409, "stale_build", { ...stale.detail, retry_after: 60_000 });
      // (admitted for this generation: rechecked after the body's await, so a PUT paused across a deletion and a
      // re-enable can't land in the next generation, CORR-173-3)
      const gen = a.generation;
      const len = Number(req.headers.get("content-length"));
      if (!Number.isSafeInteger(len) || len < 0) return err(411, "length required");
      if (len > MAX_PUT) return err(413, "limit", { limit: "put_bytes", max: MAX_PUT });
      const bytes = new Uint8Array(await req.arrayBuffer());
      if (bytes.length !== len) return err(400, "invalid", { message: "the body isn't its Content-Length" });
      // (the address names the bytes but needn't be their hash: the declared ct_sha256 is what they're checked against)
      const ct = req.headers.get("x-sb-ct-sha256") ?? "";
      if (!isSha(ct)) return err(400, "invalid", { message: "x-sb-ct-sha256: the bytes' SHA-256 is required" });
      if ((await sha256Hex(bytes)) !== ct) return err(400, "invalid", { message: "the bytes don't have this sha256" });
      if (a.state !== "active" || a.generation !== gen) return err(409, "conflict", { reason: "generation", message: "this account's sync changed while the bytes came" });
      // (the first bytes held at an address stay: the same again is "have", other bytes a conflict, never a replacement)
      const h = await held(a, g[1]);
      if (h) {
        if (h.ct_sha256 === ct && h.size === bytes.length) return json({ address: g[1], have: true });
        return err(409, "conflict", { message: "the server holds other bytes under this address", held: h });
      }
      a.blobs.set(g[1], bytes);
      return json({ address: g[1], size: bytes.length });
    }
    if (g && m === "GET") {
      if (!a.blobs.has(g[1])) return err(404, "missing");
      return new Response(null, { status: 303, headers: { location: new URL(`/__files/${g[1]}?exp=${this.now() + 5 * 60_000}`, url).toString(), "cache-control": "no-store" } });
    }
    return err(404, "not found");
  }

  /** The account socket (GET /api/sync/v1/account, upgraded): a socket, or the refusal a page would get instead. */
  async connect(cookie: string | null): Promise<RefSocket | { status: number; code: string }> {
    const who = this.sessionOf(cookie);
    if (!who) return { status: 401, code: "sign in first" };
    if (!(this.opts.allow?.(who.account) ?? true)) return { status: 403, code: "forbidden" };
    const a = await this.accountOf(who.account);
    const s = new RefSocket(this, a, who.token);
    a.sockets.add(s);
    return s;
  }

  // ---- the account socket's messages (design/sync-server.md §5.2)

  /** One message from a page, answered on its socket. */
  async message(ws: RefSocket, raw: string): Promise<void> {
    let req: unknown;
    try {
      const m = parseMessage(raw);
      req = m.req;
      // (the session on every message: ended or expired, the socket is told and closed, nothing is done: CORR-173-5)
      const sess = this.sessions.get(ws.session);
      if (!sess || sess.expires <= this.now()) { ws.deliver({ t: "revoked" }); return ws.close(4401, "session ended"); }
      if (ws.inflight >= LIMITS.inflight) throw new SyncError("busy", "too many requests unanswered");
      ws.inflight++;
      try {
        await this.handle(ws, m);
      } finally {
        ws.inflight--;
      }
    } catch (e) {
      if (e instanceof SyncError && e.code === "limit" && e.detail?.limit === "message_bytes") return ws.close(1009, "message too large");
      const r = e instanceof SyncError ? { code: e.code, detail: { message: e.message, ...e.detail } } : { code: "busy", detail: { message: "try again" } };
      if (!(e instanceof SyncError)) console.warn("reference server:", e);
      ws.deliver({ t: "error", ...(isNat(req) ? { req } : {}), ...r });
    }
  }

  /** An answer, unless a test asked to drop or fake the next one of this kind. */
  private answer(ws: RefSocket, t: string, req: number, v: Json) {
    const f = this.fakes.get(t)?.shift();
    if (f && "drop" in f) return;
    if (f && "error" in f) return ws.deliver({ t: "error", req, code: f.error.code, detail: { message: "faked", ...f.error.detail } });
    ws.deliver(v);
  }

  private async handle(ws: RefSocket, m: Json) {
    const a = ws.account, t = m.t;
    if (t === "hello") return this.hello(ws, fields(m, ["t", "v", "device", "name", "index_after", "docs", "account", "generation", "release", "marks"], "hello"));
    if (!ws.device) throw new SyncError("invalid", "say hello first");
    const req = m.req;
    if (!isNat(req)) throw new SyncError("invalid", "req");
    this.admit(a);
    // (every write against the floors as they are now: a floor raised while this socket was open holds at its next write)
    if (t === "ops" || t === "sops" || t === "doc_claim" || t === "doc_fence" || t === "batch" || t === "clear") {
      const stale = releaseRefusal(ws.release, this.floors, this.registry);
      if (stale) return this.refuseStale(ws, stale);
    }
    if (t === "doc_claim" || t === "doc_fence" || t === "batch" || t === "pull" || t === "clear") {
      this.owner(a, m.owner);
      this.notPlain(a, m.doc, t === "pull");
    }
    if (t === "ops") {
      fields(m, ["t", "req", "ops"], "ops");
      if (a.chain && !this.plainTaken) throw new SyncError("conflict", "this account's sync is end-to-end encrypted: changes in the clear aren't taken", { reason: "sealed_account" });
      const before = a.ops.length ? a.ops[a.ops.length - 1].seq : 0;
      const out = this.ops(a, ws.device, m.ops);
      this.answer(ws, "ops", req, { t: "ack", req, ops: out });
      const head = a.ops.length ? a.ops[a.ops.length - 1].seq : 0;
      if (head > before) for (const s of a.sockets) if (s !== ws && s.device) s.deliver({ t: "index_changed", head });
    } else if (t === "sops") {
      fields(m, ["t", "req", "ops"], "sops");
      const before = a.ops.length ? a.ops[a.ops.length - 1].seq : 0;
      const out = await this.sealedOps(a, ws.device, m.ops);
      this.answer(ws, "sops", req, { t: "ack", req, ops: out });
      const head = a.ops.length ? a.ops[a.ops.length - 1].seq : 0;
      if (head > before) for (const s of a.sockets) if (s !== ws && s.device) s.deliver({ t: "index_changed", head });
    } else if (t === "pull_index") {
      fields(m, ["t", "req", "after"], "pull_index");
      if (!isNat(m.after)) throw new SyncError("invalid", "after");
      this.answer(ws, "pull_index", req, { t: "index", req, ...this.index(a, m.after) });
    } else if (t === "doc_claim") {
      const c = attemptDoc(() => checkDocClaim(m));
      this.owner(a, c.owner);
      this.answer(ws, "doc_claim", req, { t: "ack", req, claim: this.claim(a, `session:${ws.device}`, c.doc, c.epoch, c.client) });
    } else if (t === "doc_fence") {
      const f = attemptDoc(() => checkDocFence(m));
      this.owner(a, f.owner);
      this.answer(ws, "doc_fence", req, { t: "ack", req, fence: { clients: this.fence(a, `session:${ws.device}`, f.doc, f.epoch, f.clients) } });
    } else if (t === "batch") {
      fields(m, ["t", "req", "owner", "doc", "epoch", "kind", "expect_head", "patches", "body", "fgen"], "batch");
      const b = checkBatch(m);
      this.owner(a, b.owner);
      const fgen = attemptDoc(() => checkFgen(m.fgen, new Set(b.patches.map((e) => clientOf(e.id)))));
      const out = await this.batch(a, ws.device, b, fgen, ws.release);
      // (a floor raised while the batch waited: refused as any stale write is, nothing stored and nothing answered)
      if ("stale" in out) return this.refuseStale(ws, out.stale);
      this.answer(ws, "batch", req, { t: "ack", req, batch: out });
      if (out.new > 0) this.changed(a, ws, b.doc, out.head, ws.device);
    } else if (t === "pull") {
      const o = fields(m, PULL_FIELDS, "pull");
      if (!isDocId(o.doc) || !isNat(o.epoch) || !isNat(o.after) || (has(o, "limit") && !isNat(o.limit))) throw new SyncError("invalid", "pull");
      this.owner(a, o.owner);
      const upto = attemptDoc(() => checkUpto(o, o.after as number));
      // (checkpoints (BH-0 r9 §5.3, §8): this server takes none, as a deployment whose snapshot switch is off)
      const ps = attemptDoc(() => checkPullStart(o, o.after as number));
      if (ps.start !== undefined || ps.token !== undefined) throw new SyncError("unavailable", "snapshots aren't taken on this deployment yet", { why: "snapshots_off" });
      this.answer(ws, "pull", req, { t: "batches", req, owner: a.hash, doc: o.doc, ...this.pull(a, o.doc, o.epoch, o.after, upto, o.limit as number | undefined) });
    } else if (t === "clear") {
      fields(m, ["t", "req", "owner", "doc", "expect_head", "root", "fgen"], "clear");
      if (!isDocId(m.doc)) throw new SyncError("invalid", "clear: doc");
      this.owner(a, m.owner);
      const head = checkHead(m.expect_head, "clear: expect_head");
      const root = checkBatch({ ...fields(m.root, ["patches", "body"], "clear: root"), doc: m.doc, epoch: head.epoch });
      const fgen = attemptDoc(() => checkFgen(m.fgen, new Set(root.patches.map((e) => clientOf(e.id)))));
      const out = this.clear(a, ws.device, m.doc, head, root, fgen);
      this.answer(ws, "clear", req, { t: "ack", req, batch: out });
      this.changed(a, ws, m.doc, out.head, ws.device);
    } else if (t === "ticket") {
      throw new SyncError("invalid", "document sockets aren't in the reference server yet (stage 2c-5)");
    } else throw new SyncError("invalid", "unknown message");
  }

  /** A stale build: told (no `req`, so no request of the page's is answered with it: a build from before the floors
   * reads an unknown refusal as final), then the socket closed, so what it sent stays its to send again. */
  private refuseStale(ws: RefSocket, e: SyncError) {
    ws.deliver({ t: "error", code: e.code, detail: { message: e.message, ...e.detail } });
    ws.close(4426, "stale build");
  }

  /** An account's first key chain: what it synced in the clear until now is marked, and from here on not served. */
  private markPlain(a: Account) {
    const seq = a.ops.length ? a.ops[a.ops.length - 1].seq : 0;
    if (seq === 0 && a.docs.size === 0) return;
    // (as the cloud's server: those the log only names, of which nothing was sent yet, too)
    const ix = new SyncIndex(), docs = new Set(a.docs.keys());
    for (const o of a.ops) if (o.env === undefined) {
      if ((o.kind === "notebook" || o.kind === "board") && isDocId(o.ref)) docs.add(o.ref);
      reduce(ix, o as unknown as SyncOp);
    }
    a.plain = { seq, docs: new Map([...docs].map((d) => [d, ix.gone.has(d) && !ix.byId.has(d)])) };
  }
  /** A document synced in the clear before the key chain is refused for good: as a deleted one if it was, else for its
   * notebook to sync on as a new document (`plain_doc`), with how far it goes: its last seq, 0 for one only listed; and, to a
   * pull (`taken`), how many patches it had taken of each client (as the cloud's server: doc.ts takenOf). */
  private notPlain(a: Account, doc: unknown, taken = false) {
    const gone = a.plain?.docs.get(String(doc));
    if (gone === undefined) return;
    if (gone) throw new SyncError("unknown_doc", "this document was deleted");
    throw new SyncError("unknown_doc", "this document was synced before the account was end-to-end encrypted: sync it as a new one", { reason: "plain_doc", head: a.docs.get(String(doc))?.head ?? 0, ...(taken ? this.takenOf(a.docs.get(String(doc))) : {}) });
  }

  /** How many patches a document has taken of each client in its epoch, at most TAKEN clients of them. */
  private takenOf(d: Doc | undefined): { clients: [string, number][]; more?: true } {
    const all = [...(d?.clients ?? [])].map(([c, x]): [string, number] => [c, x.next_cseq - (d!.ranges.get(c)?.[0]?.first_cseq ?? 1)]).filter(([, n]) => n > 0).sort((x, y) => (x[0] < y[0] ? -1 : 1));
    return { clients: all.slice(0, TAKEN), ...(all.length > TAKEN ? { more: true } : {}) };
  }

  /** An account that takes writes and reads: active, not being deleted. */
  private admit(a: Account) {
    if (a.state === "deleting") throw new SyncError("deleting", "this account's synced data is being deleted");
    if (a.state !== "active") throw new SyncError("readonly", "sync is off for this account");
  }
  /** A document message's owner, if it names one, is this account (phase 1: one's own documents). */
  private owner(a: Account, owner: unknown) {
    if (owner !== undefined && owner !== a.hash) throw new SyncError("unknown_doc", "another account's document");
  }

  private hello(ws: RefSocket, m: Json) {
    const a = ws.account;
    if (m.v !== VERSION) throw new SyncError("invalid", `protocol version ${VERSION} only`);
    if (!isDevice(m.device)) throw new SyncError("invalid", "device");
    if (typeof m.name !== "string" || m.name.length > 100) throw new SyncError("invalid", "name");
    if (!isNat(m.index_after)) throw new SyncError("invalid", "index_after");
    if (has(m, "docs") && (!Array.isArray(m.docs) || m.docs.length > LIMITS.helloDocs)) throw new SyncError("limit", "hello: too many docs", { limit: "hello_docs", max: LIMITS.helloDocs });
    const marks = has(m, "marks") ? checkMarks(m.marks) : null;
    this.admit(a);
    const release = checkRelease(m.release);
    const stale = releaseRefusal(release, this.floors, this.registry);
    if (stale) return this.refuseStale(ws, stale);
    ws.release = release;
    const b = bindingRefusal(a, m.account ?? null, m.generation ?? null);
    if (b) throw new SyncError(b.code === "forbidden" ? "forbidden" : "conflict", "the client's binding isn't this account's", { reason: b.reason });
    const docs = ((m.docs as unknown[] | undefined) ?? []).map((x) => {
      const o = fields(x, ["owner", "doc", "after"], "hello doc");
      if (!isHash(o.owner) || !isDocId(o.doc) || !isNat(o.after)) throw new SyncError("invalid", "hello: docs");
      return { owner: o.owner as string, doc: o.doc as string, after: o.after as number };
    });
    if (!a.devices.has(m.device)) a.devices.set(m.device, { next_dseq: 1, answers: new Map(), refused: 0 });
    ws.device = m.device;
    const head = a.ops.length ? a.ops[a.ops.length - 1].seq : 0;
    // (marks.ts: the log's digest at each entry, read once)
    const digests = new Map<number, string>();
    if (marks) for (let d = EMPTY_LOG, i = 0; i < a.ops.length; i++) if (a.ops[i].seq > (a.plain?.seq ?? 0)) digests.set(a.ops[i].seq, (d = nextDigest(d, a.ops[i] as unknown as Record<string, unknown>)));
    ws.deliver({ t: "welcome", v: VERSION, state: a.state, generation: a.generation, index_head: head, next_dseq: a.devices.get(m.device)!.next_dseq, server_time: this.now(), ...(marks ? { common: commonOf(marks, (seq) => digests.get(seq)), ...(digests.has(m.index_after) ? { place: digests.get(m.index_after) } : {}) } : {}) });
    ws.deliver({ t: "index", ...this.index(a, m.index_after) });
    // (the documents the page names whose head is past its cursor: told as `changed`, as another device's batch would be)
    for (const d of docs) {
      const doc = d.owner === a.hash && !a.plain?.docs.has(d.doc) ? a.docs.get(d.doc) : undefined;
      if (doc && doc.head > d.after) ws.deliver({ t: "changed", owner: a.hash, doc: d.doc, head: { epoch: doc.epoch, seq: doc.head }, by_device: "" });
    }
  }

  /** A device's ops, decided in dseq order with no gaps, once each (§5.2). */
  private ops(a: Account, device: string, list: unknown): ({ dseq: number; seq: number } | { dseq: number; code: string })[] {
    if (!Array.isArray(list) || list.length === 0) throw new SyncError("invalid", "ops");
    if (list.length > LIMITS.opsPerMessage) throw new SyncError("limit", "too many ops", { limit: "ops_per_message", max: LIMITS.opsPerMessage });
    const dev = a.devices.get(device)!;
    // (decided whole, as one transaction: a gap refuses the message and changes nothing)
    let next = dev.next_dseq;
    const out: ({ dseq: number; seq: number } | { dseq: number; code: string })[] = [];
    const added: IndexOp[] = [], answers = new Map<number, { seq: number } | { code: string }>();
    let refused = dev.refused, seq = a.ops.length ? a.ops[a.ops.length - 1].seq : 0;
    for (const raw of list) {
      const dseq = (raw as { dseq?: unknown })?.dseq;
      if (!isNat(dseq) || dseq < 1) throw new SyncError("invalid", "op: dseq");
      if (dseq < next) {
        const r = dev.answers.get(dseq) ?? answers.get(dseq);
        out.push(r && "seq" in r ? { dseq, seq: r.seq } : { dseq, code: r?.code ?? "invalid" });
        continue;
      }
      if (dseq > next) throw new SyncError("order", "a gap in this device's ops", { next_dseq: next });
      try {
        const op: Op = checkOp(raw);
        if (PERSON_ONLY.has(op.op) && op.by !== "person") throw new SyncError("forbidden", "only a person may " + op.op);
        if (op.kind === "file" && op.sha256 !== undefined && !a.blobs.has(op.sha256)) throw new SyncError("missing", "upload the file's bytes before the op");
        const row: IndexOp = { seq: ++seq, device, ...op };
        added.push(row);
        answers.set(dseq, { seq: row.seq });
        out.push({ dseq, seq: row.seq });
      } catch (e) {
        if (!(e instanceof SyncError)) throw e;
        if (refused >= LIMITS.refusalsPerDevice) throw new SyncError("invalid", "too many refused ops: rebuild from the server's log");
        refused++;
        answers.set(dseq, { code: e.code });
        out.push({ dseq, code: e.code });
      }
      next++;
    }
    a.ops.push(...added);
    for (const [k, v] of answers) dev.answers.set(k, v);
    dev.next_dseq = next;
    dev.refused = refused;
    return out;
  }

  /**
   * A device's sealed ops (e2e PR 5b), as the account object decides them (web/sync/account.ts sealedOps):
   * - for the whole message, before anything is decided (no dseq spent): a key chain (no_chain); every new op under the
   *   current head and generation (stale_head, with next_dseq: up to where the device's ops are decided); every new op signed by a current device over its exact place,
   *   envelope and references (forbidden); the new ops within the sealed log's cap (limit);
   * - after the checks' awaits, the same sync generation, head and next dseq, or the message is refused;
   * - then each op in dseq order: a resend answered as it was decided (an accepted one with its envelope's hash);
   *   adds must be held and gain a reference; a release must name a live add of its address ({ address, add }) and
   *   ends it once, giving no shared reference back (as the server); a refusal kept with its code,
   *   and it ends the message: each new op after it is undecided (nothing spent, kept or counted); so is one that names
   *   another envelope as the one it follows than this device's newest accepted one, and what comes after it.
   */
  private async sealedOps(a: Account, device: string, list: unknown): Promise<SealedAck[]> {
    const chain = a.chain;
    if (!chain) throw new SyncError("conflict", "this account has no key chain yet", { reason: "no_chain" });
    if (!Array.isArray(list) || list.length === 0) throw new SyncError("invalid", "ops");
    if (list.length > LIMITS.opsPerMessage) throw new SyncError("limit", "too many ops", { limit: "ops_per_message", max: LIMITS.opsPerMessage });
    const dev = a.devices.get(device)!;
    const next0 = dev.next_dseq, gen = a.generation;
    const fresh = (raw: unknown, next: number) => {
      const d = (raw as { dseq?: unknown })?.dseq;
      return isNat(d) && d >= next;
    };
    const now = { hash: chain.head, generation: chain.generation };
    for (const raw of list) {
      const { head: h, chain_gen: g } = (raw ?? {}) as { head?: unknown; chain_gen?: unknown };
      if (fresh(raw, next0) && ((isChainHead(h) && h !== now.hash) || (isChainGeneration(g) && g !== now.generation))) {
        throw new SyncError("conflict", "sealed under another key chain head: seal again under the current one", { reason: "stale_head", head: now, next_dseq: next0 });
      }
    }
    e2eCore(); // (the fleet core's backend installed, once, before any signature is checked or hash taken)
    const core = prims;
    const envHash = new Map<number, string>();
    for (const [at, raw] of list.entries()) {
      if (!fresh(raw, next0)) continue;
      let op;
      try {
        op = checkSealedOp(raw);
      } catch {
        continue;
      }
      if (op.after === undefined && !this.sealedFirst) throw new SyncError("conflict", "sealed in a form no longer taken: seal again", { reason: "stale_head", head: now, next_dseq: next0 });
      const key = chain.signers.get(op.signer);
      const msg = await sealedOpMessage({ after: op.after, account: chain.account, syncGeneration: gen, chainGeneration: op.chainGen, head: op.head, device, dseq: op.dseq, env: op.env, adds: op.adds, releases: op.releases, signer: op.signer });
      if (!key || !(await core.verifyStrict(key, msg, core.unb64(op.sig, 64)))) {
        throw new SyncError("forbidden", "a sealed op not signed by a current device of this account's key chain", { dseq: op.dseq, signer: op.signer });
      }
      envHash.set(at, await core.sha256b64(op.env));
    }
    if (this.sealedHold) await this.sealedHold;
    // (what was checked is still so, as the real object's transaction checks it)
    this.admit(a);
    if (a.generation !== gen) throw new SyncError("conflict", "this account's sync changed meanwhile", { reason: "generation" });
    const cur = a.chain;
    if (!cur || cur.head !== now.hash || cur.generation !== now.generation) throw new SyncError("conflict", "the key chain moved; seal again under its current head", { reason: "stale_head", head: cur ? { hash: cur.head, generation: cur.generation } : null, next_dseq: dev.next_dseq });
    if (dev.next_dseq !== next0) throw new SyncError("busy", "this device's ops moved meanwhile; send again", { retry_after: 0 });
    // (counted once per new dseq, as the server counts them)
    const added0 = new Set(list.filter((raw) => fresh(raw, next0)).map((raw) => (raw as { dseq: number }).dseq)).size;
    if (added0 > 0 && a.sealed + added0 > this.sealedCap) throw new SyncError("limit", "this account's sealed log is full", { limit: "sealed_log", max: this.sealedCap });
    let next = next0, refused = dev.refused, seq = a.ops.length ? a.ops[a.ops.length - 1].seq : 0, ended = false;
    const out: SealedAck[] = [], rows: IndexOp[] = [], answers = new Map<number, { seq: number; env_sha256?: string } | { code: string }>();
    const refs = new Map(a.refs), indexRefs = new Map(a.indexRefs);
    const newest = [...dev.answers].reduce<{ d: number; h: string }>((m, [d, v]) => ("seq" in v && d > m.d ? { d, h: v.env_sha256 ?? "" } : m), { d: 0, h: "" });
    let last = newest.h;
    for (const [at, raw] of list.entries()) {
      const dseq = (raw as { dseq?: unknown })?.dseq;
      if (!isNat(dseq) || dseq < 1) throw new SyncError("invalid", "op: dseq");
      if (dseq < next) {
        const r = dev.answers.get(dseq) ?? answers.get(dseq);
        out.push(r && "seq" in r ? { dseq, seq: r.seq, ...(r.env_sha256 === undefined ? {} : { env_sha256: r.env_sha256 }) } : { dseq, code: (r as { code?: string } | undefined)?.code ?? "invalid" });
        continue;
      }
      if (ended) {
        out.push({ dseq, undecided: true });
        continue;
      }
      if (dseq > next) throw new SyncError("order", "a gap in this device's ops", { next_dseq: next });
      try {
        const op = checkSealedOp(raw);
        if (op.after !== undefined && op.after !== last) {
          out.push({ dseq, undecided: true });
          ended = true;
          continue;
        }
        if (this.refuseSealedAt?.dseq === dseq) {
          const code = this.refuseSealedAt.code;
          this.refuseSealedAt = null;
          throw new SyncError(code, "refused (a test's)");
        }
        for (const x of op.adds) if (!a.blobs.has(x)) throw new SyncError("missing", "upload the blob before the op that names it", { address: x });
        for (const r of op.releases) if (indexRefs.get(`${r.address}:${r.add}`) !== null) throw new SyncError("invalid", "a release of an index reference that isn't live", { address: r.address, add: r.add });
        const h = envHash.get(at);
        if (h === undefined) throw new SyncError("invalid", "op: not checked before its decision");
        const row: IndexOp = { seq: ++seq, device, dseq, size: op.env.length, env: toB64(op.env), head: op.head, chain_gen: op.chainGen, adds: op.adds, releases: op.releases, signer: op.signer, sig: op.sig, ...(op.after === undefined ? {} : { after: op.after }) };
        rows.push(row);
        last = h;
        for (const x of op.adds) {
          refs.set(x, (refs.get(x) ?? 0) + 1);
          indexRefs.set(`${x}:${row.seq}`, null);
        }
        // (a release ends its add in the index's ledger and gives no shared reference back: every blob an op names is
        // held until the account is purged, as the server keeps it)
        for (const r of op.releases) indexRefs.set(`${r.address}:${r.add}`, row.seq);
        answers.set(dseq, { seq: row.seq, env_sha256: h });
        out.push({ dseq, seq: row.seq, env_sha256: h });
      } catch (e) {
        if (!(e instanceof SyncError)) throw e;
        if (refused >= LIMITS.refusalsPerDevice) throw new SyncError("invalid", "too many refused ops: rebuild from the server's log");
        refused++;
        answers.set(dseq, { code: e.code });
        out.push({ dseq, code: e.code });
        ended = true;
      }
      next++;
    }
    a.ops.push(...rows);
    a.sealed += rows.length;
    a.refs = refs;
    a.indexRefs = indexRefs;
    for (const [k, v] of answers) dev.answers.set(k, v);
    dev.next_dseq = next;
    dev.refused = refused;
    return out;
  }

  /** The log after `after`, a page at a time (§5.2, §8). */
  private index(a: Account, after: number): { ops: IndexOp[]; more: boolean } {
    const from = Math.max(after, a.plain?.seq ?? 0);
    const rows = a.ops.filter((o) => o.seq > from);
    const ops: IndexOp[] = [];
    let bytes = 0;
    for (const r of rows.slice(0, LIMITS.indexPage)) {
      // (UTF-8 bytes, as the protocol's limits are: a path's characters can be 3 bytes each. The whole index message is
      // at most indexPageBytes: each op counts its JSON and its comma, and 1 KiB is kept for the message around them)
      const n = enc.encode(JSON.stringify(r)).length + 1;
      if (ops.length > 0 && bytes + n > LIMITS.indexPageBytes - 1024) return { ops, more: true };
      bytes += n;
      ops.push(r);
    }
    return { ops, more: rows.length > LIMITS.indexPage };
  }

  // ---- documents (design/sync-server.md §4; plan-sync-slice2-r9.md §5.1, §5.5, §5.8)

  private docOf(a: Account, doc: string, make: boolean): Doc | undefined {
    let d = a.docs.get(doc);
    if (!d && make) {
      d = { doc, epoch: 1, seq: 0, head: 0, batches: [], clients: new Map(), ranges: new Map(), recvLast: 0, recvFloor: 0, chain: chainSeed(a.hash, doc, 1) };
      a.docs.set(doc, d);
    }
    return d;
  }
  private headOf(d: Doc): Head & { chain: string } {
    return { epoch: d.epoch, seq: d.head, chain: hex(d.chain) };
  }

  /** The epoch a claim or fence names must be the document's (a document not made yet is in epoch 1): else
   * stale_epoch, with the current epoch and head, and nothing changes (plan-sync-slice2-2b-r4 §2.4). */
  private sameEpoch(a: Account, doc: string, epoch: number) {
    const d = this.docOf(a, doc, false), cur = d?.epoch ?? 1;
    if (epoch !== cur) throw new SyncError("stale_epoch", "this claim or fence is for another epoch of the document", { epoch: cur, head: { epoch: cur, seq: d?.head ?? 0 } });
  }

  /** doc_claim (§5.8): binds a client to its writer before any batch of it; idempotent for the same writer. */
  private claim(a: Account, writer: string, doc: string, epoch: number, client: string): { client: string; fgen: number; next_cseq: number } {
    this.sameEpoch(a, doc, epoch);
    const d = this.docOf(a, doc, true)!;
    const c = d.clients.get(client);
    if (c) {
      if (c.writer !== writer) throw new SyncError("forbidden", "this patchflow client belongs to another writer");
      return { client, fgen: c.fgen, next_cseq: c.next_cseq };
    }
    const unused = [...d.clients.values()].filter((x) => x.writer === writer && x.next_cseq === 1).length;
    if (unused >= UNUSED_CLAIMS) throw new SyncError("limit", "too many unused claims: use one you hold", { limit: "unused_claims", max: UNUSED_CLAIMS });
    d.clients.set(client, { writer, next_cseq: 1, last_id: "", fgen: 0, claimed_at: this.now() });
    return { client, fgen: 0, next_cseq: 1 };
  }

  /** doc_fence (§5.8): each client's fgen raised to its target, answered with its final next_cseq; terminal. */
  private fence(a: Account, writer: string, doc: string, epoch: number, list: { client: string; target: number }[]) {
    this.sameEpoch(a, doc, epoch);
    const d = this.docOf(a, doc, false);
    // (all checked before any changes: a foreign writer refuses the whole message)
    for (const { client } of list) {
      const c = d?.clients.get(client);
      if (c && c.writer !== writer) throw new SyncError("forbidden", "this patchflow client belongs to another writer");
    }
    return list.map(({ client, target }) => {
      const c = d?.clients.get(client);
      if (!c) return { client, absent: true };
      c.fgen = Math.max(c.fgen, target);
      return { client, fgen: c.fgen, next_cseq: c.next_cseq };
    });
  }

  /** A batch (§4.1–4.4, r9 §5.1, §5.8): decided, then stored with its recv and chain, or refused whole. */
  private async batch(a: Account, device: string, b: Batch, fgen: Map<string, number>, release: Release) {
    const writer = `session:${device}`;
    const d = this.docOf(a, b.doc, false);
    if (!d) throw new SyncError("unknown_client", "claim the client first", { client: clientOf(b.patches[0].id) });
    if (b.epoch !== d.epoch) throw new SyncError("epoch", "this document's history was cleared", { epoch: d.epoch, head: { epoch: d.epoch, seq: d.head } });
    if (b.kind && d.kind && b.kind !== d.kind) throw new SyncError("invalid", "this document is another kind");
    // (the forward, held by a test between its checks and its commit: then decided again, as the real object decides in one transaction)
    this.select(a, d, writer, b, fgen);
    const hold = this.holds.get(`${b.doc}:${clientOf(b.patches[0].id)}`) ?? this.holds.get(`${b.doc}:*`);
    if (hold) {
      this.holds.delete(`${b.doc}:${clientOf(b.patches[0].id)}`);
      this.holds.delete(`${b.doc}:*`);
      this.holding++;
      try {
        await hold.wait;
      } finally {
        this.holding--;
      }
      // (after the await: the same account generation and the same document, or nothing commits: CORR-173-3's audit)
      this.admit(a);
      if (a.docs.get(b.doc) !== d) throw new SyncError("conflict", "this account's sync changed while the batch waited", { reason: "generation" });
      if (b.epoch !== d.epoch) throw new SyncError("epoch", "this document's history was cleared", { epoch: d.epoch, head: { epoch: d.epoch, seq: d.head } });
    }
    // (the floors in the commit's own turn, after any await: a batch admitted before a raise and held across it is
    // refused, not stored (plan r7.2 §2: the check and the commit are one turn))
    const stale = releaseRefusal(release, this.floors, this.registry);
    if (stale) return { stale };
    const sel = this.select(a, d, writer, b, fgen);
    if (sel.fresh.length === 0) return { new: 0, resent: sel.resent, head: this.headOf(d) };
    if (b.expect_head && (b.expect_head.epoch !== d.epoch || b.expect_head.seq !== d.head)) throw new SyncError("conflict", "the document moved on", { head: this.headOf(d) });
    if (b.kind && !d.kind) d.kind = b.kind;
    const seq = this.store(d, a, device, writer, sel.fresh, b.body);
    return { seq, new: sel.fresh.length, resent: sel.resent, head: this.headOf(d) };
  }

  /**
   * Which patches are new and which are resends (§4.2), against the stored
   * clients: claimed (unknown_client), bound to this writer (forbidden), in
   * order (order), a resend exactly the patch stored (conflict), and the new
   * ones under the client's current fgen (fenced; a resend under an older one
   * is still answered with its original seq), their blobs held (missing).
   * Changes nothing.
   */
  private select(a: Account, d: Doc, writer: string, b: Batch, fgen: Map<string, number>) {
    const seen = new Map<string, { next: number; last?: Env; fresh: number; lastId: string }>();
    const accepted = new Set<string>(), resent: Record<string, number> = {};
    const fresh: { env: Env; start: number }[] = [];
    let offset = 0;
    for (const env of b.patches) {
      const start = offset;
      offset += env.size;
      const client = clientOf(env.id);
      const row = d.clients.get(client);
      if (!row) throw new SyncError("unknown_client", "claim the client first", { client });
      if (row.writer !== writer) throw new SyncError("forbidden", "this patchflow client belongs to another writer");
      let c = seen.get(client);
      if (!c) seen.set(client, (c = { next: row.next_cseq, fresh: 0, lastId: row.last_id }));
      if (c.last && (env.cseq !== c.last.cseq + 1 || !(env.id > c.last.id))) throw new SyncError("order", "a client's patches go in order: consecutive cseq, increasing ids", { client, next_cseq: c.next });
      c.last = env;
      if (env.cseq < c.next) {
        const r = (d.ranges.get(client) ?? []).find((x) => x.first_cseq <= env.cseq && env.cseq <= x.last_cseq);
        if (!r || r.ids[env.cseq - r.first_cseq] !== env.id) throw new SyncError("conflict", "this cseq was accepted for another patch", { client, cseq: env.cseq });
        resent[env.id] = r.seq;
        accepted.add(env.id);
        continue;
      }
      const expected = c.next + c.fresh;
      if (env.cseq !== expected) throw new SyncError("order", "a gap in this client's patches", { client, next_cseq: expected });
      if (c.fresh === 0 && !(env.id > c.lastId)) throw new SyncError("order", "a client's ids only increase", { client, next_cseq: expected });
      for (const p of env.parents) if (!accepted.has(p) && !this.known(d, p)) throw new SyncError("order", "a parent isn't accepted yet", { parent: p });
      const g = fgen.get(client)!;
      if (g < row.fgen) throw new SyncError("fenced", "this client was fenced: send under its new fgen", { client, fgen: row.fgen, next_cseq: row.next_cseq });
      if (g > row.fgen) throw new SyncError("invalid", "an fgen the server never gave", { client, fgen: row.fgen });
      // (every blob a new patch names is held before it can be stored, §4.3: CORR-173-2)
      for (const sha of env.blobs ?? []) if (!a.blobs.has(sha)) throw new SyncError("missing", "upload the patch's blob first", { address: sha });
      accepted.add(env.id);
      c.fresh++;
      fresh.push({ env, start });
    }
    return { fresh, resent };
  }

  /** Whether patch `id` was accepted in this epoch, exactly (§4.2). */
  private known(d: Doc, id: string): boolean {
    return (d.ranges.get(clientOf(id)) ?? []).some((r) => r.ids.includes(id));
  }

  /** The new patches stored as one batch: their payloads sliced by size, recv and chain computed (r9 §5.1). */
  private store(d: Doc, a: Account, device: string, writer: string, fresh: { env: Env; start: number }[], src: Uint8Array): number {
    const body = new Uint8Array(fresh.reduce((n, f) => n + f.env.size, 0));
    let at = 0;
    for (const f of fresh) {
      body.set(src.subarray(f.start, f.start + f.env.size), at);
      at += f.env.size;
    }
    const envs = fresh.map((f) => f.env), envsText = JSON.stringify(envs);
    const seq = ++d.seq;
    const recv = Math.max(this.now(), d.recvLast, d.recvFloor);
    const author = "person";
    d.chain = chainNext(d.chain, { seq, recv, epoch: d.epoch, author, writer, hb: batchHash(envsText, body) });
    d.batches.push({ seq, epoch: d.epoch, author, writer, device, recv, envs: envsText, body, chain: hex(d.chain) });
    d.head = seq;
    d.recvLast = recv;
    const groups = new Map<string, Env[]>();
    for (const e of envs) groups.set(clientOf(e.id), [...(groups.get(clientOf(e.id)) ?? []), e]);
    for (const [client, es] of groups) {
      d.ranges.set(client, [...(d.ranges.get(client) ?? []), { first_cseq: es[0].cseq, last_cseq: es[es.length - 1].cseq, first_id: es[0].id, last_id: es[es.length - 1].id, seq, ids: es.map((e) => e.id) }]);
      const c = d.clients.get(client)!;
      c.next_cseq = es[es.length - 1].cseq + 1;
      c.last_id = es[es.length - 1].id;
    }
    return seq;
  }

  /** Batches after `after` in `epoch`, up to `upto` (r9 §5.5), bounded in items and bytes; never a snapshot here. */
  private pull(a: Account, doc: string, epoch: number, after: number, upto: number | undefined, limit?: number) {
    const d = this.docOf(a, doc, false);
    if (!d) throw new SyncError("unknown_doc", "no such document");
    if (epoch !== d.epoch) throw new SyncError("epoch", "this document's history was cleared", { epoch: d.epoch, head: { epoch: d.epoch, seq: d.head } });
    if (upto !== undefined && upto > d.head) throw new SyncError("invalid", "pull: upto is from `after` to the head", { head: { epoch: d.epoch, seq: d.head } });
    const n = Math.min(Math.max(1, limit ?? LIMITS.pullDefault), LIMITS.pullMax);
    const rows = d.batches.filter((b) => b.seq > after && (upto === undefined || b.seq <= upto));
    const items: Json[] = [];
    let bytes = 0, more = rows.length > n;
    for (const r of rows.slice(0, n)) {
      const cost = Math.ceil(r.body.length / 3) * 4 + r.envs.length + 200;
      if (items.length > 0 && bytes + cost > LIMITS.pullBytes) {
        more = true;
        break;
      }
      bytes += cost;
      items.push({ seq: r.seq, author: r.author, writer: r.writer, device: r.device, recv: r.recv, chain: r.chain, patches: JSON.parse(r.envs), body: toB64(r.body) });
    }
    return { epoch: d.epoch, head: this.headOf(d), items, more };
  }

  /**
   * Clear history (§4.6; plan-sync-slice2-2b-r4 §2.4): the head must be
   * `expect_head`; the clearing client is claimed in the current epoch, under
   * its current fgen; the root is one parentless patch, that client's next.
   * The epoch rises, the old epoch's rows go, the root client's new-epoch row
   * is made (the only row made without a claim), and the root is stored as an
   * ordinary batch.  A resend of the same clear answers the same result.
   */
  private clear(a: Account, device: string, doc: string, expect: Head, root: Batch, fgen: Map<string, number>) {
    const writer = `session:${device}`;
    const d = this.docOf(a, doc, false);
    if (!d) throw new SyncError("unknown_doc", "no such document");
    if (root.patches.length !== 1 || root.patches[0].parents.length !== 0) throw new SyncError("invalid", "the root is one patch, with no parents");
    const env = root.patches[0], client = clientOf(env.id);
    // (a resend after a lost answer: the root is already this epoch's first batch.  It must be that root exactly, its
    // id, cseq, shape and writer, or it's refused and nothing changes (CORR-173-1); its fgen isn't asked again, as an
    // accepted patch's resend isn't)
    if (expect.epoch === d.epoch - 1) {
      const first = d.batches[0], stored = first ? (JSON.parse(first.envs) as Env[])[0] : undefined;
      if (first && stored && stored.id === env.id) {
        if (first.writer !== writer) throw new SyncError("forbidden", "this patchflow client belongs to another writer");
        if (stored.cseq !== env.cseq || J(stored.parents) !== J(env.parents) || stored.size !== env.size) throw new SyncError("conflict", "this root was stored with another cseq or shape", { client, cseq: stored.cseq });
        return { seq: first.seq, new: 0, resent: { [env.id]: first.seq }, head: this.headOf(d) };
      }
    }
    if (expect.epoch !== d.epoch || expect.seq !== d.head) throw new SyncError("conflict", "the document moved on", { head: this.headOf(d) });
    const c = d.clients.get(client);
    if (!c) throw new SyncError("unknown_client", "claim the client first", { client });
    if (c.writer !== writer) throw new SyncError("forbidden", "this patchflow client belongs to another writer");
    if (fgen.get(client)! < c.fgen) throw new SyncError("fenced", "this client was fenced: send under its new fgen", { client, fgen: c.fgen, next_cseq: c.next_cseq });
    if (fgen.get(client)! > c.fgen) throw new SyncError("invalid", "an fgen the server never gave", { client, fgen: c.fgen });
    if (env.cseq !== c.next_cseq || !(env.id > c.last_id)) throw new SyncError("order", "the root is its client's next patch", { client, next_cseq: c.next_cseq });
    for (const sha of env.blobs ?? []) if (!a.blobs.has(sha)) throw new SyncError("missing", "upload the root's blob first", { address: sha });
    d.epoch++;
    d.batches = [];
    d.ranges = new Map();
    d.clients = new Map([[client, { writer, next_cseq: env.cseq, last_id: c.last_id, fgen: c.fgen, claimed_at: c.claimed_at }]]);
    d.chain = chainSeed(a.hash, doc, d.epoch);
    d.head = 0;
    const seq = this.store(d, a, device, writer, [{ env, start: 0 }], root.body);
    return { seq, new: 1, resent: {}, head: this.headOf(d) };
  }

  /** Every other socket of the account hears that a document's head moved (§5.3 step 3). */
  private changed(a: Account, from: RefSocket, doc: string, head: Head, device: string) {
    for (const s of a.sockets) if (s !== from && s.device) s.deliver({ t: "changed", owner: a.hash, doc, head, by_device: device });
  }
}

/** The client's binding (§5.2): the account hash and generation, each if given, must be this account's. */
function bindingRefusal(a: Account, account: unknown, generation: unknown): { status: number; code: string; reason: string } | null {
  if (account !== null && account !== undefined && account !== a.hash) return { status: 403, code: "forbidden", reason: "account" };
  if (generation !== null && generation !== undefined && Number(generation) !== a.generation) return { status: 409, code: "conflict", reason: "generation" };
  return null;
}

/** doc-protocol.ts's refusals as the server's: the same code and detail. */
function attemptDoc<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    const x = e as { code?: string; message?: string; detail?: Json };
    if (x?.code === "invalid" || x?.code === "limit") throw new SyncError(x.code, x.message ?? "invalid", x.detail);
    throw e;
  }
}

/** A held blob: its address, its bytes' SHA-256 and its size (design/e2e-encryption.md §3.3; e2e PR 3a). */
type Held = { address: string; ct_sha256: string; size: number };
async function held(a: { blobs: Map<string, Uint8Array> }, address: string): Promise<Held | undefined> {
  const b = a.blobs.get(address);
  return b ? { address, ct_sha256: await sha256Hex(b), size: b.length } : undefined;
}

/** A blob PUT's `x-sync-release: <n>:<core sha>` (absent or malformed: no release). */
function releaseHeader(h: string | null): Release {
  const m = /^([1-9][0-9]{0,9}):([0-9a-f]{40})$/.exec(h ?? "");
  if (!m) return NO_RELEASE;
  try {
    return checkRelease({ n: Number(m[1]), core: m[2] });
  } catch {
    return NO_RELEASE;
  }
}
