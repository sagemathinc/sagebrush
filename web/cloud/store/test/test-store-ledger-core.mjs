// ci: web-sync.13 order=62 runner=bun
// The volume ledger's core (ledger.ts) and its Bun form (ledger-disk.ts), without Workers: admission against stored plus
// outstanding bytes; commit, abandon and deleted each counting exactly once; the epoch; reconcile's three outcomes
// (an object that changed, none, an error looking) and its grace; the state kept in a file that survives a restart;
// a call whose state can't be saved changes nothing.
//   bun web/cloud/store/test/test-store-ledger-core.mjs
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LedgerCore, MemStore } from "../ledger.ts";
import { FileLedgers } from "../ledger-disk.ts";

let failures = 0, passes = 0;
const ok = (c, m, d) => {
  console.log((c ? "ok   " : "FAIL ") + m + (!c && d !== undefined ? "  " + JSON.stringify(d).slice(0, 400) : ""));
  if (c) passes++;
  else failures++;
};
const T = mkdtempSync(join(tmpdir(), "sbstore-lc-"));
let clock = 1_000_000;
const now = () => clock;
const lim = { bytes: 1000, objects: 3 };

try {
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
    const L = new LedgerCore(new MemStore(), now);
    const r1 = await L.reserve({ key: "lost", bytes: 50, epoch: 0, limits: lim });
    const r2 = await L.reserve({ key: "lost", bytes: 50, epoch: 0, limits: lim });
    const r3 = await L.reserve({ key: "never", bytes: 70, epoch: 0, limits: lim });
    const r4 = await L.reserve({ key: "unknown", bytes: 30, epoch: 0, limits: lim });
    const look = async (k) => (k === "lost" ? { etag: "L", size: 50 } : k === "never" ? null : "error");
    let rc = await L.reconcile(look, 60_000);
    ok(rc.remaining === 4 && rc.committed === 0, "inside the grace: nothing settled", rc);
    clock += 120_000;
    rc = await L.reconcile(look, 60_000);
    const s = await L.state();
    ok(rc.committed === 1 && rc.released === 2 && rc.remaining === 1 && s.bytes === 50 && s.objects === 1 && s.outstanding === 30,
      "after it: the changed object committed once (two reservations on it, one count), the absent one released, the unreadable one kept", { rc, s });
    ok([r1, r2, r3, r4].every((r) => r.ok), "(all four had been admitted)");
  }

  // ---- the file form: survives a restart; a failed save changes nothing ----
  {
    const root = join(T, "data");
    const A = new FileLedgers(root, now).for("sb", "v1");
    const r = await A.reserve({ key: "vols/v1/p", bytes: 700, epoch: 0, limits: lim });
    ok(r.ok, "Bun: 700 reserved and saved");
    const B2 = new FileLedgers(root, now).for("sb", "v1");
    const s = await B2.state();
    ok(s.outstanding === 700 && s.open === 1, "Bun: after a restart, the open reservation is still there", s);
    const ro = join(T, "ro");
    const C = new FileLedgers(ro, now);
    const c1 = C.for("sb", "v2");
    await c1.fence();
    chmodSync(join(ro, "ledger", "sb"), 0o500);
    let threw = false;
    try { await c1.fence(); } catch { threw = true; }
    chmodSync(join(ro, "ledger", "sb"), 0o700);
    ok(threw && (await c1.state()).epoch === 1, "Bun: a call whose state can't be saved fails and changes nothing (epoch still 1)", await c1.state());
  }
} finally {
  rmSync(T, { recursive: true, force: true });
}
console.log(failures ? `${failures} FAILED, ${passes} passed` : `all ${passes} passed`);
process.exit(failures ? 1 : 0);
