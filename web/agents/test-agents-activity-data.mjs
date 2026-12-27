// ci: web-artifacts.2 order=30 runner=bun
// The page's lists of what can wake the person's agents (agents/activity/data.ts), with computers of this test's own: asked
// for as one connects and once for several changes; a change that comes while they're asked for; an answer that didn't come,
// asked for again by itself with what was known kept; an older host; one forgotten. And what a proposal's text is shown as:
// what doesn't show written out, counted as the host counts it.
// And what a new version changes, line by line.
//   bun web/agents/test-agents-activity-data.mjs
import { ended, inChat, openActivity, wakesOf, wakeWords } from "./activity/data.ts";
import { folded, lineDiff } from "./activity/diff.ts";
import { HIDDEN_SRC, written } from "./window/window.ts";
import { INVISIBLE_SRC } from "../../host/src/checks/checks.ts";
import { invisibleIn } from "../../host/src/sensors/sensors.ts";
import { asleep, awaits, resting } from "./activity/data.ts";

let fails = 0, checks = 0;
const ok = (cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`); };
// (its waits a hundredth as long, in this test's clock)
const real = globalThis.setTimeout, sleep = (ms) => new Promise((r) => real(r, ms));
let waits = [];
globalThis.setTimeout = (f, ms = 0, ...a) => { waits.push(ms); return real(f, ms / 100, ...a); };

const item = (id, conversation, x = {}) => ({ id, source: "sensor", kind: "script", conversation, what: id, state: "active", created: 1, until: null, next: null, last: null, wakes24h: 0, checked: null, ...x });
const proposal = (id, conversation) => ({ id, conversation, replaces: false, sha: "0".repeat(64), at: 1, invisible: { n: 0, marks: [] }, spec: { kind: "prompt", title: id, prompt: "x", schedule: { kind: "interval", minutes: 60 } } });
function computer(id) {
  const said = [], c = {
    r: { id, name: id }, said, items: [], proposals: [], answer: null,
    link: { client: null, gen: 0, down: "off", state: new Set(), notify: new Set() },
    on() {
      c.link.client = { call: async (m, p) => { said.push(m); const its = { "sensor.list": { items: c.items, paused: false, held: [], budget: { limit: 50, used: 1, daily: null, formula: "" } }, "sensor.pending": { proposals: c.proposals } }[m]; const r = (await c.answer?.(m, p)) ?? { result: its ?? {} }; await sleep(2); return r; } };
      c.link.gen++; for (const f of [...c.link.state]) f();
    },
    off() { c.link.client = null; for (const f of [...c.link.state]) f(); },
    tell(m = "sensor.changed") { for (const f of [...c.link.notify]) f(m, {}); },
  };
  return c;
}
const a = computer("a"), b = computer("b");
let hosts = [a.r], told = 0, dialed = 0;
const act = openActivity({ hosts: () => hosts, link: (r) => (r.id === "a" ? a : b).link, open: async () => (dialed++, false), changed: () => told++ });
act.sync();
ok(act.get("a").on === false && act.get("a").has === undefined && !a.said.length, "a computer that isn't connected: nothing is asked");
a.items = [item("s1", "c1"), item("w1", "c1", { source: "watch", state: "ended: expired" })]; a.proposals = [proposal("s2", "c2")];
a.on(); await sleep(20);
ok(act.get("a").has && act.waiting() === 1 && a.said.join() === "sensor.list,sensor.pending,job.list", "connected: its lists are read", a.said);
ok(ended(a.items[1]) && inChat(act.get("a"), "c1").items.length === 1 && inChat(act.get("a"), "c2").proposals.length === 1 && !inChat(undefined, "c1").items.length, "a chat's own: what's live, and what waits");
{
  const by = { state: "paused: by the person" }, all = { state: "paused" }, gone = { source: "watch", checked: { at: 1, ok: false, error: "the file isn't there (yet)" } };
  ok(resting({ paused: false }, by) && resting({ paused: true }, by) && resting({ paused: false }, all) && !resting({ paused: true }, all) && !resting({ paused: false }, { state: "active" }), "paused itself, or with all the computer's");
  ok(asleep({ paused: false }, by) && asleep({ paused: true }, all) && asleep({ paused: true }, { state: "active" }) && !asleep({ paused: false }, { state: "active" }), "either way it wakes no one now");
  ok(awaits(gone) && !awaits({ ...gone, source: "sensor" }) && !awaits({ ...gone, checked: { at: 1, ok: false, error: "EACCES" } }) && !awaits({ source: "watch", checked: null }), "a watched file that isn't there yet is waited for: nothing failed");
}
{
  const h = (x = {}) => ({ name: "lab", on: true, jobs: [], paused: false, proposals: [], held: [], items: [item("w1", "c1", { source: "watch", what: "new lines in log", state: "armed" }), item("s1", "c1", { what: "Nightly", next: 9 }), item("s2", "c1", { what: "Hourly", next: 5 }), item("s3", "c2", { what: "Other" })], ...x }), was = [{ conversation: "c1", n: 2, oldest: 0, why: "the budget is used" }];
  const of = (o, c = "c1", now) => { const w = wakesOf(h(o), c, now); return [w.n, w.rows.map((r) => (r.paused ? "(paused) " : "") + r.id).join(), w.held?.n ?? 0]; }, same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  ok(same(of(), [3, "s2,s1,w1", 0]) && same(of({}, "c2"), [1, "s3", 0]) && same(of({}, "c3"), [0, "", 0]), "what can start an idle agent: the next to run first, its own chat's only", of());
  ok(same(of({ paused: true }), [0, "(paused) s2,(paused) s1,(paused) w1", 0]), "none can while its computer's wake-ups are paused: listed all the same", of({ paused: true }));
  ok(same(of({ items: ["paused: by the person", "waiting for the person's approval", "ended: expired"].map((state) => item(state.slice(0, 5), "c1", { state })) }), [0, "(paused) pause", 0]), "nothing that is not approved, or ended; a paused one wakes no one");
  ok(same(wakesOf(h({ held: was, items: [] }), "c1", 90_000), { n: 0, held: { n: 2, why: "the budget is used" }, rows: [] }) && of({ held: [{ ...was[0], why: "waiting to be sent" }], items: [] }, "c1", 30_000)[2] === 0, "wakes kept for it are said, and why; not one about to be sent");
  const words = (source, kind, what) => wakeWords({ source, kind, what }, "lab box");
  const got = [
    words("watch", "file", 'new lines in "lab-box:~/.fleet2/bell/codex-1"'), words("watch", "file", 'new lines in "far:/var/log/a b.log" matching "ERR \\"x\\".*"'), words("watch", "file", 'new lines in "/top.log"'),
    words("schedule", "prompt", '"Tidy the notes", every hour'), words("sensor", "script", '"CI, watched", daily at 09:00, 17:30 (Asia/Kathmandu)'),
    words("watch", "time", 'every 5 min: "look at \\"it\\""'), words("watch", "time", "every 120 min"), words("watch", "pr", "a/b#12 (checks, closed)"), words("watch", "new", "something later"),
  ];
  ok(same(got, [
    "When a line is added to codex-1 (in ~/.fleet2/bell)", 'When a line with "ERR \\"x\\".*" is added to a b.log (in /var/log on far)', "When a line is added to top.log (in /)",
    "Every hour: Tidy the notes", "Daily at 09:00, 17:30 (Asia/Kathmandu), a check: CI, watched",
    'Every 5 minutes: look at "it"', "Every 2 hours", "When something happens on a/b#12 (checks, closed)", "Something later",
  ]), "each in plain words, the short name first; what isn't known as it is", got);
  ok(/^at /.test("at 2030-01-02 10:00 UTC") && /^At [^U]*\d\d:\d\d: stop$/.test(words("watch", "time", 'at 2030-01-02 10:00 UTC: "stop"')), "a time, in this browser's own", words("watch", "time", 'at 2030-01-02 10:00 UTC: "stop"'));
  ok(wakesOf(h({ items: [item("w", "c1", { source: "watch", kind: "file", what: 'new lines in "lab:/a/b/c.log"' })] }), "c1").rows[0].title === 'new lines in "lab:/a/b/c.log"', "the full path in its title");
}
a.said.length = 0; for (let i = 0; i < 9; i++) a.tell(); a.tell("board.changed"); await sleep(20);
ok(a.said.length === 3, "several changes at once: asked for once", a.said);
a.said.length = 0; void act.load("a"); a.proposals = []; void act.load("a"); void act.load("a"); await sleep(30);
ok(a.said.length === 6 && act.waiting() === 0, "a change while they're on their way: asked for once more, and the last answer holds", a.said);
{
  waits = []; let n = 0; a.items = []; a.answer = () => (n++ < 4 ? { timeout: true } : null); told = 0;
  await act.load("a");
  ok(act.get("a").failed === "no answer" && act.get("a").items.length === 2 && told > 0, "no answer: said, and what was known stays", act.get("a"));
  await sleep(300);
  ok(act.get("a").failed === undefined && act.get("a").items.length === 0 && waits[0] === 5000 && waits[1] === 10_000, "asked again by itself, less and less often", waits);
  a.answer = null;
}
a.off();
ok(!act.get("a").on && act.get("a").has === true, "it drops: shown as it was");
ok("no" in (await act.call("a", "sensor.pause", { paused: true })) && dialed === 1, "something asked of it dials it, and says when it can't");
hosts = [a.r, b.r]; b.answer = () => ({ error: { code: -32601, message: "no" } }); act.sync(); b.on(); await sleep(20);
ok(act.get("b").has === false && !act.get("b").failed && /older host program/.test((await act.call("b", "sensor.list")).no), "an older host: said to be one");
hosts = [b.r]; act.sync();
ok(!act.get("a") && !a.link.state.size && !a.link.notify.size && "no" in (await act.call("a", "sensor.list")), "one forgotten: nothing of it is left");

// ---- a proposal's text
ok(HIDDEN_SRC === INVISIBLE_SRC, "what doesn't show is what the host says doesn't");
const T = "a\u202eb\r\nc\rd\u200b\ufeff\u{E0101}\t e\u0000";
ok(written(T).map((x) => x.text).join("") === "aU+202Eb\r\ncU+000DdU+200BU+FEFFU+E0101\t eU+0000" && written(T).filter((x) => x.hidden).length === invisibleIn(T).n, "each is written out by its name, as many as the host counts; a Windows line's end and a tab are left", written(T));
ok(written("// a\u2028b\u2029").filter((x) => x.hidden).length === 2 && written("").length === 0 && written("plain").length === 1, "the line separators, which end a comment in JavaScript, too");
// ---- what a new version changes
{
  let seed = 7;
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n, few = (n) => Array.from({ length: rnd(n) }, () => "abc"[rnd(3)]).join("\n");
  const side = (d, op) => d.filter((x) => x.op === " " || x.op === op).map((x) => x.line).join("\n");
  // (the most lines two texts have in common, counted another way)
  const most = (a, b) => { const memo = new Map(), go = (i, j) => { if (i === a.length || j === b.length) return 0; const k = i * 99 + j; if (!memo.has(k)) memo.set(k, a[i] === b[j] ? 1 + go(i + 1, j + 1) : Math.max(go(i + 1, j), go(i, j + 1))); return memo.get(k); }; return go(0, 0); };
  let wrong = null;
  for (let i = 0; i < 3000 && !wrong; i++) {
    const a = few(9), b = few(9), d = lineDiff(a, b), big = lineDiff(a, b, 0), parts = lineDiff(a, b, 0, { maxD: 0, budget: 1e6 });
    if (side(d, "-") !== a || side(d, "+") !== b || side(big, "-") !== a || side(big, "+") !== b || side(parts, "-") !== a || side(parts, "+") !== b || big.filter((x) => x.op === " ").length !== d.filter((x) => x.op === " ").length || d.filter((x) => x.op === " ").length !== most(a.split("\n"), b.split("\n"))) wrong = [a, b, d];
    if (folded(d).reduce((n, x) => n + ("same" in x ? x.same : 1), 0) !== d.length) wrong = [a, b, folded(d)];
  }
  ok(!wrong, "both texts can be read out of what changes, with the fewest lines changed", wrong);
  // (long ones: what stays is counted, not said to change)
  const count = (d) => [" ", "-", "+"].map((op) => d.filter((x) => x.op === op).length).join();
  const far = (n) => `echo ${n}\n${"#x\n".repeat(2000)}echo ${n}`;
  ok(count(lineDiff(far(1), far(2))) === "2000,2,2", "a line changed at each end of a long script: those between stay", count(lineDiff(far(1), far(2))));
  const every = (w) => Array.from({ length: 5000 }, (_, i) => (i % 2 ? `stays ${i}` : `${w} ${i % 7}`)).join("\n"), t0 = Date.now(), many = lineDiff(every("old"), every("new")), took = Date.now() - t0;
  ok(count(many) === "2500,2500,2500" && took < 5000, "every other line of a long one changed: the others stay", [count(many), took]);
  const long = Array.from({ length: 40 }, (_, i) => `l${i}`), f = folded(lineDiff(long.join("\n"), long.with(20, "new").join("\n")));
  ok(JSON.stringify(f.map((x) => x.same ?? x.op)) === JSON.stringify([17, " ", " ", " ", "-", "+", " ", " ", " ", 16]), "the lines that stay are counted, but for three around a change", f);
}

console.log(fails ? `${fails} of ${checks} FAILED` : `all ${checks} pass`);
process.exit(fails ? 1 : 0);
