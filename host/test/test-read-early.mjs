// When a message put into Claude Code's running turn counts as read, where the host reads late what Claude Code wrote: only
// once a request had it. With the real driver, and a stand-in for the program that takes messages in as Claude Code does (at
// a tool's end, else in a turn of its own after the reply) and notes in its session file which it had; its lines reach
// the host only once the suite lets them.
//   bun host/test/test-read-early.mjs
// ci: checks.1 order=103 runner=bun
import "../../web/own-home.mjs";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ClaudeDriver, saidFrom } from "../src/agents/claude.ts";
import { check, until } from "./kit.mjs";

const { ok, done } = check("read-early");
const home = mkdtempSync(join(tmpdir(), "sbread-")), work = join(home, "work"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(work);

// ---- the stand-in. "tools N [late] [mute] [norecord] [wrong]": N tools, each till the suite ends it, then the reply. late: as a tool
//      ends it waits for a message, and answers what it's asked only once its next request has begun; mute: never; wrong: with
//      an error. What it does goes to a log, as it does it.
const program = join(home, "claude");
writeFileSync(program, `#!/usr/bin/env bun
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
const opt = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const session = opt("--session-id") ?? opt("--resume"), file = join(process.env.CLAUDE_CONFIG_DIR, "projects", process.cwd().replace(/[^A-Za-z0-9]/g, "-"), session + ".jsonl");
mkdirSync(dirname(file), { recursive: true });
const is = (what) => existsSync(process.env.STUB_LOG + "." + session + "." + what), when = async (f) => { while (!f()) await sleep(10); };
let late = false, mute = false, kept = true, wrong = false, n = 0;
const did = (what) => appendFileSync(process.env.STUB_LOG, JSON.stringify({ session, what, at: Date.now() }) + "\\n");
// (while it's held, what it says waits, in its order)
let lines = [];
const flush = () => { if (is("held")) return; for (const l of lines.splice(0)) process.stdout.write(l); };
setInterval(flush, 10);
const out = (m) => { lines.push(JSON.stringify(m) + "\\n"); flush(); };
const note = (l) => { if (kept) appendFileSync(file, JSON.stringify(l) + "\\n"); };
const queue = [], owed = [], answer = () => { for (const id of owed.splice(0)) out({ type: "control_response", response: wrong ? { subtype: "error", request_id: id, error: "no such request" } : { subtype: "success", request_id: id, response: {} } }); };
const has = (text) => { did("has " + text); };
async function request(blocks) {
  n++; out({ type: "stream_event", event: { type: "message_start", message: { id: "m" + n } } });
  await sleep(20); if (late) answer();
  out({ type: "assistant", message: { id: "m" + n, content: blocks } }); note({ type: "assistant" });
}
async function turn(text) {
  const w = /^tools (\\d+)(.*)/.exec(text);
  if (w) { late = w[2].includes("late"); mute = w[2].includes("mute"); kept = !w[2].includes("norecord"); wrong = w[2].includes("wrong"); }
  note({ type: "user", message: { role: "user", content: text } }); has(text);
  // (its request takes long to begin, its message noted already)
  await when(() => !is("slow"));
  for (let k = 1; k <= (w ? Number(w[1]) : 0); k++) {
    const id = "t" + (n + 1);
    await request([{ type: "tool_use", id, name: "Bash", input: { command: "make" } }]); did("tool");
    await when(() => is("end" + k));
    note({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "made" }] } }); did("made");
    out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "made" }] } });
    // (it takes in what waits a moment after its tool's end)
    if (late) await when(() => queue.length);
    for (const x of queue.splice(0)) { note({ type: "queue-operation", operation: "remove", content: x }); note({ type: "attachment", attachment: { type: "queued_command", prompt: x } }); has(x); }
  }
  await request([{ type: "text", text: "done" }]);
  out({ type: "result", subtype: "success", is_error: false, result: "done" }); did("result");
}
let busy = false;
const go = async () => { if (busy) return; busy = true; while (queue.length) await turn(queue.shift()); busy = false; };
out({ type: "system", subtype: "init", session_id: session, model: "stub" });
let buf = "";
for await (const b of process.stdin) {
  buf += b;
  for (let i; (i = buf.indexOf("\\n")) >= 0;) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (m.type === "user") { if (busy) note({ type: "queue-operation", operation: "enqueue", content: m.message.content }); queue.push(m.message.content); did("got " + m.message.content); void go(); }
    else if (m.type === "control_request") { owed.push(m.request_id); if (!late && !mute) answer(); }
  }
}
process.exit(0);
`);
chmodSync(program, 0o755);
const log = join(home, "log"); writeFileSync(log, ""); process.env.STUB_LOG = log;
const drivers = [];
/** A conversation whose turn runs: its events, what was read (and when), and what its program did. */
function begin(prompt, { held, slow, ...more } = {}) {
  const session = crypto.randomUUID(), events = [], read = [];
  if (held) writeFileSync(`${log}.${session}.held`, "");
  if (slow) writeFileSync(`${log}.${session}.slow`, "");
  const D = new ClaudeDriver({ cwd: work, bin: () => program, privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "x", steerIdleMs: 300, session: () => ({ id: session, model: "stub", effort: null, began: false }), started: () => {}, ...more });
  drivers.push(D);
  const t = D.turn("chat", "t1", prompt, (e) => events.push({ ...e, at: Date.now() }), { id: "default", configDir: join(home, "account") });
  const did = (what) => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.session === session && x.what === what);
  const file = (what) => `${log}.${session}.${what}`;
  const x = {
    t, events, read, did, does: (what, k = 1) => until(() => did(what).length >= k), seen: (type, k = 1) => until(() => events.filter((e) => e.type === type).length >= k),
    /** put into the turn, and there (as the program's log says, whatever of it is read here) */
    async put(text, as = text) { const n = did(`got ${text}`).length; t.steer(text, () => read.push({ text: as, at: Date.now() })); await x.does(`got ${text}`, n + 1); },
    end: (k) => writeFileSync(file(`end${k}`), ""), hold: () => writeFileSync(file("held"), ""), free: () => rmSync(file("held")), slow: (on) => (on ? writeFileSync(file("slow"), "") : rmSync(file("slow"))),
  };
  return x;
}
const names = (x) => x.read.map((r) => r.text).join();
const over = async (x, ms) => { const from = Date.now(); await Promise.race([x.t.done, sleep(ms)]); return x.t.ended ? Date.now() - from : null; };

await Promise.all([
  (async () => {
    // (its first tool's end, and the reply after that, are written before the message is put in, and read here after)
    const x = begin("tools 2"); await x.does("tool"); await x.seen("tool_call_started"); x.hold(); x.end(1); await x.does("tool", 2); await x.put("note"); x.free();
    await x.seen("tool_call_started", 2); await sleep(200);
    ok(!names(x), "put in after a tool's end that is read here later: not read at the reply after that", x.read);
    x.t.interrupt(); await x.t.done;
    ok(!names(x), "…nor as the person stops the turn then", x.read);
  })(),
  (async () => {
    const x = begin("tools 2"); await x.does("tool"); await x.seen("tool_call_started"); x.hold(); x.end(1); await x.does("tool", 2); await x.put("note"); x.free();
    await x.seen("tool_call_started", 2); await sleep(200); const before = names(x); x.end(2); await over(x, 9000);
    ok(!before && names(x) === "note" && x.did("has note").length === 1, "…left to run: read once the next tool's end took it in", [before, x.read, x.did("has note")]);
  })(),
  (async () => {
    const x = begin("tools 2"); await x.does("tool"); await x.put("note"); x.end(1); await x.seen("tool_call_started", 2); await until(() => names(x), 3000);
    ok(names(x) === "note", "put in while a tool runs: read at the reply after it", x.read); x.t.interrupt();
  })(),
  (async () => {
    const x = begin("tools 1 late", { steerUnreadMs: 30_000 }); await x.does("tool"); x.end(1); await x.seen("tool_call_finished"); await x.put("note"); const ms = await over(x, 15_000);
    ok(names(x) === "note" && ms !== null, "it went in with a tool's end, and that it was taken in is only said later: read, and the turn doesn't wait on for it", [x.read, ms]);
  })(),
  (async () => {
    const x = begin("tools 2"); await x.does("tool"); await x.seen("tool_call_started"); x.hold(); await x.put("note"); x.end(1); await x.does("has note"); await x.does("tool", 2); const before = names(x); x.t.interrupt(); await x.t.done;
    ok(before === "" && names(x) === "note", "stopped as the program has it, and nothing of that was read here yet: read", [before, x.read]);
  })(),
  (async () => {
    // (the host has read nothing of it yet, not even that it began)
    const x = begin("tools 2", { held: true }); await x.does("tool"); await x.put("note"); x.end(1); await x.does("has note"); x.t.interrupt(); await x.t.done;
    ok(names(x) === "note" && !x.events.some((e) => e.type === "tool_call_started"), "…also where the host had read nothing of it at all", x.read);
  })(),
  (async () => {
    const x = begin("tools 2"); await x.does("tool"); await x.put("same", "first"); x.end(1); await x.seen("tool_call_started", 2); await until(() => names(x), 3000); await x.put("same", "second"); x.t.interrupt(); await x.t.done;
    ok(names(x) === "first", "twice the same words, and the program had them once: the first is read", x.read);
  })(),
  (async () => {
    const p = "tools 1", x = begin(p); await x.does("tool"); await x.put(p); x.t.interrupt(); await x.t.done;
    ok(!names(x), "the words the turn began with, put in once more: not read for that", x.read);
  })(),
  (async () => {
    const x = begin("tools 1 mute", { steerUnreadMs: 30_000 }); await x.does("tool"); await x.put("note"); x.end(1); const ms = await over(x, 15_000);
    ok(names(x) === "note" && ms !== null, "a program that doesn't answer: its record says it", [x.read, ms]);
  })(),
  ...[["tools 1 for it", "another"], ["tools 1 again", "tools 1 again"]].map(async ([one, two]) => {
    // (its session file is ahead of what is read here: the first is in it already as the end of the reply before is read)
    const x = begin("hello", { slow: true }); await x.does("has hello"); await x.seen("turn_info"); x.hold(); x.slow(false); await x.does("result"); x.slow(true);
    await x.put(one, "first"); await x.does(`has ${one}`); await x.put(two, "second"); x.free(); await until(() => names(x), 3000); await sleep(100); x.slow(false);
    await x.seen("tool_call_started"); await sleep(200); const before = names(x); x.t.interrupt(); await x.t.done;
    ok(before === "first" && names(x) === "first", `two put in after the reply, ${one === two ? "with the same words" : "each its own words"}, and only the first has gone into a request: the second isn't read`, [before, x.read]);
  }),
  (async () => {
    const x = begin("tools 1 mute norecord", { steerUnreadMs: 1500 }); await x.does("tool"); await x.put("note"); x.end(1); await over(x, 15_000);
    ok(!names(x) && x.t.ended && x.events.at(-1).outcome === "completed", "one that does neither: it isn't said to be read, and the turn ends", [x.read, x.events.at(-1)]);
  })(),
  (async () => {
    // (three close together; the first tool's end takes in those that were there, the last comes just after it)
    const x = begin("tools 2"); await x.does("tool"); await Promise.all([x.put("one"), x.put("two")]); x.hold(); x.end(1); await x.does("tool", 2); await x.put("three"); x.free();
    await x.seen("tool_call_started", 2); await until(() => names(x), 3000); await sleep(200); const first = names(x); x.end(2); await over(x, 15_000);
    ok(first === "one,two" && names(x) === "one,two,three" && x.t.ended, "several close together: each once, in their order, as the program had them", [first, x.read]);
  })(),
  (async () => {
    const x = begin("tools 1 norecord", { steerUnreadMs: 30_000 }); await x.does("tool"); await x.put("note"); x.end(1); const ms = await over(x, 15_000);
    ok(names(x) === "note" && ms !== null, "one that keeps no record: the order of what it says does", [x.read, ms]);
  })(),
  (async () => {
    const x = begin("tools 1", { steerUnreadMs: 30_000 }); await x.does("tool"); x.hold(); x.end(1); await x.does("result"); await x.put("late one"); await x.does("has late one"); x.free(); await over(x, 15_000);
    ok(x.t.ended && names(x) === "late one" && x.did("result").length === 2, "put in after the reply, before that is read here: it has a reply of its own, and is read", [x.read, x.did("result").length]);
  })(),
  ...["late", "mute"].map(async (how) => {
    const x = begin(`tools 2 ${how}`); await x.does("tool"); await x.put("note"); x.end(1); await x.seen("tool_call_started", 2); await until(() => names(x), 2000); const before = names(x); x.t.interrupt(); await x.t.done;
    ok(before === "note" && names(x) === "note", `the program is at work on it, and ${how === "late" ? "says only later" : "never says"} that it took it: read as its next tool begins, once`, [before, x.read]);
  }),
  (async () => {
    // (it's in the session file at once, and the program says nothing till its answer begins)
    const x = begin("tools 1", { steerUnreadMs: 30_000 }); await x.does("tool"); x.hold(); x.end(1); x.slow(true); await x.does("result"); await x.put("late one"); await x.does("has late one"); x.free();
    await sleep(2500); const ended = x.t.ended, before = names(x); x.slow(false); const ms = await over(x, 15_000); await x.does("result", 2);
    ok(!ended && before === "late one" && x.t.ended && ms < 5000 && x.did("result").length === 2 && x.events.filter((e) => e.type === "turn_finished").length === 1 && x.events.filter((e) => e.type === "text_delta").map((e) => e.text).join("").split("done").length > 2, "one the program has, and is slow to answer: the turn goes on till the answer, and ends soon after", [ended, before, x.t.ended, ms, x.did("result").length, x.events.filter((e) => e.type === "text_delta")]);
  })(),
  (async () => {
    const x = begin("tools 2 wrong norecord"); await x.does("tool"); await x.put("note"); x.end(1); await x.seen("tool_call_started", 2); await until(() => names(x), 2000);
    ok(names(x) === "note", "one that keeps no record and doesn't know what it's asked: that it says so is an answer too", x.read); x.t.interrupt();
  })(),
  (async () => {
    // (its record alone, as far as it goes: longer than is read at once, a line longer than that too, and one still being written)
    const file = join(home, "record.jsonl"), said = (t) => JSON.stringify({ type: "user", message: { role: "user", content: t } }) + "\n"; let finds = 0;
    writeFileSync(file, said("before")); let elsewhere = false; const look = saidFrom(() => { finds++; return elsewhere ? file + "2" : file; }, 1000);
    const none = look(), empty = none.all.length === 0; let more = ""; for (let i = 0; i < 300; i++) more += said(`m${i} é`) + JSON.stringify({ type: "assistant", message: { content: "x".repeat(i === 7 ? 20_000 : 50) } }) + "\n";
    // (none of these is the person's word to it: a helper's, one of its own, what a long talk was cut down to)
    for (const x of ["isSidechain", "isMeta", "isCompactSummary"]) more += JSON.stringify({ type: "user", [x]: true, message: { role: "user", content: x } }) + "\n";
    appendFileSync(file, more + said("last").slice(0, 20)); const one = look(), n = one.all.length, open = one.open;
    appendFileSync(file, said("last").slice(20)); const two = look(), found = finds;
    ok(empty && !none.open && n === 300 && !open && two.all.length === 301 && two.all[299] === "m299 é" && two.all[300] === "last" && two.open && found === 1, "its record is read however much it has grown, and looked for once", [empty, n, open, two.all.length, two.open, found]);
    // (it says nothing more: whether the session goes on in another file is seen now and then)
    for (let i = 0; i < 100; i++) look(); const seldom = finds - found, still = look()?.open; elsewhere = true; let k = 0; while (look() && k < 200) k++;
    ok(still && seldom > 2 && seldom < 9 && k < 100 && !look(), "…while it stays without an answer: looked for seldom, and once the session goes on in another file it can't be told", [still, seldom, k]);
  })(),
]);
for (const D of drivers) D.stopAll?.();
await sleep(100);
rmSync(home, { recursive: true, force: true });
done();
