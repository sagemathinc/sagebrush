// ci: web-sync.5 order=11 runner=bun
// Decisions that need no workspace. The real owner, pulls, reconnects and panel
// still run in Chromium (readyOwner, readyClient, netWake, s5Section, s5Delete).
import assert from "node:assert/strict";
import { SyncOwner, STATUS_PUB, statusMessage } from "./sync-owner.ts";
import { SyncClient, CLIENT, READY } from "./sync-client.ts";
import { PanelPoll, clampDelay } from "./sync-panel.ts";
import { syncReady, SYNC_READY } from "./sync-ready.ts";

let checks = 0;
async function row(name, f) {
  try {
    await f();
    checks++;
  } catch (e) {
    console.error("FAIL " + name);
    throw e;
  }
}

// Only the pre-namespace ("-") timers, which never read or write storage.
await row("connect", async () => {
  for (const online of [true, false]) {
    const clock = { now: () => 100, random: () => 0.5 };
    const c = new SyncClient({}, { clock, net: { online: () => online } });
    const gaps = [];
    for (let i = 0; i < 7; i++) gaps.push(await c.timerFail("-", "connect") - clock.now());
    assert.deepEqual(gaps, [1000, 2000, 4000, 8000, ...(online ? [15000, 15000, 15000] : [16000, 32000, 60000])]);
    await c.timerFail("-", "connect", 90_000);
    await c.netBack();
    assert.equal(c.left("-", "connect"), 90_000);
  }
});

await row("pace", () => {
  const c = new SyncClient({}, { clock: { now: () => 0 } });
  assert.equal(c.bucket.take(501, 0), Infinity);
  assert.equal(c.bucket.take(500, 0), 0);
  assert.equal(c.bucket.take(500, 19_000), 1000);
  assert.equal(c.bucket.take(500, 20_000), 0);
  assert.equal(c.bucket.take(200, 28_000), 0);
});

// Fire just the callback the client registered. An intervening message or a
// hidden page suppresses the periodic probe. Silence while visible starts one.
await row("live", () => {
  let now = 0, next, visible = false, probes = 0;
  const clock = { now: () => now, after(ms, f) { const at = now + ms; next = () => { now = at; f(); }; return () => {}; } };
  const c = new SyncClient({}, { clock, live: true, net: { visible: () => visible } });
  const conn = c.conn = { heard: 0 };
  c.live = () => probes++;
  c.armLive(conn);
  next();
  assert.equal(probes, 0);
  visible = true;
  conn.heard = ++now;
  next();
  assert.equal(probes, 0);
  next();
  assert.equal(probes, 1);
  assert.equal(now, 3 * CLIENT.liveEveryMs);
});

await row("owner retry", () => {
  let next, tries = 0;
  const waits = [];
  const clock = { after(ms, f) { waits.push(ms); next = f; return () => { next = null; }; } };
  const o = SyncOwner.of({}, { clock });
  o.reconcile = () => tries++;
  for (let i = 0; i < 7; i++) {
    o.later();
    o.later();
    next();
  }
  assert.deepEqual(waits, [2000, 4000, 8000, 16000, 32000, 60000, 60000]);
  assert.equal(tries, 7);
});

await row("wire", () => {
  const max = Number.MAX_SAFE_INTEGER;
  const ns = "f".repeat(64) + ":" + "9".repeat(15) + ":" + "e".repeat(16);
  const bytes = (m) => new TextEncoder().encode(JSON.stringify(m)).length;
  const fields = { waiting: max, lastSynced: max, resumesAt: max, full: true, limit: { limit_bytes: max, used_bytes: max } };
  const random = Array.from(crypto.getRandomValues(new Uint8Array(750)), (b) => b.toString(16).padStart(2, "0")).join("");
  for (const reason of ["x".repeat(2000), "😀".repeat(600), "aé漢😀".repeat(225), random, '"\\'.repeat(400)]) {
    const m = statusMessage(ns, max, max, max, { state: "offline", ...fields, reason });
    const r = m.snapshot.reason;
    assert.ok(m.t === "status" && m.ns === ns && m.rev === max);
    assert.ok(bytes(m) <= STATUS_PUB.maxBytes && bytes(m) > STATUS_PUB.maxBytes - 16);
    assert.ok(r && reason.startsWith(r) && !/[\ud800-\udbff]$/.test(r));
  }
  const ready = Array.from({ length: READY.tokens }, (_, i) => "t".repeat(10) + String(i).padStart(2, "0"));
  const big = statusMessage(ns, max, max, max, { state: "paused", ...fields, reason: "x".repeat(600), used: true, ready, stuck: true });
  assert.ok(bytes(big) <= STATUS_PUB.maxBytes && big.snapshot.stuck === true);
  assert.equal(big.snapshot.ready.at(-1), ready.at(-1));
  assert.equal(big.snapshot.reason, undefined);
  const small = statusMessage(ns, 1, 2, 3, { state: "synced", reason: "ok" });
  assert.ok(small.snapshot.reason === "ok" && bytes(small) <= STATUS_PUB.maxBytes);
});

await row("clamp", () => {
  for (const ms of [-1, 1.5, "5", Infinity, NaN]) assert.equal(clampDelay(ms), undefined);
  assert.deepEqual([0, 10, 30_000, 5e9].map(clampDelay), [1000, 1000, 30_000, 600_000]);
});

await row("poll", async () => {
  let request, next = null, answers = 0;
  const after = (ms, f) => { next = () => { next = null; f(); }; return () => { next = null; }; };
  const p = new PanelPoll(() => (request = Promise.withResolvers()).promise, () => answers++, () => 0.5, after);
  p.request(); p.request(); p.request();
  assert.ok(p.busy && p.requests === 1);
  const waits = [];
  for (let i = 0; i < 7; i++) {
    request.resolve({ ok: false, why: "network" });
    await request.promise;
    waits.push(p.later());
    next();
  }
  assert.deepEqual(waits, [2000, 4000, 8000, 16000, 32000, 60000, 60000]);
  p.close();
  request.resolve({ ok: false, why: "network" });
  await request.promise;
  assert.ok(answers === 7 && p.requests === 8 && !p.armed && !p.busy && !next);
  const p2 = new PanelPoll(async () => ({ ok: false }), () => {}, () => 0.5, after);
  p2.request(); p2.later(5000); p2.close();
  assert.ok(p2.requests === 1 && next === null);
});

const life = { ns: "n:1", epoch: 0 };
function owner(opts = {}) {
  return {
    life, gen: 1, snap: { state: "synced" }, refreshed: [], subs: new Set(),
    async reconcile() {}, async durable() { return life; },
    lifecycle() { return this.life; }, holderGen() { return this.gen; },
    refresh(t) { this.refreshed.push(t); }, view() { return { from: "own", s: this.snap }; },
    onChange(cb) { this.subs.add(cb); return () => this.subs.delete(cb); },
    tell() { for (const cb of this.subs) cb(); }, ...opts,
  };
}
// Drain the continuations of the owner's resolved reads, including late ones.
const turn = () => new Promise((resolve) => setImmediate(resolve));

// A missing answer after the last event must fail even with the timer held.
const result = (p) => Promise.race([p, turn().then(() => "pending")]);

// Capture the actual deadline, including its cancellation. No real timer runs.
const timers = new Map();
const { setTimeout, clearTimeout } = globalThis;
try {
  globalThis.setTimeout = (f, ms) => { timers.set(f, ms); return f; };
  globalThis.clearTimeout = (f) => timers.delete(f);

  await row("deadline", async () => {
    for (const stalled of [true, false]) {
      const gate = Promise.withResolvers();
      const o = owner({ reconcile: () => gate.promise });
      const p = syncReady(o, { timeoutMs: stalled ? 10 * SYNC_READY.maxMs : 300 });
      const [[fire, ms]] = timers;
      assert.equal(ms, stalled ? SYNC_READY.maxMs : 300);
      if (!stalled) {
        gate.resolve();
        await turn();
        assert.ok(o.refreshed.length === 1 && timers.size === 1 && timers.has(fire));
      }
      fire();
      assert.equal(await result(p), "timeout");
      assert.ok(!o.subs.size && !timers.size && o.refreshed.length === (stalled ? 0 : 1));
    }
  });

  await row("abort", async () => {
    for (const at of ["reconcile", "durable"]) {
      const gate = Promise.withResolvers(), entered = Promise.withResolvers();
      const o = owner({ [at]() { entered.resolve(); return gate.promise; } });
      const ac = new AbortController();
      const p = syncReady(o, { signal: ac.signal });
      assert.equal(await result(entered.promise), undefined);
      ac.abort();
      assert.equal(timers.size, 0);
      assert.equal(await result(p), "timeout");
      gate.resolve(life);
      await turn();
      assert.ok(!o.refreshed.length && !o.subs.size);
      let reads = 0;
      assert.equal(await result(syncReady(owner({ reconcile() { reads++; } }), { signal: ac.signal })), "timeout");
      assert.equal(reads, 0);
    }
  });

  await row("read error", async () => {
    for (const at of ["reconcile", "durable"]) {
      const o = owner({ async [at]() { throw new Error("storage"); } });
      assert.equal(await result(syncReady(o)), "timeout");
      assert.equal(o.refreshed.length, 0);
    }
  });

  await row("lifecycle", async () => {
    for (const changed of [{ ...life, ns: "other:1" }, { ...life, epoch: 1 }]) {
      const gate = Promise.withResolvers();
      const o = owner({ reconcile: () => gate.promise, async durable() { return changed; } });
      const p = syncReady(o);
      o.life = changed;
      gate.resolve();
      assert.equal(await result(p), "off");
      assert.equal(o.refreshed.length, 0);
      const mismatch = owner({ async durable() { return changed; } });
      assert.equal(await result(syncReady(mismatch)), "off");
      assert.equal(mismatch.refreshed.length, 0);
    }
    assert.equal(await result(syncReady(owner({ life: null }))), "off");
    const o = owner();
    const p = syncReady(o);
    await turn();
    assert.equal(o.refreshed.length, 1);
    o.life = { ...life, ns: "other:1" };
    o.tell();
    assert.equal(await result(p), "off");
  });

  await row("holder", async () => {
    const o = owner({ life: null, async reconcile() { this.life = life; } });
    const p = syncReady(o);
    await turn();
    assert.equal(o.refreshed.length, 1);
    const [token] = o.refreshed;
    o.snap = { ready: [token === "zzzzzzzzzzzz" ? "aaaaaaaaaaaa" : "zzzzzzzzzzzz"] };
    o.tell();
    o.gen++;
    o.tell();
    assert.deepEqual(o.refreshed, [token, token]);
    o.snap = { ready: [token] };
    o.tell();
    assert.equal(await result(p), "current");
    const stuck = owner();
    const q = syncReady(stuck);
    await turn();
    stuck.snap = { state: "paused", stuck: true };
    stuck.tell();
    assert.equal(await result(q), "refused");
  });

  await row("tokens", async () => {
    const o = owner();
    const a = syncReady(o), b = syncReady(o, { token: "zzzzzzzzzzzz" });
    await turn();
    assert.equal(o.refreshed.length, 2);
    assert.equal(new Set(o.refreshed).size, 2);
    assert.ok(o.refreshed.every((t) => /^[0-9a-z]{12}$/.test(t) && t !== "zzzzzzzzzzzz"));
    o.snap = { ready: o.refreshed };
    o.tell();
    assert.deepEqual(await result(Promise.all([a, b])), ["current", "current"]);
  });
  assert.equal(timers.size, 0);
} finally {
  Object.assign(globalThis, { setTimeout, clearTimeout });
}
console.log("ok: sync client units, " + checks + " rows");
