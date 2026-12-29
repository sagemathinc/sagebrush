// The subscription pool's rules (host/src/pool.ts, CoCalc's Auto re-implemented) and its versioned state file.
//   bun host/test/test-pool.mjs
// ci: checks.1 order=51 runner=bun
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { availableAt, pick, Pool, score, turnCost } from "../src/pool.ts";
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
{
  // (a month, by its length; and a week kept as "5 hours" by a host that read Codex's so)
  const r = new Pool(null, ["a", "b", "c"]), at = (id) => r.members.find((m) => m.id === id), month = "minutes_43200", D = 24 * H;
  r.report("a", { status: "rejected", rateLimitType: month, resetsAt: s(now + 20 * D), utilization: 1 }, now);
  r.report("a", { status: "allowed", rateLimitType: "seven_day", resetsAt: s(now + 3 * D), utilization: 0.1 }, now + 1000);
  ok(at("a").limited_until > now + 6 * D, "a month used up: an \"allowed\" for the week doesn't clear it", at("a"));
  r.report("a", { status: "allowed", rateLimitType: month, resetsAt: s(now + 30 * D), utilization: 0 }, now + 2000);
  ok(at("a").limited_until === undefined, "…and one for the month does: a new month that began early", at("a"));
  Object.assign(at("b"), { limited_until: now + 4 * D, limited_by: "five_hour", five_hour: { utilization: 1, resets_at: s(now + 4 * D) } });
  r.report("b", { status: "allowed", rateLimitType: "seven_day", resetsAt: s(now + 7 * D), utilization: 0 }, now);
  ok(at("b").limited_until === undefined && availableAt(at("b"), cost, now) === now, "a week kept as \"5 hours\", its reset days away: a new week that began early frees it", at("b"));
  r.report("c", { status: "rejected", resetsAt: s(now + 4 * D) }, now);
  r.report("c", { status: "allowed", rateLimitType: "seven_day", resetsAt: s(now + 7 * D), utilization: 0 }, now);
  ok(at("c").limited_until === s(now + 4 * D) * 1000, "a limit that nothing names stays till its reset", at("c"));
}
const before = q.samples.length;
for (const x of [-0.01, 1.01, NaN, Infinity]) q.sample(x);
ok(q.samples.length === before, "samples outside 0..1 (and not numbers) are dropped");
q.sample(0); q.sample(1);
ok(q.samples.length === before + 2, "samples of exactly 0 and 1 are kept");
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
