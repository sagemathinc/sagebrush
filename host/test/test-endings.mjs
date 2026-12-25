// Who ended an agent's last turn (host/src/chats/endings.ts): written with the turn's end, and said to the agent once, at
// the start of its next turn that isn't a command, so that a turn its host, its program or a crash cut off is never taken
// for one the person stopped. For Claude Code and Codex (stand-ins): Stop, the program ended by a signal, the host
// stopping, killed, and restarting for an upgrade, a full disk. And that another agent's message, or a wake (a watch, a
// schedule), never ends a turn whose tool is running.
//   bun host/test/test-endings.mjs
// ci: web-runner order=613 runner=bun
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { endOf } from "../src/agents/turn.ts";
import { Chats } from "../src/chats/chats.ts";
import { Endings } from "../src/chats/endings.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("endings");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_REQUESTS = join(home, "requests.log");
process.env.STUB_LOG = join(home, "stub.log");
mkdirSync(join(home, "work"), { recursive: true });
const lines = (f) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
/** every text an agent was given, in order */
const given = (agent) => agent === "claude" ? lines(process.env.STUB_REQUESTS).map((x) => x.text) : lines(process.env.STUB_LOG).filter((x) => x.turnStart).map((x) => x.turnStart.text);
const FROM = "[From this host, not the person's words: ";
const PERSON = /^\[From this host, not the person's words: the person stopped (your last turn|an earlier turn of yours)\. Don't take that work up again unless [^\]]*\]\n\n/;
const NOBODY = (why) => (t) => t.startsWith(`${FROM}your last turn was cut off because ${why}. Nobody stopped you, whatever your session says. Check what the commands it cut off did, then go on.]\n\n`);

const pids = new Map();
const open = (name) => new Chats({
  dir: join(home, name), onEvent: () => {},
  claude: { cwd: join(home, "work"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "stub", onProcess: (pid, runs) => { if (runs) pids.set("claude", pid); } },
  codex: { cwd: join(home, "work"), bin: () => join(STUBS, "codex"), overrides: [], onProcess: (pid, runs) => { if (runs) pids.set("codex", pid); } },
  account: () => ({ id: "default", configDir: join(home, "accounts") }),
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
for (const agent of ["claude", "codex"]) {
  const work = "hold the line";
  let name = `chats-${agent}`, C = open(name);
  const id = C.create(agent, "t").id;
  const evs = () => C.get(id).after(0, 1e9), ends = () => evs().filter((e) => e.params.event?.type === "turn_finished").map((e) => e.params.event);
  const idle = () => until(() => !C.isRunning(id), 15_000);
  const say = (text, more = {}) => C.send(id, { id: `m${++n}`, text, ...more });
  const next = async (text, more) => { const k = given(agent).length; say(text, more); await until(() => given(agent).length > k); await idle(); return given(agent).at(-1); };
  /** a turn with a tool running */
  const running = async () => { const k = evs().length; say(work); await until(() => evs().slice(k).some((e) => e.params.event?.type === "tool_call_started"), 15_000); };
  const only = async (what) => { const t = await next("and another"); ok(t === "and another", `${agent}: …${what}: once, not with the turn after`, t); };

  await next("hello");
  ok(given(agent).at(-1) === "hello" && ends().at(-1).outcome === "completed" && !("ended" in ends().at(-1)), `${agent}: a turn that completed: nothing is said of it, in the log or to its agent`, ends());

  // ---- Stop
  await running();
  C.interrupt(id); await idle();
  ok(ends().at(-1).outcome === "interrupted" && ends().at(-1).ended?.by === "person", `${agent}: Stop: the log says the person ended it`, ends().at(-1));
  let t = await next("what now");
  ok(PERSON.test(t) && t.endsWith("]\n\nwhat now") && /unless their message here asks for it or goes on from it\./.test(t), `${agent}: …and the next turn begins with that`, t);
  ok(evs().filter((e) => e.method === "chat.message").at(-1).params.text === "what now", `${agent}: …which the log doesn't have as the person's words`);
  await only("said");

  // ---- Stop, and then it's other agents that write: it stands until the person does
  const HELD = (which) => (x) => x.startsWith(`${FROM}the person stopped ${which}, and hasn't written since. Don't take that work up again unless they ask.]\n\n`);
  await running();
  C.interrupt(id); await idle();
  const a1 = await next("first", { from: "helper" }), a2 = await next("second", { from: "helper" });
  ok(HELD("your last turn")(a1) && HELD("an earlier turn of yours")(a2), `${agent}: Stop, then two messages from another agent: each says the person stopped it`, [a1, a2]);
  { const k = evs().length; say(work, { from: "helper" }); await until(() => evs().slice(k).some((e) => e.params.event?.type === "tool_call_started"), 15_000); }
  C.stopAll(); await idle(); C = open(name);
  { const k = given(agent).length; C.wake(id, { id: `w${++n}`, text: "it's five" }); await until(() => given(agent).length > k); await idle(); t = given(agent).at(-1); }
  ok(HELD("an earlier turn of yours")(t), `${agent}: …also with a wake, after a restart that ended another turn`, t);
  t = await next("what now");
  ok(PERSON.test(t) && t.includes("stopped an earlier turn of yours. ") && t.endsWith("]\n\nwhat now"), `${agent}: …until the person writes`, t);
  t = await next("third", { from: "helper" });
  ok(!t.includes(FROM), `${agent}: …and not after that`, t);

  // ---- its program ended by something else on this computer
  for (const sig of ["SIGTERM", "SIGKILL", "SIGINT"]) {
    await running();
    process.kill(pids.get(agent), sig); await idle();
    ok(ends().at(-1).outcome === "error" && ends().at(-1).ended?.by === "program" && ["signal", ...(sig === "SIGKILL" ? ["memory"] : [])].includes(ends().at(-1).ended.why), `${agent}: its program ended by ${sig}: the log says so`, ends().at(-1));
    // (a SIGKILL while something else here runs out of memory is taken for that: the count is the whole computer's, where a
    //  program has no memory group of its own)
    const why = ends().at(-1).ended?.why === "memory" ? "your program was ended, probably as memory ran out" : "something on this computer ended your program";
    t = await next("go on");
    ok(NOBODY(why)(t) && t.endsWith("]\n\ngo on"), `${agent}: …and its agent hears that nobody stopped it`, t);
    await only("said");
  }

  // ---- the host stops (its service stopped or restarted), and what's given next is another agent's message, or a wake
  await running();
  C.stopAll(); await idle();
  ok(ends().at(-1).ended?.by === "host" && ends().at(-1).ended.why === "stopped", `${agent}: the host stops: the log says it was the host`, ends().at(-1));
  C = open(name);
  t = await next("the tests pass", { from: "helper" });
  ok(NOBODY("this host stopped or restarted")(t) && /A message from @helper/.test(t), `${agent}: …said after the restart, before whatever comes next`, t);
  await only("said");

  // ---- its service stopped: the program is ended too, at the same moment, and the host while it finds out why
  C.stopAll(); process.env.STUB_SLOW_END = "1"; C = open(name);
  await running();
  { const k = ends().length;
    process.kill(pids.get(agent), "SIGTERM");
    await until(() => !C[agent].running(id), 5000, 5);
    // (looked at before anything else runs: the host exits right after)
    const during = C.isRunning(id); C.stopAll(); const said = ends().slice(k);
    await idle();
    ok(during && said.length === 1 && said[0].ended?.by === "host", `${agent}: the host and its program stopped together: the turn has an end`, [during, said]); }
  delete process.env.STUB_SLOW_END;
  C = open(name);
  t = await next("go on");
  ok(NOBODY("this host stopped or restarted")(t), `${agent}: …and nobody stopped it`, t);

  // ---- the host killed (what's on disk at that moment is all there is)
  await running();
  const killed = `${name}-killed`;
  cpSync(join(home, name), join(home, killed), { recursive: true });
  C.interrupt(id); await idle(); C.stopAll();
  name = killed; C = open(name);
  C.stopAll(); C = open(name); // (and started twice)
  { const k = given(agent).length; C.wake(id, { id: `w${++n}`, text: "the build is green" }); await until(() => given(agent).length > k); await idle(); t = given(agent).at(-1); }
  ok(NOBODY("this host or this computer stopped without warning")(t) && t.endsWith("the build is green"), `${agent}: the host killed: nobody stopped it, said before a wake too`, t);
  await only("said");

  // ---- an upgrade that can't wait
  await running();
  C.paused = "restarting"; C.interruptAll(); await idle();
  ok(ends().at(-1).ended?.by === "host" && ends().at(-1).ended.why === "upgrade", `${agent}: an upgrade that can't wait: the log says the host ended it`, ends().at(-1));
  C.stopAll(); C = open(name);
  t = await next("go on");
  ok(NOBODY("this host restarted for an upgrade")(t), `${agent}: …and so does its next turn`, t);
  await only("said");

  // ---- stopped, then a turn that never reached the agent's work: still said
  await running();
  C.interrupt(id); await idle();
  { const l = C.get(id), append = l.append; let tried = 0; l.append = (m, p, ...r) => { if (p.event?.type === "turn_started") { tried++; throw new Error("the disk is full"); } return append.call(l, m, p, ...r); };
    say("lost on the way"); await idle(); l.append = append;
    t = await next("and now");
    ok(tried > 0 && PERSON.test(t), `${agent}: a turn between that did nothing: the person's stop is still said`, t); }
  await only("said");

  // ---- the disk full under a turn: the host ends it, also as a restart reads it
  await running();
  { const l = C.get(id), append = l.append; let full = true; l.append = (...a) => { if (full) throw new Error("the disk is full"); return append.call(l, ...a); };
    await idle(); await sleep(200); full = false; l.append = append; }
  t = await next("go on");
  ok(NOBODY("this host couldn't write the conversation to its disk")(t), `${agent}: a turn the host ended as its log couldn't be written: nobody stopped it`, t);
  await running();
  { const l = C.get(id), append = l.append; l.append = () => { throw new Error("the disk is full"); };
    await idle(); await sleep(200); C.stopAll(); l.append = append; }
  C = open(name);
  t = await next("go on");
  ok(NOBODY("this host or this computer stopped without warning")(t), `${agent}: …and restarted before it could say why`, t);
  await only("said");

  // ---- another agent's message and a wake while a tool runs: neither ends the turn, nor its tool
  await running();
  const from = evs().length, q = C.send(id, { id: `m${++n}`, text: "a question", from: "helper" }), w = C.wake(id, { id: `w${++n}`, text: "it's five" });
  ok(q === "queued" && w === "busy" && C.isRunning(id), `${agent}: another agent's message while its tool runs waits; a wake is held`, [q, w]);
  await until(() => !C.isRunning(id) && given(agent).at(-1).includes("a question"), 15_000);
  const after = evs().slice(from).filter((e) => e.method === "turn.event").map((e) => e.params.event);
  const tool = after.findIndex((e) => e.type === "tool_call_finished"), end = after.findIndex((e) => e.type === "turn_finished");
  ok(tool >= 0 && after[tool].status === "ok" && /made/.test(after[tool].body) && tool < end && after[end].outcome === "completed" && !given(agent).at(-1).includes(FROM), `${agent}: …the tool ran to its end, its turn completed, and the message is the next turn`, after.map((e) => [e.type, e.outcome ?? e.status]));
  C.stopAll();
}

// ---- a command of Claude Code's own goes as it is; the line waits for the turn after it
{
  const C = open("commands"), id = C.create("claude", "t").id, idle = () => until(() => !C.isRunning(id), 15_000);
  const go = async (text) => { const k = given("claude").length; C.send(id, { id: `m${++n}`, text }); await until(() => given("claude").length > k); await idle(); return given("claude").at(-1); };
  C.send(id, { id: "c1", text: "exits 143" }); await idle();
  const cmd = await go("/compact"), then = await go("go on"), last = await go("more");
  ok(cmd === "/compact" && NOBODY("something on this computer ended your program")(then) && last === "more", "a command is given as it is, and the turn after it hears of the one cut off", [cmd, then, last]);
  C.send(id, { id: "c2", text: "exits 3" }); await idle();
  ok(NOBODY("your program ended")(await go("go on")), "a program that ended by itself (143 is a signal it caught, 3 isn't)");
  const f = await go("fail this"), g = await go("again");
  ok(f === "fail this" && g === "again", "a turn that failed with its program still there: nothing was cut off, and nothing is said", [f, g]);
  C.stopAll();
}

// ---- the log of a host from before this: a turn that says it was interrupted, not by whom
{
  const E = () => { const x = new Endings(), ev = (turn_id, event, agent = "claude") => x.apply({ method: "turn.event", params: { turn_id, agent, event } }); return { x, ev }; };
  let { x, ev } = E();
  ev("t1", { type: "turn_started" }); ev("t1", { type: "tool_call_started" }); ev("t1", { type: "turn_finished", outcome: "interrupted" }); x.over();
  ok(x.line("claude", true) === "", "an older host's interrupted turn: it isn't known who ended it, so nothing is said");
  ({ x, ev } = E());
  ev("t1", { type: "turn_started" }); ev("t1", { type: "model_prep", state: "load" }); x.over();
  ok(x.line("claude", true) === "", "a turn that waited for its agent's program as the host stopped goes on: nothing is said");
  ev("t1", { type: "model_prep", state: "ready" }); ev("t1", { type: "tool_call_started" }); x.over();
  ok(x.line("claude", true).startsWith(FROM) && x.line("codex", true) === "", "…once it began, it's one that was cut off; for the agent that ran it only");
  ok(endOf({ exitCode: null, signalCode: "SIGTERM" }).why === "signal" && endOf({ exitCode: 143 }).why === "signal" && endOf({ exitCode: 1 }).why === "exit", "a program's end: by a signal, or by itself");
}
done();
