// The Worker that web/cloud/sync/test-sync.mjs runs in Miniflare: the sync API,
// with sharing's sign-in for sessions, and the two object classes.  It alone
// turns the test seams on (web/sync/env.ts testMode); no deployed entry does.
(globalThis as { __SAGEBRUSH_SYNC_TEST__?: boolean }).__SAGEBRUSH_SYNC_TEST__ = true;
import { disableAccount, handleShare, onAccountPurge, onAccountPurgeWaits, scheduled as shareScheduled, setPlanSeam } from "../share/server.ts";
import { handleSync, handleSyncFiles, register, stallCancels, syncAccountPurge, syncScheduled, verifyIO, volumesLeft, type Env } from "./server.ts";
import { handleCloud, type CloudEnv } from "./cloud-route.ts";
export { SyncVolume } from "./volume.ts";
import { accountHash } from "../../sync-protocol/protocol.ts";
import { setGate } from "../../sync/env.ts";
import { sealBlobToken } from "./blob-token.ts";
import { testPlansTable } from "../share/test-plans.ts";
// (tests only: per-account plans from the test's own test_plans table, share/test-plans.ts)
setPlanSeam(testPlansTable);
import { SyncAccount as BaseAccount } from "./account.ts";
import { SyncDoc as BaseDoc } from "./doc.ts";

// ---- tests only: the slowed mode (SYNC_TEST_SLOW "seed:maxMs", test-sync.mjs).  Each call one object makes to another,
// and each socket message, alarm and fetch an object takes, first waits a seeded random 0..maxMs, as on a slow, loaded
// box, so a row that depends on how fast its box answers fails here before it fails on a runner.  Off when unset.
type Slow = { max: number; next: () => number };
let slowState: { key: string; slow: Slow } | null = null;
function slowOf(env: unknown): Slow | null {
  const v = String((env as { SYNC_TEST_SLOW?: string })?.SYNC_TEST_SLOW ?? "");
  const m = /^(\d+):(\d+)$/.exec(v);
  if (!m) return null;
  if (slowState?.key !== v) {
    // (mulberry32: one stream per isolate, from the seed)
    let a = Number(m[1]) >>> 0;
    const next = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    slowState = { key: v, slow: { max: Number(m[2]), next } };
  }
  return slowState.slow;
}
const pause = (s: Slow | null): Promise<void> | void => (s && s.max > 0 ? new Promise((r) => setTimeout(r, Math.floor(s.next() * (s.max + 1)))) : undefined);
// (in order: each pause on a chain starts after the one before it ends, so what one socket sends, or one caller asks of
// one object, still starts in the order it was sent, as in production; only the waits between are longer)
type Chain = { tail: Promise<void> };
const inTurn = (c: Chain, s: Slow | null): Promise<void> | void => (s && s.max > 0 ? (c.tail = c.tail.then(() => pause(s))) : undefined);
const PASS = new Set<PropertyKey>(["then", "fetch", "connect", "dup", "id", "name"]);
// (a stub's members are RPC proxies themselves: `.apply` or `.bind` on one would be read as a method of the remote
// object, so each is called as t[k](...a), and the members passed through are returned as they are)
function slowStub<T extends object>(stub: T, s: Slow, c: Chain): T {
  return new Proxy(stub, {
    get(t, k) {
      const r = t as Record<PropertyKey, (...a: unknown[]) => unknown>;
      const v = r[k];
      if (typeof v !== "function" || typeof k === "symbol" || PASS.has(k)) return v;
      return async (...a: unknown[]) => {
        const turn = inTurn(c, s);
        if (turn) await turn;
        return r[k](...a);
      };
    },
  });
}
// (one chain per object called, by its id: the account makes a new stub for each call to a document)
function slowNs<T extends object>(ns: T, s: Slow): T {
  const chains = new Map<string, Chain>();
  return new Proxy(ns, {
    get(t, k) {
      const v = (t as Record<PropertyKey, unknown>)[k];
      if (k === "get")
        return (...a: unknown[]) => {
          const key = String(a[0]);
          let c = chains.get(key);
          if (!c) chains.set(key, (c = { tail: Promise.resolve() }));
          return slowStub((v as Function).apply(t, a), s, c);
        };
      return typeof v === "function" ? (v as Function).bind(t) : v;
    },
  });
}
function slowEnv<E extends object>(env: E): E {
  const s = slowOf(env);
  if (!s) return env;
  const e = env as E & { SYNC_DOC?: object; SYNC_ACCOUNT?: object };
  return { ...e, ...(e.SYNC_DOC ? { SYNC_DOC: slowNs(e.SYNC_DOC, s) } : {}), ...(e.SYNC_ACCOUNT ? { SYNC_ACCOUNT: slowNs(e.SYNC_ACCOUNT, s) } : {}) };
}
export class SyncAccount extends BaseAccount {
  private slowChain: Chain = { tail: Promise.resolve() };
  constructor(ctx: ConstructorParameters<typeof BaseAccount>[0], env: ConstructorParameters<typeof BaseAccount>[1]) {
    super(ctx, slowEnv(env));
    // (each retry of an owed claim release, as tendClaim stores it: its tries, then its time.  The clock is read at both,
    // so the wait chosen lies between retryAt - after and retryAt - before, however slow the machine)
    const self = this as unknown as { set(k: string, v: string | number): void };
    const set = self.set;
    let tries = 0, before = 0;
    self.set = (k, v) => {
      if (k === "claim_tries") (tries = Number(v)), (before = Date.now());
      if (k === "claim_retry_at") this.claimRetries.push({ tries, before, after: Date.now(), retryAt: Number(v), alarm: null, armed: 0 });
      set.call(this, k, v);
    };
  }
  /** `alarm`: when the alarm that made the retry set the next one for; `armed`: the clock once it had */
  private claimRetries: { tries: number; before: number; after: number; retryAt: number; alarm: number | null; armed: number }[] = [];
  /** The retries of an owed claim release since this object started. */
  async testClaimRetries(): Promise<SyncAccount["claimRetries"]> {
    return this.claimRetries;
  }
  async fetch(req: Request): Promise<Response> {
    const turn = inTurn(this.slowChain, slowOf(this.env));
    if (turn) await turn;
    return super.fetch(req);
  }
  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const turn = inTurn(this.slowChain, slowOf(this.env));
    if (turn) await turn;
    return super.webSocketMessage(ws, raw);
  }
  // Postpone this account's alarm while a test observes a pending pin or a lost answer's charge.
  private alarmGate?: { wait: Promise<void>; open: () => void; waiting: boolean };
  async testGateAlarm(a: { on: boolean }): Promise<void> {
    this.alarmGate?.open();
    this.alarmGate = undefined;
    if (a.on) {
      let open!: () => void;
      const wait = new Promise<void>((resolve) => (open = resolve));
      this.alarmGate = { wait, open, waiting: false };
    }
  }
  async testAlarmWaiting(): Promise<boolean> {
    return this.alarmGate?.waiting ?? false;
  }
  async alarm(): Promise<void> {
    const turn = inTurn(this.slowChain, slowOf(this.env));
    if (turn) await turn;
    if (this.alarmGate) {
      this.alarmGate.waiting = true;
      await this.alarmGate.wait;
    }
    const had = this.claimRetries.length;
    await super.alarm();
    const made = this.claimRetries.length > had ? this.claimRetries.at(-1) : undefined;
    if (made) (made.armed = Date.now()), (made.alarm = await this.ctx.storage.getAlarm());
  }
}
export class SyncDoc extends BaseDoc {
  private slowChain: Chain = { tail: Promise.resolve() };
  constructor(ctx: ConstructorParameters<typeof BaseDoc>[0], env: ConstructorParameters<typeof BaseDoc>[1]) {
    super(ctx, slowEnv(env));
  }
  async fetch(req: Request): Promise<Response> {
    const turn = inTurn(this.slowChain, slowOf(this.env));
    if (turn) await turn;
    return super.fetch(req);
  }
  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const turn = inTurn(this.slowChain, slowOf(this.env));
    if (turn) await turn;
    return super.webSocketMessage(ws, raw);
  }
  async alarm(): Promise<void> {
    const turn = inTurn(this.slowChain, slowOf(this.env));
    if (turn) await turn;
    return super.alarm();
  }
}
import { SyncDocProbe as Probe, handleSizeProbe, PROBE_PATH, type ProbeEnv } from "./dev-probe.ts";
import { handleDeleteProbe, DELETE_PROBE_PATH, type DeleteProbeEnv } from "./dev-delete-probe.ts";
import { DEVICE, OWNER } from "./size-fixture.mts";
import { FINALIZE_SQL, RAISE_SQL, floorStats, setTestRegistry, setTestServed, testAdvance, testLateNext, testSlowNext, testStaleChecks } from "./floors.ts";
import { wireStats } from "./wire.ts";

/**
 * Tests only (web/cloud/sync/test-probe.mjs): the DEV probe's class with hooks that no deployed entry has.
 * A batch can be parked (polling, as workerd refuses a promise resolved from another request) or
 * made to throw at its nth call; purge can be made to throw; a partial fixture can be left without
 * clean-up; the instance can be ended as a crash would, and each instance has its own id.
 */
export class SyncDocProbe extends Probe {
  private instance = crypto.randomUUID();
  private parked = false;
  private throwAt = 0;
  private failPurge = false;
  async testInstance(): Promise<string> {
    return this.instance;
  }
  async testEnv(): Promise<string[]> {
    return Object.keys(this.env as object).sort();
  }
  async testPark(a: { on: boolean }): Promise<void> {
    this.parked = a.on;
  }
  async testThrowAt(a: { n: number }): Promise<void> {
    this.throwAt = a.n;
  }
  async testFailPurge(a: { on: boolean }): Promise<void> {
    this.failPurge = a.on;
  }
  async testPartial(a: { owner_hash: string; doc: string }): Promise<unknown> {
    const made = await this.init({ owner_account: OWNER, owner_hash: a.owner_hash, doc: a.doc, kind: "notebook", fence_rows: 8, expires: Date.now() + 300_000 });
    // (its client claimed first, as every client is before its first batch: 2b-3)
    const claim = await this.claim({ account: OWNER, writer: `session:${DEVICE}`, epoch: 1, client: "partial", claims_unused: 16, expires: Date.now() + 300_000 });
    const batch = { doc: a.doc, epoch: 1, patches: [{ cseq: 1, id: "00000000001_partial", parents: [], size: 10 }], body: new Uint8Array(10) };
    return { made, claim, batch: await super.batch({ account: OWNER, writer: `session:${DEVICE}`, author: "person", device: DEVICE, batch, fgen: { partial: 0 }, pin_expires: Date.now() + 300_000 }) };
  }
  async testProbeAbort(): Promise<void> {
    this.ctx.abort("test abort");
  }
  async batch(a: Parameters<Probe["batch"]>[0]) {
    while (this.parked) await new Promise((r) => setTimeout(r, 20));
    if (this.throwAt > 0 && --this.throwAt === 0) throw new Error("a fixture step failed on purpose");
    return super.batch(a);
  }
  async purge(a: Parameters<Probe["purge"]>[0]) {
    if (this.failPurge) throw new Error("purge failed on purpose");
    return super.purge(a);
  }
}

// (tests only: /__test/purge-hook, below)
const purgeHook = { calls: 0, fail: false };

export default {
  async fetch(req: Request, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    const url = new URL(req.url);
    // (the DEV probe's route, as dev.ts mounts it: before sync's)
    if (url.pathname === PROBE_PATH) return (await handleSizeProbe(req, env as unknown as ProbeEnv))!;
    if (url.pathname === DELETE_PROBE_PATH) return (await handleDeleteProbe(req, env as unknown as DeleteProbeEnv))!;
    // (tests only: run the inventory and answer its stats)
    if (url.pathname === "/__test/inventory") {
      const d = url.searchParams.get("deadline_ms");
      const prefix = url.searchParams.get("prefix");
      return Response.json(await syncScheduled(env, { ...(d === null ? {} : { deadlineMs: Number(d) }), ...(prefix === null ? {} : { prefix }) }));
    }
    // (tests only: the rest of a registration the hold-enable seam held, as the Worker would send it)
    if (url.pathname === "/__test/register") {
      const account = url.searchParams.get("account") ?? "";
      const hash = await accountHash(account);
      return register(env, env.SYNC_ACCOUNT!.get(env.SYNC_ACCOUNT!.idFromName("acct:" + hash)), account, hash, Number(url.searchParams.get("generation")));
    }
    // (tests only: an account's agent bounds lowered, or one of its grants expired now)
    if (url.pathname === "/__test/agent") {
      const hash = await accountHash(url.searchParams.get("account") ?? "");
      return Response.json(await env.SYNC_ACCOUNT!.get(env.SYNC_ACCOUNT!.idFromName("acct:" + hash)).testAgent(await req.json()));
    }
    // (tests only: the E2E mailbox's clock shifted, and the E2E rows counted)
    if (url.pathname === "/__test/e2e") {
      const hash = await accountHash(url.searchParams.get("account") ?? "");
      return Response.json(await env.SYNC_ACCOUNT!.get(env.SYNC_ACCOUNT!.idFromName("acct:" + hash)).testE2E(await req.json()));
    }
    // (tests only: an alarm made due, then a later wake asked for, in one call)
    if (url.pathname === "/__test/wake") {
      const hash = await accountHash(url.searchParams.get("account") ?? "");
      return Response.json(await env.SYNC_ACCOUNT!.get(env.SYNC_ACCOUNT!.idFromName("acct:" + hash)).testWake(await req.json()));
    }
    // (tests only: the agents' index's bounds lowered, a step run, its state)
    if (url.pathname === "/__test/index") {
      const hash = await accountHash(url.searchParams.get("account") ?? "");
      return Response.json(await env.SYNC_ACCOUNT!.get(env.SYNC_ACCOUNT!.idFromName("acct:" + hash)).testIndex(await req.json()));
    }
    // (tests only: a feed of the account's object `name`, its headers the test's, as the route would hand it on (feed.ts))
    if (url.pathname === "/__test/feed") {
      return env.SYNC_VOLUME!.get(env.SYNC_VOLUME!.idFromName(url.searchParams.get("name") ?? "")).fetch(req);
    }
    // (tests only: an account disabled, as the admin action will: core's disableAccount, with this service's hooks)
    if (url.pathname === "/__test/disable") {
      try {
        await disableAccount(env as never, url.searchParams.get("account") ?? "");
      } catch {
        return Response.json({ ok: false }, { status: 503 });
      }
      return Response.json({ ok: true });
    }
    // (tests only: hold, or open, a named step in the Worker, as a late D1 answer would)
    if (url.pathname === "/__test/gate") {
      setGate(env, url.searchParams.get("name") ?? "", url.searchParams.get("on") === "1");
      return Response.json({ ok: true });
    }
    // (tests only: the force-reload floors' seams, this isolate's: advance the caches' clock, make the next fill late,
    // set the served release and the registry; answers the floors' and INV-A7's counts (test-floors.mjs))
    if (url.pathname === "/__test/floors") {
      const b = (await req.json().catch(() => ({}))) as { advance_ms?: number; late_next_ms?: number; slow_next_ms?: number; served?: { n: number; core: string } | null; registry?: [number, string][] | null; raise?: number; finalize?: number; stale_checks?: number };
      // (Raise and Finalize, by floors.ts's own statements: the tests run exactly what the reviewed activation will)
      if (b.raise !== undefined) {
        const r = await env.SHARE_DB!.prepare(RAISE_SQL).bind(b.raise).all();
        return Response.json({ raised: r.results.map((x) => (x as { epoch: number }).epoch) });
      }
      if (b.finalize !== undefined) {
        const r = await env.SHARE_DB!.prepare(FINALIZE_SQL).bind(b.finalize).run();
        return Response.json({ changes: r.meta?.changes ?? null });
      }
      if (b.advance_ms !== undefined) testAdvance(env, b.advance_ms);
      if (b.late_next_ms !== undefined) testLateNext(env, b.late_next_ms);
      if (b.slow_next_ms !== undefined) testSlowNext(env, b.slow_next_ms);
      if (b.stale_checks !== undefined) testStaleChecks(env, b.stale_checks);
      if (b.served !== undefined) setTestServed(env, b.served);
      if (b.registry !== undefined) setTestRegistry(env, b.registry);
      return Response.json({ floors: floorStats, wire: { checked: wireStats.checked, violations: wireStats.violations } });
    }
    // (tests only: seal an opaque blob token as Course will, LTI amendment 5 r5 §4.3)
    if (url.pathname === "/__test/seal-blob-token") {
      const g = (await req.json()) as { course_key: string; day: number; exp: number; cid: string; sha256: string; etag: string; key: string };
      const ck = Uint8Array.from(g.course_key.match(/../g) ?? [], (h) => parseInt(h, 16));
      try {
        return Response.json({ token: await sealBlobToken(env.SYNC_URL_KEY ?? "", ck, g.day, g) });
      } catch (e) {
        return Response.json({ error: String((e as Error).message) }, { status: 400 });
      }
    }
    // (tests only: how many stalled verify reads were cancelled at their deadline)
    if (url.pathname === "/__test/stall-cancels") return Response.json({ n: stallCancels.n });
    // (tests only: the bytes verify's reads delivered, and the bodies it cancelled)
    if (url.pathname === "/__test/verify-io") return Response.json(verifyIO);
    // (tests only: sharing's account-deletion hook into sync: "off" unregisters it (an entry that never imported sync),
    // "fail-once" makes sync's part throw once and then be the real one again, "skip" accepts and does nothing (a
    // deletion that never ends), "on" the real one; a mode set starts the
    // count of the hook's calls again, and every answer says how many there were since)
    if (url.pathname === "/__test/purge-hook") {
      const mode = url.searchParams.get("mode");
      if (mode !== null) {
        purgeHook.calls = 0;
        purgeHook.fail = mode === "fail-once";
        onAccountPurgeWaits(mode === "off" ? null : volumesLeft);
        onAccountPurge(mode === "off" ? null : async (shareEnv, account, rid) => {
          purgeHook.calls++;
          if (purgeHook.fail) {
            purgeHook.fail = false;
            throw new Error("test: sync's part of the purge fails once");
          }
          if (mode !== "skip") await syncAccountPurge(shareEnv, account, rid);
        });
      }
      return Response.json({ ok: true, mode, calls: purgeHook.calls });
    }
    // (tests only: sharing's scheduled job, as the site's scheduled handler runs it beside sync's: its purges run there)
    if (url.pathname === "/__test/share-scheduled") {
      await shareScheduled(env);
      return Response.json({ ok: true });
    }
    if (url.hostname.endsWith("files.test")) return (await handleSyncFiles(req, env)) ?? new Response("not found", { status: 404 });
    return (await handleCloud(req, env as unknown as CloudEnv)) ?? (await handleSync(req, env, ctx)) ?? (await handleShare(req, env, ctx)) ?? new Response("not the API", { status: 404 });
  },
  async scheduled(_e: unknown, env: Env) {
    await syncScheduled(env);
  },
};
