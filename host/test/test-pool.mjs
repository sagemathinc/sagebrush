// The subscription pool's rules (host/src/pool.ts, CoCalc's Auto re-implemented) and its versioned state file.
//   bun host/test/test-pool.mjs
// ci: checks.1 order=51 runner=bun
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { availableAt, pick, Pool, score, turnCost, usedOf } from "../src/pool.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("pool");
const H = 3_600_000, now = 1_800_000_000_000, s = (ms) => Math.floor(ms / 1000);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b), close = (a, b) => Math.abs(a - b) < 1e-9;
const cost = turnCost([]);

ok(eq(turnCost([]), { typical: 0.02, heavy: 0.1 }), "turn cost: the defaults with no samples");
ok(eq(turnCost([0.3]), { typical: 0.02, heavy: 0.3 }), "turn cost: with few samples, the heaviest seen is the heavy one");
const c = turnCost([0.01, 0.01, 0.01, 0.01, 0.2]);
ok(close(c.typical, 0.048) && close(c.heavy, 0.2), "turn cost: the mean and the 95th percentile with enough samples", c);

ok(availableAt({ id: "a", five_hour: { utilization: 1, resets_at: s(now - 1) } }, cost, now) === now, "a window whose reset passed counts as empty");
ok(close(score({ id: "a" }, now), 1 / 168), "a subscription never reported counts as unused");
ok(availableAt({ id: "a", five_hour: { utilization: 0.95, resets_at: s(now + 2 * H) } }, cost, now) === s(now + 2 * H) * 1000, "a full 5-hour window: available at its reset");
ok(availableAt({ id: "a", seven_day: { utilization: 0.99, resets_at: s(now + 30 * H) } }, cost, now) === s(now + 30 * H) * 1000, "a full week: available at the week's reset");
ok(availableAt({ id: "a", limited_until: now + H }, cost, now) === now + H, "limited: available when the limit ends");

const soon = { id: "soon", seven_day: { utilization: 0.5, resets_at: s(now + 10 * H) } };
ok(eq(pick([{ id: "fresh" }, soon], cost, undefined, now), { id: "soon" }), "the weekly capacity that expires soonest is used first");
const a = { id: "a", seven_day: { utilization: 0.5, resets_at: s(now + 40 * H) } };
const b = { id: "b", seven_day: { utilization: 0.5, resets_at: s(now + 20 * H) } };
const c8 = { id: "c", seven_day: { utilization: 0.5, resets_at: s(now + 5 * H) } };
ok(eq(pick([a, b], cost, "a", now), { id: "a" }), "sticky: the conversation's own subscription is kept against one 2x better");
ok(eq(pick([a, c8], cost, "a", now), { id: "c" }), "sticky: but not against one 8x better");
const la = { id: "a", limited_until: now + 3 * H }, lb = { id: "b", limited_until: now + 1 * H };
ok(eq(pick([la, lb], cost, "a", now), { hold_until: now + H, next: "b" }), "none eligible: hold until the earliest, naming it");
ok(eq(pick([], cost, undefined, now), {}), "no subscriptions: nothing to pick");

const home = tempHome();
const file = join(home, "pool.json");
const p = new Pool(file, ["work", "home"]);
ok(eq(p.pick(undefined, now), { id: "work" }), "Pool: the first pick");
p.report("work", { status: "rejected", rateLimitType: "five_hour", resetsAt: s(now + 2 * H), utilization: 1 }, now);
ok(p.members[0].limited_until === s(now + 2 * H) * 1000, "a rejected rate_limit_event marks the subscription limited until its reset");
ok(eq(p.pick("work", now), { id: "home" }), "…and the pick moves on");
p.report("home", { status: "rejected", rateLimitType: "five_hour", resetsAt: now + 3 * H }, now);
ok(eq(p.pick("home", now), { hold_until: s(now + 2 * H) * 1000, next: "work" }), "a reset given in milliseconds is read as such");

const saved = JSON.parse(readFileSync(file, "utf8"));
ok(saved.v === 1 && Array.isArray(saved.data.members) && saved.data.members.every((m) => !("reserved" in m)), "pool.json is a version-1 state file (reservations aren't saved)", saved);
const reread = new Pool(file, ["work", "home"]);
ok(reread.members[0].limited_until === s(now + 2 * H) * 1000, "read back: the limit survives a restart");

const old = join(home, "old-pool.json");
writeFileSync(old, JSON.stringify({ members: [{ id: "work", limited_until: 123 }], samples: [0.1] }));
const fromProto = new Pool(old, ["work"]);
ok(fromProto.members[0].limited_until === 123 && fromProto.samples[0] === 0.1 && JSON.parse(readFileSync(old, "utf8")).v === 1, "the prototype's unversioned pool.json is read, then written back at version 1");
// boundaries and branches (a mutation sweep, Dec 20)
ok(eq(pick([{ id: "x" }, { id: "y" }], cost, undefined, now), { id: "x" }), "a tie in score: the earlier member");
ok(eq(pick([{ id: "x", limited_until: now + H }, { id: "y", limited_until: now + H }], cost, undefined, now), { hold_until: now + H, next: "x" }), "a tie in when they're free: the earlier member is named");
const q = new Pool(join(home, "q.json"), ["a"]);
q.report("a", { status: "allowed", rateLimitType: "five_hour", resetsAt: s(now - 2 * H), utilization: 0.5 }, now);
ok(q.members[0].five_hour === undefined, "a reset more than an hour in the past is ignored (not a usable window)");
q.report("a", { status: "allowed", rateLimitType: "five_hour", resetsAt: s(now + 2 * H), utilization: 0.5 }, now);
ok(q.members[0].five_hour?.utilization === 0.5, "a reset in the window is recorded");
q.report("a", { status: "rejected", rateLimitType: "five_hour", resetsAt: s(now + 2 * H), utilization: 1 }, now);
q.report("a", { status: "allowed", rateLimitType: "five_hour", resetsAt: s(now + 2 * H), utilization: 0.2 }, now + 1000);
ok(q.members[0].limited_until === undefined, "a later \"allowed\" for the five-hour window clears its limit");
q.report("a", { status: "rejected", rateLimitType: "seven_day", resetsAt: s(now + 30 * H), utilization: 1 }, now);
q.report("a", { status: "allowed", rateLimitType: "five_hour", resetsAt: s(now + 2 * H), utilization: 0.1 }, now + 1000);
ok(q.members[0].limited_until === s(now + 30 * H) * 1000, "…but an \"allowed\" for the five-hour window doesn't clear a weekly limit");
q.report("a", { status: "allowed", rateLimitType: "seven_day", resetsAt: s(now + 30 * H), utilization: 0.1 }, now + 2000);
ok(q.members[0].limited_until === undefined, "a later \"allowed\" for the week clears the weekly limit (review #12)");

// ---- what the person's clients are told of it (usedOf)
{
  const p = new Pool(null, ["a", "b"]), at = s(now + 2 * H) * 1000, wk = s(now + 30 * H) * 1000;
  ok(eq(usedOf(p.members[0], now), {}), "nothing reported yet: nothing is said, not 0", usedOf(p.members[0], now));
  p.report("a", { rateLimitType: "five_hour", utilization: 0.42, resetsAt: at / 1000 }, now); p.report("a", { rateLimitType: "seven_day", utilization: 0.07, resetsAt: wk / 1000 }, now + 5);
  ok(eq(usedOf(p.members[0], now), { five: { used: 0.42, resets: at }, week: { used: 0.07, resets: wk }, at: now + 5 }), "both windows, their resets, and when that was heard", usedOf(p.members[0], now));
  p.report("a", { status: "allowed", rateLimitType: "five_hour", resetsAt: at / 1000 }, now + 60_000);
  ok(usedOf(p.members[0], now).at === now + 5, "a report that says no utilization isn't news of it", usedOf(p.members[0], now));
  p.report("a", { status: "rejected", rateLimitType: "seven_day_opus", resetsAt: wk / 1000 }, now + 10); p.report("a", { rateLimitType: "seven_day", utilization: 0.37, resetsAt: wk / 1000 }, now + 20);
  ok(usedOf(p.members[0], now).limited === wk && usedOf(p.members[0], now).week.used === 0.37, "one model's week is full while the week isn't: how much is used, said without a status, doesn't lift the limit", usedOf(p.members[0], now));
  ok(usedOf(p.members[0], wk + 1).limited === undefined && eq(usedOf(p.members[1], now), {}), "a limit that has ended isn't told, nor another subscription's");
}
const before = q.samples.length;
for (const x of [-0.01, 1.01, NaN, Infinity]) q.sample(x);
ok(q.samples.length === before, "samples outside 0..1 (and not numbers) are dropped");
q.sample(0); q.sample(1);
ok(q.samples.length === before + 2, "samples of exactly 0 and 1 are kept");
// ---- a number that is no longer to be trusted doesn't decide between subscriptions
{
  const MIN = 60_000, full = (heard, resets = now + 2 * H) => { const p = new Pool(null, ["a", "b"]); p.report("a", { rateLimitType: "five_hour", utilization: 1, resetsAt: s(resets) }, heard); return p; };
  ok(full(now - 29 * MIN).pick("a", now).id === "b", "a full window heard 29 minutes ago: the other subscription is taken");
  ok(full(now - 31 * MIN).pick("a", now).id === "a", "heard 31 minutes ago: it doesn't decide, the conversation stays where it is");
  ok(full(now - 20 * MIN, now - 5 * MIN).pick("a", now).id === "a", "its reset has passed: it doesn't decide either, however lately it was heard");
  const l = new Pool(null, ["a", "b"]); l.report("a", { status: "rejected", rateLimitType: "five_hour", resetsAt: s(now + 2 * H) }, now - 60 * MIN);
  ok(l.pick("a", now).id === "b", "a limit it hit holds till its reset, however long ago that was");
  const f = join(home, "undated.json"); writeFileSync(f, JSON.stringify({ v: 1, data: { members: [{ id: "a", five_hour: { utilization: 1, resets_at: s(now + 2 * H) } }, { id: "b" }], samples: [] } }));
  ok(new Pool(f, ["a", "b"]).pick("a", now).id === "a", "one kept from before it was noted when it was heard: too old to decide");
}
// (review #11: turns reserved hold until the window's reset when that comes first)
{
  const A = { id: "a", five_hour: { utilization: 0.85, resets_at: s(now + 60_000) }, reserved: 0.1 }, B = { id: "b", limited_until: now + 120_000 };
  ok(eq(pick([A, B], cost, undefined, now), { hold_until: s(now + 60_000) * 1000, next: "a" }), "the earliest is the window's reset (60 s), not the reservation's 10 minutes", pick([A, B], cost, undefined, now));
}
// (review #2/#3: a pool file this host doesn't know is refused and kept, never replaced by an empty pool)
for (const [what, text] of [["unrelated JSON", '{"notes":["keep"]}'], ["null", "null"], ["a number", "123"], ["a newer version with an extra field", '{"v":2,"data":{"members":[],"samples":[0.2]},"metadata":1}'], ["a prototype pool with an unknown field", '{"members":[],"samples":[],"updated":1}']]) {
  const f = join(home, `bad-${what.replace(/\W+/g, "-")}.json`);
  writeFileSync(f, text);
  let e = null; try { new Pool(f, ["a"]); } catch (x) { e = x; }
  ok(e && readFileSync(f, "utf8") === text, `refused and left as it is: ${what}`, e?.message);
}
done();
