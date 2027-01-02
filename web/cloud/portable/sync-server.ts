// The portable server's sync and sharing entry: core's share API and the sync
// Worker (web/cloud/sync/server.ts), unchanged, with SyncAccount and SyncDoc as
// portable objects.  Every binding an object sees (D1, the bucket, the other
// objects, global fetch) is gated by that object's instance: its earlier
// writes are durable before the call leaves.  The Worker's own bindings are
// not gated (it has no storage of its own).

import { join } from "node:path";
import { readFileSync } from "node:fs";
import type { Server, ServerWebSocket } from "bun";
import { portableEnv, registerWorkersShim, upgradeOf, PortableRateLimit } from "./workers-shim";
import { ActorRefused, installFetchGate, PortableWebSocket, type PortableState, type RuntimeHooks } from "./actor";
import { PortableRuntime } from "./runtime";
import { PortableD1, gatedD1 } from "./d1";
import { gatedBucket, type PortableR2Bucket } from "./r2";
import { aheadNoted, aheadSaid, atStart, kept, stamp } from "./store-age.ts";
import { sweepHeld } from "./store-check.ts";
import { PortableDiskBucket } from "./r2-disk";
import type { PortableAssets } from "./assets";
import type { HostRelay } from "../hostrelay/relay.ts";
import type { Ending, HostRelaySelf } from "../hostrelay/tokens.ts";
import { LIMITS as SYNC_LIMITS } from "../../sync-protocol/protocol.ts";
import { sourceOf } from "../share/source.ts";
import { DEFAULTS } from "../../../host/src/defaults.ts";
import { startDaily } from "./daily";
import { migrate, migrationsOf } from "./migrate";
import { cookiesOf, handleAuth, type AuthDeps } from "./auth/http";
import { deleter } from "./auth/delete";
import { reconcile, resumeAll, type Revoke } from "./auth/machine";
import { liveSession, SESSION, sessionEnd, sha256Hex } from "./auth/store";
import { DiskGate, gate, setGate, type GateTestHooks } from "./disk-gate";
import { listenFiles } from "./files-listener";
import { hadHostDrives, startHostDrives, STORE_PATH, type HostDrives } from "./host-drives";
import { endReading, readingEnded, type HostDriveEnv } from "../hostdrive/server.ts";
import { e2eAud } from "../../sync/e2e-chain.ts";
import { chainsAre } from "./chain-site.ts";

export interface SyncServerOptions {
  dataDir: string;
  stateDir: string;
  bucket: PortableR2Bucket;
  /** the Worker's text bindings and secrets (SESSION_KEY, SYNC_ACCOUNTS, ...) */
  vars: Record<string, string>;
  hostname?: string;
  port?: number;
  /** turn the server code's test seams on (tests only) */
  testMode?: boolean;
  hooks?: RuntimeHooks;
  /** the address the client-IP header may be trusted from (a reverse proxy); otherwise the socket's peer */
  trustedProxy?: string;
  /** rate-limit bindings: [limit, period seconds] each, over the single-node defaults */
  limits?: Partial<Record<"SYNC_INGRESS_IP" | "SYNC_PREAUTH" | "SYNC_ACCOUNT_INGRESS" | "SYNC_FILES_LIMIT", [number, number]>>;
  /**
   * The site's own relay for its people's hosts (web/cloud/hostrelay), at /relay/v1/* and /api/relay/v1/*: who may use
   * it, every account ("*") or those with these emails.  Only with `site`.  Unset: no relay, those paths answer 404.
   * `limits`: its two per-address limits, in place of the defaults (tests; null: not bound, which is refused).
   */
  relay?: { accounts: "*" | readonly string[]; limits?: Partial<Record<"HOST_RELAY_PREAUTH" | "HOST_RELAY_REG", [number, number] | null>> };
  /**
   * The site's own store for its people's hosts' folders (host-drives.ts, web/cloud/hostdrive), at /api/drive/v1/* and
   * /sb-store/s3/*: who may use it, every account or those with these emails, and its keys.  Only with `site`.  Unset, or
   * `off`: none, those paths answer 404 (`off`: what's stored of a deleted account is still removed).
   */
  drives?: HostDrives;
  /**
   * false: this site syncs nobody's files, whatever `vars` say: no account is admitted, so sync can't be turned on, no
   * sync socket opens and no file goes up or comes down (nor by a link made before: its key isn't given), and the page
   * says so (its status answers NO_SYNC, also to somebody not signed in). What an
   * account synced before stays stored as it is. Unset: as `vars` say (the tests of the sync Worker itself).
   */
  sync?: false;
  /** serve GET /__portable/metrics (benchmarks; never on a public port) */
  metrics?: boolean;
  /** group commit across events (default on); off only for the benchmark's comparison */
  groupCommit?: boolean;
  /** tests only: the disk gate's fault seams, for a gate made here (cli.ts serve makes its own, after recovery) */
  diskHooks?: GateTestHooks;
  /**
   * A self-hosted site's built-in sign-in (web/cloud/portable/auth/): its routes answer first, core runs with
   * AUTH_PROVIDER "local", and DEV's sign-in can't be on.  `origin`: the site's public origin (every change must come
   * from it).  Unset: no built-in sign-in (the tests' and the bench's /auth/dev).
   */
  auth?: { mode: "builtin"; origin: string; signup?: boolean };
  /**
   * The whole site, as sagebrush.space serves it (a self-hosted site, design selfhost-package-design.md): its public
   * origin, its static assets (assets.ts) answered first as Cloudflare's asset worker does, then the site Worker's own
   * entry (web/cloud/site/src/prod.ts) for everything else, under built-in sign-in; and the files origin (web/cloud/files, user
   * content) on a listener of its own, on a different hostname.  Unset: sync and sharing only (the tests, the bench).
   */
  site?: {
    origin: string;
    filesOrigin: string;
    assets: PortableAssets;
    /** the engines, lib chunks and package sets, read-only (the ENGINES binding) */
    engines: PortableR2Bucket;
    filesHostname?: string;
    filesPort?: number;
    /** answers the files listener may have under way for one address (files-listener.ts); its own number otherwise */
    downloadsPerAddress?: number;
    /** the UTC hour the daily jobs run at or after (daily.ts); default 9; 24 or more: never (tests) */
    dailyHourUtc?: number;
    /** tests only: each request as the files Worker receives it */
    onFilesRequest?: (r: Request) => void;
    /** tests only: each request as it reaches the files listener, before anything is checked or stripped */
    onFilesArrival?: (r: Request) => void;
  };
}

/** With the relay on: the relay's sockets waiting to be admitted, in all and from one address (makeRoom), and the longest
 * message any socket may send */
export const RELAY_WAITING = 64, RELAY_WAITING_PER = 32, RELAY_FRAME = SYNC_LIMITS.messageBytes + (64 << 10);
type Data = { ws: PortableWebSocket };
/** An object's socket is gone (closed, or its connection was never made): the object hears of it, then forgets it */
function gone(ws: PortableWebSocket, code: number, reason: string) {
  const actor = ws.owner;
  ws.readyState = 3;
  ws.leaving = true;
  if (!actor) return;
  actor.submit("close", () => (actor.instance as { webSocketClose(w: unknown, c: number, r: string, clean: boolean): Promise<void> }).webSocketClose(ws, code, reason, true)).catch(() => {}).finally(() => actor.dropSocket(ws));
}
/** The connection for a 101 answer that carries an object's socket: made (undefined), or refused */
export function connect(req: Request, srv: Server, ws: PortableWebSocket): Response | undefined {
  if (srv.upgrade(req, { data: { ws } })) return undefined;
  // (e.g. an Upgrade header without a WebSocket key: the object isn't left holding a socket nobody has)
  gone(ws, 1006, "");
  return new Response("upgrade failed", { status: 400 });
}
/** Every connection's events, for the object its socket belongs to */
export const socketHandlers = {
  open(raw: ServerWebSocket<Data>) {
    raw.data.ws.attachRaw({
      // (0: dropped, past backpressureLimit; an empty message sent is 0 bytes too)
      send: (d) => raw.send(d as never) !== 0 || Buffer.byteLength(d as string) === 0,
      close: (c, r) => raw.close(c, r),
      buffered: () => raw.getBufferedAmount(),
      terminate: () => raw.terminate(),
    });
  },
  message(raw: ServerWebSocket<Data>, message: string | Buffer) {
    const ws = raw.data.ws;
    const actor = ws.owner;
    if (!actor) return raw.close(1011, "no object");
    if (gate()?.poisoned) return raw.close(1013, "try again");
    const data = typeof message === "string" ? message : (message.buffer.slice(message.byteOffset, message.byteOffset + message.byteLength) as ArrayBuffer);
    actor.submit("message", () => (actor.instance as { webSocketMessage(w: unknown, d: unknown): Promise<void> }).webSocketMessage(ws, data)).catch((e) => {
      if (e instanceof ActorRefused || (e as { retryable?: boolean }).retryable) ws.closeNow(1013, "try again");
      else console.error("socket message failed", e);
    });
  },
  close(raw: ServerWebSocket<Data>, code: number, reason: string) {
    gone(raw.data.ws, code, reason);
  },
};

/** what a site without sync answers a page's GET /api/sync/v1/status; the reason is one the page knows
 * (web/workspace/sync-panel.ts), which then says the sentence and offers nothing to turn on */
export const NO_SYNC = { available: false, reason: "not_on_this_site", state: "off", message: "Your notebooks and files stay in this browser. This site doesn't sync them to your other devices." };

export async function startSyncServer(opts: SyncServerOptions) {
  if (opts.sync === false) {
    const { SYNC_ADMIT: _all, SYNC_ACCOUNTS: _some, SYNC_TEST_ACCOUNTS: _tests, SYNC_URL_KEY: _links, ...vars } = opts.vars;
    opts = { ...opts, vars };
  }
  // (every database below opens through the site's disk gate: serve's, made after recovery, or one made here)
  if (!gate()) setGate(new DiskGate(opts.stateDir, opts.diskHooks));
  registerWorkersShim();
  installFetchGate();
  if (opts.testMode) (globalThis as { __SAGEBRUSH_SYNC_TEST__?: boolean }).__SAGEBRUSH_SYNC_TEST__ = true;
  // (a key chain under another name than this site's stops the start, before the database's steps: nothing is changed.
  // SHARE_DEV counts for nothing with built-in sign-in, below)
  if (opts.vars.CLOUD_VOLUMES === "1" || opts.vars.SYNC_E2E === "1") chainsAre(opts.dataDir, e2eAud(opts.auth ? { SYNC_CHAIN_SITE: opts.vars.SYNC_CHAIN_SITE } : opts.vars));
  const d1 = new PortableD1(join(opts.dataDir, "share.sqlite"));
  {
    // (every migration once, by name: the share database's, then built-in sign-in's own when it is on)
    const lists = [{ prefix: "share", files: await migrationsOf("share") }];
    if (opts.auth) lists.push({ prefix: "selfhost", files: await migrationsOf("selfhost") });
    if (opts.site) lists.push({ prefix: "site", files: await migrationsOf("site") });
    migrate(d1.db, lists);
  }
  if (opts.auth) {
    // (core in "local" mode, and nothing of DEV's sign-in, whatever the configuration says)
    opts.vars = { ...opts.vars, AUTH_PROVIDER: "local" };
    delete opts.vars.SHARE_DEV;
    delete opts.vars.DEV_AUTH_TOKEN;
    const r = reconcile(d1.db);
    if (r.drift.length) throw new Error(`accounts active here but disabled in core (repair offline before serving): ${r.drift.join(", ")}`);
  }
  const disk = opts.bucket instanceof PortableDiskBucket ? opts.bucket : null;
  // (before anything is served, or written: whether the database is older than the files, store-age.ts)
  // (a site that `init` made, whoever does its sign-in; not a bare server of the tests)
  const inventory = disk && kept(d1.db);
  const ahead = inventory ? atStart(d1.db, disk.dir) : null;
  if (ahead) console.error(`${aheadSaid(ahead)} sagebrush-server check says more.`);
  const { SyncAccount } = await import("../sync/account.ts");
  const { SyncDoc } = await import("../sync/doc.ts");
  const share = await import("../share/server.ts");
  const sync = await import("../sync/server.ts");
  // (the rate-limit bindings: the deployment's own limits are configuration; these are generous single-node defaults)
  const lim = (k: keyof NonNullable<SyncServerOptions["limits"]>, d: [number, number]) => new PortableRateLimit(...(opts.limits?.[k] ?? d));
  const limits = {
    // (sync's three ingress limits, web/cloud/design/sync-server.md §2: the raw ingress per IP, failures per IP, the account's
    // ingress; all three are part of sync's flag)
    SYNC_INGRESS_IP: lim("SYNC_INGRESS_IP", [1_000_000, 60]),
    SYNC_PREAUTH: lim("SYNC_PREAUTH", [600, 60]),
    SYNC_ACCOUNT_INGRESS: lim("SYNC_ACCOUNT_INGRESS", [3000, 60]),
    SYNC_FILES_LIMIT: lim("SYNC_FILES_LIMIT", [6000, 60]),
  };
  // ---- the relay: off unless asked for, and never without the site's own origin (hosts sign for it, and a browser's
  // session counts only from it) and both limits (server.ts would go on without them)
  const relayLimits: Record<string, PortableRateLimit> = {};
  let relay: (HostRelaySelf & { on: boolean }) | null = null;
  const RelayClass = opts.relay ? (await import("../hostrelay/relay.ts")).HostRelay : null;
  if (opts.relay) {
    if (!opts.site || !URL.canParse(opts.site.origin)) throw new Error("the relay needs the site's own origin (public_url)");
    // (server.ts's numbers for a Worker: sockets opened, and hosts registering, per address and minute)
    for (const [k, d] of [["HOST_RELAY_PREAUTH", [120, 60]], ["HOST_RELAY_REG", [30, 60]]] as const) {
      const l = opts.relay.limits?.[k];
      if (l !== null) relayLimits[k] = new PortableRateLimit(...(l ?? d));
    }
    if (!relayLimits.HOST_RELAY_PREAUTH || !relayLimits.HOST_RELAY_REG) throw new Error("the relay needs both its rate limits (HOST_RELAY_PREAUTH, HOST_RELAY_REG)");
    const named = opts.relay.accounts === "*" ? null : JSON.stringify(opts.relay.accounts);
    relay = {
      on: true,
      // (asked at each registration, pipe and token: a disabled account is out at once)
      allows: (account) => relay!.on && !!d1.db.query("SELECT 1 FROM accounts WHERE account_id = ? AND disabled IS NULL AND deleting IS NULL").get(account)
        && (named === null || !!d1.db.query("SELECT 1 FROM selfhost_accounts WHERE account_id = ? AND email_canon IN (SELECT value FROM json_each(?))").get(account, named)),
      end: (which: Ending, reason: string) => runtime.each("HostRelay", (o) => (o as HostRelay).end(which, reason)),
      sessionEnd: (session, account) => sessionEnd(d1.db, session, account),
    };
    if (!opts.trustedProxy && new URL(opts.site.origin).protocol === "https:")
      console.warn("The relay is on and no trusted_proxy is set: everyone who comes through the HTTPS proxy counts as one address, and shares one limit (RUNBOOK.md, \"The relay\").");
  }
  // ---- hosts' copies: off unless asked for, and never without the site's own origin (a host is given the store's address)
  const driveSite = !!opts.site && URL.canParse(opts.site.origin);
  if (opts.drives && !opts.drives.off && !driveSite) throw new Error("hosts' folders need the site's own origin (public_url)");
  const drives = opts.drives && (!opts.drives.off || (driveSite && hadHostDrives(opts.dataDir))) ? startHostDrives(opts.dataDir, opts.site!.origin, opts.drives) : null;
  const driveNamed = !opts.drives || opts.drives.accounts === "*" ? null : JSON.stringify(opts.drives.accounts);
  const { monitorEventLoopDelay } = await import("node:perf_hooks");
  const loop = monitorEventLoopDelay({ resolution: 10 });
  if (opts.metrics) loop.enable();
  let runtime!: PortableRuntime;
  const envFor = (state?: PortableState) => ({
    ...opts.vars,
    ...limits,
    SHARE_DB: state ? gatedD1(d1, (w) => state.beforeOutbound(w), (w) => state.afterOutbound(w)) : d1,
    SHARE_BUCKET: state ? gatedBucket(opts.bucket, state) : opts.bucket,
    ...(inventory ? { INVENTORY: { held: () => aheadNoted(d1.db)?.since ?? null } } : {}),
    SYNC_ACCOUNT: runtime.namespace("SyncAccount", state),
    SYNC_DOC: runtime.namespace("SyncDoc", state),
    ...(relay ? { ...relayLimits, HOST_RELAY: runtime.namespace("HostRelay", state), HOST_RELAY_ACCOUNTS: "", HOST_RELAY_SELF: relay } : {}),
    ...(drives ? {
      DRIVE_STORE: drives.binding, DRIVE_STORE_URL: opts.site!.origin + STORE_PATH, DRIVE_STORE_ADMIN: opts.drives!.admin_key,
      DRIVE_LIMIT: new PortableRateLimit(...(opts.drives!.makes ?? ([5, 60] as [number, number]))),
      // (…its hosts' programs may be older ones, which send their grant alone)
      // (30 accesses a minute for a computer's folder: one that signs asks twice for each, for the challenge and with it)
      DRIVE_HOST_LIMIT: new PortableRateLimit(60, 60), DRIVE_OLD_HOSTS: "1",
      ...(opts.drives!.bytes ? { DRIVE_BYTES: String(opts.drives!.bytes) } : {}),
      // (asked each time: a disabled account's hosts are refused at once)
      ...(opts.drives!.off ? {} : { DRIVE_SELF: { allows: (account: string) => !!d1.db.query("SELECT 1 FROM accounts WHERE account_id = ? AND disabled IS NULL AND deleting IS NULL").get(account)
        && (driveNamed === null || !!d1.db.query("SELECT 1 FROM selfhost_accounts WHERE account_id = ? AND email_canon IN (SELECT value FROM json_each(?))").get(account, driveNamed)) } }),
    } : {}),
  });
  runtime = new PortableRuntime({
    dataDir: opts.dataDir,
    stateDir: opts.stateDir,
    hooks: opts.hooks,
    groupCommit: opts.groupCommit,
    // (counting writing commits costs two reads a transaction: only with the benchmark's metrics)
    countWrites: opts.metrics === true,
    classes: {
      SyncAccount: { construct: (state) => new SyncAccount(state as never, envFor(state) as never) },
      SyncDoc: { construct: (state) => new SyncDoc(state as never, envFor(state) as never) },
      // (in memory: an object is its sockets, and anyone can ask for one by an id of their own making)
      ...(RelayClass ? { HostRelay: { memory: true, construct: (state: PortableState) => new RelayClass(state as never, envFor(state) as never) } } : {}),
    },
  });
  const workerEnv = envFor();
  // (built-in sign-in's revoke of a session's sync sockets: through its account object, recorded before the session
  // goes; an account that never turned sync on has no sockets, as core's sign-out decides)
  const revoke: Revoke = async (account, session, expiresMs) => {
    const hash = sha256Hex("sagebrush-account\n" + account);
    if (!d1.db.query("SELECT 1 FROM sync_accounts WHERE account_hash = ? AND state <> 'purged'").get(hash)) return;
    const ns = workerEnv.SYNC_ACCOUNT as unknown as { idFromName(n: string): unknown; get(id: unknown): { revoke(a: { session: string; expires: number }): Promise<unknown> } };
    await ns.get(ns.idFromName("acct:" + hash)).revoke({ session, expires: expiresMs });
  };
  revoke.account = async (account, all) => {
    await relay?.end(all ? { account } : { sessionsOf: account }, all ? "this account was disabled" : "this account's sessions were ended");
    // (the grants to read its hosts' copies, as core's sign-out everywhere ends them; the account is locked meanwhile)
    const drives = portableEnv as unknown as HostDriveEnv, reading = endReading(drives, account);
    if (reading) await readingEnded(drives, (await reading.all<{ volume: string }>()).results);
  };
  const background = new Set<Promise<unknown>>();
  const ctx = {
    waitUntil(p: Promise<unknown>) {
      background.add(p);
      p.catch((e) => console.error("background task failed", e)).finally(() => background.delete(p));
    },
    passThroughOnException() {},
  };
  // (with the whole site: its Workers' module-level env ("cloudflare:workers" env) is this one object, filled once with
  // every binding before their modules load, then frozen; the asset worker answers first, as Cloudflare's router does)
  let siteFetch: ((req: Request) => Promise<Response>) | null = null;
  let scheduled: (() => Promise<void>) | null = null;
  let filesFetch: ((req: Request) => Promise<Response>) | null = null;
  /** how many requests reached the site's own entry (tests: a sign-out with both cookies reaches it exactly once) */
  const counters = { siteEntry: 0 };
  if (opts.site) {
    const site = opts.site;
    Object.assign(portableEnv, workerEnv, {
      ASSETS: site.assets, ENGINES: site.engines,
      SITE_ORIGIN: site.origin, FILES_ORIGIN: site.filesOrigin, SYNC_SITE_ORIGIN: site.origin,
    });
    Object.freeze(portableEnv);
    const prod = (await import("../site/src/prod.ts")).default as { fetch(r: Request, e: unknown, c: unknown): Promise<Response>; scheduled(c: unknown, e: unknown, x: unknown): Promise<void> };
    scheduled = () => prod.scheduled({ cron: "daily", scheduledTime: Date.now() }, portableEnv, ctx);
    const files = (await import("../files/src/prod.ts")).default as { fetch(r: Request, e: unknown, c: unknown): Promise<Response> };
    siteFetch = async (req) => {
      if (site.assets.canFetch(req)) return site.assets.fetch(req);
      counters.siteEntry++;
      return prod.fetch(req, portableEnv, ctx);
    };
    filesFetch = (req) => files.fetch(req, portableEnv, ctx);
  }
  // (without the site, the routes after built-in sign-in's: sync first, then sharing, as the site's entries order them:
  // sync's sign-out revokes the session's sockets before sharing deletes the session, and its purge runs before
  // sharing's; web/cloud/site/src/prod.ts)
  const routes = async (req: Request) => siteFetch ? siteFetch(req) : ((await sync.handleSync(req, workerEnv as never, ctx as never)) ?? (await share.handleShare(req, workerEnv as never, ctx as never)));
  // (a site without sync: the Worker's own answer, that this account isn't admitted, in this site's words)
  const coreRoutes = async (req: Request) => {
    const r = await routes(req);
    if (opts.sync !== false || !r || (r.status !== 200 && r.status !== 401) || req.method !== "GET" || new URL(req.url).pathname !== "/api/sync/v1/status") return r;
    // (not signed in: the same words, rather than an invitation to sign in for it)
    const { account } = r.status === 200 ? ((await r.json()) as { account?: unknown }) : {};
    return Response.json({ ...NO_SYNC, account, limit_bytes: null, used_bytes: null }, { headers: { "cache-control": "no-store" } });
  };
  /** After a sign-out was answered, by whichever route: the relay pipes that session opened end.  One being opened just
   * then isn't found here; the relay checks the session again before it's open (relay.ts connect) */
  const signedOut = async (req: Request, r: Response) => {
    if (relay && r.status !== 403 && req.method === "POST" && new URL(req.url).pathname === "/auth/logout") {
      const token = cookiesOf(req).get(SESSION);
      if (token && !liveSession(d1.db, token)) await relay.end({ session: sha256Hex(token) }, "signed out");
    }
    return r;
  };
  /**
   * The request rebuilt for the Workers: on `origin` (the public one, behind a TLS proxy too) and with the client's
   * address as Cloudflare's header gives it.  Built from its body stream, never copied whole (a `new Request(req, ...)`
   * copy makes Bun read the whole body first: sign-in's forms are read to at most 4 KiB, auth/body.ts).
   */
  const rebase = (req: Request, origin: string, ip: string, strip: string[] = []) => {
    const u = new URL(req.url);
    const headers = new Headers(req.headers);
    headers.set("cf-connecting-ip", ip);
    for (const h of strip) headers.delete(h);
    // (an empty body is a stream too, as on Workers: Bun gives none, and an empty file's upload was refused for it)
    const body = req.method === "GET" || req.method === "HEAD" ? null : req.body ?? (headers.get("content-length") === "0" ? new ReadableStream({ start: (c) => c.close() }) : null);
    return new Request(origin + u.pathname + u.search, { method: req.method, headers, body, redirect: "manual", duplex: "half" } as RequestInit);
  };
  const authDeps: AuthDeps | null = opts.auth ? {
    db: d1.db, revoke, origin: opts.auth.origin, addr: (req) => req.headers.get("cf-connecting-ip") ?? "unknown",
    signup: opts.auth.signup === true,
    next: async (req) => (await coreRoutes(req)) ?? new Response("not found", { status: 404 }),
  } : null;
  const clientIp = (req: Request, peer: string) => {
    // (the trusted proxy's own entry: the last of X-Forwarded-For, the one it appended for the peer it saw; every
    // entry before it is whatever the client sent.  Any other peer's header is ignored: it can't name an address)
    const fwd = req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
    return opts.trustedProxy && peer === opts.trustedProxy && fwd ? fwd : peer;
  };
  // ---- the relay's sockets not admitted yet, each of which may hold most of a message: at most RELAY_WAITING in all,
  // RELAY_WAITING_PER from one address, and as many again of browsers signed in here, by account.  Past that the oldest is
  // closed for the new one, never the new one refused: a host or a client is admitted a moment after it connects, so
  // strangers who hold sockets open, from the one address everyone shares behind an untrusted proxy too, can't keep it
  // out this way.  (A burst in that moment still pushes it out, and it tries again: the limit on connections a minute
  // bounds how often.)  (A host's accept socket isn't counted: it opens only for a pipe that waits for it, by the pipe's secret id.)
  const waiting = new Map<PortableWebSocket, { person: boolean; who: string }>();
  // (an IPv6 client by its /64, as the relay's own limits count it)
  type Waiting = { k?: string; state?: string; session?: string };
  const waits = (w: PortableWebSocket) => w.readyState === 1 && ["new", "checking"].includes((w.deserializeAttachment() as Waiting).state ?? "");
  const makeRoom = (ws: PortableWebSocket, ip: string) => {
    for (const w of waiting.keys()) if (!waits(w)) waiting.delete(w);
    const a = ws.deserializeAttachment() as Waiting;
    if (a.k === "accept" || !waits(ws)) return;
    const person = a.session !== undefined, who = a.session ?? sourceOf(ip);
    waiting.set(ws, { person, who });
    const by = new Map<string, PortableWebSocket[]>();
    let all = 0;
    for (const [w, x] of waiting) if (x.person === person) { all++; by.set(x.who, [...(by.get(x.who) ?? []), w]); }
    const own = by.get(who)!;
    // (oldest first, as they were added; over the cap in all, the oldest of whoever has the most, so with one each it's
    // the oldest of all.  Dropped, not closed: one that ignores the close would keep what it sent)
    const most = Math.max(...[...by.values()].map((x) => x.length));
    const old = own.length > RELAY_WAITING_PER ? own[0]
      : all > RELAY_WAITING ? [...waiting].find(([w, x]) => w !== ws && x.person === person && by.get(x.who)!.length === most)?.[0] : undefined;
    if (old) { waiting.delete(old); old.dropNow(); }
  };
  let proxyWarned = false;
  /** After a disk error: every request on either origin, refused (disk-gate.ts), whatever it asks for */
  const stopped = () => new Response("this site has stopped after a disk error\n", { status: 503, headers: { "retry-after": "3600", "content-type": "text/plain" } });
  /** Each listener answers only its own configured host (authority): any other Host is 421, never served as an alias */
  const misdirected = (req: Request, origin: string) => req.headers.get("host") !== new URL(origin).host;
  const server = Bun.serve<Data>({
    hostname: opts.hostname ?? "127.0.0.1",
    port: opts.port ?? 0,
    async fetch(req, srv) {
      if (gate()?.poisoned) return stopped();
      // (the client's address, as Cloudflare's header gives it, from the socket unless a trusted proxy says)
      if (opts.metrics && new URL(req.url).pathname === "/__portable/metrics") {
        const out = { at: Date.now(), cpu: process.cpuUsage(), rss: process.memoryUsage().rss, loop: { p50: loop.percentile(50) / 1e6, p99: loop.percentile(99) / 1e6, max: loop.max / 1e6 }, objects: await runtime.totals(), d1: { ...d1.counters } };
        loop.reset();
        return Response.json(out);
      }
      const peer = srv.requestIP(req)?.address ?? "unknown";
      if (opts.site && misdirected(req, opts.site.origin)) return new Response("misdirected request", { status: 421 });
      if (relay?.on && !proxyWarned && peer !== opts.trustedProxy && req.headers.has("x-forwarded-for")) {
        proxyWarned = true;
        console.warn("The relay is on and a request came with X-Forwarded-For from an address that isn't trusted_proxy: if that is this site's proxy, everyone behind it shares one address, and so one limit (RUNBOOK.md, \"The relay\").");
      }
      const r2 = rebase(req, opts.site?.origin ?? new URL(req.url).origin, clientIp(req, peer));
      try {
        // (a host's saved objects, by the store's own credentials: no cookie of the site's counts there)
        const stored = await drives?.fetch(r2);
        if (stored) return stored;
        // (built-in sign-in first; when it answers, that is the answer: its sign-out with both cookies has already gone
        // through the site's own entry, once, as `next`)
        if (authDeps) {
          const a = await handleAuth(r2, authDeps);
          if (a) return await signedOut(r2, a);
        }
        const r = await coreRoutes(r2);
        if (!r) return new Response("not found", { status: 404 });
        const up = upgradeOf(r);
        if (up && r.status === 101) {
          const ws = up.server as PortableWebSocket;
          if (relay && new URL(req.url).pathname.startsWith("/relay/")) makeRoom(ws, clientIp(req, peer));
          return connect(req, srv, ws);
        }
        return await signedOut(r2, r);
      } catch (e) {
        if (gate()?.poisoned) return stopped();
        if (e instanceof ActorRefused || (e as { retryable?: boolean }).retryable) return new Response("try again later", { status: 503, headers: { "retry-after": "5" } });
        throw e;
      }
    },
    // (one setting for every socket here.  With the relay on, a message just over sync's own limit at most, not Bun's 16 MiB:
    // sync's limit and the relay's 65,535 bytes are checked by their objects, which answer 1009; anything longer than this
    // is cut off at its first bytes.  Bun's own backpressure limit, where it drops a message, stays above the relay's
    // bufferedBytes, so the relay acts first and ends the pipe)
    websocket: { ...socketHandlers, ...(relay ? { maxPayloadLength: RELAY_FRAME, backpressureLimit: DEFAULTS.relay.bufferedBytes + (1 << 20) } : {}) },
  });
  // (the files origin: user content, on a hostname of its own; the files Worker needs no credential, so the site's cookies
  // and any Authorization never reach it, whatever a proxy or a browser sends)
  const filesServer = opts.site && filesFetch ? await listenFiles(opts.site.filesHostname ?? "127.0.0.1", opts.site.filesPort ?? 0, async (req, peer) => {
    const site = opts.site!;
    if (gate()?.poisoned) return stopped();
    site.onFilesArrival?.(req);
    if (misdirected(req, site.filesOrigin)) return new Response("misdirected request", { status: 421 });
    try {
      const r = rebase(req, site.filesOrigin, clientIp(req, peer), ["cookie", "authorization"]);
      site.onFilesRequest?.(r);
      return await filesFetch!(r);
    } catch (e) {
      if (gate()?.poisoned) return stopped();
      if (e instanceof ActorRefused || (e as { retryable?: boolean }).retryable) return new Response("try again later", { status: 503, headers: { "retry-after": "5" } });
      throw e;
    }
  }, clientIp, {
    perAddress: opts.site.downloadsPerAddress,
    // (as sync's own answers there: the workspace reads the 503 and when to ask again, and keeps its link)
    refusal: { "access-control-allow-origin": opts.site.origin, vary: "origin", "access-control-expose-headers": "retry-after", "cross-origin-resource-policy": "cross-origin", "cache-control": "no-store" },
  }) : null;
  runtime.start();
  // (one account's deletion, as the host's command asks: auth/delete.ts.  One cut short goes on now, and with the daily jobs)
  let told = false;
  const del = deleter(d1.db, workerEnv as never, revoke, {
    usedBytes: async (hash, account) => {
      const ns = workerEnv.SYNC_ACCOUNT as unknown as { idFromName(n: string): unknown; get(id: unknown): { usage(a: { account: string }): Promise<{ files: number; documents: number } | null> } };
      const u = await ns.get(ns.idFromName("acct:" + hash)).usage({ account });
      return u && u.files + u.documents;
    },
    emptyLogs: () => runtime.emptyLogs() + (disk && !disk.emptyLog() ? 1 : 0),
    sweepFiles: () => {
      if (!disk) return true;
      const why = sweepHeld(join(opts.dataDir, "share.sqlite"), disk.dir);
      if (!why) disk.sweep();
      // (once: check says it at any time)
      else if (!told) told = !console.error(`Stored files that no list names are kept for now: ${why}. sagebrush-server check says more.`);
      return !why;
    },
  });
  ctx.waitUntil(del.resume());
  // (the site's daily jobs, under their durable claim: daily.ts)
  const jobs = scheduled;
  if (jobs) scheduled = async () => {
    await jobs();
    if (inventory) stamp(d1.db);
    await del.resume();
  };
  const daily = scheduled && (opts.site?.dailyHourUtc ?? 9) < 24 ? startDaily(d1.db, "site", scheduled, { hourUtc: opts.site?.dailyHourUtc ?? 9 }) : null;
  // (changes a crash or a failed revoke left: retried now, except a reset (its one-time password would be seen by
  // nobody); a reset, and a revoke that fails again, leave the account locked and reported)
  const locked = authDeps ? await resumeAll(d1.db, revoke) : [];
  return {
    /** the files listener (with the whole site) */
    filesServer,
    counters,
    /** the daily jobs' timer (with the whole site) */
    daily,
    /** accounts left locked at start (an unfinished reset, or a revoke still failing): closed until the change is asked
     * for again */
    locked,
    /** ends a session's sync sockets through its account object (built-in sign-in's revoke) */
    revoke,
    /** one account's deletion, for the control socket's command */
    del,
    /** the relay, for the control socket's commands: off, for good, with everything it has open; and a token revoked */
    relay: relay ? {
      async off() {
        relay!.on = false;
        await relay!.end("all", "the relay was turned off");
      },
      revoked: (id: string) => runtime.each("HostRelay", (o) => (o as HostRelay).revoked(id)),
    } : null,
    /** the store for hosts' folders */
    drives,
    server,
    runtime,
    d1,
    url: `http://${server.hostname}:${server.port}`,
    /** the daily jobs, as the site's scheduled handler runs them */
    async scheduled() {
      await Promise.allSettled([share.scheduled(workerEnv as never), sync.syncScheduled(workerEnv as never)]);
    },
    async settle() {
      await Promise.all([...background]);
    },
  };
}
