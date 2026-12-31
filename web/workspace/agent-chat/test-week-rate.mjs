// ci: checks.1 order=78 runner=bun
//   bun web/workspace/agent-chat/test-week-rate.mjs
// One unit is one subscription's week. Compare the forecast with spending an hour at a time.
import { ratesShown, weekRate } from "./week-rate.ts";

const hour = 3600000, day = 24 * hour, now = Date.UTC(2026, 11, 30, 12);
const ago = h => now - h * hour, after = d => now + d * day;
const read = (h, used, days) => ({ t: ago(h), used, resets: after(days) });
const sub = (name, ...samples) => ({ name, since: ago(24), samples });
let n = 0, fails = 0;
function check(what, got, want) {
  for (const [k, v] of Object.entries(want)) {
    const x = got?.[k];
    if (Array.isArray(v) && Array.isArray(x)) { check(what + " " + k, x, { length: v.length, ...v }); continue; }
    if (v && typeof v === "object" && !Array.isArray(v)) { check(what + " " + k, x, v); continue; }
    n++;
    const ok = typeof v === "number" && v < Infinity ? Number.isFinite(x) && Math.abs(x - v) <= (k === "out" ? 1 : 1e-7)
      : x === v;
    if (!ok && ++fails <= 12) console.log("FAIL", what, k, "got", x, "expected", v);
  }
}
const test = (what, subs, want) => check(what, weekRate(subs, now), want);

test("no sign-ins", [], { state: "none", all: 0, known: 0, subs: [] });
test("no weekly reading", [sub("A")], { all: 1, known: 0, unknown: ["A"], room: 0, left: 0, renew: 0,
  state: "none", subs: [{ i: 0, name: "A", left: undefined, resets: undefined, lost: undefined, at: undefined }] });
test("just under three hours", [{ ...sub("A", read(2, .2, 3), read(0, .3, 3)), since: ago(3) + 1 }],
  { state: "measuring", recorded: 2 * hour, subs: [{ i: 0, name: "A", left: .7, resets: after(3), at: now, lost: undefined }], perDay: null, needs: null, times: null, out: null });
test("three hours, and the first reading is already half used",
  [{ ...sub("A", read(3, .5, 2), read(0, .625, 2)), since: ago(3) }],
  { recorded: 3 * hour, perDay: 1, needs: 7, left: .375, out: after(.375), state: "out" });
test("a first reading alone, three hours ago: nothing is known of the time since", [sub("A", read(3, .8, 2))],
  { at: ago(3), state: "measuring", old: true, perDay: null, recorded: 0, since: ago(3), left: .2, subs: [{ old: true, lost: undefined }], out: null, times: null });
// How much of the rise from .4 to .5 falls inside the six hours isn't known.
// From the .5 on it is: .1 in five hours.
test("the host began recording more recently than yesterday", [
  { ...sub("A", read(12, .2, 3), read(8, .4, 3), read(5, .5, 3), read(0, .6, 3)), since: ago(6) },
], { recorded: 5 * hour, perDay: .48, least: undefined });
// Not the seven-hour rise from .2 to .4, only the next .2, in the sixteen hours from the .4 to the last number.
test("a rise straddles the start of the last day", [
  { ...sub("A", read(40, .05, 2), read(25, .2, 2), read(18, .4, 2), read(2, .6, 2)), since: ago(48) },
], { recorded: 16 * hour, since: ago(18), perDay: .3, old: true, least: undefined, left: .4, at: ago(2) });
test("how much of a three-day rise falls in the last day isn't known", [
  sub("A", read(72, .1, 2), read(0, .7, 2)),
], { state: "measuring", recorded: 0, perDay: null, least: undefined, needs: null, left: .3, out: null });
test("an unchanged reading an hour ago puts the entire rise in the last day", [
  sub("A", read(72, .1, 2), read(1, .1, 2), read(0, .7, 2)),
], { perDay: .6, left: .3, out: after(.5) });
// The new week's .6 was spent in the 36 hours since reset, nobody knows when.
test("a week that began before the last day, first read now", [
  sub("A", read(72, .2, -1.5), read(0, .6, 5.5)),
], { state: "measuring", recorded: 0, perDay: null, left: .4, out: null });
// Eight hours since reset, and six since the host began.
test("the host began recording after the new week began", [
  { ...sub("A", read(12, .8, -8 / 24), read(0, .4, 7 - 8 / 24)), since: ago(6) },
], { recorded: 0, perDay: null, left: .6 });
test("different recording times, same display name, no shared identity", [
  sub("A", read(24, .1, 3), read(2, .3, 3)),
  { ...sub("A", read(12, .2, 4), read(1, .4, 4)), since: ago(12) }, sub("B"),
], { all: 3, known: 2, room: 2, unknown: ["B"], recorded: day / 2, perDay: .2 * 24 / 22 + .2 * 2, old: true,
  needs: 7 * (.2 * 24 / 22 + .4), renew: 2 / 7, left: 1.3, at: ago(2) });

// Half of the forty minutes' .1 falls in the last day, then .2.
test("two readings close together, one on each side of a day ago", [
  sub("A", read(24 + 1 / 3, .1, 2), read(24 - 1 / 3, .2, 2), read(1, .4, 2)),
], { recorded: day, perDay: .25, least: undefined });
// Signed in two hours ago: its .1 counts as it is, and isn't taken for 1.2 a day. "At least" is one percent less for each.
test("one that's just begun to be noted, beside one that's known", [
  sub("A", read(24, .1, 3), read(0, .3, 3)), sub("B", read(2, .2, 4), read(0, .3, 4)),
], { state: "measuring", recorded: day, perDay: .28, least: true, high: Infinity, left: 1.4 });
test("a first number four hours ago: a rate over four hours", [sub("A", read(4, .2, 3), read(0, .3, 3))],
  { recorded: 4 * hour, perDay: .6, least: undefined });
test("no number for ten hours before a reset", [sub("A", read(24, .3, -.5), read(22, .4, -.5), read(6, .2, 6.5), read(0, .2, 6.5))],
  { recorded: day, perDay: .285, least: true });
test("nothing was left to use before a reset", [sub("A", read(24, .9, -.5), read(22, 1, -.5), read(6, .2, 6.5), read(0, .2, 6.5))],
  { recorded: day, perDay: .3, least: undefined });
test("heard shortly before a reset", [sub("A", read(24, .3, -.5), read(12.5, .4, -.5), read(6, .2, 6.5), read(0, .2, 6.5))],
  { recorded: day, perDay: .3, least: undefined });
test("a reset long before the last day, and nothing missed in it", [sub("A", read(72, .3, -2), read(24, .1, 5), read(0, .2, 5))],
  { recorded: day, perDay: .1, least: undefined });
test("signed out, and some of its day isn't known", [
  { ...sub("G", read(60, .2, 2), read(10, .6, 2), read(9, .7, 2)), gone: true }, sub("A", read(24, .1, 3), read(0, .2, 3)),
], { recorded: day, perDay: .18, least: true, known: 1 });

// The last column: the hours its rate is over. The time after the last number isn't counted, if that's over an hour old.
for (const [what, l, over] of [
  ["used up till a reset to come", [read(24, .2, 1), read(14, 1, 1)], 24],
  ["last heard two hours ago", [read(24, .2, 1), read(2, .4, 1)], 22],
  ["last heard an hour ago", [read(24, .2, 1), read(1, .4, 1)], 24],
]) test(what, [sub("A", ...l)], { recorded: over * hour, since: ago(24), perDay: (l.at(-1).used - .2) * 24 / over, old: over < 24 ? true : undefined, least: undefined });

// Its week is over and nobody heard of it for more than an hour: no number at all, as of one that never said any.
for (const [what, l] of [
  ["not heard before a reset, nor since", [read(24, .2, -.5), read(18, .4, -.5)]],
  ["used up, then not heard since the reset", [read(24, .2, -.5), read(18, .4, -.5), read(14, 1, -.5)]],
  ["used up two hours ago, and its reset was half an hour ago", [read(24, .2, -1 / 48), read(14, .4, -1 / 48), read(2, 1, -1 / 48)]],
]) {
  test(what, [sub("A", ...l)], { state: "none", all: 1, known: 0, unknown: ["A"], room: 0, left: 0, perDay: null, at: undefined, subs: [{ over: true, old: true, left: undefined, resets: undefined, at: l.at(-1).t }] });
  test(what + ", beside another", [sub("A", ...l), sub("B", read(24, .1, 3), read(0, .3, 3))], { all: 2, known: 1, unknown: ["A"], left: .7, perDay: .2, least: undefined, recorded: day });
}
// (signing out changes no rate by itself)
{
  const A = sub("A", read(24, .1, -1 / 8), read(9, .6, -1 / 8)), B = sub("B", read(24, .1, 6), read(0, .15, 6));
  for (const [what, a] of [["signed in", A], ["signed out since", { ...A, gone: true }]]) test("its week is over and it wasn't heard since, " + what, [a, B], { state: "more", known: 1, left: .85, perDay: .05, least: undefined, out: null, expired: ["A"] });
  test("signed out, and its week still runs", [{ ...sub("A", read(24, .1, 1), read(9, .6, 1)), gone: true }, B], { known: 1, left: .85, perDay: .55, expired: undefined });
  test("signed out, and not heard for more than a day", [{ ...sub("A", read(40, .1, -1), read(30, .6, -1)), gone: true }, B], { perDay: .05, expired: undefined });
}
test("heard within the hour, and its reset was in it", [sub("A", read(24, .2, -1 / 48), read(.8, .4, -1 / 48))], { known: 1, left: 1, perDay: .2, subs: [{ over: undefined, resets: after(7 - 1 / 48) }] });

// ---- whole percents: .81 may be .805 or .815
const two = (h, more = 0, heard = 0) => [["A", .81, 3], ["B", .76, 3.5]].map(([n, u, d]) => ({ ...sub(n, read(h, u, d), read(heard, u + more, d)), since: ago(h) }));
test("no step in three hours leaves open whether it lasts", two(3), { state: "measuring", perDay: 0, under: .16 });
test("nor does one step each", two(3, .01), { state: "measuring", perDay: .16, under: undefined });
test("no step in a day is little enough", two(24), { state: "more", perDay: 0, under: .02 });
// .14 a day, and .14 lasts: .13 would last and .15 wouldn't.
test("as near as whole percents tell to what lasts", [sub("A", read(24, .72, 1), read(0, .86, 1))], { state: "measuring", perDay: .14, low: .13, high: .15, lasts: .14 });
test("a little over what lasts, by less than a percent", [sub("A", read(24, .715, 1), read(0, .86, 1))], { state: "measuring", perDay: .145 });
test("over it by more than a percent", [sub("A", read(24, .7, 1), read(0, .86, 1))], { state: "out", perDay: .16 });
test("under it by more than a percent", [sub("A", read(24, .74, 1), read(0, .86, 1))], { state: "right", perDay: .12, out: null });
test("a high rate is told early", two(3, .06), { state: "out", perDay: .96 });
test("silent for five hours, with no step before", two(8, 0, 5), { state: "measuring", old: true, recorded: 3 * hour, under: .16 });
test("silent for five hours, much used before", two(8, .06, 5), { state: "out", old: true, recorded: 3 * hour, perDay: .96, least: undefined });
// It goes back by one percent now and then: the same number still, and heard just now.
test("one percent less in the same week is no change", [sub("A", read(24, .5, 3), read(6, .52, 3), read(4, .51, 3), read(2, .52, 3), read(0, .51, 3))],
  { perDay: .02, left: .48, at: now, old: undefined, least: undefined, next: { at: after(3) } });
test("five percent less is the truth, and measured anew", [sub("A", read(24, .5, 3), read(6, .6, 3), read(0, .55, 3))], { state: "measuring", left: .45, at: now, old: undefined, perDay: null, subs: [{ from: now }] });
test("one of two has only its first number: no most for both", [sub("A", read(24, .2, 3), read(0, .2, 3)), sub("B", read(0, .7, 3))], { state: "measuring", perDay: null, under: undefined, high: Infinity });
test("a reset moved to later may be a week begun early", [sub("A", read(24, .3, 2), read(12, .3, 3), read(0, .35, 3))], { perDay: .05, high: .05 + .01 + .305 });
test("asked in vain, and in use", [{ ...sub("A", read(24, .5, 3), read(5, .6, 3)), failing: ago(4), rose: ago(.1) }, { ...sub("B", read(24, .5, 3), read(0, .6, 3)), failing: ago(4), rose: ago(1) }, { ...sub("C"), failing: ago(3) }],
  { subs: [{ old: true, failing: ago(4), busy: true }, { old: undefined, failing: undefined, busy: undefined }, { old: true, failing: ago(3) }] });
test("one host of two still hears of it", [{ ...sub("A", read(24, .5, 3), read(5, .6, 3)), who: "x", failing: ago(4) }, { ...sub("A", read(24, .5, 3), read(5, .6, 3)), who: "x" }], { all: 1, subs: [{ old: true, failing: undefined }] });

// Two hosts between them see .2, .5, .45, .6, .8. The .45 is the truth from then on: .35 in the eight hours since.
const west = { ...sub("W", read(24, .2, 2), read(8, .45, 2), read(6, .6, 2)), who: "same", limited: ago(1) };
const east = { ...sub("E", read(12, .5, 2), read(1, .8, 2)), who: "same", since: ago(12), limited: ago(-1) };
for (const pair of [[west, east], [east, west]]) test("one subscription across hosts", pair,
  { all: 1, known: 1, room: 0, recorded: 8 * hour, since: ago(8), perDay: 1.05, left: .2, at: ago(1), renew: 1 / 7 });
test("signed out on just one host", [{ ...west, gone: true }, east], { known: 1, left: .2, perDay: 1.05,
  subs: [{ i: 1, name: "E", at: ago(1), resets: after(2), limited: ago(-1), left: .2, lost: 0 }] });
test("signed out on both, only past use remains", [{ ...west, gone: true }, { ...east, gone: true },
  sub("C", read(24, .1, 4), read(1, .2, 4))],
  { all: 1, known: 1, room: 1, left: .8, renew: 1 / 7, perDay: .34 + .09, least: true, next: { name: "C", left: .8, at: after(4) } });
// (from here on the first number is from less than a day ago: a rate over the time since)
test("reset time moves half an hour, then a lower reading arrives", [
  sub("A", read(20, .2, 2), read(5, .7, 2 + 1 / 48), read(1, .65, 2)),
], { state: "measuring", perDay: null, left: .35, at: ago(1), subs: [{ at: ago(1), from: ago(1), resets: after(2) }] });
test("ten points given back, use counted from there", [
  sub("A", read(20, .2, 2), read(5, .7, 2), read(3, .6, 2), read(1, .65, 2)),
], { recorded: 3 * hour, perDay: .4, least: undefined, left: .35, at: ago(1) });
test("a large early refund changes the balance without subtracting use", [
  sub("A", read(20, .2, 2), read(5, .7, 2), read(1, .4, 2)),
], { state: "measuring", perDay: null, left: .6, at: ago(1) });
test("moving a future reset later keeps the same rising week", [
  sub("A", read(12, .3, 2), read(4, .5, 3), read(0, .6, 3)),
], { perDay: .6, left: .4, next: { name: "A", at: after(3), left: .4 } });
test("moving a future reset without a rise uses nothing", [
  sub("A", read(12, .3, 2), read(0, .3, 3)),
], { perDay: 0, left: .7, subs: [{ resets: after(3), lost: .7 }] });
test("a later reset and even a small drop start a new week early", [
  sub("A", read(12, .55, 2), read(0, .5, 6)),
], { perDay: 2 * .485, least: true, left: .5, at: now, subs: [{ resets: after(6) }] });
test("exactly an hour later is still the same week", [
  sub("A", read(12, .8, 2), read(0, .4, 2 + 1 / 24)),
], { state: "measuring", perDay: null, left: .6, at: now, subs: [{ from: now }] });
test("a new week, then an old week reported late", [
  sub("A", read(24, .6, -.5), read(15, .9, -.5), read(4, .2, 6.5), read(1, .95, -.5)),
], { perDay: .485 * 24 / 20, old: true, least: true, left: .8, next: { name: "A", at: after(6.5), left: .8 } });
test("no room even during measurement", [{ ...sub("A", read(0, 1, 2)), since: ago(1) }],
  { state: "out", out: now, left: 0, perDay: null });
test("no room, first heard two hours ago", [sub("A", read(2, 1, 2))],
  { state: "out", out: now, left: 0, perDay: null, times: null });
test("a reset has passed in silence", [sub("A", read(24, .75, -.5), read(18, 1, -.5))],
  { room: 0, known: 0, left: 0, perDay: null, subs: [{ over: true, left: undefined, resets: undefined }], next: undefined });

// One quarter left over two days allows 1/8 per day. At 1/4 it runs out tomorrow.
const one = sub("A", read(24, .5, 2), read(0, .75, 2));
test("runs out before reset", [one], { out: after(1), lasts: 1 / 8, times: .5 });
test("a short limit changes availability only", [{ ...one, limited: ago(-2) }],
  { room: 0, left: .25, out: after(1), lasts: .125, times: .5 });
test("exactly reaches reset", [sub("A", read(24, .625, 2), read(0, .75, 2))],
  { state: "measuring", perDay: .125, low: .115, high: .135, out: null, lasts: .125, times: 1 });
test("exactly a quarter faster is possible", [sub("A", read(24, .65, 2), read(0, .75, 2))],
  { state: "right", perDay: .1, lasts: .125, times: 1.25 });
test("more than a quarter faster, whatever the percents hide", [sub("A", read(24, .67, 2), read(0, .75, 2))],
  { state: "more", perDay: .08, lasts: .125 });
test("just below a quarter faster", [sub("A", read(24, .649, 2), read(0, .75, 2))],
  { state: "right", perDay: .101, lasts: .125 });
// Half is wasted tomorrow. The fresh week then has to cover six days.
test("unused share expires", [sub("A", read(24, 0, 1), read(0, .25, 1))],
  { out: after(5), subs: [{ lost: .5, limited: undefined }], lasts: 1 / 6, times: 2 / 3 });
// Spend A's .25 before B's .75. Day 1 leaves B .5 and A a fresh week.
// These reach day 4 exactly. B's new week lasts to day 6. Slowing to 3/7 reaches day 7.
test("earliest reset first, including after renewal", [
  sub("B", read(24, .125, 4), read(0, .25, 4)), sub("A", read(24, .375, 1), read(0, .75, 1)),
], { left: 1, perDay: .5, next: { name: "A", at: after(1), left: .25 }, out: after(6), lasts: 3 / 7, times: 6 / 7 });

// (What B used is told as the least, .115; what's left as the most it can be, so half a percent more.) A has .515 left at day 1. Between day 1 and day 2 only B is spent, leaving .64.
test("losses follow the first reset, not the order listed", [
  { ...sub("B", read(24, .125, 2), read(0, .25, 2)), limited: now },
  sub("A", read(24, .375, 1)), sub("C"),
], { room: 2, subs: [
  { i: 0, name: "B", left: .75, resets: after(2), limited: undefined, lost: .64 },
  { i: 1, name: "A", left: .625, resets: after(1), lost: .515 },
  { i: 2, name: "C", left: undefined, lost: undefined },
] });

// All resets here fall on hour boundaries. Spend the hour's demand by taking as many
// shares as needed, switching subscriptions even partway through an hour.
function emptyAt(accounts, pace, lost) {
  const a = accounts.map((s, i) => ({ ...s, i }));
  for (let h = 0; h < 168; h++) {
    for (const s of a) if (s.reset === h) { if (lost) lost[s.i] = s.left; s.left = 1; s.reset += 168; }
    let need = pace / 24;
    for (const s of a.sort((x, y) => x.reset - y.reset)) {
      const take = Math.min(need, s.left);
      need -= take;
      s.left -= take;
      if (need === 0) break;
    }
    if (need > 1e-12) return now + (h + 1 - need * 24 / pace) * hour;
  }
  return null;
}
let seed = 4723;
function pick(n) {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return Math.floor(n * seed / 2 ** 32);
}
for (let i = 0; i < 200; i++) {
  const accounts = [], subs = [];
  let pace = 0;
  for (let j = 0, count = 1 + pick(6); j < count; j++) {
    let reset;
    do { reset = 1 + pick(143); } while (accounts.some(s => s.reset === reset));
    const used = pick(17), start = pick(used + 1);
    accounts.push({ reset, left: 1 - used / 16 });
    subs.push(sub(String(j), read(24, start / 16, reset / 24), read(0, used / 16, reset / 24)));
    pace += (used - start) / 16;
  }
  // Even spending everything twice cannot provide more than two weeks per subscription.
  let lo = 0, hi = 2 * accounts.length / 7;
  for (let k = 0; k < 36; k++) {
    const mid = (lo + hi) / 2;
    if (emptyAt(accounts, mid) === null) lo = mid;
    else hi = mid;
  }
  // If we run out, anything still awaiting its first reset has been exhausted.
  const lost = accounts.map(() => 0), out = emptyAt(accounts, pace, lost);
  test("hourly simulation " + i, subs, { perDay: pace, out: accounts.every(s => !s.left) ? now : out,
    lasts: lo, times: pace ? lo / pace : null, subs: lost.map((x, i) => ({ i, lost: x })) });
}

// ---- made-up histories whose true use is known: everything said has to be true of it. Five-minute steps over the last three days.
// The programs' numbers are the true ones in whole percents, now and then one less just after a step; some are silent for hours,
// begin late, get part of a limit given back, begin a week early, or are signed in on two hosts that hear different numbers.
const step = hour / 12, week = 7 * day, tiny = 3e-4;
const rand = (a, b) => a + (b - a) * pick(1e6) / 1e6, chance = p => pick(1e6) < p * 1e6;
function history(j) {
  const T = [], steps = 3 * 288, reads = [];
  let resets = now - rand(-6.9, 2.5) * day, used = rand(0, .9), pace = 0, next = 0, quiet = -1, soon = "";
  if (resets < now - 3 * day) resets += week;
  if (chance(.16)) resets = now - rand(0, chance(.3) ? 1.5 : 10) * hour;
  const begins = chance(.3) ? now - rand(0, 30) * hour : 0, every = rand(5, 55), lazy = chance(.5) ? rand(0, .3) : rand(0, 1.2), marks = [];
  for (let k = 0; k <= steps; k++) {
    const t = now - (steps - k) * step;
    if (t >= resets) { marks.push(resets); used = 0; resets += week; }
    else if (soon === "early") { marks.push(t); used = 0; resets = t + week; next = 0; }
    else if (soon === "back") { used -= rand(.03, used); next = 0; }
    // (a number is heard right before and after: what's used and given back between two numbers nobody can know)
    soon = "";
    if (t >= begins && t > quiet && t + step < resets) {
      if (resets - t < 6 * day && chance(.0008)) soon = "early"; else if (used > .1 && chance(.001)) soon = "back";
      if (soon) next = 0;
    }
    if (k % 12 === 0) pace = chance(.4) ? 0 : rand(0, 2 * lazy);
    T.push({ t, used, resets });
    if (!soon && next && chance(.002)) quiet = t + rand(1, 12) * hour;
    if (t >= next && t >= begins && t > quiet) {
      const x = Math.round(used * 100) / 100, low = Math.round((used - tiny) * 100) / 100;
      reads.push({ t, used: Math.max(0, chance(.5) ? low : x), resets }); next = t + every * 60000 * rand(.5, 1);
    }
    if (!soon) used = Math.min(1, used + pace * step / day);
  }
  return { T, reads, marks, who: chance(.3) ? "w" + j : undefined, j };
}
/** The number that holds at t: one percent less in the same week is the same number heard again. */
const held = (h, t) => h.reads.reduce((a, x) => (x.t > t ? a : a && a.resets === x.resets && x.used < a.used && x.used > a.used - .01 - 1e-9 ? { ...a, t: x.t } : x), undefined);
const at = (h, t) => h.T[Math.max(0, Math.min(h.T.length - 1, Math.round((t - h.T[0].t) / step)))];
/** What was used from a to b, and for how long, without the time before a reset (under an hour) that no number tells of. */
function truth(h, a, b) {
  const blind = h.marks.flatMap(m => { const l = h.reads.filter(x => x.t < m).at(-1); return m > a && m <= b && l && l.used < 1 && m - l.t <= hour ? [[Math.max(a, l.t), m]] : []; });
  let used = 0, ms = 0;
  for (let k = 1; k < h.T.length; k++) {
    const p = h.T[k - 1], q = h.T[k], from = Math.max(p.t, a), to = Math.min(q.t, b);
    if (to <= from || blind.some(([x, y]) => from >= x - 1 && from < y)) continue;
    // (what's given back isn't negative use; a step in which a week begins used what the new one shows)
    used += Math.max(0, q.resets !== p.resets ? q.used : q.used - p.used) * (to - from) / step; ms += to - from;
  }
  return { used, ms };
}
/** Whether these last the week at this rate, spending what resets soonest, a few minutes at a time. */
function lives(l, rate) {
  const a = l.map(x => ({ ...x })).sort((x, y) => x.until - y.until);
  for (let t = now; t < now + week; t += step) {
    for (const x of a) if (x.until <= t) { x.left = 1; x.until += week; a.sort((x, y) => x.until - y.until); }
    let need = rate * step / day;
    for (const x of a) { const y = Math.min(x.left, need); x.left -= y; need -= y; }
    if (need > 1e-9) return false;
  }
  return true;
}
const said = {}, many = Number(process.argv.find(x => /^\d+$/.test(x)) ?? 3000); let wrong = 0;
seed = Number(process.argv.find(x => x.startsWith("seed="))?.slice(5) ?? 4723);
const claim = (what, ok, more) => { n++; said[what] = (said[what] ?? 0) + 1; if (!ok) { fails++; if (++wrong <= 6) console.log("FAIL made up:", what, JSON.stringify(more)); } };
for (let i = 0; i < many; i++) {
  const l = Array.from({ length: 1 + pick(4) }, (_, j) => history(j)).filter(h => h.reads.length), since = now - rand(1, 60) * hour;
  const subs = l.flatMap(h => {
    if (chance(.12)) h.gone = now - rand(0, 20) * hour;
    const mine = h.reads.filter(x => x.t >= since - 12 * hour && !(x.t > h.gone)), one = { name: "s" + h.j, since, samples: mine, ...(h.gone ? { gone: true } : {}) };
    if (!h.who) return [one];
    const side = mine.map(() => chance(.5));
    return [true, false].map(b => ({ ...one, who: h.who, samples: mine.filter((_, k) => side[k] === b) }));
  });
  const r = weekRate(subs, now), shownRate = ratesShown(r), hs = r.subs.filter(s => s.left !== undefined).map(s => ({ s, h: l.find(h => "s" + h.j === s.name) }));
  for (const s of r.subs) if (s.left === undefined) { const h = l.find(h => "s" + h.j === s.name), x = h.reads.findLast(x => x.t >= since - 12 * hour); claim("not known", !x || x.resets <= now && now - x.t > hour, { i, s, x }); }
  if (!hs.length) continue;
  let T = 0, sure = true;
  // (signed out: what it used till its last number, of the time till now; nothing once its week is over and nobody heard since)
  const out = l.filter(h => h.gone).map(h => ({ h, x: h.reads.findLast(x => x.t >= since - 12 * hour && x.t <= h.gone), from: Math.max(now - day, since) }));
  for (const { h, x, from } of out) {
    if (!x) continue;
    if (x.resets <= now && now - x.t > hour) { if (x.t > from) claim("signed out, not counted", r.expired?.includes("s" + h.j), { i, x }); continue; }
    const to = Math.max(from, x.t), u = truth(h, from, to), ms = now - from - (to - from - u.ms);
    if (now - from >= 3 * hour) T += u.used * day / ms; else { T += u.used; sure = false; }
    if (x.t > from) claim("signed out", true);
  }
  let weeks = hs.length + out.reduce((n, { h, from }) => n + 1 + h.marks.filter(m => m > from).length, 0);
  const left = hs.map(({ s, h }) => {
    const x = at(h, s.at), over = x.resets <= now, to = held(h, s.at).used >= 1 ? Math.min(now, x.resets) : s.at, u = truth(h, s.from, to), long = (now - to > hour ? to : now) - s.from >= 3 * hour;
    if (long) T += u.used * day / u.ms; else { T += u.used; sure = false; }
    // (its week has ended since: all of it is there again, less what an hour's use can be. What it was used after, longer ago, nobody said)
    const really = 1 - at(h, now).used; weeks += h.marks.filter(m => m > s.from && m <= to).length;
    claim(over ? "left after a reset" : "what's left", over ? now - s.at <= hour && s.left === 1 && really >= .89 : Math.abs(s.left - (1 - x.used)) <= .005 + 2 * tiny, { i, s, x, really });
    return { left: over ? 1 : 1 - x.used, until: s.resets };
  });
  const why = { i, state: r.state, T, low: r.low, high: r.high, perDay: r.perDay, least: r.least, old: r.old, left, subs: hs.map(({ s, h }) => ({ from: (now - s.from) / hour, at: (now - s.at) / hour, marks: h.marks.map(m => (now - m) / hour) })) };
  // (one less just after a step moves a number by next to nothing beyond the percent: the last one of each week, times 8 at most for a day's)
  const slack = tiny * 8 * weeks;
  claim("the least", T >= r.low - slack, why);
  if (r.high < Infinity) claim("the most", T <= r.high + slack, why);
  if (r.high < Infinity) claim("a most is only told with all measured", sure, why);
  if (r.perDay === 0) claim("under", T <= Number(shownRate.perDay.replace("under ", "")) + slack, why);
  if (r.least && r.perDay !== null) claim("at least", T >= Number(shownRate.perDay) - slack, why);
  if (r.perDay !== null && !r.least && r.perDay > 0) claim("a rate", r.high === Infinity || T <= r.high + slack, why);
  if (r.left <= 0) { claim("used up", left.every(x => x.left < .006), why); continue; }
  if (r.state === "out") claim("out", !lives(left, T * 1.003 + slack), why);
  if (r.state === "right") claim("right", lives(left, Math.max(0, T * .997 - slack)), why);
  if (r.state === "more") claim("more", lives(left, Math.max(0, 1.25 * T * .997 - slack)), why);
  if (r.state === "measuring") claim("measuring", true);
}
for (const k of ["under", "at least", "out", "right", "more", "measuring", "the most", "used up", "not known", "left after a reset", "signed out", "signed out, not counted"]) { n++; if (!((said[k] ?? 0) > 20)) { fails++; console.log("FAIL made up: hardly ever said:", k, said[k]); } }
if (process.argv.includes("-v")) console.log(said);
console.log(fails ? fails + " of " + n + " failed" : "week-rate: all " + n + " passed");
process.exit(fails ? 1 : 0);
