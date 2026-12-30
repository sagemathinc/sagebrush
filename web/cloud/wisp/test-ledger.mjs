// ci: web-sync.11 order=72
// The relay's ledger (ledger.mjs): its limits over several instances at once, what a lost, repeated or late message does,
// an instance that is gone, the shares of the site licences, the days; and a long random run, against what was really used.
//   node web/cloud/wisp/test-ledger.mjs
import { DatabaseSync } from "node:sqlite";
import { ledger } from "./ledger.mjs";

let failures = 0, checks = 0;
const ok = (c, what, detail) => { checks++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 300)); } };
const same = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), what, { got, want });

const T0 = Date.UTC(2027, 0, 5, 12), LIMITS = { connections: 8, perAccount: 3, perShare: 2, shares: 4, bytesPerAccount: 1000, bytesPerDay: 5000, portion: 100, leaseMs: 90_000 };
function make(limits = {}, db = new DatabaseSync(":memory:")) {
  const x = { t: T0, db };
  const sql = (q, ...v) => db.prepare(q).all(...v).map((r) => ({ ...r }));
  const atomic = (f) => { db.exec("BEGIN"); try { const r = f(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; } };
  x.sql = sql;
  x.l = ledger({ sql, atomic, limits: { ...LIMITS, ...limits }, now: () => x.t });
  const n = {};
  /** an instance's next message */
  x.tell = (relay, hold = [], end = [], boot = 1) => x.l.tell({ relay, boot, n: (n[relay + boot] = (n[relay + boot] ?? 0) + 1), hold, end });
  return x;
}
const h = (place, account = place, used = 0, share = null) => ({ place, account, share, used });
const why = (r, place) => r.hold[place].no ?? r.hold[place].may;

// ---- places, over two instances
{
  const x = make();
  same([why(x.tell("a", [h("a1", "ann")]), "a1"), why(x.tell("b", [h("b1", "ann"), h("b2", "ann")]), "b2")], [100, 100], "1a an account's places in two instances, each with a portion");
  same(why(x.tell("a", [h("a2", "ann")]), "a2"), "connections", "1a ...and one too many for the account, in whichever");
  x.tell("b", [], [{ place: "b2", used: 0 }]);
  same(why(x.tell("a", [h("a2", "ann")]), "a2"), 100, "1a ...until one of them has closed");
  same(why(x.tell("b", ["c", "d", "e", "f", "g"].map((p) => h(p))), "g"), 100, "1b eight in all");
  same(why(x.tell("a", [h("one-more")]), "one-more"), "full", "1b ...and no ninth");
  same(why(x.tell("b", [h("a1", "ann")]), "a1"), "another's place", "1c another instance's place");
  same(why(x.tell("a", [h("a1", "bob")]), "a1"), "another's place", "1c another account's");
  same(x.l.look().connections, 8, "1d how many are open");
}
// ---- the site licences' share
{
  const x = make();
  const r = x.tell("a", [h("s1", "s1", 0, "one"), h("s2", "s2", 0, "one"), h("s3", "s3", 0, "one"), h("t1", "t1", 0, "two"), h("t2", "t2", 0, "two"), h("u1", "u1", 0, "three")]);
  same(["s1", "s2", "s3", "t1", "t2", "u1"].map((p) => why(r, p)), [100, 100, "full for this share", 100, 100, "full for this share"], "2a two for one licence, four for all of them");
  same(["p1", "p2", "p3", "p4"].map((p) => why(x.tell("b", [h(p)]), p)), [100, 100, 100, 100], "2a ...and the other half is there for those who pay");
  same(why(x.tell("b", [h("p5")]), "p5"), "full", "2a ...to the last");
  x.tell("b", [], [{ place: "p1", used: 0 }]);
  same(why(x.tell("a", [h("s3", "s3", 0, "one")]), "s3"), "full for this share", "2b a place of theirs that is free isn't a licence's");
  same(why(x.tell("a", [h("s1", "s1", 5, null)]), "s1"), 105, "2c one that pays itself now: it goes on");
  same(why(x.tell("a", [h("s3", "s3", 0, "one")]), "s3"), 100, "2c ...and its place is the licence's again");
}
// ---- the bytes
{
  const x = make();
  same(why(x.tell("a", [h("a1", "ann", 60)]), "a1"), 160, "3a what a connection had used before its place was taken isn't counted here");
  same(why(x.tell("a", [h("a1", "ann", 160)]), "a1"), 260, "3a a portion further");
  same(why(x.tell("a", [h("a1", "ann", 170)]), "a1"), 270, "3a ...never more than one ahead");
  same(x.l.look().bytes, 110, "3a used today");
  same(why(x.tell("a", [h("a1", "ann", 150)]), "a1"), 270, "3b a smaller number takes nothing back");
  x.tell("a", [], [{ place: "a1", used: 200 }]);
  same(x.l.look().bytes, 140, "3c closed: what it used, and not the rest of its portion");
  x.tell("a", [], [{ place: "a1", used: 999 }]);
  same(x.l.look().bytes, 140, "3c ...once");
}
{
  const x = make();
  x.tell("a", [h("a1", "ann")]); x.tell("b", [h("b1", "ann")]);
  let a = 0, b = 0, ra, rb;
  for (let i = 0; i < 40; i++) { ra = why(x.tell("a", [h("a1", "ann", a)]), "a1"); if (typeof ra === "number") a = ra; rb = why(x.tell("b", [h("b1", "ann", b)]), "b1"); if (typeof rb === "number") b = rb; }
  same([a + b, ra, rb], [1000, "daily bytes", "daily bytes"], "3d an account's day, used in two instances: to the byte, and then both end");
  same(why(x.tell("a", [h("c1", "cat")]), "c1"), 100, "3d ...and another account goes on");
  x.tell("a", [], [{ place: "c1", used: 0 }]);
  x.t = Date.UTC(2027, 0, 6);
  same([x.l.look().bytes, x.l.look().day], [0, "2027-01-06"], "3e a new day (UTC), before anybody says anything: nothing used");
  same(why(x.tell("a", [h("a9", "ann")]), "a9"), 100, "3e the next day (UTC) it may again");
  same(x.l.look().bytes, 0, "3e ...from nothing");
  x.tell("a", [h("a9", "ann", 90)]);
  same(x.l.look().bytes, 90, "3e ...and what is used on the new day counts for it");
  let used = 90, last;
  for (let i = 0; i < 20 && typeof (last = why(x.tell("a", [h("a9", "ann", used)]), "a9")) === "number"; i++) used = last;
  same([used, last], [1000, "daily bytes"], "3e ...up to that day's limit");
}
{
  const x = make({ bytesPerDay: 250 });
  same(["p", "q", "r", "s"].map((p) => why(x.tell("a", [h(p)]), p)), [100, 100, 50, "daily bytes of all accounts"], "3f the day of all accounts together");
}
// ---- what is allowed on one day isn't used on the next: `ms`
for (const back of ["hold", "end"]) {
  const x = make({ bytesPerAccount: 200 }), midnight = Date.UTC(2027, 0, 6);
  same(x.tell("a", [h("a1", "ann")]).ms, 12 * 3600_000, "3g at noon: twelve hours");
  x.t = midnight - 100_000;
  const r = x.tell("a", [h("a1", "ann", 20)]);
  same([r.ms, why(r, "a1")], [100_000, 120], "3g before midnight: what is left of the day");
  x.t = midnight - 1; same(x.tell("b").ms, 1, "3g ...to the last millisecond, when its place has run out");
  same(x.l.look().bytes, 120, "3g ...and what it had been allowed counts for the old day");
  x.t = midnight; same(x.tell("b").ms, 86_400_000, "3g at midnight: a whole day");
  // (it used all of it before midnight, and nothing since)
  const again = back === "hold" ? x.tell("a", [h("a1", "ann", 120)]) : x.tell("a", [], [{ place: "a1", used: 120 }]);
  same([again.hold.a1?.may, x.l.look().bytes], [back === "hold" ? 220 : undefined, 0], `3g cut off over midnight, then ${back}: the new day begins from nothing`);
}
// (and nothing of the old day counts for the new one, when no message is lost)
for (const [who, limits] of [["the account's", { bytesPerDay: 5000 }], ["all accounts'", { bytesPerAccount: 5000, bytesPerDay: 1000 }]]) for (const back of ["hold", "end"]) {
  const x = make(limits), what = `3h open over midnight, ${who} limit, then ${back}: `;
  x.t = Date.UTC(2027, 0, 6) - 1000; x.tell("a", [h("a1", "ann")]);
  x.t += 1001;
  let place = "a1", used = 70, r = back === "hold" ? x.tell("a", [h("a1", "ann", 70)]) : (x.tell("a", [], [{ place: "a1", used: 70 }]), used = 0, x.tell("a", [h(place = "a2", "ann")]));
  same([x.l.look().bytes, why(r, place)], [0, used + 100], what + "what was used before isn't the new day's");
  const from = used;
  while (r.hold[place].may) r = x.tell("a", [h(place, "ann", used = r.hold[place].may)]);
  same([used - from, x.l.look().bytes], [1000, 1000], what + "the new day is whole");
}
{
  const x = make(); x.t = Date.UTC(2027, 0, 6) - 1000; x.tell("a", [h("a1", "ann")]);
  x.t += 1000; x.tell("a", [h("n1", "ann")], [], 2);
  same(x.l.look().bytes, 0, "3i an instance that began again after midnight: what it had been allowed was the old day's");
  same(why(x.tell("a", [h("n1", "ann", 130)], [], 2), "n1"), 230, "3i more than was allowed");
  same(x.l.look().bytes, 130, "3i ...counts all the same");
}
{
  const x = make({ bytesPerAccount: 100 }); x.t = Date.UTC(2027, 0, 6) - 1000; x.tell("a", [h("a1", "ann")]);
  same(why(x.tell("b", [h("b1", "ann")]), "b1"), "daily bytes", "3j one connection was allowed the whole day");
  x.t += 1000;
  same(why(x.tell("b", [h("b1", "ann")]), "b1"), 100, "3j ...which takes nothing from the new day, before it is heard of again");
}
{
  const x = make(); x.t = Date.UTC(2027, 0, 6) - 1000; x.tell("a", [h("a1", "ann")]); x.t += 1000;
  same([why(x.tell("a", [h("a1", "ann", 130)]), "a1"), x.l.look().bytes], [230, 30], "3k more used than the old day allowed: the rest is the new day's");
}
// ---- messages sent again, late, or not at all
{
  const x = make(), m = { relay: "a", boot: 5, n: 1, hold: [h("a1", "ann", 0)] };
  same(x.l.tell(m).hold.a1, { may: 100 }, "4a a first message");
  same(x.l.tell(m), { old: true }, "4a ...the same one again changes nothing");
  same(x.l.tell({ ...m, n: 2, hold: [h("a1", "ann", 40)] }).hold.a1, { may: 140 }, "4b said again under a new number (its answer was lost)");
  same(x.l.tell({ ...m, n: 3, hold: [h("a1", "ann", 40)] }).hold.a1, { may: 140 }, "4b ...it counts once");
  same(x.l.look().bytes, 40, "4b ...to the byte");
  x.l.tell({ ...m, n: 4, hold: [], end: [{ place: "a1", used: 40 }] });
  same(x.l.tell({ ...m, n: 3, hold: [h("a1", "ann", 40)] }), { old: true }, "4c a late one doesn't open again what has closed");
  same(x.l.look().connections, 0, "4c ...no place is held");
}
{
  const x = make();
  x.tell("a", [h("a1", "ann", 0), h("a2", "ann", 0), h("a3", "ann", 0)]); x.tell("a", [h("a1", "ann", 30)]);
  same(why(x.tell("a", [h("n1", "ann")], [], 2), "n1"), 100, "5a the instance began again: the places it held before are free at once");
  same(x.l.look().bytes, 330, "5a ...and what they had been allowed counts as used");
  same(x.tell("a", [h("a1", "ann", 50)], [], 1), { old: true }, "5a ...and a late message from before it counts for nothing");
  x.t += 89_999; same(x.l.look().connections, 1, "5b an instance that says nothing keeps its places for 90 seconds");
  x.t += 1; same(x.l.look().connections, 0, "5b ...and no longer");
  same(why(x.tell("b", [h("b1", "ann")]), "b1"), 100, "5b ...they are free for others");
  same(x.l.look().bytes, 430, "5b ...counted as used");
  same(why(x.tell("a", [h("n1", "ann", 70)], [], 2), "n1"), 170, "5c it was only cut off: its connection gets a place again");
  same(x.l.look().bytes, 400, "5c ...with what it really used: the 30 it hadn't are given back");
}
{
  // (an instance that was only cut off tells late what its connections used)
  const x = make(), late = (used, relay = "a") => { x.tell(relay, [], [{ place: "a1", used }]); return x.l.look().bytes; };
  x.tell("a", [h("a1", "ann")]); x.tell("a", [h("a1", "ann", 40)]); x.t += 200_000; x.tell("b", [h("b1", "bob")]);
  same(x.l.look().bytes, 140, "5e a place that ran out: all it was allowed counts");
  same([late(60, "b"), late(60), late(60), late(10)], [140, 60, 60, 60], "5e ...its end, told late: only what it used, once; and another instance can't say so");
  x.tell("a", [h("a1", "ann")]); x.t += 200_000; x.tell("b", [h("b1", "bob")]);
  same([late(130)], [190], "5e one that says it used more than it was allowed: that counts");
  x.tell("a", [h("a1", "ann")]); x.tell("a", [h("a1", "ann", 50)]); x.t += 200_000; x.tell("b", [h("b1", "bob")]);
  same([why(x.tell("a", [h("a1", "eve", 60)]), "a1"), x.l.look().bytes], ["another's place", 340], "5e the place of another account: no");
  same([late(10)], [240], "5e one that says less than it had told before: what it had told counts");
  x.tell("a", [h("a1", "ann", 0)]); x.t += 200_000; x.tell("b"); x.t += 86_400_000;
  same([late(10), x.sql("SELECT * FROM lost").length], [0, 0], "5e on the next day a late end changes nothing, and nothing is kept of it");
}
{
  const x = make({ connections: 3, shares: 1, perShare: 1, bytesPerAccount: 200 });
  x.tell("a", [h("a1", "ann")]); x.t += 200_000; x.tell("b", [h("b1"), h("b2"), h("b3")]);
  same([why(x.tell("a", [h("a1", "ann", 30)]), "a1"), x.l.look().bytes], ["full", 100], "5f it comes back and there is no place: all it was allowed still counts, since that answer may be lost");
  same([(x.tell("a", [], [{ place: "a1", used: 50 }]), x.l.look().bytes)], [50], "5f ...until its end is told");
  x.t += 200_000; x.tell("a", [h("a2", "ann")]); x.tell("a", [h("a2", "ann", 90)]);
  const before = x.l.look().bytes; x.t += 200_000; x.tell("b", [h("c1")]);
  same([before, x.l.look().bytes], [440, 500], "5f a day that is nearly used up, and the place runs out");
  same([why(x.tell("a", [h("a2", "ann", 100)]), "a2"), why(x.tell("a", [h("a3", "ann")]), "a3")], [150, "daily bytes"], "5f ...it comes back, and may use what it was allowed; nobody else of that account");
}
{
  const x = make({ connections: 3, shares: 1, perShare: 1 });
  x.tell("a", [h("a1")]); x.t += 200_000;
  same(why(x.tell("a", [h("a1", "a1", 10)]), "a1"), 110, "5d a late message about a place that nobody took meanwhile: still its own");
  same(x.l.look().bytes, 10, "5d ...with only what it used counted");
  x.t += 200_000; x.tell("b", [h("b1"), h("b2"), h("b3")]);
  same(why(x.tell("a", [h("a1", "a1", 20)]), "a1"), "full", "5d ...and where others did, there is none");
}
// ---- the ledger itself begins again: nothing is forgotten
{
  const x = make(); x.tell("a", [h("a1", "ann", 0)]); x.tell("a", [h("a1", "ann", 70)]);
  const y = make({}, x.db);
  same([y.l.look().connections, y.l.look().bytes], [1, 70], "6a the same places and bytes");
  same(y.l.tell({ relay: "a", boot: 1, n: 2, hold: [] }), { old: true }, "6a ...and the last message's number");
}
// ---- its work grows with the number of connections, not with its square: how often one message goes through all places
{
  const through = (count) => {
    const db = new DatabaseSync(":memory:"), sql = (q, ...v) => db.prepare(q).all(...v).map((r) => ({ ...r }));
    let scans = 0, on = false;
    const l = ledger({ sql: (q, ...v) => { if (on && sql("EXPLAIN QUERY PLAN " + q, ...v).some((r) => r.detail.startsWith("SCAN places"))) scans++; return sql(q, ...v); }, atomic: (f) => f(), limits: { ...LIMITS, connections: 1000, bytesPerDay: 2 ** 40 }, now: () => T0 });
    const all = (used) => Array.from({ length: count }, (_, i) => h("p" + i, "u" + i, used));
    l.tell({ relay: "a", boot: 1, n: 1, hold: all(0) });
    on = true;
    const r = l.tell({ relay: "a", boot: 1, n: 2, hold: all(50) });
    ok(Object.values(r.hold).every((x) => x.may === 150), "6b each has its answer");
    return scans;
  };
  same([through(10), through(200)], [1, 1], "6b once, for 10 connections and for 200");
}
// ---- what one connection gives up, the next one in the same message can have
{
  const x = make({ connections: 2, shares: 1, perShare: 1 });
  x.tell("a", [h("a1", "ann"), h("b1", "bob")]);
  const r = x.tell("a", [h("a1", "ann", 1000), h("c1", "cat")]);
  same([why(r, "a1"), why(r, "c1")], ["daily bytes", 100], "6d a place");
  const y = make();
  y.tell("a", [h("s1", "s1", 0, "one"), h("s2", "s2", 0, "one")]);
  const q = y.tell("a", [h("s4", "s4", 0, "one"), h("s1", "s1", 0, null), h("s3", "s3", 0, "one")]);
  same([why(q, "s4"), why(q, "s3")], ["full for this share", 100], "6d a licence's place, whose connection pays itself now");
}
// ---- the names of instances that are gone don't stay for ever
{
  const x = make(), names = () => x.sql("SELECT name FROM relays ORDER BY name").map((r) => r.name);
  for (const r of ["old1", "old2", "old3"]) x.tell(r);
  x.t += 86_400_000; x.tell("a");
  same(names(), ["a", "old1", "old2", "old3"], "6c a day later they are still known");
  same(x.l.tell({ relay: "old1", boot: 1, n: 1 }), { old: true }, "6c ...and a late message of theirs is told by it");
  x.t += 1; x.tell("a");
  same(names(), ["a"], "6c after that they are gone");
}
// ---- what is no message changes nothing
{
  const x = make(), good = { relay: "a", boot: 1, n: 1, hold: [h("a1")], end: [] };
  for (const [what, m] of Object.entries({ nothing: null, text: "x", "no relay": { ...good, relay: undefined }, "a relay's name with a space": { ...good, relay: "a b" }, "no boot": { ...good, boot: 0 }, "n of 0": { ...good, n: 0 }, "n as text": { ...good, n: "1" },
    "hold as an object": { ...good, hold: {} }, "a place twice": { ...good, hold: [h("a1"), h("a1")] }, "a place held and ended": { ...good, end: [{ place: "a1", used: 0 }] }, "used below 0": { ...good, hold: [h("a1", "a1", -1)] },
    "used in part": { ...good, hold: [h("a1", "a1", 0.5)] }, "no account": { ...good, hold: [{ ...h("a1"), account: "" }] }, "a domain as a share": { ...good, hold: [h("a1", "a1", 0, "example.edu")] }, "no word on the share": { ...good, hold: [{ place: "a1", account: "a", used: 0 }] },
    "too many": { ...good, hold: Array.from({ length: 10_001 }, (_, i) => h("p" + i)) } })) same(x.l.tell(m), null, "7a " + what);
  same([x.l.look().connections, x.sql("SELECT COUNT(*) AS n FROM relays")[0].n], [0, 0], "7a ...and nothing was written");
  for (const bad of [{ connections: 0 }, { portion: 1.5 }, { leaseMs: undefined }, { shares: 8 }, { perShare: 5 }]) { let threw = false; try { make(bad); } catch { threw = true; } ok(threw, "7b limits that make no sense: it doesn't start", bad); }
  // (all or nothing: the storage fails in the middle)
  const y = make(); y.tell("a", [h("a1", "ann", 0)]);
  let calls = 0, on = false;
  const z = ledger({ sql: (q, ...v) => { if (on && ++calls === 12) throw new Error("disk"); return y.sql(q, ...v); }, atomic: (f) => { y.db.exec("BEGIN"); try { const r = f(); y.db.exec("COMMIT"); return r; } catch (e) { y.db.exec("ROLLBACK"); throw e; } }, limits: LIMITS, now: () => T0 });
  const before = JSON.stringify(["places", "used", "relays"].map((k) => y.sql(`SELECT * FROM ${k}`)));
  on = true; let threw = false; try { z.tell({ relay: "a", boot: 1, n: 2, hold: [h("a1", "ann", 60), h("a2", "ann", 0)] }); } catch { threw = true; }
  ok(threw && JSON.stringify(["places", "used", "relays"].map((k) => y.sql(`SELECT * FROM ${k}`))) === before, "7c the storage fails halfway: nothing of the message stays");
}
// ---- at random (every third run loses nothing, and has to be exact): four instances that lose messages and answers, are cut off and die, over many midnights; against what was
//      really used each day
{
  let seed = 7;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  let most = 0, lostAll = 0, opened = 0, days = 0, waited = 0;
  for (let run = 0; run < 30; run++) {
    const clean = run % 3 === 0, x = make({ ...(clean && { leaseMs: 1e12 }), connections: 12, perAccount: 4, perShare: 3, shares: 6, bytesPerAccount: 4000, bytesPerDay: 15_000 });
    let real = {}, today = "";
    const sent = {}; // (what each connection has really used, told or not)
    const inst = ["a", "b", "c", "d"].map((name) => ({ name, boot: 1, n: 0, open: new Map(), ended: [], untold: 0 }));
    let id = 0, losses = 0, bad = null;
    for (let step = 0; step < 250 && !bad; step++) {
      const i = inst[rnd(4)];
      x.t += rnd(20) === 0 ? 100_000 : rnd(4000);
      if (rnd(25) === 0) x.t = Math.max(x.t, Math.ceil(x.t / 86_400_000) * 86_400_000 - 1 - rnd(120_000)); // (soon it is midnight)
      const day = x.l.look().day;
      if (day !== today) { today = day; real = {}; days++; for (const j of inst) j.untold = 0; }
      if (!clean && rnd(40) === 0) { losses += i.open.size; i.boot++; i.n = 0; i.open.clear(); i.ended = []; continue; }
      for (const c of i.open.values()) { if (x.t >= c.good) { waited++; continue; } const n = Math.min(rnd(80), c.may - c.used); if (n > 0) { c.used += n; sent[c.place] = c.used; i.untold += n; if (c.counts) real[c.account] = (real[c.account] ?? 0) + n; } }
      for (const [place, c] of i.open) if (rnd(12) === 0) { i.open.delete(place); i.ended.push({ place, used: c.used }); }
      const fresh = rnd(2) ? [{ place: "p" + id++, account: "u" + rnd(6), share: [null, "s1", "s2", "s3"][rnd(4)], used: 0, may: 0, counts: true }] : [];
      const m = { relay: i.name, boot: i.boot, n: ++i.n, hold: [...[...i.open].map(([place, c]) => ({ place, account: c.account, share: c.share, used: c.used })), ...fresh.map(({ place, account, share, used }) => ({ place, account, share, used }))], end: i.ended };
      if (rnd(8) === 0) continue; // (it never arrives)
      const r = x.l.tell(m);
      i.untold = 0;
      if (!clean && rnd(10) === 0) { losses += fresh.length; continue; } // (its answer never arrives: the new one was never let in)
      i.ended = [];
      for (const c of fresh) if (r.hold[c.place].may !== undefined) { opened++; i.open.set(c.place, c); }
      for (const [place, c] of i.open) { const a = r.hold[place]; if (!a) continue; if (a.no) i.open.delete(place); else { if (a.may < c.used) bad = "may is below what was used"; c.may = a.may; c.good = x.t + r.ms; } }
      const held = x.sql("SELECT place, account, share, seen, may FROM places"), by = (f) => Math.max(0, ...Object.values(held.reduce((o, p) => { const k = f(p); if (k) o[k] = (o[k] ?? 0) + 1; return o; }, {})));
      if (held.length > 12 || by((p) => p.account) > 4 || by((p) => p.share) > 3 || held.filter((p) => p.share).length > 6) bad = "a limit on places";
      const all = Object.values(real).reduce((a, b) => a + b, 0), counted = x.l.look().bytes + held.reduce((n, p) => n + p.may - p.seen, 0);
      if (counted < all) bad = `counted ${counted}, used ${all}`;
      // (and without what is only allowed: each byte of today is counted, or is still to be told by a connection that has a place)
      const exact = x.l.look().bytes + held.reduce((n, p) => n + Math.max(0, (sent[p.place] ?? 0) - p.seen), 0);
      if (exact < all) bad = `counted ${exact} exactly, used ${all}`;
      const told = x.l.look().bytes + inst.reduce((n, j) => n + j.untold, 0);
      if (clean && told !== all) bad = `nothing was lost: counted ${told}, used ${all}`;
      if (all > 15_000 || Object.values(real).some((n) => n > 4000)) bad = "a day's bytes";
      most = Math.max(most, held.length);
    }
    lostAll += losses;
    ok(!bad, `8a run ${run}`, bad);
  }
  ok(most === 12 && opened > 500 && lostAll > 100 && days > 100 && waited > 50, "8b the runs were full, lost things, and went over midnight", { most, opened, lostAll, days, waited });
}
console.log(failures ? `${failures} of ${checks} FAILED` : `${checks}/${checks} ledger checks passed`);
process.exit(failures ? 1 : 0);
