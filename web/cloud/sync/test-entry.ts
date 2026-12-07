// The Worker that web/cloud/sync/test-sync.mjs runs in Miniflare: the sync API,
// with sharing's sign-in for sessions, and the two object classes.  It alone
// turns the test seams on (web/sync/env.ts testMode); no deployed entry does.
(globalThis as { __SAGEBRUSH_SYNC_TEST__?: boolean }).__SAGEBRUSH_SYNC_TEST__ = true;
import { disableAccount, handleShare, onAccountPurge, scheduled as shareScheduled, setPlanSeam } from "../share/server.ts";
import { handleSync, handleSyncFiles, register, stallCancels, syncAccountPurge, syncScheduled, verifyIO, type Env } from "./server.ts";
import { accountHash } from "../../sync-protocol/protocol.ts";
import { setGate } from "../../sync/env.ts";
import { sealBlobToken } from "./blob-token.ts";
import { testPlansTable } from "../share/test-plans.ts";
// (tests only: per-account plans from the test's own test_plans table, share/test-plans.ts)
setPlanSeam(testPlansTable);
export { SyncAccount } from "./account.ts";
export { SyncDoc } from "./doc.ts";
import { SyncDocProbe as Probe, handleSizeProbe, PROBE_PATH, type ProbeEnv } from "./dev-probe.ts";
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

export default {
  async fetch(req: Request, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    const url = new URL(req.url);
    // (the DEV probe's route, as dev.ts mounts it: before sync's)
    if (url.pathname === PROBE_PATH) return (await handleSizeProbe(req, env as unknown as ProbeEnv))!;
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
    // (tests only: sharing's scheduled job, as the site's scheduled handler runs it beside sync's: its purges run there)
    // (tests only: sharing's account-deletion hook into sync: "off" unregisters it (an entry that never imported sync),
    // "fail-once" makes sync's part throw once and then be the real one again, "on" the real one)
    if (url.pathname === "/__test/purge-hook") {
      const mode = url.searchParams.get("mode");
      if (mode === "off") onAccountPurge(null);
      else if (mode === "fail-once") onAccountPurge(async () => { onAccountPurge(syncAccountPurge); throw new Error("test: sync's part of the purge fails once"); });
      else onAccountPurge(syncAccountPurge);
      return Response.json({ ok: true, mode });
    }
    if (url.pathname === "/__test/share-scheduled") {
      await shareScheduled(env);
      return Response.json({ ok: true });
    }
    if (url.hostname.endsWith("files.test")) return (await handleSyncFiles(req, env)) ?? new Response("not found", { status: 404 });
    return (await handleSync(req, env, ctx)) ?? (await handleShare(req, env, ctx)) ?? new Response("not the API", { status: 404 });
  },
  async scheduled(_e: unknown, env: Env) {
    await syncScheduled(env);
  },
};
