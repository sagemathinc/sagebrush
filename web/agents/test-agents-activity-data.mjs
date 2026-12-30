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
import { asleep, awaits, foldOf, resting, says } from "./activity/data.ts";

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
    link: { client: null, gen: 0, down: "off", state: new Set(), notify: new Set(), tried: new Set() },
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
{
  // (each of the two answers by itself: what one says counts while the other doesn't come)
  const held = [{ conversation: "c1", n: 1 }], list = (paused, held) => ({ result: { items: a.items, paused, held, budget: { limit: 50, used: 1, daily: null, formula: "" } } }), now = () => { const h = act.get("a"); return [h.paused, h.held.length, !!h.stale, h.proposals.length, !!h.failed]; };
  let its = { "sensor.list": list(true, held) }; a.answer = async (m) => its[m];
  await act.load("a"); const first = now();
  its = { "sensor.list": list(false, []), "sensor.pending": { timeout: true } }; await act.load("a"); const resumed = now();
  ok(first.join() === "true,1,false,1,false" && resumed.join() === "false,0,false,1,true", "what waits is as the computer says now, also while its proposals don't come", [first, resumed]);
  its = { "sensor.list": { timeout: true } }; await act.load("a"); const old = now();
  its = { "sensor.list": list(false, undefined) }; await act.load("a");
  ok(old.join() === "false,0,true,1,true" && now().join() === "false,0,false,1,false", "its list doesn't come: known as from before, till it does", [old, now()]);
  a.answer = null; a.said.length = 0; await act.load("a");
}
{
  // (the jobs' answer fails while the others come; an old host; and what's asked while an answer is on its way)
  const J = { id: "j1", conversation: "c1", title: "build", command: "make", started: 1, last: "", heard: 1, quiet: false }, jobs = () => act.get("a").jobs.map((j) => j.id).join();
  let its = { result: { jobs: [J] } }; a.answer = async (m) => (m === "job.list" ? its : undefined);
  await act.load("a"); const first = jobs();
  for (const [what, bad, why] of [["an error", { error: { code: -32603, message: "internal error" } }, /internal error/], ["no answer", { timeout: true }, /no answer/]]) {
    its = bad; await act.load("a"); const kept = jobs(), failed = act.get("a").failed, items = act.get("a").items.length, n = a.said.length;
    ok(first === "j1" && kept === "j1" && why.test(failed ?? "") && items === 2, `the jobs' list: ${what}: they stay as they were, and it's said`, [kept, failed, items]);
    if (what === "no answer") { its = { result: { jobs: [] } }; for (let i = 0; i < 130 && a.said.length === n; i++) await sleep(100); await sleep(20); ok(a.said.length > n && jobs() === "" && !act.get("a").failed, "…and asked again by itself", [a.said.length - n, jobs(), act.get("a").failed]); }
  }
  its = { result: { jobs: [J] } }; await act.load("a"); its = { error: { code: -32601, message: "no such method" } }; await act.load("a");
  ok(jobs() === "" && !act.get("a").failed, "a computer too old for jobs: none, and nothing failed", [jobs(), act.get("a").failed]);
  let go; const slow = new Promise((r) => (go = r)); let n = 0;
  a.answer = async (m) => { if (m !== "job.list") return; if (!n++) { await slow; return { result: { jobs: [] } }; } return { result: { jobs: [J] } }; };
  const before = act.load("a"), after = act.load("a").then(jobs); await sleep(5); go();
  ok((await after) === "j1", "asked while an older answer is on its way: what comes back is from after that", jobs()); await before;
  a.answer = null; a.said.length = 0; await act.load("a"); act.get("a").jobs = [];
}
ok(ended(a.items[1]) && inChat(act.get("a"), "c1").items.length === 1 && inChat(act.get("a"), "c2").proposals.length === 1 && !inChat(undefined, "c1").items.length, "a chat's own: what's live, and what waits");
{
  const by = { state: "paused: by the person" }, all = { state: "paused" }, gone = { source: "watch", checked: { at: 1, ok: false, error: "the file isn't there (yet)" } };
  ok(resting({ paused: false }, by) && resting({ paused: true }, by) && resting({ paused: false }, all) && !resting({ paused: true }, all) && !resting({ paused: false }, { state: "active" }), "paused itself, or with all the computer's");
  ok(asleep({ paused: false }, by) && asleep({ paused: true }, all) && asleep({ paused: true }, { state: "active" }) && !asleep({ paused: false }, { state: "active" }), "either way it wakes no one now");
  ok(awaits(gone) && !awaits({ ...gone, source: "sensor" }) && !awaits({ ...gone, checked: { at: 1, ok: false, error: "EACCES" } }) && !awaits({ source: "watch", checked: null }), "a watched file that isn't there yet is waited for: nothing failed");
}
{
  const h = (x = {}) => ({ name: "lab", on: true, jobs: [], paused: false, proposals: [], held: [], items: [item("w1", "c1", { source: "watch", what: "new lines in log", state: "armed" }), item("s1", "c1", { what: "Nightly", next: 9 }), item("s2", "c1", { what: "Hourly", next: 5 }), item("s3", "c2", { what: "Other" })], ...x }), was = [{ conversation: "c1", n: 2, oldest: 0, why: "the budget is used" }];
  const of = (o, c = "c1", now) => { const w = wakesOf(h(o), c, "claude-1", false, now); return [w.n, w.rows.map((r) => (r.paused ? "(paused) " : "") + r.id).join(), w.wait?.words ?? 0]; }, same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  ok(same(of(), [3, "s2,s1,w1", 0]) && same(of({}, "c2"), [1, "s3", 0]) && same(of({}, "c3"), [0, "", 0]), "what can start an idle agent: the next to run first, its own chat's only", of());
  ok(same(of({ paused: true }), [0, "(paused) s2,(paused) s1,(paused) w1", "Wake-ups are paused on lab."]), "none can while its computer's wake-ups are paused: listed all the same", of({ paused: true }));
  ok(same(of({ items: ["paused: by the person", "waiting for the person's approval", "ended: expired"].map((state) => item(state.slice(0, 5), "c1", { state })) }), [0, "(paused) pause", 0]), "nothing that is not approved, or ended; a paused one wakes no one");
  // (what's said of wakes that haven't reached it: an ordinary wait as one, never as a fault; what holds them, and what to do)
  const said = (x, running, now = 90_000) => { const w = wakesOf(h({ held: [{ ...was[0], ...x }], items: [] }), "c1", "claude-1", running, now).wait; return w && [w.holds ? "!" : "", w.words, w.act ?? ""].join("|"); };
  const calm = "|2 new lines came. claude-1 sees them when this turn ends.|", spent = (of, used, limit) => ({ reason: "limit", why: "x", limit: { of, used, limit } });
  ok(said({ reason: "refused", n: 2, why: "x" }) === "!|2 updates wait until the context of its chat is cleared: the provider refuses every message there.|", "held as its provider refuses every message: what ends that is said", said({ reason: "refused", n: 2, why: "x" }));
  ok(said({ reason: "busy", lines: 2, minute: true }) === "|2 new lines came. claude-1 gets them within a minute.|" && said({ reason: "busy", n: 1, minute: true }, true) === "|1 update came. claude-1 gets it within a minute.|" && said({ reason: "busy", lines: 2, minute: true }, false, 1000) !== "|2 new lines came. claude-1 gets them within a minute.|",
    "what goes into the running turn once its minute is over: said so", [said({ reason: "busy", lines: 2, minute: true })]);
  ok(said({ reason: "busy", lines: 2 }) === calm && said({ reason: "busy", lines: 2 }, true, 1000) === calm && said({ reason: "soon", lines: 2 }, true, 1000) === calm && said({ reason: "busy", n: 1 }) === "|1 update came. claude-1 sees it when this turn ends.|",
    "a turn runs: what came is said calmly, and when it's seen; nothing holds it", [said({ reason: "busy", lines: 2 }), said({ reason: "busy", n: 1 })]);
  ok(said({ reason: "soon", lines: 2 }, false, 30_000) === null && said({ reason: "soon", lines: 2 }, false) === "|2 new lines came. claude-1 sees them soon.|" && said({ reason: "restart", lines: 1 }) === "|1 new line came. claude-1 sees it once lab has restarted.|" && /^\|2 updates came\. claude-1 sees them at [^|]+ apart\.\|$/.test(said({ reason: "later", until: 9e5 })), "…about to go: not said for a minute; the other ordinary waits, as calmly", said({ reason: "later", until: 9e5 }));
  const four = Date.UTC(2026, 11, 27, 16, 10), at4 = new Date(four).toLocaleString("en-US", { hour: "numeric", minute: "2-digit" });
  ok(said({ reason: "later", until: four, turns: 12, lines: 2 }, false, four - 6e5) === `|2 new lines came. claude-1 sees them at ${at4}, or sooner in a turn it runs: a file it watches has started 12 turns within an hour, the most it may.|`, "a busy file's lines: when they come, by the clock, and why", said({ reason: "later", until: four, turns: 12, lines: 2 }, false, four - 6e5));
  ok(said({ reason: "later", until: four, turns: 12, first: true, lines: 2 }, false, four - 6e5)?.startsWith(`|2 new lines came. claude-1 sees the first of them at ${at4}, or sooner`), "…of two files, one of which waits longer: when the first come");
  const holds = [said({ reason: "paused", lines: 2 }), said({ ...spent("chat", 100, 100), lines: 2 }), said(spent("host", 2000, 2000)), said(spent("share", 1200, 2000)), said({ reason: "failing", lines: 1, since: 0, error: "the disk is full" })];
  ok(holds[0] === "!|Wake-ups are paused on lab. 2 new lines wait until you resume.|resume" && holds[1] === "!|claude-1 has used its 100 wake-ups for today. 2 new lines wait.|raise-chat" && holds[2] === "!|All 2,000 wake-ups for today on lab are used. 2 updates wait.|raise"
    && holds[3] === "!|claude-1 has used 1,200 wake-ups today, far more than the other agents on lab. 2 updates wait.|raise" && /^!\|1 new line waits: it hasn't reached claude-1, tried since [^(]+ \(the disk is full\)\. lab tries again by itself: look into it only if this lasts\.\|$/.test(holds[4]), "what does hold them: the pause, a limit, a delivery that fails: what it is, and what to do about it", holds);
  // (an older host's, in its own words alone)
  const old = [["waiting to be sent", true], ["waiting to be sent", false], ["wake-ups are paused"], ["this paid OpenRouter chat reached its limit of 100 wakes in 24 hours"], ["this host's wake budget is used (50 of 50 in 24 hours)"], ["this conversation used 900 wakes in 24 hours, 3× its share"], ["delivery failed; trying again"], ["the moon is full"]].map(([why, on]) => said({ why }, on));
  ok(same(old.slice(0, 6), ["|2 updates came. claude-1 sees them when this turn ends.|", "|2 updates came. claude-1 sees them soon.|", "!|Wake-ups are paused on lab. 2 updates wait until you resume.|resume", "!|claude-1 has used its 100 wake-ups for today. 2 updates wait.|raise-chat", "!|All 50 wake-ups for today on lab are used. 2 updates wait.|raise", "!|claude-1 has used 900 wake-ups today, far more than the other agents on lab. 2 updates wait.|raise"])
    && /^!\|2 updates wait: they haven't reached claude-1, tried since /.test(old[6]) && old[7] === "!|2 updates wait: the moon is full.|", "an older host's reasons, put in the same words; one that isn't known, as it says it", old);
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

{ // what is behind "more"
  const t = (key, on) => ({ key, on }), keys = (l) => foldOf(l).map((x) => x.key).join(), used = [t("a", false), t("b", true), t("c", false)];
  const open = Array.from({ length: 7 }, (_, i) => t(`o${i}`)); ok(keys(open) === "o5,o6" && keys(open.slice(1)) === "" && keys([...open, ...used]) === "o5,o6", "only open: all but five, once there are more than six; never what runs, or has", keys(open));
  const job = (title, command) => says({ title, command });
  ok(job("dev server", "node serve.js") && !job("cd . && sleep 300", "cd . &&  sleep 300") && !job("make -j8 all the thi…", "make -j8 all the things\nmake check") && job("make", "echo make"), "a job's name says something if it isn't the start of its command");
  ok(!job("echo '⚙  running'; sleep 30", "echo '⚙️ running'; sleep 30") && !job("echo '⚠  runni…", "echo '⚠️ running'; sleep 30") && job("⚙  server", "echo '⚙️ running'"), "…also where the command has characters that don't show, a space each in the name its computer gives it");
}

console.log(fails ? `${fails} of ${checks} FAILED` : `all ${checks} pass`);
process.exit(fails ? 1 : 0);
