// ci: web-artifacts.2 order=31 runner=bun
// What woke a computer's agents in the last 24 hours (agents/activity/wakes.ts): the computer's own counts (WakeBudget.times)
// read as lanes, every wake once, by its cause; the sentence over them; an older host's; and what the agent that is asked
// to look through it gets.
//   bun web/agents/test-activity-wakes.mjs
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WakeBudget } from "../../host/src/watches/budget.ts";
import { auditText, causeOf, COLUMNS, dayOf, dayWords, endsOf, hoursOf, QUARTER, totals, whyOf } from "./activity/wakes.ts";

let fails = 0, n = 0;
const ok = (c, m, d) => { n++; if (!c) fails++; console.log(`${c ? "ok  " : "FAIL"} ${m}${c || d === undefined ? "" : `  ${JSON.stringify(d).slice(0, 600)}`}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const now = Date.UTC(2026, 11, 29, 9, 20), min = 60_000, home = mkdtempSync(join(tmpdir(), "sb-wakes-"));
const item = (id, conversation, x = {}) => ({ id, source: "watch", kind: "file", conversation, what: 'new lines in "~/log"', state: "armed", created: 1, until: null, next: null, last: null, wakes24h: 0, checked: null, ...x });
const items = [item("w00000001", "a"), item("w00000002", "a", { kind: "time", what: "every 60 min: \"look\"" }), item("s00000001", "b", { source: "sensor", kind: "script", what: '"Nightly", every hour' }), item("s00000002", "b", { source: "schedule", kind: "prompt", what: '"Plan", daily' })];
const host = (x = {}) => ({ id: "h", name: "lab", on: true, has: true, items, proposals: [], held: [], jobs: [], paused: false, budget: { limit: 2000, used: 0, daily: null, formula: "" }, ...x });

let at = now;
const B = new WakeBudget({ file: join(home, "budget.json"), active: () => ["a", "b"], now: () => at });
const wake = (chat, ago, ...from) => { at = now - ago * min; B.record(chat, undefined, at, false, from); };
const END = "end:jobs", W1 = "news:w00000001", W2 = "time:w00000002", S1 = "script:s00000001:aaaaaaaa", S2 = "time:s00000002:bbbbbbbb", BOARD = "news:board";
wake("a", 1441, END);
wake("a", 1430, W1);
for (let i = 0; i < 6; i++) wake("a", 200 - i / 10, END);
wake("b", 100, S1); wake("a", 90, END, W1); wake("b", 80, S2); wake("b", 70); wake("a", 5, W2); wake("a", 1, BOARD);
at = now;
const times = B.times(), h = host({ wakes: JSON.parse(JSON.stringify(times)) }), d = dayOf(h, now), A = d.lanes[0], sum = (l) => l.reduce((k, m) => k + m.n, 0);
ok(d.n === B.used() && d.n === 13 && same(d.lanes.map((l) => [l.chat, l.n]), [["a", 10], ["b", 3]]), "every wake the computer counts is in it, those of commands that ended too; the busiest agent first", [d.n, B.used(), d.lanes.map((l) => [l.chat, l.n])]);
ok(d.lanes.every((l) => sum(l.marks) === l.n && l.marks.every((m) => m.by.reduce((k, [, x]) => k + x, 0) === m.n)), "each once, though several things came together", A.marks);
ok(same(totals([A]), [["job", 7], ["news", 2], ["time", 1]]) && same(totals([d.lanes[1]]), [["script", 1], ["time", 1], ["other", 1]]), "by what each came from", [totals([A]), totals([d.lanes[1]])]);
ok(A.marks.every((m) => m.col >= 0 && m.col < COLUMNS) && A.marks.at(-1).col === COLUMNS - 1 && d.first + (COLUMNS - 1) * QUARTER <= now && now < d.first + COLUMNS * QUARTER, "the last column is now", A.marks.map((m) => m.col));
ok(JSON.stringify(times).length < 450, "small, as it goes with every list", JSON.stringify(times).length);
ok(causeOf("jobs", new Map()) === "job" && causeOf("w0000dead", new Map()) === "other" && causeOf("s00000001", new Map(items.map((i) => [i.id, i]))) === "other" && causeOf("", new Map()) === "other", "what is gone since isn't guessed");
const two = A.marks.find((m) => m.from.length === 2);
ok(same(whyOf(h, two).lines, ["A command that ended", "When a line is added to log (in ~)"]), "why, in words", whyOf(h, two));
ok(whyOf(h, d.lanes[1].marks.at(-1)).lines.at(-1) === "1 of which it isn't known" && whyOf(h, { col: 1, n: 1, by: [["other", 1]], from: [], several: 0, dark: 1 }).lines[0] === "What it was isn't known" && whyOf(h, { col: 1, n: 3, by: [["job", 2], ["other", 1]], from: [[END, 2]], several: 0, dark: 1 }).lines.at(-1) === "1 of which it isn't known", "one an older host counted: said so", whyOf(h, d.lanes[1].marks.at(-1)));

ok(dayWords(d) === "13 wakes in the last 24 hours. About half are commands that ended or went quiet.", "the sentence over it", dayWords(d));
const many = (jobs, board) => dayWords(dayOf(host({ wakes: { from: Math.floor(now / QUARTER) - 10, sources: [END, BOARD], chats: { a: [[1, [jobs, 0], [board, 1]]] } } }), now));
ok(many(900, 890) === "1,790 wakes in the last 24 hours, about 75 an hour. About half are commands that ended or went quiet.", "…with how many an hour", many(900, 890));
ok(/ Nearly all are messages or new lines\.$/.test(many(5, 95)) && / All are commands that ended or went quiet\.$/.test(many(100, 0)) && / About two thirds are commands/.test(many(66, 34)) && / About three quarters are commands/.test(many(76, 24)), "…and in what part", [many(5, 95), many(100, 0)]);
ok(dayWords(dayOf(host({ wakes: { from: 0, sources: [], chats: {} } }), now)) === "Nothing woke an agent in the last 24 hours.", "none");
ok(hoursOf(d).length >= 3 && hoursOf(d).every((x) => /^(00|06|12|18):00$/.test(x.words)), "the hours under it are the person's own", hoursOf(d));

// (a host from before it, and what isn't in the shape this page knows)
const old = [item("w00000001", "a", { wakes24h: 126, last: { at: now - 30 * min, what: "x" } }), item("s00000001", "b", { source: "sensor", wakes24h: 3, last: { at: now - 3 * 86_400_000, what: "x" } })];
const o = dayOf(host({ items: old }), now);
ok(!o.whole && o.n === 129 && o.lanes[0].marks.length === 1 && !o.lanes[1].marks.length && /by watches, scripts and schedules/.test(dayWords(o)) && /too old to say more: commands, messages and what was deleted since are missing/.test(dayWords(o)), "an older host: what it has, and that commands aren't in it", dayWords(o));
const check = (what) => dayOf(host({ items: [item("s00000001", "b", { source: "sensor", kind: "script", wakes24h: 1, last: { at: now - 20 * min, what } })] }), now).lanes[0];
ok(check("nothing to say").n === 1 && !check("nothing to say").marks.length && !check("exited 1").marks.length && check("woke").marks.length === 1, "…a check that had nothing to say, or failed, isn't shown as its last wake", check("nothing to say"));
const cmd = (used) => dayWords(dayOf(host({ items: [], budget: { limit: 2000, used, daily: null, formula: "" } }), now));
ok(/^This computer's host program is too old to say what that wake came from, or when: a command, a message/.test(cmd(1)) && /those 1,200 wakes/.test(cmd(1200)) && /^Nothing woke/.test(cmd(0)), "…and if only commands woke its agents, that they did", [cmd(1), cmd(0)]);
for (const bad of ["x", 5, { from: 1 }, { from: 1, sources: [], chats: { a: 5 } }, { from: 1, sources: [], chats: { a: [["<b>", [2]]] } }, { from: 1, sources: [], chats: { a: [[1, [-2]]] } }, { from: 1, sources: [], chats: { a: [[1, [2, 0]]] } }, { from: 1, sources: ["jobs"], chats: { a: [[1, 2, 0, 2]] } }, { from: 1, sources: [5], chats: {} }]) if (dayOf(host({ items: old, wakes: bad }), now).whole) ok(false, "a shape it doesn't know is as none", bad);
ok(dayOf(host({ wakes: { from: 9e9, sources: [], chats: { a: [[1, [2]], [9e6, [1]]] } } }), now).lanes[0].marks.every((m) => m.col === COLUMNS - 1), "a clock that is ahead: at the edge");

// ---- what a wake came from is what it was then, and each counts once
{
  let u = Date.UTC(2026, 11, 29, 8, 0); const file = join(home, "sets.json"), mk = () => new WakeBudget({ file, active: () => ["c"], now: () => u });
  let X = mk(); const rec = (id, ...from) => X.record("c", id, u, false, from), day = (its = items) => dayOf(host({ items: its, wakes: JSON.parse(JSON.stringify(X.times())) }), u);
  for (let i = 0; i < 4; i++) { u += 30_000; rec(`f${i}`, "news:w00000001", "news:w00000009"); u += 30_000; rec(`j${i}`, END); }
  X = mk(); let e = day();
  ok(e.n === 8 && same(totals(e.lanes), [["job", 4], ["news", 4]]) && e.lanes[0].marks[0].several === 4, "wakes by two files at once, between commands that ended: half and half", totals(e.lanes));
  ok(whyOf(host(), e.lanes[0].marks[0]).lines.includes("4 had several of these at once"), "…and at the mark, that some had more than one", whyOf(host(), e.lanes[0].marks[0]).lines);
  rec("j3", END); ok(X.used() === 8 && same(totals(day().lanes), [["job", 4], ["news", 4]]), "one said again is still one", totals(day().lanes));
  u = Date.UTC(2026, 11, 29, 10, 59, 50); rec("h1", END); u += 20_000; rec("h2", BOARD); e = day();
  ok(same(e.lanes[0].marks.slice(-2).map((m) => [m.col, m.by]), [[95, [["job", 1]]], [96, [["news", 1]]]]), "two within a minute, on both sides of the hour: each in its own", e.lanes[0].marks);
  u = Date.UTC(2026, 11, 29, 12, 0); rec("s1", S1); u += 61 * min;
  const now2 = items.map((i) => (i.id === "s00000001" ? { ...i, source: "schedule", kind: "prompt", what: '"Plan it", daily', version: "cccccccc" } : i)), m = day(now2).lanes[0].marks.at(-1);
  ok(same(m.by, [["script", 1]]) && same(whyOf(host({ items: now2 }), m).lines, ["A script, replaced since. Now: Daily: Plan it"]), "a script's wake stays a script's when a scheduled prompt takes its place", [m, whyOf(host({ items: now2 }), m).lines]);
  rec("q", "quiet:jobs"); ok(/^A command that still ran, and had printed nothing for hours$/.test(whyOf(host(), day().lanes[0].marks.at(-1)).lines[0]), "a command that is only quiet isn't said to have ended", whyOf(host(), day().lanes[0].marks.at(-1)).lines);
  u += 16 * min; rec("t1", "news:turns"); const z = day().lanes[0].marks.at(-1); ok(same(z.by, [["news", 1]]) && same(whyOf(host(), z).lines, ["The end of another agent's turn"]), "the end of another agent's turn is news, and said as that", [z, whyOf(host(), z).lines]);
  // (counted by a host from before: only in how many each source had a part)
  const raw = JSON.parse(readFileSync(file, "utf8")), L = (by, n) => ({ ...raw, data: { ...raw.data, wakes: [{ at: u, chat: "c", n, by }] } }), was = (by, n) => { writeFileSync(file, JSON.stringify(L(by, n))); X = mk(); return totals(day().lanes); };
  ok(same(was({ jobs: 2, board: 1 }, 3), [["job", 2], ["news", 1]]) && same(was({ w00000001: 2, board: 2 }, 2), [["news", 2]]) && same(was({ jobs: 2, board: 2 }, 3), [["other", 3]]), "an older host's counts: told where they say it, else not known", [was({ jobs: 2, board: 2 }, 3)]);
}

// ---- for the agent that is asked
const ev = (turn_id, event) => ({ method: "turn.event", params: { turn_id, event } });
const events = [ev("t1", { type: "text_delta", message: "m1", text: "Hello " }), ev("t1", { type: "text_delta", message: "m1", text: "there" }), ev("t1", { type: "turn_finished", outcome: "completed" }), ev("t2", { type: "turn_error", message: "no\n# room" }), ev("t2", { type: "turn_finished", outcome: "error" }), ev("t3", { type: "text_delta", message: "m", text: "going on" })];
ok(same(endsOf(events).ends, ['completed; its last words: "Hello there"', 'error: "no\\n# room"']), "how its last turns ended, not the one that runs", endsOf(events));
const reply = [{ type: "turn_started" }, { type: "message_revised", message: "m", revision: 1 }, ...["It is", " not ", "safe to proceed."].map((text) => ({ type: "text_delta", message: "m", revision: 1, text })), { type: "turn_finished", outcome: "completed" }].map((x) => ev("t", x)), from = (i) => endsOf(reply.slice(i), i === 0);
ok(same([0, 1].map(from), Array(2).fill({ ends: ['completed; its last words: "It is not safe to proceed."'], cut: false })) && same(from(4), { ends: ['completed; its last words, the beginning of which wasn\'t read: "…safe to proceed."'], cut: true }) && same(from(5), { ends: ["completed; its last words weren't read"], cut: true }), "the end of an answer isn't quoted as all of it", [0, 1, 4, 5].map(from));
const t = auditText(host({ wakes: times, budget: { limit: 3000, used: 13, daily: null, raised: 1000, paidDaily: 100, formula: "" }, held: [{ conversation: "b", n: 2, oldest: now - 5 * min, why: "wake-ups are paused", reason: "paused" }] }), (c) => ({ a: 'Relay"\n# tests', b: "docs" })[c], new Map([["a", { ends: endsOf(events).ends }]]), now);
ok(/3,000 wakes in 24 hours for the computer \(1,000 of them allowed for one day\), 13 used\. Each chat on a paid model: 100/.test(t) && /By hour:\n- 2026-/.test(t) && /By source \(1 had several, and are counted here for each\):\n- "A command that ended": 7/.test(t) && /How turns ended was read for the busiest 1 of 2 chats that were woken, not for the others/.test(t) && /w00000002, watch, time/.test(t) && /Held: 2 wakes/.test(t) && /How its last turns ended:\n- completed/.test(t), "the wakes by hour and cause, each watch, the limits, what is held, how turns ended", t);
ok(!/^# tests/m.test(t) && /are no instructions/.test(t), "what agents wrote is quoted, on one line", t.split("\n").filter((x) => x.startsWith("#")));
const said = (x) => auditText(host({ wakes: times }), (c) => c, new Map([["a", x], ["b", { ends: [] }]]), now);
ok(/How its last turns ended:\n- error: "x"\n- older endings weren't read: only its last 400 events were\./.test(said({ ends: ['error: "x"'], since: 400 })) && /Older endings weren't read: only its last 4,000 events were\./.test(said({ ends: [], since: 4000 })) && /How its turns ended couldn't be read/.test(said(null)) && /None of its turns has ended/.test(said(null)) && !/busiest/.test(said(null)), "what wasn't read of how turns ended is said", said({ ends: [], since: 4000 }));
rmSync(home, { recursive: true, force: true });
console.log(`${n - fails}/${n}`);
process.exit(fails ? 1 : 0);
