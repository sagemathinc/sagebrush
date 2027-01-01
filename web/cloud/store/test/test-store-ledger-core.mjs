// ci: web-sync.13 order=62 runner=bun
// The volume ledger's core (ledger.ts) and its Bun form (ledger-disk.ts), without Workers: admission against stored plus
// outstanding bytes; commit, abandon and deleted each counting exactly once; the epoch; reconcile's three outcomes
// (an object that changed, none, an error looking) and its grace; the races between writes, deletes and reconcile on
// one key; exact lengths and the upload deadline; the SQLite form surviving a restart.
//   bun web/cloud/store/test/test-store-ledger-core.mjs
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LedgerCore, MemStore, copyUsage } from "../ledger.ts";
import { FileLedgers } from "../ledger-disk.ts";

let failures = 0, passes = 0;
const ok = (c, m, d) => {
  console.log((c ? "ok   " : "FAIL ") + m + (!c && d !== undefined ? "  " + JSON.stringify(d).slice(0, 1200) : ""));
  if (c) passes++;
  else failures++;
};
const T = mkdtempSync(join(tmpdir(), "sbstore-lc-"));
let clock = 1_000_000;
const now = () => clock;
const lim = { bytes: 1000, objects: 3 };

try {
  {
    const store = new MemStore(), L = new LedgerCore(store, now);
    await L.setBudget({ b: 0 });
    const bytes = 64 * 2 ** 20;
    const index = { bytes, epoch: 0, limits: lim, pruning: true };
    const r = await L.reserve({ ...index, key: "repo/index/a" });
    await L.commit({ id: r.id, size: bytes, etag: "a" });
    const next = await new LedgerCore(store, now).reserve({ ...index, key: "repo/index/b" });
    ok(r.ok && !next.ok && next.why === "bytes", "committed indexes still consume the prune allowance after restart");
    await L.deleted("repo/index/a");
    await L.adopt([{ key: "data", size: 100, etag: "d" }]);
    const lease = await L.reserve({ key: "prune.lock", bytes: 2, epoch: 0, limits: { ...lim, objects: 1 }, pruning: true });
    ok(lease.ok, "prune can take its lease at the object limit");
  }
  {
    // prune can always begin, and its allowance is counted from where the volume really stands
    const MB = 2 ** 20, small = { bytes: 100 * MB, objects: 1000 }, index = (L, k, bytes, limits) => L.reserve({ key: "repo/index/" + k, bytes, epoch: 0, limits, pruning: true });
    const lease = (L, limits) => L.reserve({ key: "vols/v/prune.lock", bytes: 200, epoch: 0, limits, pruning: true });
    const put = async (L, key, bytes, limits, pruning) => { const r = await L.reserve({ key, bytes, epoch: 0, limits, ...(pruning ? { pruning } : {}) }); if (r.ok) await L.commit({ id: r.id, etag: key, size: bytes }); return r.ok; };
    let L = new LedgerCore(new MemStore(), now);
    await put(L, "a", 10 * MB, { bytes: 1000 * MB, objects: 1000 }); await put(L, "repo/index/0", 1, { bytes: 1000 * MB, objects: 1000 }, true); await put(L, "b", 500 * MB, { bytes: 1000 * MB, objects: 1000 });
    ok((await lease(L, small)).ok && (await index(L, "n", 60 * MB, small)).ok, "after the store's limit is lowered below what a volume holds, prune still has its lease and its allowance");
    ok(!(await index(L, "n2", 10 * MB, small)).ok, "…which is still one allowance");
    L = new LedgerCore(new MemStore(), now);
    await put(L, "repo/index/0", 1, small, true); await L.adopt([{ key: "old", size: 2000 * MB, etag: "o" }]);
    ok((await lease(L, small)).ok && (await index(L, "n", 60 * MB, small)).ok, "an inventory after a first prune moves the allowance's start with it");
    L = new LedgerCore(new MemStore(), now);
    await L.adopt([{ key: "old", size: 200 * MB, etag: "o" }]); await put(L, "repo/index/0", 64 * MB, small, true);
    ok(!(await index(L, "n", 1, small)).ok && (await lease(L, small)).ok, "with the allowance used up, prune still gets its lease, so it can delete");
    ok(!(await L.reserve({ key: "vols/v/prune.lock", bytes: 100 * 1024, epoch: 0, limits: small, pruning: true })).ok, "…but only a lease of a lease's size");
    L = new LedgerCore(new MemStore(), now);
    await put(L, "a", 1, { bytes: MB, objects: 1 });
    let n = 0; while (n < 1100 && await put(L, "repo/index/" + n, 1, { bytes: MB, objects: 1 }, true)) n++;
    ok(n === 1000, "at the object limit, prune writes its new index files, up to its own bound", n);
  }
  {
    // a delete on its way holds its key; the ledger never counts what a delete took
    let t = 1000; const L = new LedgerCore(new MemStore(), () => t, 100), w = (key) => L.reserve({ key, bytes: 5, epoch: 0, limits: lim });
    const r = await w("x"); await L.commit({ id: r.id, etag: "x1", size: 5 });
    const a = await L.deleting("x", 0, true), b = await L.deleting("x", 0, true);
    ok(a !== b && typeof a === "number" && (await w("x")).why === "busy", "two deletes on one key at once, and no write on it");
    ok((await L.deleted("x", a)) === 5 && (await w("x")).why === "busy", "…nor while the second is unanswered");
    await L.undelete("x", b);
    ok((await w("x")).ok && (await L.state()).bytes === 0, "…then a write is admitted, and the object was uncounted once");
    const n0 = (await L.state()).checking, c = await L.deleting("y", 0, true); await L.undelete("y", c);
    ok((await L.state()).checking === n0, "a delete that is never sent leaves nothing to check", await L.state());
    await L.deleting("z", 0, true); t += 99;
    ok((await w("z")).why === "busy", "an unanswered delete holds its key within the grace"); t += 1;
    ok((await w("z")).ok, "…and no longer");
    await L.deleted("late", await L.deleting("late", 0, true)); await L.adopt([{ key: "late", size: 7, etag: "l" }]);
    await L.reconcile(async () => null); t += 1000; await L.reconcile(async () => null);
    const s = await L.state();
    ok(s.bytes === 0 && s.checking === 0, "an object deleted between an inventory's listing and its count isn't counted", s);
  }
  {
    // what a delete, an inventory and a write leave when they cross: a look settles it, whichever came last
    const there = (o) => async (k) => o[k] ?? null, add = async (L, key, size, etag) => { const r = await L.reserve({ key, bytes: size, epoch: 0, limits: lim }); await L.commit({ id: r.id, etag, size }); };
    let t = 0, L = new LedgerCore(new MemStore(), () => t, 10);
    await add(L, "k", 77, "k1"); await L.deleted("k", await L.deleting("k", 0, true)); await L.adopt([{ key: "k", size: 77, etag: "k1" }]);
    await L.reconcile(there({})); let s = await L.state();
    ok(s.bytes === 0 && s.checking === 0, "an inventory that listed a known object before its delete doesn't bring it back", s);
    const g = await L.deleting("g", 0, true);
    await L.reconcile(async () => { await L.deleted("g", g); return { etag: "g1", size: 50 }; }); t += 10; await L.reconcile(there({})); s = await L.state();
    ok(s.bytes === 0 && s.checking === 0, "a look answered just before the delete of an object the ledger never knew doesn't count it", s);
    await L.deleted("w", await L.deleting("w", 0, true)); await L.reconcile(there({})); await L.adopt([{ key: "w", size: 50, etag: "w1" }]); t += 10; await L.reconcile(there({})); s = await L.state();
    ok(s.bytes === 0 && s.checking === 0, "nor does an inventory that listed it before the delete, with a reconcile in between", s);
    const id = await L.deleting("u", 0, true); await L.adopt([{ key: "u", size: 50, etag: "u1" }]); await L.undelete("u", id);
    await L.reconcile(there({ u: { etag: "u1", size: 50 } })); s = await L.state();
    ok(s.bytes === 50 && s.checking === 0, "an object an inventory met while prune looked at it is counted", s);
    for (const [last, want] of [["the write", 9], ["the delete", 0]]) {
      L = new LedgerCore(new MemStore(), () => t, 10); await add(L, "l", 5, "l1");
      const w = await L.reserve({ key: "l", bytes: 9, epoch: 0, limits: lim }), d = await L.deleting("l", 0);
      await L.commit({ id: w.id, etag: "l2", size: 9 }); await L.deleted("l", d);
      await L.reconcile(there(want ? { l: { etag: "l2", size: 9 } } : {})); s = await L.state();
      ok(s.bytes === want && s.checking === 0, `a write open when a delete began, ${last} landing last: ${want} bytes`, s);
    }
    L = new LedgerCore(new MemStore(), () => t, 10); await add(L, "m", 3, "m1");
    const a = await L.deleting("m", 0, true); await L.deleting("m", 0, true); await L.deleted("m", a); t += 10; await L.reconcile(there({})); s = await L.state();
    ok(s.bytes === 0 && s.checking === 0 && (await L.reserve({ key: "m", bytes: 1, epoch: 0, limits: lim })).ok, "two deletes, one answer lost: settled after the grace", s);
    // (the object limit lowered, as the byte limit above)
    L = new LedgerCore(new MemStore(), () => t, 10); const big = { bytes: 2 ** 40, objects: 5000 }, small = { bytes: 2 ** 40, objects: 10 };
    const pr = (limits, k) => L.reserve({ key: "repo/index/" + k, bytes: 1, epoch: 0, limits, pruning: true });
    await L.abandon((await pr(big, "a")).id); await L.adopt(Array.from({ length: 5 }, (_, i) => ({ key: "o" + i, size: 1, etag: "e" })));
    for (let i = 0; i < 1500; i++) await add2(L, "n" + i);
    ok((await pr(small, "b")).ok, "after the object limit is lowered below what a volume holds, prune still writes its index");
    async function add2(L, key) { const r = await L.reserve({ key, bytes: 1, epoch: 0, limits: big }); await L.commit({ id: r.id, etag: "e", size: 1 }); }
  }
  {
    // a record's host: a commit that comes after its reservation was settled, and both lengths of claim
    let t = 0; const L = new LedgerCore(new MemStore(), () => t, 10), w = (h) => L.reserve({ key: "bases/r.json", bytes: 2, epoch: 0, limits: lim, bindH: h });
    const a = await w("hostAAAAAAAA"); t = 11; await L.reconcile(async () => null);
    const b = await w("hostBBBBBBBB"); await L.commit({ id: b.id, etag: "b", size: 2, h: "hostBBBBBBBB" });
    await L.commit({ id: a.id, etag: "a", size: 2, h: "hostAAAAAAAA" }, "bases/r.json");
    ok((await w("hostBBBBBBBB")).ok && !(await w("hostAAAAAAAA")).ok, "a commit that comes too late doesn't take the record from its host");
    ok((await w("hostBBBB")).ok && !(await w("hostAAAA")).ok, "the same host's token with the earlier, shorter claim still writes it");
  }
  {
    const L = new LedgerCore(new MemStore(), now, 10);
    const key = "bases/c.json", opts = { key, bytes: 2, epoch: 0, limits: lim };
    await L.adopt([{ key, size: 2, etag: "same" }]);
    const r = await L.reserve({ ...opts, bindH: "abcdefgh" });
    clock += 11;
    await L.reconcile(async () => ({ size: 2, etag: "same" }));
    const other = await L.reserve({ ...opts, bindH: "otherhost123" });
    const same = await L.reserve({ ...opts, bindH: "abcdefghijkl" });
    ok(r.ok && !other.ok && same.ok && (await L.state()).bytes === 2, "identical lost commit binds the writer and accepts its longer claim");
    await L.commit({ id: same.id, etag: "same", size: 2 });
    ok((await L.key(key)).h === "abcdefghijkl", "the upgraded claim persists");
  }
  // ---- admission, commit, abandon, deleted ----
  {
    const L = new LedgerCore(new MemStore(), now);
    const a = await L.reserve({ key: "k/a", bytes: 600, epoch: 0, limits: lim });
    const b = await L.reserve({ key: "k/b", bytes: 600, epoch: 0, limits: lim });
    ok(a.ok && !b.ok && b.why === "bytes", "600 reserved, then 600 more under 1000: refused (outstanding counts)", b);
    await L.abandon(a.id);
    const c = await L.reserve({ key: "k/b", bytes: 600, epoch: 0, limits: lim });
    ok(c.ok, "…released, the second fits");
    await L.commit({ id: c.id, etag: "e1", size: 600 });
    await L.commit({ id: c.id, etag: "e1", size: 600 });
    let s = await L.state();
    ok(s.bytes === 600 && s.objects === 1 && s.open === 0, "a commit counts once, a repeated commit nothing", s);
    const d = await L.reserve({ key: "k/b", bytes: 200, epoch: 0, limits: lim });
    await L.commit({ id: d.id, etag: "e2", size: 200 });
    s = await L.state();
    ok(s.bytes === 200 && s.objects === 1, "an overwrite counts the new size in place of the old", s);
    ok((await L.deleted("k/b")) === 200 && (await L.deleted("k/b")) === null && (await L.state()).bytes === 0, "deleted: uncounted once; the second time, nothing");
    for (const k of ["o1", "o2", "o3"]) { const r = await L.reserve({ key: k, bytes: 1, epoch: 0, limits: lim }); await L.commit({ id: r.id, etag: k, size: 1 }); }
    const e = await L.reserve({ key: "o4", bytes: 1, epoch: 0, limits: lim });
    const f = await L.reserve({ key: "o1", bytes: 1, epoch: 0, limits: lim });
    ok(!e.ok && e.why === "objects" && f.ok, "the object limit: a new key refused at 3, an existing key's overwrite admitted", { e, f });
  }

  // ---- the epoch ----
  {
    const L = new LedgerCore(new MemStore(), now);
    ok((await L.fence()) === 1 && (await L.fence()) === 2, "fence: each call starts the next epoch");
    const r = await L.reserve({ key: "x", bytes: 1, epoch: 1, limits: lim });
    ok(!r.ok && r.why === "epoch" && !(await L.current(1)) && (await L.current(2)), "a token of epoch 1 under epoch 2: no write, not current", r);
  }

  // ---- reconcile ----
  {
    const L = new LedgerCore(new MemStore(), now, 60_000);
    const r1 = await L.reserve({ key: "lost", bytes: 50, epoch: 0, limits: lim });
    const r2 = await L.reserve({ key: "lost", bytes: 50, epoch: 0, limits: lim });
    const r3 = await L.reserve({ key: "never", bytes: 70, epoch: 0, limits: lim });
    const r4 = await L.reserve({ key: "unknown", bytes: 30, epoch: 0, limits: lim });
    ok(r1.ok && r1.deadline === clock + 60_000 - 60_000, "a reservation's deadline: its grace less the margin", r1);
    const look = async (k) => (k === "lost" ? { etag: "L", size: 50 } : k === "never" ? null : "error");
    let rc = await L.reconcile(look);
    ok(rc.remaining === 4 && rc.committed === 0, "inside the grace: nothing settled", rc);
    clock += 120_000;
    rc = await L.reconcile(look);
    const s = await L.state();
    ok(rc.committed === 1 && rc.released === 2 && rc.remaining === 1 && s.bytes === 50 && s.objects === 1 && s.outstanding === 30,
      "after it: the changed object committed once (two reservations on it, one count), the absent one released, the unreadable one kept", { rc, s });
    ok([r2, r3, r4].every((r) => r.ok), "(all four had been admitted)");
  }

  // ---- the pre-review's interleavings ----
  {
    // a commit landing while reconcile looks: the look is stale and isn't used
    const L = new LedgerCore(new MemStore(), now, 60_000);
    const a = await L.reserve({ key: "b", bytes: 500, epoch: 0, limits: lim });
    const b = await L.reserve({ key: "b", bytes: 500, epoch: 0, limits: { bytes: 2000, objects: 3 } });
    clock += 120_000;
    const look = async () => { await L.commit({ id: b.id, etag: "E2", size: 500 }, "b"); return { etag: "E1", size: 10 }; };
    await L.reconcile(look);
    let rec = await L.key("b");
    ok(rec?.etag === "E2" && rec.size === 500, "a commit during reconcile's look wins: the stale look (E1/10) isn't recorded", rec);
    await L.reconcile(async () => ({ etag: "E2", size: 500 }));
    const s = await L.state();
    ok(s.bytes === 500 && s.open === 0 && s.checking === 0, "…and the next pass settles the rest from what's stored", s);
    ok(a.ok, "(admitted)");
  }
  {
    // a write re-creating a key while a delete of it runs: checked against what's stored, never left uncounted
    const L = new LedgerCore(new MemStore(), now, 60_000);
    const w0 = await L.reserve({ key: "X", bytes: 100, epoch: 0, limits: lim });
    await L.commit({ id: w0.id, etag: "x", size: 100 }, "X");
    const w1 = await L.reserve({ key: "X", bytes: 100, epoch: 0, limits: lim });
    await L.deleting("X", 0);
    await L.deleted("X");
    await L.commit({ id: w1.id, etag: "x", size: 100 }, "X");
    ok((await L.state()).checking === 1, "a delete and a write racing on one key: the key is marked to check");
    await L.reconcile(async () => ({ etag: "x", size: 100 }));
    let s = await L.state();
    ok(s.bytes === 100 && s.objects === 1 && s.checking === 0, "…and the object that's there is counted", s);
    // a write whose commit arrives after a delete of its key: settled to what's stored (nothing)
    const w2 = await L.reserve({ key: "Y", bytes: 400, epoch: 0, limits: lim });
    await L.deleting("Y", 0);
    await L.deleted("Y");
    await L.commit({ id: w2.id, etag: "y", size: 400 }, "Y");
    await L.reconcile(async (k) => (k === "Y" ? null : { etag: "x", size: 100 }));
    s = await L.state();
    ok(s.bytes === 100 && s.objects === 1, "a commit arriving after its key was deleted: settled to nothing", s);
    // a delete whose answer never reached the ledger: settled from the mark
    await L.deleting("X", 0);
    await L.reconcile(async () => null);
    s = await L.state();
    clock += 600_000; await L.reconcile(async () => null);
    ok(s.bytes === 0 && s.objects === 0 && (await L.state()).checking === 0, "a delete whose answer was lost: uncounted at the first look, its mark gone after the grace", s);
    // a commit whose reservation was already settled still counts, and is checked
    const w3 = await L.reserve({ key: "Z", bytes: 10, epoch: 0, limits: lim });
    await L.abandon(w3.id);
    await L.commit({ id: w3.id, etag: "z", size: 10 }, "Z");
    s = await L.state();
    ok(s.bytes === 10 && s.checking === 1, "a commit after its reservation was settled: counted, and marked to check", s);
    ok(!(await L.deleting("Z", -1)) || true, "(deleting with a current token)");
    await L.fence();
    ok(!(await L.deleting("Z", 0)), "deleting with a token from before the epoch: refused");
  }

  // ---- exact lengths and the deadline (handler.ts's exactLength) ----
  {
    const { exactLength } = await import("../handler.ts");
    const drain = async (st) => { const r = st.getReader(); for (;;) { const { done } = await r.read(); if (done) return; } };
    const of = (n) => new ReadableStream({ start(c) { c.enqueue(new Uint8Array(n)); c.close(); } });
    for (const [label, sent] of [["longer", 60], ["shorter", 40]]) {
      const e = exactLength(of(sent), 50);
      let err = null;
      try { await drain(e.body); } catch (x) { err = x; }
      ok(err?.code === "IncompleteBody" && e.wrong(), `exactLength: a body ${label} than declared fails`, err?.message);
    }
    const stalled = new ReadableStream({ start() {} });
    const e = exactLength(stalled, 50, Date.now() + 50);
    let err = null;
    try { await drain(e.body); } catch (x) { err = x; }
    ok(err?.code === "RequestTimeout" && e.wrong(), "exactLength: a body still arriving at its deadline is cut off", err?.message);
  }

  // ---- the SQLite form: survives a restart ----
  {
    const root = join(T, "data");
    const A = new FileLedgers(root, now);
    const r = await A.for("sb", "v1").reserve({ key: "vols/v1/p", bytes: 700, epoch: 0, limits: lim });
    ok(r.ok, "Bun: 700 reserved");
    A.close();
    const B2 = new FileLedgers(root, now);
    const s = await B2.for("sb", "v1").state();
    ok(s.outstanding === 700 && s.open === 1, "Bun: after a restart, the open reservation is still there", s);
    let looked = [];
    clock += 20 * 60_000;
    await B2.reconcileAll(async (b, k) => { looked.push(`${b}:${k}`); return null; });
    const s2 = await B2.for("sb", "v1").state();
    ok(looked.join() === "sb:vols/v1/p" && s2.open === 0, "Bun: reconcileAll finds the volume from the database after a restart, and settles it", { looked, s2 });
    B2.close();
  }
  // ---- budgets and records bound to their writer ----
  {
    const { ceilingFrom, K_HEADROOM } = await import("../ledger.ts");
    const L = new LedgerCore(new MemStore(), now);
    ok(ceilingFrom({}) === null && ceilingFrom({ b: 5 }) === 5 && ceilingFrom({ q: 1000 }) === K_HEADROOM * 1000 + 64 * 2 ** 20 && ceilingFrom({ q: 2 ** 40 }) === 4 * 2 ** 40 + Math.ceil(2 ** 40 / 10),
      "B from Q: 4 Q plus the larger of 64 MiB and Q/10; an explicit B wins");
    await L.setBudget({ b: 300, q: 100, l: 70, snapshot: "abcd1234" });
    let r = await L.reserve({ key: "a", bytes: 400, epoch: 0, limits: { bytes: 10_000, objects: 10 } });
    ok(!r.ok && r.why === "bytes", "the volume's B (300) is what admission uses, not the store's default", r);
    let st = await L.state();
    ok(st.budget.q === 100 && st.budget.l === 70 && st.budget.snapshot === "abcd1234" && st.ceiling === 300, "L, Q and B kept apart in the state", st);
    await L.setBudget({ b: null });
    ok((await L.state()).ceiling === 4 * 100 + 64 * 2 ** 20, "B cleared: the ceiling from Q");
    const a = await L.reserve({ key: "bases/c.json", bytes: 1, epoch: 0, limits: lim, bindH: "AAAA" });
    const b = await L.reserve({ key: "bases/c.json", bytes: 1, epoch: 0, limits: lim, bindH: "BBBB" });
    ok(a.ok && !b.ok && b.why === "owner", "a new bases/ record: a second host's write while the first's is open is refused", b);
    await L.commit({ id: a.id, etag: "e", size: 1 }, "bases/c.json");
    const c = await L.reserve({ key: "bases/c.json", bytes: 1, epoch: 0, limits: lim, bindH: "BBBB" });
    const d = await L.reserve({ key: "bases/c.json", bytes: 1, epoch: 0, limits: lim, bindH: null });
    const e = await L.reserve({ key: "bases/c.json", bytes: 1, epoch: 0, limits: lim, bindH: "AAAA" });
    ok(!c.ok && !d.ok && e.ok, "…after it's written: another host and a token with no host refused, its own host admitted", { c, d, e });
  }
  // ---- a token with no host can't write a new, unbound bases/ record (nor one found by the inventory) ----
  {
    const L = new LedgerCore(new MemStore(), now);
    const r = await L.reserve({ key: "bases/new.json", bytes: 1, epoch: 0, limits: lim, bindH: null });
    const st = await L.state();
    ok(!r.ok && r.why === "owner" && st.open === 0 && st.bytes === 0 && st.objects === 0 && (await L.key("bases/new.json")) === null,
      "a new bases/ record written by a token with no host: refused, nothing reserved or recorded", { r, st });
    await L.adopt([{ key: "bases/old.json", etag: "o", size: 3 }]);
    const r2 = await L.reserve({ key: "bases/old.json", bytes: 3, epoch: 0, limits: lim, bindH: null });
    const rec = await L.key("bases/old.json");
    ok(!r2.ok && r2.why === "owner" && rec?.etag === "o" && rec.h === undefined && (await L.state()).open === 0,
      "…nor an unbound one from before the ledger: refused, the record unchanged and still unbound", { r2, rec });
    const h = await L.reserve({ key: "bases/new.json", bytes: 1, epoch: 0, limits: lim, bindH: "AAAA" });
    ok(h.ok, "…while the first write with a host claims it", h);
  }
  // ---- a volume over its ceiling can still shrink; a record with no host is bound by the next hosted write ----
  {
    const L = new LedgerCore(new MemStore(), now);
    const w = await L.reserve({ key: "repo/data/big", bytes: 950, epoch: 0, limits: { bytes: 10_000, objects: 10 } });
    await L.commit({ id: w.id, etag: "b", size: 950 }, "repo/data/big");
    const b0 = await L.reserve({ key: "bases/c.json", bytes: 50, epoch: 0, limits: { bytes: 10_000, objects: 10 } });
    await L.commit({ id: b0.id, etag: "c", size: 50 }, "bases/c.json");
    await L.setBudget({ b: 500 });
    const grow = await L.reserve({ key: "repo/data/more", bytes: 10, epoch: 0, limits: lim });
    const shrink = await L.reserve({ key: "bases/c.json", bytes: 2, epoch: 0, limits: lim, bindH: "AAAA" });
    const lease = await L.reserve({ key: "prune.lock", bytes: 2, epoch: 0, limits: lim, pruning: true });
    const index = await L.reserve({ key: "repo/index/i1", bytes: 100, epoch: 0, limits: { bytes: 1000, objects: 10 }, pruning: true });
    ok(!grow.ok && shrink.ok && lease.ok && index.ok, "over its ceiling (950 > 500): a growing write refused; a shrinking overwrite, prune's lease and its index files admitted", { grow, shrink, lease, index });
    ok(shrink.ok, "…and a bases/ record written with no host was bound by the first hosted write (AAAA)");
    await L.commit({ id: shrink.id, etag: "c2", size: 2 }, "bases/c.json");
    const other = await L.reserve({ key: "bases/c.json", bytes: 2, epoch: 0, limits: lim, bindH: "BBBB" });
    ok(!other.ok && other.why === "owner", "…after which another host can't write it", other);
  }
  // ---- the sequence guard: a look the key changed under is discarded, not applied ----
  {
    const L = new LedgerCore(new MemStore(), now, 60_000);
    const r1 = await L.reserve({ key: "s", bytes: 10, epoch: 0, limits: { bytes: 10_000, objects: 10 } });
    clock += 120_000;
    const r2 = await L.reserve({ key: "s", bytes: 500, epoch: 0, limits: { bytes: 10_000, objects: 10 } });
    const rc = await L.reconcile(async () => { await L.commit({ id: r2.id, etag: "E2", size: 500 }, "s"); return { etag: "E1", size: 10 }; });
    const rec = await L.key("s"), st = await L.state();
    ok(rc.committed === 0 && rc.remaining >= 1 && rec?.etag === "E2" && rec.size === 500 && st.bytes === 500 && st.open === 1,
      "a commit on the key during reconcile's look: the look is discarded (remaining), the commit stands", { rc, rec, st });
    ok(r1.ok, "(the first reservation is still open, for the next pass)");
  }
  {
    const L = new LedgerCore(new MemStore(), now, 60_000);
    const w = await L.reserve({ key: "d", bytes: 100, epoch: 0, limits: { bytes: 10_000, objects: 10 } });
    await L.commit({ id: w.id, etag: "D0", size: 100 }, "d");
    const r1 = await L.reserve({ key: "d", bytes: 100, epoch: 0, limits: { bytes: 10_000, objects: 10 } });
    clock += 120_000;
    const rc = await L.reconcile(async () => { await L.deleted("d"); return { etag: "D1", size: 100 }; });
    const st = await L.state();
    ok(rc.committed === 0 && rc.remaining >= 1 && !(await L.key("d")) && st.bytes === 0, "a delete of the key during reconcile's look: the look is discarded, the delete stands", { rc, st });
    ok(r1.ok, "(admitted)");
  }
  // ---- adopt: counts unknown objects once; a key with a write in flight is checked instead ----
  {
    const L = new LedgerCore(new MemStore(), now);
    const w = await L.reserve({ key: "busy", bytes: 5, epoch: 0, limits: { bytes: 10_000, objects: 10 } });
    const n = await L.adopt([{ key: "a", etag: "a", size: 7 }, { key: "a", etag: "a", size: 7 }, { key: "busy", etag: "b", size: 5 }]);
    const s = await L.state();
    ok(n === 1 && s.bytes === 7 && s.objects === 1 && s.checking === 1 && w.ok, "adopt: an unknown object counted once; one with a write in flight marked to check", { n, s });
  }
  // ---- the count's name and number, and a listing compared with the records ----
  for (const kind of ["memory", "sqlite"]) {
    const db = kind === "sqlite" ? new FileLedgers(null, now) : null, L = db ? db.for("sb", "v") : new LedgerCore(new MemStore(), now), big = { bytes: 1e9, objects: 1e4 }, pre = "vols/v/";
    const none = await L.state();
    await L.setBudget({ b: 1e9 });
    const start = await L.state(), put = async (k, size) => { const r = await L.reserve({ key: pre + k, bytes: size, epoch: 0, limits: big }); await L.commit({ id: r.id, etag: k + size, size }, pre + k); };
    ok(none.line === null && none.n === 0 && !!start.line && start.n === 0, `${kind}: a ledger nobody used has no line; the budget starts one`, [none, start]);
    const r = await L.reserve({ key: pre + "a", bytes: 1, epoch: 0, limits: big }), held = await L.state();
    await L.commit({ id: r.id, etag: "a1", size: 1 }, pre + "a");
    const one = await L.state();
    ok(held.n === 0 && one.n === 1 && one.line === start.line && one.bytes === 1, `${kind}: n rises with the total, not with a write still under way`, [held.n, one.n]);
    for (const [k, s] of [["b", 2], ["ba", 3], ["c", 4], ["d", 5]]) await put(k, s);
    const at = await L.state(), part = (items, more = {}) => L.compare({ line: at.line, n: at.n, prefix: pre, items: items.map(([k, size]) => ({ key: pre + k, size })), last: true, ...more });
    ok((await part([["a", 1], ["b", 2]], { last: false })) === 0 && (await part([["ba", 3], ["c", 4], ["d", 5]], { after: pre + "b" })) === 0 && (await L.state()).checking === 0, `${kind}: a listing that agrees, in two parts: nothing is marked`);
    ok((await part([["a", 1]], { line: "another" })) === null && (await part([["a", 1]], { n: at.n - 1 })) === null && (await L.state()).checking === 0, `${kind}: another ledger's count, or an older one: nothing is compared`);
    // (b has another size, ba is gone, bb isn't known; what's after "c" is for the next part)
    const marked = await part([["a", 1], ["b", 7], ["bb", 9], ["c", 4]], { last: false }), s1 = await L.state();
    ok(marked === 3 && s1.checking === 3 && s1.n === at.n && s1.bytes === at.bytes, `${kind}: another size, a key only the records have, one only the listing has: marked, and nothing counted`, [marked, s1]);
    const there = { a: 1, b: 7, bb: 9, c: 4, d: 5 }, look = async (k) => { const s = there[k.slice(pre.length)]; return s === undefined ? null : { etag: "now" + s, size: s }; };
    if (db) await db.reconcileAll((_b, k) => look(k)); else await L.reconcile(look);
    const s2 = await L.state(), end = await L.compare({ line: s2.line, n: s2.n, prefix: pre, items: Object.entries(there).map(([k, size]) => ({ key: pre + k, size })), last: true });
    ok(s2.bytes === 26 && s2.objects === 5 && s2.checking === 0 && s2.n > at.n && s2.line === at.line && end === 0, `${kind}: …the ledger looks itself, and its total follows`, s2);
    ok((await L.compare({ line: s2.line, n: s2.n, prefix: pre, items: [], last: true })) === 5, `${kind}: an empty listing marks them all, and still counts nothing`, await L.state());
    db?.close();
  }
  // ---- usage: counted with the stored total, by day; copied out whole ----
  {
    const day0 = Date.UTC(2026, 11, 18, 23, 59, 59), was = clock;
    clock = day0;
    const root = join(T, "usage"), many = { bytes: 10_000, objects: 100 };
    let F = new FileLedgers(root, now, 60_000), L = F.for("sb", "vU");
    const put = async (key, size, etag = key) => { const r = await L.reserve({ key, bytes: size, epoch: 0, limits: many, role: "home" }); await L.commit({ id: r.id, etag, size }, key); return r; };
    await put("a", 100);
    clock += 2000;
    await put("b", 50); await put("a", 30, "a2"); await L.deleted("b", undefined, "prune");
    await L.adopt([{ key: "old", etag: "o", size: 7 }]);
    F.close();
    F = new FileLedgers(root, now, 60_000); L = F.for("sb", "vU");
    const d1 = await L.usage("2026-12-18"), d2 = await L.usage("2026-12-19"), s = await L.state();
    ok(d1.A === 1 && d1.bytesAdded === 100 && d1.bytesRemoved === 0 && d2.A === 3 && d2.bytesAdded === 80 && d2.bytesRemoved === 150 && d2.roles.home.A === 2 && d2.roles.prune.bytesRemoved === 50,
      "usage: each write and delete in its UTC day and role, across midnight and a restart", { d1, d2 });
    ok(s.bytes === 37 && d1.bytesAdded + d2.bytesAdded - d2.bytesRemoved + 7 === s.bytes, "usage: what the days add up to is what is stored (an inventoried object is no write)", s);

    // a write whose commit is lost, settled by reconcile, and its commit arriving after all: counted once
    const c = await L.reserve({ key: "c", bytes: 9, epoch: 0, limits: many, role: "home" });
    clock += 61_000;
    await F.reconcileAll(async () => ({ etag: "c", size: 9 }));
    await L.commit({ id: c.id, etag: "c", size: 9 }, "c");
    const d3 = await L.usage("2026-12-19");
    ok(d3.bytesAdded === 89 && d3.bytesRemoved === 150 && d3.A === 4 && d3.roles.home.bytesAdded === 89, "usage: a write settled by reconcile is counted once, in its role", d3);

    // a delete of a key the ledger never knew, and one of nothing at all: requests, no bytes
    const x = await L.deleting("never", 0);
    await L.deleted("never", x, "prune"); await L.deleted("c", await L.deleting("c", 0), "prune"); await L.deleted("c", await L.deleting("c", 0), "prune");
    const d4 = await L.usage("2026-12-19"), s4 = await L.state();
    ok(d4.A === 7 && d4.bytesRemoved === 159 && d4.roles.prune.A === 4 && s4.bytes === 37, "usage: a delete of a key the ledger doesn't know is a request that removed nothing", { d4, s4 });
    const back = await L.reserve({ key: "c", bytes: 9, epoch: 0, limits: many });
    await L.commit({ id: back.id, etag: "c", size: 9 }, "c");

    // a delete that crossed a write, settled by a look: one request each, and the bytes once, whichever came last
    for (const [last, removed] of [["the write", 5], ["the delete", 14]]) {
      const L = new LedgerCore(new MemStore(), () => Date.UTC(2026, 11, 19), 10), put = async (k, size, etag) => { const r = await L.reserve({ key: k, bytes: size, epoch: 0, limits: many }); return () => L.commit({ id: r.id, etag, size }); };
      await (await put("l", 5, "l1"))();
      const w = await put("l", 9, "l2"), d = await L.deleting("l", 0);
      await w(); await L.deleted("l", d, "prune");
      const look = async () => (last === "the write" ? { etag: "l2", size: 9 } : null);
      await L.reconcile(look); await L.reconcile(look);
      const u = await L.usage("2026-12-19"), s = await L.state();
      ok(u.A === 3 && u.roles.prune.A === 1 && u.bytesAdded === 14 && u.bytesRemoved === removed && s.bytes === 14 - removed, `usage: a delete crossing a write, ${last} landing last: counted once`, { u, s });
    }
    {
      const L = new LedgerCore(new MemStore(), () => Date.UTC(2026, 11, 19), 10), id = await L.deleting("u", 0, true);
      await L.adopt([{ key: "u", size: 50, etag: "u1" }]); await L.undelete("u", id);
      await L.reconcile(async () => ({ etag: "u1", size: 50 }));
      ok((await L.state()).bytes === 50 && !(await L.usage("2026-12-19"))?.bytesAdded, "usage: an object an inventory met and a look counted wasn't written that day", await L.usage("2026-12-19"));
    }

    {
      const day = "2026-12-19", at = Date.UTC(2026, 11, 19); let t = at;
      const fresh = () => { t = at; const S = new MemStore(), L = new LedgerCore(S, () => t, 1000);
        return { S, L, open: (key, bytes, role) => L.reserve({ key, bytes, epoch: 0, limits: many, ...(role ? { role } : {}) }) }; };
      // a delete answered while a look that saw the object is on its way
      {
        const { L, open } = fresh(), w = await open("x", 464), d = await L.deleting("x", 0);
        await L.commit({ id: w.id, etag: "x1", size: 464 });
        await L.reconcile(async () => ({ etag: "x1", size: 464 }));
        t += 2000; await L.reconcile(async () => { await L.deleted("x", d); return { etag: "x1", size: 464 }; });
        for (let i = 0; i < 3; i++) await L.reconcile(async () => null);
        const s = await L.state(), u = await L.usage(day);
        ok(s.bytes === 0 && s.objects === 0 && s.checking === 0 && u.bytesRemoved === 464, "a look made before a crossing delete was answered isn't used: nothing stays counted", { s, u });
      }
      // two overwrites, the one that landed last committing first; both orders
      for (const [first, last] of [[100, 10], [10, 100]]) {
        const { L, open } = fresh(), a = await open("b", first), b = await open("b", last);
        await L.commit({ id: a.id, etag: "e" + first, size: first }); await L.commit({ id: b.id, etag: "e" + last, size: last });
        await L.reconcile(async () => ({ etag: "e" + first, size: first })); await L.reconcile(async () => ({ etag: "e" + first, size: first }));
        const u = await L.usage(day), s = await L.state();
        ok(u.bytesAdded === 110 && u.bytesRemoved === last && u.A === 2 && s.bytes === first, `usage: two crossing writes, ${first} bytes landing last: each counted once, and what was replaced`, { u, s });
      }
      // the same past midnight: no day below zero
      {
        const { L, open } = fresh(), a = await open("b", 100), b = await open("b", 10);
        await L.commit({ id: a.id, etag: "a", size: 100 }); await L.commit({ id: b.id, etag: "b", size: 10 });
        t += 86400_000; await L.reconcile(async () => ({ etag: "a", size: 100 }));
        const u = await L.usage(day), v = await L.usage("2026-12-20"), s = await L.state();
        ok(!v && u.bytesAdded === 110 && u.bytesRemoved === 10 && s.bytes === 100, "usage: a correction past midnight is made in the day of the requests", { u, v, s });
      }
      // a delete whose answer is lost is one request; one answered after its mark lapsed isn't counted again
      for (const late of [false, true]) {
        const { L, open } = fresh(), w = await open("k", 5); await L.commit({ id: w.id, etag: "k", size: 5 });
        const d = await L.deleting("k", 0); t += 2000; await L.reconcile(async () => null); if (late) await L.deleted("k", d);
        const u = await L.usage(day), s = await L.state();
        ok(u.A === 2 && u.bytesRemoved === 5 && s.bytes === 0, `usage: a delete whose answer is ${late ? "very late" : "lost"} is one request`, { u, s });
      }
      // a write that arrives after the delete's answer, its object gone
      {
        const { L, open } = fresh(), w = await open("k", 5), d = await L.deleting("k", 0);
        await L.deleted("k", d); await L.commit({ id: w.id, etag: "k", size: 5 }); await L.reconcile(async () => null); t += 2000; await L.reconcile(async () => null);
        const u = await L.usage(day), s = await L.state();
        ok(u.A === 2 && u.bytesAdded === 5 && u.bytesRemoved === 5 && s.bytes === 0 && s.checking === 0, "usage: a commit after the delete that took its object: two requests", { u, s });
      }
      // a create-only write that failed with its answer lost, on an object from before the ledger
      {
        const { L, open } = fresh(); await open("old", 7); t += 2000; await L.reconcile(async () => ({ etag: "o", size: 5000 }));
        const u = await L.usage(day), s = await L.state();
        ok(s.bytes === 5000 && !u?.bytesAdded, "usage: an object from before the ledger isn't counted as the write that found it", { u, s });
      }
      // deletes of keys that never were leave nothing behind
      {
        const { S, L } = fresh(); for (let i = 0; i < 200; i++) await L.deleted("n" + i, await L.deleting("n" + i, 0));
        t += 2000;
        await L.reconcile(async () => null);
        const left = [...(await S.list("")).keys()].filter((k) => /n\d/.test(k));
        ok(left.length === 0 && (await L.usage(day)).A === 200, "deletes of keys that never were leave no rows", left.slice(0, 5));
      }
      // roles are free text
      {
        const { L } = fresh(); for (let i = 0; i < 300; i++) await L.abandon((await L.reserve({ key: "r", bytes: 1, epoch: 0, limits: many, role: i === 0 ? "__proto__" : i === 1 ? "constructor" : "r" + i })).id, true);
        const u = await L.usage(day), sum = Object.values(u.roles).reduce((n, r) => n + r.A, 0);
        ok(u.A === 300 && sum === 300 && Object.keys(u.roles).length <= 65 && u.roles.constructor.A === 1 && !("A" in {}) && !Object.hasOwn(Object, "A"), "usage: a day tells 64 roles apart, the rest as other; no role name reaches a global", { A: u.A, sum, n: Object.keys(u.roles).length });
      }
      // a slow copy landing over a newer one
      {
        const { L } = fresh(), one = { bytesAdded: 0, bytesRemoved: 0, A: 0, B: 5, roles: {} }; await L.count({ [day]: one }); await L.usage(day, null);
        const slow = structuredClone(await L.usageRecord(day)); await L.count({ [day]: one }); await L.copied(day, await L.usageRecord(day));
        const none = (await L.uncopied()).length, r = await L.copied(day, slow);
        ok(none === 0 && r === false && (await L.uncopied()).join() === day, "usage: a slow copy that lands over a newer one is copied again", { none, r });
      }
    }

    {
      // a delete taken back must not take the check another one left
      const L = new LedgerCore(new MemStore(), () => Date.UTC(2026, 11, 19), 600_000), open = (bytes) => L.reserve({ key: "k", bytes, epoch: 0, limits: many });
      const a = await open(5); await L.commit({ id: a.id, etag: "a", size: 5 });
      const w = await open(9), d1 = await L.deleting("k", 0), d2 = await L.deleting("k", 0);
      await L.deleted("k", d2); await L.undelete("k", d1); await L.commit({ id: w.id, etag: "w", size: 9 });
      await L.reconcile(async () => null); const s = await L.state();
      ok(s.bytes === 0 && s.objects === 0, "a write that a delete took, with another delete taken back: uncounted", s);
    }
    {
      // the Durable Object over a storage in memory: an alarm that was dropped is set again by the next call
      const { plugin } = await import("bun");
      plugin({ name: "workers", setup(b) { b.module("cloudflare:workers", () => ({ loader: "object", exports: { DurableObject: class { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } } })); } });
      const { VolumeLedger } = await import("../ledger-do.ts");
      const m = new Map(); let alarm = null;
      const storage = { get: async (k) => structuredClone(m.get(k)), put: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async (k) => m.delete(k),
        list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1))), getAlarm: async () => alarm, setAlarm: async (t) => { alarm = t; } };
      const o = new VolumeLedger({ storage }, {}), write = async (k) => { const r = await o.reserve({ bucket: "sb", key: "vols/v/" + k, bytes: 1, epoch: 0, limits: many }); return () => o.commit({ id: r.id, etag: k, size: 1 }); };
      await (await write("a"))(); const set = alarm, late = await write("b"); alarm = null;
      await late();
      ok(set !== null && alarm !== null && alarm <= set && m.has("copyAt") && m.has("settleAt"), "a job is due and its alarm was dropped: the next call sets it again, for the same time", { set, alarm });
    }
    // the same request counted once however its answer and the looks cross, and in its role
    {
      let t = Date.UTC(2026, 11, 19); const day = "2026-12-19";
      const fresh = () => { t = Date.UTC(2026, 11, 19); const L = new LedgerCore(new MemStore(), () => t, 1000); return { L, open: (bytes) => L.reserve({ key: "k", bytes, epoch: 0, limits: many, role: "r" }) }; };
      const is = (u, A, added, removed) => [u, u.roles.r].every((x) => x.A === A && x.bytesAdded === added && x.bytesRemoved === removed);
      { const { L, open } = fresh(); await open(7); t += 999; const b = await open(10); t += 1; await L.reconcile(async () => ({ etag: "b", size: 10 })); await L.commit({ id: b.id, etag: "b", size: 10 }); await L.reconcile(async () => ({ etag: "b", size: 10 }));
        const u = await L.usage(day), s = await L.state(); ok(is(u, 1, 10, 0) && s.bytes === 10, "usage: a lapsed write that never landed isn't credited with the one after it", { u, s }); }
      { const { L, open } = fresh(), a = await open(10), b = await open(100); await L.commit({ id: b.id, etag: "b", size: 100 }); await L.commit({ id: a.id, etag: "a", size: 10 }); await L.reconcile(async () => ({ etag: "b", size: 100 }));
        const u = await L.usage(day); ok(is(u, 2, 110, 10), "usage: a correction is made in the role too", u); }
      { const { L, open } = fresh(), w = await open(5), d = await L.deleting("k", 0); await L.commit({ id: w.id, etag: "w", size: 5 }); await L.deleted("k", d, "r"); await L.reconcile(async () => null);
        const u = await L.usage(day); ok(is(u, 2, 5, 5), "usage: …and so is what a crossing delete took", u); }
      // a delete marked by a version before this one was counted there: settled here, before its mark lapses or after, it counts nothing
      { let t2 = Date.UTC(2026, 11, 22, 12); const st = new MemStore(), L = new LedgerCore(st, () => t2, 1000);
        await st.put("k:k", { size: 4, etag: "a" }); await st.put("q:k", 1); await st.put("meta", { ...(await L.state()), bytes: 4, objects: 1, nextId: 3 }); await st.put("d:k\n2", { at: t2, seq: 1 }); await st.put("c:k", -2);
        for (let i = 0; i < 4; i++) { await L.reconcile(async () => null); t2 += 600; }
        const s = await L.state(), u = await L.usage("2026-12-22"); ok(s.bytes === 0 && s.objects === 0 && s.checking === 0 && u === null, "usage: a delete counted by an earlier version isn't counted again when its answer is lost", { s, u }); }
      // …and so is an overwrite that only a look can tell the order of
      { const st = new MemStore(), L = new LedgerCore(st, () => Date.UTC(2026, 11, 22, 12), 1000);
        await st.put("k:k", { size: 4, etag: "a" }); await st.put("q:k", 2); await st.put("meta", { ...(await L.state()), bytes: 4, objects: 1, nextId: 3 }); await st.put("c:k", 2);
        await L.reconcile(async () => ({ etag: "b", size: 10 })); const s = await L.state(), u = await L.usage("2026-12-22");
        ok(s.bytes === 10 && s.checking === 0 && u === null, "usage: writes that crossed under an earlier version are settled in the total, and not counted again", { s, u }); }
      // a write whose answer is lost, met first by the look for another that never landed, is still counted in its role
      { let t2 = Date.UTC(2026, 11, 22, 12); const L = new LedgerCore(new MemStore(), () => t2, 1000), see = async () => ({ etag: "b", size: 7 }), w = (bytes) => L.reserve({ key: "k", bytes, epoch: 0, limits: lim, role: "r" });
        await w(5); t2 += 500; await w(7); t2 += 600; await L.reconcile(see); t2 += 600; await L.reconcile(see); await L.reconcile(see);
        const u = await L.usage("2026-12-22"); ok(u.A === 1 && u.bytesAdded === 7 && u.bytesRemoved === 0 && u.roles.r?.A === 1 && u.roles.r.bytesAdded === 7, "usage: a write found by the look for another one is counted in its own turn, in its role", u); }
      // many writes crossing: what is kept about them stays small, and the bytes still add up
      { const st = new MemStore(), L = new LedgerCore(st, () => Date.UTC(2026, 11, 22, 12), 1000), ids = []; for (let i = 1; i <= 80; i++) ids.push((await L.reserve({ key: "k", bytes: i, epoch: 0, limits: { bytes: 1e6, objects: 10 } })).id);
        for (let i = 1; i <= 80; i++) await L.commit({ id: ids[i - 1], etag: "e" + i, size: i });
        const kept = (await st.get("x:k")).ev.length; await L.reconcile(async () => ({ etag: "e60", size: 60 })); const s = await L.state(), u = await L.usage("2026-12-22");
        ok(kept <= 32 && s.bytes === 60 && u.A === 80 && u.bytesAdded === 3240 && u.bytesRemoved === 3180 && (await st.get("x:k")) === undefined, "usage: 80 writes crossing on a key keep at most 32 entries, and are counted right", { kept, s, u }); }
      // …and of those dropped, one that landed last is told from a write whose answer is lost
      for (const ghost of [false, true]) {
        let t2 = Date.UTC(2026, 11, 22, 12); const L = new LedgerCore(new MemStore(), () => t2, 1000), lims = { bytes: 1e6, objects: 10 }, ids = [], size = (i) => (ghost ? 3 + i : 100 - i);
        if (ghost) await L.reserve({ key: "k", bytes: 3, epoch: 0, limits: lims, role: "ghost" });
        for (let i = 0; i < 40; i++) ids.push((await L.reserve({ key: "k", bytes: size(i), epoch: 0, limits: lims, role: "r" })).id);
        for (let i = 0; i < 40; i++) await L.commit({ id: ids[i], etag: "e" + i, size: size(i) });
        for (let i = 0; i < 2; i++) { t2 += 1100; await L.reconcile(async () => ({ etag: "e0", size: size(0) })); }
        const u = await L.usage("2026-12-22"); ok(u.A === 40 && u.bytesAdded === (ghost ? 900 : 3220) && u.bytesRemoved === (ghost ? 897 : 3120) && !u.roles.ghost, `usage: of 40 crossing writes the first landed last${ghost ? ", and a write never sent has its length" : ""}: each is counted once`, u);
      }
      // a delete answered after its mark lapsed, and after a newer write was counted, took what was there before that write
      { const { L, open } = fresh(), a = await open(4); await L.commit({ id: a.id, etag: "a", size: 4 }); const d = await L.deleting("k", 0); t += 1100; await L.reconcile(async () => null); const w = await open(5); await L.commit({ id: w.id, etag: "w", size: 5 });
        await L.deleted("k", d, "r"); await L.reconcile(async () => ({ etag: "w", size: 5 })); const u = await L.usage(day), s = await L.state(); ok(u.A === 3 && u.bytesAdded === 9 && u.bytesRemoved === 4 && s.bytes === 5 && s.checking === 0, "usage: a delete answered late, after a newer write, removes only what it took", { u, s }); }
      // a write that crossed a delete, over an object: the delete landed first, and is the one that removed it
      { const { L } = fresh(), w = (bytes, role) => L.reserve({ key: "k", bytes, epoch: 0, limits: many, role }); await L.commit({ id: (await w(3, "o")).id, etag: "o", size: 3 }); const a = await w(5, "a"), d = await L.deleting("k", 0);
        await L.commit({ id: a.id, etag: "a", size: 5 }); await L.deleted("k", d, "d"); await L.reconcile(async () => ({ etag: "a", size: 5 })); const u = await L.usage(day); ok(u.bytesAdded === 8 && u.bytesRemoved === 3 && u.roles.d.bytesRemoved === 3 && u.roles.a.bytesRemoved === 0, "usage: a delete that landed before the write it crossed is charged with the object that was there", u); }
      // two deletes on a key with nothing left, one answered, the other never sent
      { const st = new MemStore(), L = new LedgerCore(st, () => 5e12, 1000), a = await L.reserve({ key: "k", bytes: 5, epoch: 0, limits: lim }); await L.commit({ id: a.id, etag: "a", size: 5 }); await L.deleted("k", await L.deleting("k", 0));
        const d1 = await L.deleting("k", 0), d2 = await L.deleting("k", 0); await L.deleted("k", d2); await L.undelete("k", d1); await L.reconcile(async () => null); const s = await L.state(); ok((await st.list("x:")).size === 0 && s.checking === 0, "a delete taken back leaves nothing behind of another that crossed it", s); }
      // requests begun under an earlier version are counted by it, also when they are answered here and cross newer ones
      { const run = async (steps, look) => { let t2 = Date.UTC(2026, 11, 22, 12); const st = new MemStore(), L = new LedgerCore(st, () => t2, 1000), id = {};
          for (const [what, n, size, by] of steps) {
            if (what === "put") { const r = await L.reserve({ key: "k", bytes: size, epoch: 0, limits: many, role: by }); id[n] = r.id; if (by === "old") { const { u: _u, ...o } = await st.get("r:" + r.id); await st.put("r:" + r.id, o); } }
            else if (what === "del") { id[n] = await L.deleting("k", 0); if (by === "old") { const { u: _u, ...o } = await st.get("d:k\n" + id[n]); await st.put("d:k\n" + id[n], o); await st.put("c:k", -id[n]); } }
            else if (what === "seq") await st.put("q:k", 9);
            else if (what === "wait") { t2 += size; await L.reconcile(async () => look); }
            else if (what === "did") await L.commit({ id: id[n], etag: n, size });
            else await L.deleted("k", id[n], by);
          }
          await L.reconcile(async () => look); const s = await L.state(), u = (await L.usage("2026-12-22")) ?? { A: 0, bytesAdded: 0, bytesRemoved: 0 }; return [u.A, u.bytesAdded, u.bytesRemoved, s.bytes, s.checking, (await st.list("x:")).size].join(); };
        const AB = [["put", "A", 10, "old"], ["put", "B", 100, "new"]], a = ["did", "A", 10], b = ["did", "B", 100], at = (etag, size) => ({ etag, size });
        const got = [await run([...AB, b, a], at("B", 100)), await run([...AB, a, b], at("A", 10)), await run([["put", "A", 10, "old"], ["put", "B", 100, "old"], a, b], at("A", 10)),
          await run([["put", "A", 5, "old"], ["del", "D", 0, "old"], ["did", "A", 5], ["gone", "D", 0, "old"]], null), await run([["put", "A", 4, "old"], ["did", "A", 4], ["del", "D", 0, "old"], ["gone", "D", 0, "old"]], null),
          // (answered there, before the upgrade, with its delete still out)
          await run([["put", "A", 5, "old"], ["did", "A", 5], ["del", "D", 0, "old"], ["seq"], ["gone", "D", 0, "old"]], at("A", 5)),
          // (no answer: met by a look, in its own turn or in another's)
          await run([["put", "A", 10, "old"], ["put", "B", 100, "old"], a, ["wait", "", 1100]], at("B", 100)),
          await run([["put", "A", 5, "old"], ["wait", "", 500], ["put", "B", 7, "old"], ["put", "C", 1, "old"], ["did", "C", 1], ["wait", "", 600], ["wait", "", 600]], at("B", 7))];
        const want = ["1,100,10,100,0,0", "1,100,0,10,0,0", "0,0,0,10,0,0", "0,0,0,0,0,0", "0,0,0,0,0,0", "0,0,0,5,0,0", "0,0,0,100,0,0", "0,0,0,7,0,0"]; ok(got.join(" ") === want.join(" "), "usage: requests begun under an earlier version aren't counted when they are answered here, and newer ones that cross them are", got); }
      // two crossing writes of one length, and a look finds one of them: it can't say whose. Its late answer does
      { const { L } = fresh(), res = (role) => L.reserve({ key: "k", bytes: 5, epoch: 0, limits: many, role }), a = await res("a"); t += 600; const b = await res("b"); t += 500; const at = async () => ({ etag: "a", size: 5 }); await L.reconcile(at);
        await L.commit({ id: a.id, etag: "a", size: 5, role: "a" }, "k"); await L.abandon(b.id); await L.reconcile(at); const u = await L.usage(day), s = await L.state();
        ok(u.roles.a?.bytesAdded === 5 && u.roles.a.A === 1 && u.bytesAdded === 5 && u.bytesRemoved === 0 && s.bytes === 5 && s.checking === 0, "usage: a write found by a look that couldn't say whose it was is counted in its role when its answer comes", { u, s }); }
      // the object that was there before two writes crossed is found again, of one's length: it isn't that one's
      { const { L } = fresh(), res = (bytes, role) => L.reserve({ key: "k", bytes, epoch: 0, limits: many, role }), o = await res(5, "o"); await L.commit({ id: o.id, etag: "o", size: 5 });
        await res(5, "a"); const b = await res(7, "b"); await L.commit({ id: b.id, etag: "b", size: 7 }); t += 1100; for (let i = 0; i < 2; i++) await L.reconcile(async () => ({ etag: "o", size: 5 }));
        const u = await L.usage(day), s = await L.state(); ok(!u.roles.a && u.A === 2 && u.bytesAdded - u.bytesRemoved === 5 && s.bytes === 5 && s.checking === 0, "usage: an object from before two crossing writes isn't counted as the one of its length", { u, s }); }
      // a crossing that nobody has looked at yet doesn't hide the write after it, whose answer is lost
      { const { L, open } = fresh(), a = await open(4), b = await open(5); await L.commit({ id: a.id, etag: "a", size: 4 }); await L.commit({ id: b.id, etag: "b", size: 5 }); await open(7); t += 1000; for (let i = 0; i < 2; i++) await L.reconcile(async () => ({ etag: "c", size: 7 }));
        const u = await L.usage(day); ok(is(u, 3, 16, 9), "usage: a write whose answer is lost, after two that crossed: counted, in its role", u); }
      // two roles: each is charged with what it replaced in the order they landed, in the day of the request
      for (const [n, days] of [[0, 0], [0, 1], [64, 0]]) {
        const { L } = fresh(), res = (bytes, role) => L.reserve({ key: "k", bytes, epoch: 0, limits: many, role });
        const reads = {}; for (let i = 0; i < n; i++) reads["x" + i] = { bytesAdded: 0, bytesRemoved: 0, A: 0, B: 1 }; if (n) await L.count({ [day]: { bytesAdded: 0, bytesRemoved: 0, A: 0, B: n, roles: reads } });
        const a = await res(10, "a"), b = await res(100, "b"); await L.commit({ id: b.id, etag: "b", size: 100 }); await L.commit({ id: a.id, etag: "a", size: 10 }); t += days * 86400_000; await L.reconcile(async () => ({ etag: "b", size: 100 }));
        const u = await L.usage(day), x = n ? u.roles.other : u.roles.b, y = days ? await L.usage("2026-12-20") : null;
        ok(u.A === 2 && u.bytesAdded === 110 && u.bytesRemoved === 10 && x.bytesRemoved === 10 && (n ? x.bytesAdded === 110 : u.roles.a.bytesRemoved === 0) && !y?.bytesAdded && !y?.bytesRemoved, `usage: two roles' writes that crossed${n ? ", past 64 roles" : ""}${days ? ", settled the day after" : ""}: the later one is charged`, { u, y });
      }
      { const { L } = fresh(), w = await L.reserve({ key: "k", bytes: 5, epoch: 0, limits: many, role: "w" }), d = await L.deleting("k", 0); await L.deleted("k", d, "d"); await L.commit({ id: w.id, etag: "w", size: 5 }); await L.reconcile(async () => null); t += 2000; await L.reconcile(async () => null);
        const u = await L.usage(day), s = await L.state(); ok(u.roles.d.bytesRemoved === 5 && u.roles.w.bytesRemoved === 0 && u.A === 2 && s.checking === 0, "usage: a delete answered before the write it took is charged with it", { u, s }); }
      { const { L, open } = fresh(), w = await open(4); await L.commit({ id: w.id, etag: "w", size: 4 }); t += 500; await L.deleting("k", 0); t += 501; await L.reconcile(async () => null); const r = await L.reconcile(async () => null); t += 500; await L.reconcile(async () => null);
        const u = await L.usage(day); ok(r.remaining > 0 && u.A === 2 && u.bytesRemoved === 4, "usage: a delete whose answer is lost is a request, though a look came before its mark lapsed", { u, r }); }
    }
    // random interleavings of writes, deletes, their answers (some lost) and looks, against a model of the store
    {
      const FUZZ = Number(process.env.LEDGER_FUZZ ?? 1500), bad = [];
      for (let seed = 1; seed <= FUZZ && bad.length < 3; seed++) {
        let x = seed * 2654435761 >>> 0, t = Date.UTC(2026, 11, 19), etag = 0, sent = 0, lost = 0, added = 0, who = 0, looking = null, rec = null;
        const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
        const role = () => "r" + (who = rnd(3)), is = {}, per = { k0: 0, k1: 0 };
        const did = (o) => { const x = (is[o.r] ??= { A: 0, bytesAdded: 0, bytesRemoved: 0 }); per[o.k]++; x.A++; x.bytesAdded += o.put ? o.size : 0; x.bytesRemoved += there.get(o.k)?.size ?? 0; };
        const st = new MemStore(), L = new LedgerCore(st, () => t, 600_000), there = new Map(), ops = [], trace = [], old = rnd(2) === 0, alike = rnd(4) === 0, settle = () => new Promise((r) => setImmediate(r));
        // (the answer to a look is what was there when it was asked, given some steps later)
        const look = (k) => new Promise((r) => { const v = rnd(8) === 0 ? "error" : there.get(k) ?? null; looking = () => { looking = null; r(v); }; });
        // (alike: equal contents have equal etags, as in S3, and some are empty. Whose write is stored can't always be told then)
        // (half of them start with objects from before the ledger, which inventories count: listed now, adopted some steps later)
        if (old) for (const k of ["k0", "k1"]) if (rnd(3)) there.set(k, { etag: "old" + k, size: 100 });
        let listed = null;
        for (let i = 0; i < 24; i++) {
          if (old && rnd(4) === 0) { trace.push(listed ? "adopt" : "list"); if (listed) await L.adopt(listed); listed = listed ? null : [...there].map(([key, o]) => ({ key, ...o })); }
          const what = rnd(6), k = "k" + rnd(2);
          if (what === 0) { const size = (alike ? 0 : 1) + rnd(3) * 7, r = await L.reserve({ key: k, bytes: size, epoch: 0, limits: many, role: role() }); if (r.ok) { ops.push({ put: r.id, k, size, r: "r" + who }); trace.push(`put${r.id} ${k} ${size}`); } }
          else if (what === 1) { const id = await L.deleting(k, 0, rnd(2) === 0); if (typeof id === "number") { role(); ops.push({ del: id, k, r: "r" + who }); trace.push(`del${id} ${k}`); } }
          else if (what === 2 && !rec) { trace.push("look"); rec = L.reconcile(look).then(() => { rec = null; }); await settle(); }
          else if (what === 3 && looking) { trace.push("looked"); looking(); await settle(); }
          else if (ops.length) {
            const n = rnd(ops.length), o = ops[n];
            // (a write given up before it was sent, its reservation left to lapse)
            if (o.put && !o.landed && rnd(6) === 0) { ops.splice(n, 1); trace.push("drop" + o.put); }
            else if (o.del && !o.landed && rnd(6) === 0) { ops.splice(n, 1); trace.push("undelete" + o.del); await L.undelete(o.k, o.del); }
            else if (!o.landed) { o.landed = true; did(o); sent++; if (o.put) added += o.size; trace.push("land" + (o.put ?? o.del)); if (o.put) { o.etag = alike ? "s" + o.size : "e" + ++etag; there.set(o.k, { etag: o.etag, size: o.size }); } else there.delete(o.k); }
            else { ops.splice(n, 1); if (rnd(5) === 0) { lost++; trace.push("lose" + (o.put ?? o.del)); } else { trace.push("answer" + (o.put ?? o.del)); if (o.put) await L.commit({ id: o.put, etag: o.etag, size: o.size }, o.k); else await L.deleted(o.k, o.del, o.r); } }
          }
          // (time passes the grace only when nothing sent is still on its way, as the deadlines ensure)
          if (rnd(8) === 0 && ops.every((o) => o.landed)) { lost += ops.length; listed = null; t += 601_000; trace.push("grace"); }
        }
        while (rec) { looking?.(); await settle(); }
        lost += ops.length; for (const o of ops) if (!o.landed) { if (o.put) await L.abandon(o.put); else await L.undelete(o.k, o.del); }
        if (listed) await L.adopt(listed);
        if (old) await L.adopt([...there].map(([key, o]) => ({ key, ...o })));
        for (let i = 0; i < 3; i++) { t += 601_000; await L.reconcile(async (k) => there.get(k) ?? null); }
        const s = await L.state(), u = (await L.usage("2026-12-19")) ?? { A: 0, bytesAdded: 0, bytesRemoved: 0, roles: {} }, bytes = [...there.values()].reduce((n, o) => n + o.size, 0);
        if (s.bytes !== bytes || s.objects !== there.size || s.open + s.checking > 0 || (await st.list("x:")).size > 0 || (!old && u.bytesAdded - u.bytesRemoved !== bytes) || u.A > sent || (!lost && (u.A !== sent || (!old && (u.bytesAdded !== added || (!alike && ["A", "bytesAdded", "bytesRemoved"].some((f) => ["r0", "r1", "r2"].some((n) => (f !== "bytesRemoved" || (per.k0 < 3 && per.k1 < 3)) && (u.roles[n]?.[f] ?? 0) !== (is[n]?.[f] ?? 0)) || Object.values(u.roles).reduce((n, x) => n + x[f], 0) !== u[f]))))))) bad.push({ seed, bytes, added, s, u, is, sent, lost, trace: trace.join(", ") });
      }
      ok(bad.length === 0, `${FUZZ} random interleavings: the ledger ends at what is stored, the day adds up to it, and each request is counted once`, bad[0]);
    }

    // records from before the ledger kept usage: added once, whatever fails around it
    const before = { bytesAdded: 1000, bytesRemoved: 0, A: 5, B: 6, roles: { home: { bytesAdded: 1000, bytesRemoved: 0, A: 5, B: 6 } } };
    const R2 = new Map([["2026-12-18", before]]);
    let fail = true;
    const copy = () => F.copyUsageAll(async (_b, _v, n) => R2.get(n) ?? null, async (_b, _v, n, x) => { R2.set(n, structuredClone(x)); if (fail) throw new Error("the answer was lost"); });
    await copy(); await copy(); fail = false; await copy();
    const r1 = R2.get("2026-12-18"), t = R2.get("total");
    ok(r1.bytesAdded === 1100 && r1.A === 6 && r1.B === 6 && r1.roles.home.A === 6 && !("seeded" in r1), "usage: an older day record is added once, though two copies landed with their answers lost", r1);
    ok(t.bytes === 46 && t.objects === 3, "usage: the total copied is the ledger's", t);
    F.close();

    // a change while a record is being copied: it's left to copy again
    const M = new LedgerCore(new MemStore(), now);
    await M.count({ "2026-12-19": { bytesAdded: 0, bytesRemoved: 0, A: 0, B: 1, roles: {} } });
    let copies = 0, last;
    const w = async (_n, x) => { copies++; last = x; if (copies === 1) await M.count({ "2026-12-19": { bytesAdded: 0, bytesRemoved: 0, A: 0, B: 2, roles: {} } }); };
    const left = [await copyUsage(M, async () => null, w), await copyUsage(M, async () => null, w), await copyUsage(M, async () => null, w)];
    ok(left.join() === "1,0,0" && copies === 2 && last.B === 3, "usage: a record that changes while it's copied is copied again, then no more", { left, copies, last });
    clock = was;
  }
} finally {
  rmSync(T, { recursive: true, force: true });
}
console.log(failures ? `${failures} FAILED, ${passes} passed` : `all ${passes} passed`);
process.exit(failures ? 1 : 0);
