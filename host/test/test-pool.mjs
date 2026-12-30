// The subscription pool's rules (host/src/pool.ts, CoCalc's Auto re-implemented) and its versioned state file.
//   bun host/test/test-pool.mjs
// ci: checks.1 order=51 runner=bun
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { availableAt, limitedUntil, limitWindows, MOVE_COLD, MOVE_WARM, nearlyFull, pick, Pool, score, turnCost, usedOf, weekScore } from "../src/pool.ts";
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
const nearly = { id: "n", seven_day: { utilization: 0.97, resets_at: s(now + 160 * H) } };
ok(pick([{ id: "silent" }, nearly], cost, undefined, now).id === "n" && pick([{ id: "silent" }, { ...nearly, limited_until: now + H }], cost, undefined, now).id === "silent", "one that never said how much of it is used isn't taken for an unused one: only when no other has room");
ok(eq(pick([a, b], cost, "a", now), { id: "a" }), "with no factor given, the conversation's own subscription is kept against one 2x better");
ok(eq(pick([a, c8], cost, "a", now), { id: "a" }) && eq(pick([a, c8], cost, undefined, now), { id: "c" }), "…against one 8x better too; that one is for a conversation that has none yet");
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
{
  // (a month, by its length; and a week kept as "5 hours" by a host that read Codex's so)
  const r = new Pool(null, ["a", "b", "c"]), at = (id) => r.members.find((m) => m.id === id), month = "minutes_43200", D = 24 * H;
  r.report("a", { status: "rejected", rateLimitType: month, resetsAt: s(now + 20 * D), utilization: 1 }, now);
  r.report("a", { status: "allowed", rateLimitType: "seven_day", resetsAt: s(now + 3 * D), utilization: 0.1 }, now + 1000);
  ok(at("a").limited_until > now + 6 * D, "a month used up: an \"allowed\" for the week doesn't clear it", at("a"));
  r.report("a", { status: "allowed", rateLimitType: month, resetsAt: s(now + 30 * D), utilization: 0 }, now + 2000);
  ok(at("a").limited_until === undefined, "…and one for the month does: a new month that began early", at("a"));
  Object.assign(at("b"), { limited_until: now + 4 * D, limited_by: "five_hour", five_hour: { utilization: 1, resets_at: s(now + 4 * D) } });
  r.report("b", { status: "allowed", rateLimitType: "seven_day", place: "five_hour", resetsAt: s(now + 7 * D), utilization: 0 }, now);
  ok(at("b").limited_until === undefined && availableAt(at("b"), cost, now) === now, "a week kept as \"5 hours\", its reset days away: a new week that began early frees it", at("b"));
  r.report("c", { status: "rejected", resetsAt: s(now + 4 * D) }, now);
  r.report("c", { status: "allowed", rateLimitType: "seven_day", resetsAt: s(now + 7 * D), utilization: 0 }, now);
  ok(at("c").limited_until === s(now + 4 * D) * 1000, "a limit that nothing names stays till its reset", at("c"));
}
{
  // a refusal that didn't say until when, or of what; then an answer of any kind that says when a window all used resets
  const kinds = { "Claude Code's numbers": {}, "allowed": { status: "allowed" }, "a warning": { status: "allowed_warning" }, "Codex's": { status: "rejected", place: 1 } };
  for (const type of ["five_hour", "seven_day"]) for (const [kind, k] of Object.entries(kinds)) {
    const till = now + (type === "five_hour" ? 2 * H : 50 * H), says = (p, u) => { const { place, ...x } = k; p.report("a", { ...x, ...(place ? { place: type, status: u < 1 ? "allowed" : "rejected" } : {}), rateLimitType: type, utilization: u, resetsAt: s(till) }, now + 1000); }, m = (p) => p.members[0], at = now + 2000;
    const right = (p) => usedOf(m(p), at).limited === s(till) * 1000 && !usedOf(m(p), at).unsaid && (m(p).limited_until === undefined || p.resetAt(m(p), at) === s(till) * 1000);
    for (const [what, first] of [["", { status: "rejected" }], [", of that window", { status: "rejected", rateLimitType: type }]]) {
      const p = new Pool(null, ["a"]); p.report("a", first, now); says(p, 1);
      ok(right(p), `a limit guessed at${what}, then ${kind}: all of ${type} is used, and when it resets: till then, no guess`, [m(p), usedOf(m(p), at)]);
    }
    if (kind === "Claude Code's numbers") {
      const r = new Pool(null, ["a"]); r.report("a", { status: "rejected", rateLimitType: type, resetsAt: s(till) }, now); r.report("a", { status: "rejected", rateLimitType: type }, now + 1000);
      ok(r.resetAt(m(r), at) === undefined, `…refused again for ${type}, and no reset said this time: the one said before is no promise`, m(r));
      const p = new Pool(null, ["a"]); p.report("a", { status: "rejected" }, now); says(p, 0.9);
      ok(usedOf(m(p), at).limited === now + 5 * H && usedOf(m(p), at).unsaid === true, `…not all of ${type} used: the guess stays`, m(p));
      const q = new Pool(null, ["a"]); says(q, 1); q.report("a", { status: "rejected" }, now + 1500);
      ok(right(q), "…and none is made beside one that's used up", m(q));
    }
  }
}
{
  // (each window by itself, as Codex says them (codex.ts): "place" is where the window came in its update)
  const D = 24 * H, five = "five_hour", week = "seven_day", month = "minutes_43200", f = (n) => join(home, `windows-${n}.json`);
  const say = (p, place, type, used, reset, t = now) => p.report("a", { status: used >= 1 ? "rejected" : "allowed", rateLimitType: type ?? place, place, ...(type ? {} : { unsaid: true }), utilization: used, resetsAt: reset === null ? null : s(reset) }, t);
  const held = (p, t) => { const at = availableAt(p.members[0], cost, t); return at > t ? at : 0; }, sec = (t) => s(t) * 1000;
  const saved = (n, m) => { writeFileSync(f(n), JSON.stringify({ v: 1, data: { members: [{ id: "a", ...m }], samples: [] } })); return new Pool(f(n), ["a"]); };

  // (kept by a host from before the guesses were marked: never said as the limit's end, nor gone by)
  for (const [n, m, said] of [
    ["a limit nothing was said of", { limited: { guess: now + 5 * H }, limited_until: now + 5 * H }, undefined],
    ["the five hours refused, no reset said", { limited: { five_hour: now + 5 * H }, limited_until: now + 5 * H, limited_by: "five_hour" }, undefined],
    ["the five hours refused, with their reset", { five_hour: { utilization: 1, resets_at: s(now + 2 * H) }, limited: { five_hour: now + 2 * H }, limited_until: now + 2 * H, limited_by: "five_hour" }, now + 2 * H],
  ]) {
    const q = saved(`older-${n.replace(/\W/g, "")}`, m), x = q.members[0];
    ok(q.resetAt(x, now) === said && q.reportedReset(x, now) === said && !!usedOf(x, now).unsaid === !said && limitedUntil(x, now) === m.limited_until, `kept by an older host: ${n}`, [q.resetAt(x, now), q.reportedReset(x, now), usedOf(x, now), x]);
  }
  let p = new Pool(f("month"), ["a"]);
  say(p, five, week, 0.15, now + 5 * D); say(p, week, month, 1, now + 20 * D);
  ok(held(new Pool(f("month"), ["a"]), now + 8 * D) === sec(now + 20 * D), "a month used up, read back on day 8: held until its reset on day 20");
  say(p, five, week, 1, now + 12 * D, now + 8 * D);
  ok(held(p, now + 8 * D) === sec(now + 20 * D) && held(p, now + 13 * D) === sec(now + 20 * D) && held(p, now + 21 * D) === 0, "…a week used up after it doesn't shorten that; free after both");
  ok(p.members[0].limited_until === sec(now + 20 * D) && p.members[0].limited_by === month && p.resetAt(p.members[0], now + 8 * D) === sec(now + 20 * D), "…and the limit it shows is the last one's", p.members[0]);

  for (const [n, m] of [["used up", { five_hour: { utilization: 1, resets_at: s(now + 4 * D) }, limited_until: sec(now + 4 * D), limited_by: five }], ["used up, whose not said", { five_hour: { utilization: 1, resets_at: s(now + 4 * D) }, limited_until: sec(now + 4 * D) }], ["95 % used", { five_hour: { utilization: 0.95, resets_at: s(now + 4 * D) } }], ["93 % used", { five_hour: { utilization: 0.93, resets_at: s(now + 4 * D) } }]])
    for (const early of [3 * D, 5 * H]) {
      const p = saved("old-week", m), t = now + 4 * D - early, was = held(p, t);
      say(p, five, week, 0, t + 7 * D, t);
      ok(was > t && held(p, t) === 0, `a week an older host kept as "5 hours", ${n}: a new week that began ${early / H} hours early frees it`, p.members[0]);
    }
  p = saved("old-month", { five_hour: { utilization: 1, resets_at: s(now + 20 * D) }, limited_until: now + 7 * D, limited_by: five });
  say(p, five, month, 0, now + 30 * D, now + H);
  ok(held(p, now + H) === 0, "a month kept so, begun anew: free", p.members[0]);
  p = saved("old-both", { five_hour: { utilization: 1, resets_at: s(now + 3 * H) }, limited_until: sec(now + 3 * H), limited_by: five, seven_day: { utilization: 0.2, resets_at: s(now + 3 * D) } });
  say(p, week, week, 0.3, now + 3 * D);
  ok(held(p, now) === sec(now + 3 * H), "an update that leaves out the 5 hours: a limit kept for them holds", p.members[0]);
  p = saved("old-second", { five_hour: { utilization: 0.1, resets_at: s(now + 3 * D) }, seven_day: { utilization: 1, resets_at: s(now + 20 * D) }, limited_until: now + 7 * D, limited_by: week });
  say(p, five, week, 0.15, now + 3 * D);
  ok(held(p, now) === sec(now + 20 * D), "a month kept as the week: the week's own report doesn't free it", p.members[0]);
  say(p, week, month, 0, now + 30 * D);
  ok(held(p, now) === 0, "…and the month's does", p.members[0]);

  p = new Pool(null, ["a"]);
  say(p, five, week, 1, now + 4 * D); say(p, week, null, 0.15, now + 20 * D);
  ok(held(p, now) === sec(now + 4 * D) && held(p, now + 5 * D) === 0, "a week used up, and a second window that doesn't say its length: held until the week's reset", p.members[0]);
  p = new Pool(null, ["a"]);
  say(p, five, week, 0.15, now + 4 * D); say(p, week, null, 1, now + 20 * D);
  ok(held(p, now) === sec(now + 20 * D), "…and the other way round: until the second's", p.members[0]);

  p = new Pool(null, ["a"]);
  say(p, five, week, 1, now + 4 * D); say(p, five, week, 0, null, now + H);
  ok(held(p, now + H) === 0, "a week used up, then nothing of it used and no reset said: free", p.members[0]);
  say(p, five, week, 0.99, now + 4 * D, now + 2 * H); say(p, five, week, 0.99, null, now + 3 * H);
  ok(held(p, now + 3 * H) === sec(now + 4 * D), "…but no less used than before: the reset said before holds", p.members[0]);

  p = new Pool(null, ["a"]);
  p.report("a", { status: "rejected", resetsAt: s(now + 4 * D) }, now);
  p.report("a", { status: "allowed", rateLimitType: five, resetsAt: s(now + 5 * H), utilization: 0.1 }, now + 1000);
  ok(held(p, now + 1000) === sec(now + 4 * D), "a limit that nothing names, with its reset: the 5 hours' \"allowed\" doesn't clear it", p.members[0]);
  p = new Pool(null, ["a"]);
  p.report("a", { status: "rejected" }, now);
  ok(held(p, now) === now + 5 * H && p.resetAt(p.members[0], now) === undefined, "one with no reset said: held for five hours, and that's no word of when it's free", p.members[0]);
  p.report("a", { status: "allowed", rateLimitType: five, resetsAt: s(now + 5 * H), utilization: 0.1 }, now + 1000);
  ok(held(p, now + 1000) === 0, "…and the 5 hours' \"allowed\" clears it", p.members[0]);
  // (that guess goes no further than what isn't known: beside a window that is refused, with its reset, there's none)
  for (const [type, long] of [[week, 4 * D], [five, 3 * H]]) for (const first of [true, false]) {
    p = new Pool(null, ["a"]); const m = p.members[0], guess = (t) => p.report("a", { status: "rejected" }, t), order = first ? "before it" : "after it";
    if (first) guess(now);
    say(p, five, type, 1, now + long, now + 1000);
    if (!first) guess(now + 2000);
    ok(p.resetAt(m, now + 3000) === sec(now + long) && held(p, now + 3000) === sec(now + long), `${type} used up, and a refusal ${order} that says nothing: free at the reset that was said`, m);
    say(p, five, type, 0, now + long + 5 * H, now + H);
    ok(held(p, now + H) === 0, "…and begun anew early: free at once", m);
  }
  p = new Pool(null, ["a"]);
  p.report("a", { status: "rejected", rateLimitType: week }, now); p.report("a", { status: "rejected" }, now + 1000);
  say(p, five, week, 0, now + 7 * D, now + H);
  ok(held(p, now + H) === 0, "the only window known to be refused has room again: so has the sign-in, whatever was guessed", p.members[0]);
  for (const first of [true, false]) {
    p = new Pool(null, ["a"]); const say2 = [{ status: "rejected" }, { status: "rejected", resetsAt: s(now + 2 * H) }];
    for (const x of first ? say2 : say2.reverse()) p.report("a", x, now);
    ok(held(p, now) === sec(now + 2 * H) && p.resetAt(p.members[0], now) === sec(now + 2 * H), `a refusal with a reset and no name, and one ${first ? "before" : "after"} it that says nothing: free at that reset`, p.members[0]);
  }
  p = new Pool(f("guess"), ["a"]); say(p, five, week, 1, now + 4 * D);
  p = new Pool(f("guess"), ["a"]); p.report("a", { status: "rejected" }, now + H); say(p, five, week, 0, now + 9 * D, now + 2 * H);
  ok(held(p, now + 2 * H) === 0, "the week used up, a restart, a refusal that says nothing, a new week: free", p.members[0]);
}
// ---- what's shown is what the picker goes by, and no more than the program said
{
  const f = join(home, "shown.json"), p = new Pool(f, ["a", "b"]), m = () => p.members[0], say = (o, t = now) => p.report("a", o, t), wk = s(now + 96 * H), soon = s(now + 2 * H);
  say({ rateLimitType: "seven_day", utilization: 0.37, resetsAt: wk });
  say({ status: "rejected", rateLimitType: "seven_day_opus", resetsAt: s(now + 30 * H) });
  let u = usedOf(m(), now);
  ok(u.week.used === 0.37 && u.week.resets === wk * 1000 && u.limited === s(now + 30 * H) * 1000 && u.model === "opus" && availableAt(m(), cost, now) === u.limited, "one model's week is used up: the whole week's percentage and reset stay, the limit is beside them with the model's name", u);
  say({ status: "allowed", rateLimitType: "seven_day", utilization: 0.38, resetsAt: wk });
  ok(usedOf(m(), now).model === "opus", "…and stays as more of the whole week is used", usedOf(m(), now));
  say({ status: "allowed", rateLimitType: "seven_day_opus" });
  ok(!usedOf(m(), now).limited && availableAt(m(), cost, now) === now, "…till that model is allowed again", m());
  say({ status: "rejected", rateLimitType: "seven_day_opus", resetsAt: s(now + 30 * H) }); say({ status: "allowed", rateLimitType: "seven_day", utilization: 0, resetsAt: s(now + 7 * 24 * H) });
  ok(!usedOf(m(), now).limited, "…or a new week begins early", m());

  say({ status: "rejected", rateLimitType: "seven_day", resetsAt: wk }); say({ status: "rejected", rateLimitType: "five_hour", resetsAt: soon });
  ok(usedOf(m(), now).limited === wk * 1000 && usedOf(m(), now + 3 * H).limited === wk * 1000 && availableAt(m(), cost, now + 3 * H) === wk * 1000, "the week used up, then the 5 hours: the limit shown is the week's, before the 5 hours reset and after", usedOf(m(), now));
  say({ status: "allowed", rateLimitType: "five_hour", utilization: 0.1, resetsAt: soon }); say({ status: "allowed", rateLimitType: "seven_day", utilization: 1, resetsAt: wk });
  ok(usedOf(m(), now).limited === wk * 1000 && limitedUntil(m(), now) === wk * 1000, "a week that's all used though nothing was refused: shown as the limit it is", usedOf(m(), now));

  p.reset("a"); say({ status: "rejected" });
  ok(usedOf(m(), now).unsaid === true && p.resetAt(m(), now) === undefined, "a limit whose end the program didn't say: that it's a guess is told", usedOf(m(), now));
  { const again = new Pool(f, ["a", "b"]); ok(usedOf(again.members[0], now).unsaid === true && again.resetAt(again.members[0], now) === undefined, "…after a restart too", again.members[0]); }
  say({ status: "rejected", rateLimitType: "seven_day", resetsAt: wk });
  ok(usedOf(m(), now).limited === wk * 1000 && !usedOf(m(), now).unsaid, "…and one that ends later, as it was said, is no guess", usedOf(m(), now));
  p.reset("a"); say({ status: "rejected", rateLimitType: "five_hour", resetsAt: s(now + 30_000) });
  ok(usedOf(m(), now).limited === s(now + 30_000) * 1000 && !usedOf(m(), now).unsaid && availableAt(m(), cost, now + 31_000) === now + 31_000, "a reset half a minute ahead: shown and kept as it was said, not longer", usedOf(m(), now));
  { const again = new Pool(f, ["a", "b"]); ok(again.resetAt(again.members[0], now) === s(now + 30_000) * 1000, "…known after a restart", again.members[0]); }
  p.reset("a"); say({ status: "allowed", rateLimitType: "minutes_43200", utilization: 0.99, resetsAt: s(now + 480 * H) });
  ok(nearlyFull(m(), cost, now)?.of === "other" && !limitedUntil(m(), now), "a month that's nearly full is that, not a limit", m());
}
const before = q.samples.length;
for (const x of [-0.01, 1.01, NaN, Infinity]) q.sample(x);
ok(q.samples.length === before, "samples outside 0..1 (and not numbers) are dropped");
q.sample(0); q.sample(1);
ok(q.samples.length === before + 2, "samples of exactly 0 and 1 are kept");
// ---- what's used of a window only grows until its reset: however long ago it was heard, it counts till then
{
  const MIN = 60_000, W = 72 * H;
  // (what was reported of each: [5 hours, week, minutes ago])
  const of = (said) => { const p = new Pool(null, Object.keys(said)); for (const [id, [five, week, ago]] of Object.entries(said)) for (const [type, u, at] of [["five_hour", five, now + 4 * H], ["seven_day", week, now + W]]) if (u !== null) p.report(id, { rateLimitType: type, utilization: u, resetsAt: s(at) }, now - ago * MIN); return p; };
  const none = (x) => x.id === undefined;
  ok(of({ a: [0.92, null, 0], b: [0.99, null, 31] }).pick("a", now).id === "a", "on one at 92%, the other's 99% heard 31 minutes ago: that one isn't taken for empty, and what's left of its own is used");
  ok(of({ a: [1, null, 0], b: [0.92, null, 0] }).pick("a", now).id === "b" && of({ a: [null, 1, 0], b: [null, 0.99, 0] }).pick("a", now).id === "b", "its own at its limit, the other nearly full: the other, before anybody waits");
  ok(none(of({ a: [1, null, 0], b: [null, 1, 0] }).pick("a", now)), "both at their limit: hold");
  ok(of({ a: [0.4, 0.5, 0], b: [null, 1, 60] }).pick(undefined, now).id === "a", "a new conversation: not the one whose week was full an hour ago");
  ok(of({ a: [0.5, 0.7, 0], b: [null, 0.95, 120] }).pick("a", now).id === "a", "the other's week at 95%, heard two hours ago: the conversation stays");
  ok(of({ a: [0.97, null, 40], b: [0.1, null, 40] }).pick("a", now).id === "b", "both heard 40 minutes ago, its own at 97% and the other at 10%: the other");
  {
    const p = of({ a: [0.95, null, 0], b: [0.95, null, 0] }), on = [];
    let mine = "a";
    for (let i = 0; i < 6; i++) { const at = now + i * 16 * MIN; mine = p.pick(mine, at).id ?? mine; on.push(mine); p.report(mine, { rateLimitType: "five_hour", utilization: 0.95, resetsAt: s(now + 4 * H) }, at); }
    ok(on.join("") === "aaaaaa", "both nearly full, a turn every 16 minutes: it doesn't go back and forth", on);
  }
  ok(of({ a: [1, null, 300], b: [0.5, null, 0] }).pick("a", now).id === "b" && of({ a: [1, null, 0], b: [0.5, null, 0] }).pick("a", now + 4 * H + MIN).id === "a", "a full window holds till its reset, and no longer");
  const f = join(home, "kept.json"); writeFileSync(f, JSON.stringify({ v: 1, data: { members: [{ id: "a", five_hour: { utilization: 1, resets_at: s(now + 2 * H) } }, { id: "b" }], samples: [] } }));
  ok(new Pool(f, ["a", "b"]).pick("a", now).id === "b", "…also one kept over a restart");
}
// ---- moving of itself: to one whose week has much more to lose
{
  const m = (id, week, hours, five = 0, o = {}) => ({ id, seven_day: { utilization: week, resets_at: s(now + hours * H) }, five_hour: { utilization: five, resets_at: s(now + 3 * H) }, seen: now, heard: { seven_day: now }, ...o });
  const go = (list, factor, cur = "a") => pick(list, cost, cur, now, factor).id;
  ok(MOVE_WARM === 3 && MOVE_COLD === 1.2, "(the two factors)");
  // (an example: half of one left that ends in 3 hours, beside those that don't)
  ok(go([m("a", 0.3, 100), m("b", 0.5, 3)], MOVE_WARM) === "b", "half of its week left, over in 3 hours: moved to, with the cache still there");
  ok(go([m("a", 0.5, 40), m("b", 0.5, 20)], MOVE_WARM) === "a" && go([m("a", 0.5, 40), m("b", 0.5, 20)], MOVE_COLD) === "b", "one twice as good: only once the cache is gone");
  ok(go([m("a", 0.5, 40), m("b", 0.5, 35)], MOVE_COLD) === "a", "one hardly better: never");
  ok(go([m("a", 0.5, 100, 0.8), m("b", 0.5, 90, 0)], MOVE_WARM) === "a", "its own 5 hours being 80% used is no reason to move");
  ok(go([m("a", 0.3, 100), m("b", 0.5, 3, 0.6)], MOVE_WARM) === "a" && go([m("a", 0.3, 100), m("b", 0.5, 3, 0.55, { reserved: 0.1 })], MOVE_WARM) === "a", "nor to one whose 5 hours are 60% used, counting turns begun");
  ok(go([m("a", 0.3, 100), m("b", 0.5, 3, 0, { limited_until: now + H })], MOVE_WARM) === "a", "nor to one at a limit");
  ok(go([m("a", 0.3, 100), m("b", 0.5, 3, 0, { heard: { seven_day: now - 3 * H } })], MOVE_WARM) === "a" && go([m("a", 0.3, 100, 0, { heard: { seven_day: now - 3 * H } }), m("b", 0.5, 3)], MOVE_WARM) === "a", "nor by numbers three hours old, of either's week");
  ok(go([m("a", 0.9, 160), { id: "b" }], MOVE_COLD) === "a" && go([{ id: "a" }, m("b", 0.5, 3)], MOVE_COLD) === "a", "nor when how much of either is used was never heard");
  ok(go([m("a", 0.3, 100), m("b", 0.5, 4), m("c", 0.5, 3)], MOVE_WARM) === "c", "of two, the one with more to lose");
  ok(go([m("a", 0.3, 100), m("b", 0.5, 4), m("c", 0.5, 3, 0.5)], MOVE_WARM) === "b", "…with the room in their 5 hours counted: many that move at once don't all take the same");
  ok(go([m("a", 0.2, 100, 0.85, { reserved: 0.2 }), m("b", 0.2, 100)], MOVE_WARM) === "a", "others' turns on its own don't drive it away");
  ok(pick([m("a", 0.2, 100, 0, { reserved: 0.3 }), m("b", 0.2, 101)], cost, undefined, now).id === "b", "…and a new conversation goes where fewer turns run");
  ok(weekScore({ id: "x" }, now) === undefined && close(weekScore(m("x", 0.5, 10), now), 0.05), "what a week has to lose an hour");
  ok(eq(limitWindows({ five_hour: null, seven_day: { utilization: 26, utilization_precise: 26.4, resets_at: new Date(now).toISOString() } }), [{ rateLimitType: "five_hour", utilization: 0, resetsAt: 0, none: true }, { rateLimitType: "seven_day", utilization: 0.264, resetsAt: s(now) }]) && !limitWindows(null).length && !limitWindows({ five_hour: { utilization: "9", resets_at: "?" }, seven_day: { utilization: 3 } }).length,
    "get_usage's answer: percent, its finer number, and only windows that say both");
}
// ---- as they're reported: which week is of now, and one model's own
{
  const at = (h) => s(now + h * H), W = (p, id, u, h, ago = 0) => p.report(id, { rateLimitType: "seven_day", utilization: u, resetsAt: at(h) }, now - ago * H), F = (p, id, u) => p.report(id, { rateLimitType: "five_hour", utilization: u, resetsAt: at(2) }, now);
  const two = (f) => { const p = new Pool(null, ["a", "b"]); f(p); F(p, "b", 0.1); return (model, cur = "a") => p.pick(cur, now, undefined, MOVE_WARM, model).id; };
  ok(two((p) => { W(p, "a", 0.8, 150); W(p, "b", 0.2, 10); })() === "b", "(both weeks just heard: it moves)");
  ok(two((p) => { W(p, "a", 0.8, 150, 4); W(p, "b", 0.2, 10); F(p, "a", 0.1); })() === "a", "its own week heard 4 hours ago, its 5 hours just now: it stays");
  ok(two((p) => { W(p, "a", 0.8, 150); W(p, "b", 0.2, 10, 4); })() === "a", "the other's week heard 4 hours ago, its 5 hours just now: it stays");
  ok(two((p) => { W(p, "a", 0.8, 150); W(p, "b", 0.2, -0.1, 1); })() === "a", "the other's week was over since: not taken as unused");
  ok(two((p) => { W(p, "a", 0.8, 150); W(p, "b", 0.2, -0.1, 1); })(undefined, null) === "a", "…nor for a new conversation, while another has room");
  const answer = (o) => limitWindows({ ...o }), iso = new Date(now + 5 * H).toISOString();
  for (const [what, o] of [["seven_day_opus", { seven_day_opus: { utilization: 100, resets_at: iso } }], ["model_scoped", { model_scoped: [{ display_name: "Opus", utilization: 99, utilization_precise: 99.5, resets_at: iso }] }]]) {
    const go = two((p) => { W(p, "a", 0.8, 150); W(p, "b", 0.2, 10); for (const w of answer(o)) p.report("b", w, now); });
    ok(go("claude-opus-5-6") === "a" && go("claude-opus-5-6", null) === "a" && go("claude-sonnet-5-6") === "b", `${what}: the other's week for Opus is used up: a chat on Opus stays, a new one goes elsewhere too, and one on Sonnet moves`);
  }
  const own = two((p) => { W(p, "a", 0.2, 10); W(p, "b", 0.2, 150); for (const w of answer({ seven_day_sonnet: { utilization: 100, resets_at: iso } })) p.report("a", w, now); });
  ok(own("claude-sonnet-5-6") === "b" && own("claude-opus-5-6") === "a", "its own week for its model used up: it goes on with another; one on another model stays");
  const p = new Pool(null, ["a"]); for (const w of answer({ model_scoped: [{ display_name: "Opus", utilization: 100, resets_at: iso }, { display_name: "../x", utilization: 1, resets_at: iso }, null] })) p.report("a", w, now);
  ok(Object.keys(p.members[0].models).join() === "opus" && nearlyFull(p.members[0], cost, now, "claude-opus-5-6")?.of === "model" && !nearlyFull(p.members[0], cost, now, "claude-haiku-5-5") && !limitedUntil(p.members[0], now), "…that is said of the model alone, and an odd name isn't kept", p.members[0]);
  // (a subscription can lose its 5-hour limit, and get one again)
  const q = new Pool(null, ["a", "b"]), week = { utilization: 20, resets_at: iso }, tell = (o) => { for (const w of limitWindows({ seven_day: week, ...o })) q.report("a", w, now); };
  tell({ five_hour: { utilization: 90, resets_at: iso } }); const had = q.members[0].five_hour?.utilization; tell({}); const kept = q.members[0].five_hour?.utilization; tell({ five_hour: null }); q.members[0].reserved = 0.9;
  ok(had === 0.9 && kept === 0.9 && !q.members[0].five_hour && !usedOf(q.members[0], now).five && availableAt(q.members[0], cost, now) === now && score(q.members[0], now) === weekScore(q.members[0], now), "an answer that says there's no 5-hour window: the number kept from before is gone, and turns begun hold nothing", q.members[0]);
  q.report("a", { rateLimitType: "five_hour", status: "rejected", resetsAt: s(now + 3 * H) }, now); const refused = limitedUntil(q.members[0], now); tell({ five_hour: null });
  ok(refused > now && limitedUntil(q.members[0], now) === undefined, "…nor does a refusal by that window hold any longer", q.members[0]);
  tell({ five_hour: { utilization: 5, resets_at: iso } });
  ok(q.members[0].five_hour?.utilization === 0.05 && !q.members[0].noFive && availableAt(q.members[0], cost, now) > now, "…one that says it again: it counts again", q.members[0]);
  ok(p.pick("a", now + 6 * H, undefined, MOVE_WARM, "claude-opus-5-6").id === "a", "…till its reset");
}
// ---- twelve subscriptions with made-up numbers, and ten agents for a day: they don't hop, and what would expire first is used
{
  const all = [[70, 50], [40, 140], [60, 70], [85, 65], [25, 80], [55, 45], [0, 160], [5, 110], [0, 125], [10, 95], [90, 55], [15, 85]];
  const p = new Pool(null, all.map((_, i) => `s${i}`)), week = all.map(([u]) => u / 100), five = all.map(() => 0), fiveAt = all.map(() => 0), on = Array(10).fill("s1");
  let moves = 0, seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let t = now; t < now + 24 * H; t += 6 * 60_000) for (let i = 0; i < on.length; i++) {
    all.forEach(([, h], k) => {
      if (fiveAt[k] <= t) { five[k] = 0; fiveAt[k] = t + 5 * H; }
      p.report(`s${k}`, { rateLimitType: "seven_day", utilization: week[k], resetsAt: s(now + h * H) }, t);
      p.report(`s${k}`, { rateLimitType: "five_hour", utilization: five[k], resetsAt: s(fiveAt[k]) }, t);
    });
    const id = p.pick(on[i], t, undefined, MOVE_WARM).id, k = Number(id?.slice(1));
    if (id && id !== on[i]) { moves++; on[i] = id; }
    const w = 0.001 * rnd(); if (id) { week[k] = Math.min(1, week[k] + w); five[k] = Math.min(1, five[k] + w / 0.12); }
  }
  ok(moves / on.length < 6, "ten agents for a day: each moves a few times at most", moves);
  ok(week[1] - 0.4 < 0.2, "…and of the 1.2 weeks they use, little is of the one they began on, whose week ends last but one", week);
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
