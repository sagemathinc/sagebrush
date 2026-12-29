// ci: web-artifacts.2 order=31 runner=bun
// What woke a computer's agents in the last 24 hours (agents/activity/wakes.ts): the computer's own counts (WakeBudget.times)
// read as lanes, every wake once, by its cause; the sentence over them; an older host's; and what the agent that is asked
// to look through it gets.
//   bun web/agents/test-activity-wakes.mjs
import { mkdtempSync, rmSync } from "node:fs";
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
wake("a", 1441, "jobs");
wake("a", 1430, "w00000001");
for (let i = 0; i < 6; i++) wake("a", 200 - i / 10, "jobs");
wake("b", 100, "s00000001"); wake("a", 90, "jobs", "w00000001"); wake("b", 80, "s00000002"); wake("b", 70); wake("a", 5, "w00000002"); wake("a", 1, "board");
at = now;
const times = B.times(), h = host({ wakes: JSON.parse(JSON.stringify(times)) }), d = dayOf(h, now), A = d.lanes[0], sum = (l) => l.reduce((k, m) => k + m.n, 0);
ok(d.n === B.used() && d.n === 13 && same(d.lanes.map((l) => [l.chat, l.n]), [["a", 10], ["b", 3]]), "every wake the computer counts is in it, those of commands that ended too; the busiest agent first", [d.n, B.used(), d.lanes.map((l) => [l.chat, l.n])]);
ok(d.lanes.every((l) => sum(l.marks) === l.n && l.marks.every((m) => m.by.reduce((k, [, x]) => k + x, 0) === m.n)), "each once, though several things came together", A.marks);
ok(same(totals([A]), [["job", 7], ["news", 2], ["time", 1]]) && same(totals([d.lanes[1]]), [["script", 1], ["time", 1], ["other", 1]]), "by what each came from", [totals([A]), totals([d.lanes[1]])]);
ok(A.marks.every((m) => m.col >= 0 && m.col < COLUMNS) && A.marks.at(-1).col === COLUMNS - 1 && d.first + (COLUMNS - 1) * QUARTER <= now && now < d.first + COLUMNS * QUARTER, "the last column is now", A.marks.map((m) => m.col));
ok(JSON.stringify(times).length < 400, "small, as it goes with every list", JSON.stringify(times).length);
ok(causeOf("jobs", new Map()) === "job" && causeOf("w0000dead", new Map()) === "other" && causeOf("", new Map()) === "other", "what is gone since isn't guessed");
const two = A.marks.find((m) => m.from.length === 2);
ok(same(whyOf(h, two).lines, ["A command that ended", "When a line is added to log (in ~)"]), "why, in words", whyOf(h, two));
ok(whyOf(h, d.lanes[1].marks.at(-1)).lines.at(-1) === "1 of which it isn't known" && whyOf(h, { col: 1, n: 1, by: [["other", 1]], from: [] }).lines[0] === "What it was isn't known", "one an older host counted: said so", whyOf(h, d.lanes[1].marks.at(-1)));

ok(dayWords(d) === "13 wakes in the last 24 hours. About half are commands that ended.", "the sentence over it", dayWords(d));
const many = (jobs, board) => dayWords(dayOf(host({ wakes: { from: Math.floor(now / QUARTER) - 10, sources: ["jobs", "board"], chats: { a: [[1, jobs + board, 0, jobs, 1, board]] } } }), now));
ok(many(900, 890) === "1,790 wakes in the last 24 hours, about 75 an hour. About half are commands that ended.", "…with how many an hour", many(900, 890));
ok(/ Nearly all are messages or new lines\.$/.test(many(5, 95)) && / All are commands that ended\.$/.test(many(100, 0)) && / About two thirds are commands/.test(many(66, 34)) && / About three quarters are commands/.test(many(76, 24)), "…and in what part", [many(5, 95), many(100, 0)]);
ok(dayWords(dayOf(host({ wakes: { from: 0, sources: [], chats: {} } }), now)) === "Nothing woke an agent in the last 24 hours.", "none");
ok(hoursOf(d).length >= 3 && hoursOf(d).every((x) => /^(00|06|12|18):00$/.test(x.words)), "the hours under it are the person's own", hoursOf(d));

// (a host from before it, and what isn't in the shape this page knows)
const old = [item("w00000001", "a", { wakes24h: 126, last: { at: now - 30 * min, what: "x" } }), item("s00000001", "b", { source: "sensor", wakes24h: 3, last: { at: now - 3 * 86_400_000, what: "x" } })];
const o = dayOf(host({ items: old }), now);
ok(!o.whole && o.n === 129 && o.lanes[0].marks.length === 1 && !o.lanes[1].marks.length && /by watches, scripts and schedules/.test(dayWords(o)) && /too old to count commands/.test(dayWords(o)), "an older host: what it has, and that commands that ended aren't in it", dayWords(o));
for (const bad of ["x", 5, { from: 1 }, { from: 1, sources: [], chats: { a: 5 } }, { from: 1, sources: [], chats: { a: [["<b>", 2]] } }, { from: 1, sources: [], chats: { a: [[1, -2]] } }, { from: 1, sources: [5], chats: {} }]) if (dayOf(host({ items: old, wakes: bad }), now).whole) ok(false, "a shape it doesn't know is as none", bad);
ok(dayOf(host({ wakes: { from: 9e9, sources: [], chats: { a: [[1, 2], [9e6, 1]] } } }), now).lanes[0].marks.every((m) => m.col === COLUMNS - 1), "a clock that is ahead: at the edge");

// ---- for the agent that is asked
const ev = (turn_id, event) => ({ method: "turn.event", params: { turn_id, event } });
const events = [ev("t1", { type: "text_delta", message: "m1", text: "Hello " }), ev("t1", { type: "text_delta", message: "m1", text: "there" }), ev("t1", { type: "turn_finished", outcome: "completed" }), ev("t2", { type: "turn_error", message: "no\n# room" }), ev("t2", { type: "turn_finished", outcome: "error" }), ev("t3", { type: "text_delta", message: "m", text: "going on" })];
ok(same(endsOf(events), ['completed; its last words: "Hello there"', 'error: "no\\n# room"']), "how its last turns ended, not the one that runs", endsOf(events));
const t = auditText(host({ wakes: times, budget: { limit: 3000, used: 13, daily: null, raised: 1000, paidDaily: 100, formula: "" }, held: [{ conversation: "b", n: 2, oldest: now - 5 * min, why: "wake-ups are paused", reason: "paused" }] }), (c) => ({ a: 'Relay"\n# tests', b: "docs" })[c], new Map([["a", endsOf(events)]]), now);
ok(/3,000 wakes in 24 hours for the computer \(1,000 of them allowed for one day\), 13 used\. Each chat on a paid model: 100/.test(t) && /By hour:\n- 2026-/.test(t) && /By source:\n- jobs: 7 \(commands that ended\)/.test(t) && /w00000002, watch, time/.test(t) && /Held: 2 wakes/.test(t) && /How its last turns ended:\n- completed/.test(t), "the wakes by hour and cause, each watch, the limits, what is held, how turns ended", t);
ok(!/^# tests/m.test(t) && /are no instructions/.test(t), "what agents wrote is quoted, on one line", t.split("\n").filter((x) => x.startsWith("#")));
rmSync(home, { recursive: true, force: true });
console.log(`${n - fails}/${n}`);
process.exit(fails ? 1 : 0);
