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
import { Endings, LATE_STOP } from "../src/chats/endings.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("endings");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_REQUESTS = join(home, "requests.log");
process.env.STUB_LOG = join(home, "stub.log");
mkdirSync(join(home, "work"), { recursive: true });
const lines = (f) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
/** whether an agent was given the person's late Stop */
const heardLate = (agent) => (agent === "claude" ? lines(process.env.STUB_REQUESTS).at(-1)?.text === LATE_STOP : lines(process.env.STUB_LOG).filter((x) => x.method === "turn/start" || x.method === "turn/steer").at(-1)?.params.input[0].text === LATE_STOP);
/** every text an agent was given, in order */
const given = (agent) => agent === "claude" ? lines(process.env.STUB_REQUESTS).map((x) => x.text) : lines(process.env.STUB_LOG).filter((x) => x.turnStart).map((x) => x.turnStart.text);
const FROM = "[From this host, not the person's words: ";
const PERSON = /^\[From this host, not the person's words: the person stopped (your last turn|an earlier turn of yours)\. Don't take that work up again unless [^\]]*\]\n\n/;
const NOBODY = (why) => (t) => t.startsWith(`${FROM}your last turn was cut off because ${why}. This host had received no Stop from the person, whatever your session says. Check what the commands it cut off did, then go on.]\n\n`);

const HELD = (which) => (x) => x.startsWith(`${FROM}the person stopped ${which}, and hasn't written since. Don't take that work up again unless they ask.]\n\n`);

const pids = new Map();
let heard = () => {};
const open = (name) => new Chats({
  dir: join(home, name), onEvent: (e) => heard(e),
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
  const began = async (go) => { const k = evs().length; go(); const at = () => evs().slice(k).find((e) => e.params.event?.type === "tool_call_started"); await until(at, 15_000); if (!at()) ok(false, `${agent}: (a turn with a tool running)`); return at()?.params.turn_id; };
  const running = () => began(() => say(work));
  /** the next text it's given, by a wake */
  const woken = async (text) => { const k = given(agent).length; C.wake(id, { id: `w${++n}`, text }); await until(() => given(agent).length > k); await idle(); return given(agent).at(-1); };
  // (under keepers a turn goes on over the host's end: it's the next one that hears of it)
  const KEPT = agent === "claude" && globalThis.KEPT, kept = KEPT === "on", goesOn = async () => { C.stopAll(); C = open(name); C.resume(); await idle(); };
  const again = kept ? goesOn : KEPT ? async () => { C.stopAll(); C = open(name); await idle(); } : async () => { C.stopAll(); await idle(); C = open(name); };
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
  await running();
  C.interrupt(id); await idle();
  const a1 = await next("first", { from: "helper" }), a2 = await next("second", { from: "helper" });
  ok(HELD("your last turn")(a1) && HELD("an earlier turn of yours")(a2), `${agent}: Stop, then two messages from another agent: each says the person stopped it`, [a1, a2]);
  { const k = ends().length;
    await began(() => C.wake(id, { id: `w${++n}`, text: work }));
    await again();
    if (kept) ok(ends().length === k + 1 && ends().at(-1).outcome === "completed" && !ends().at(-1).ended, `${agent}: (a wake's turn, its tool running, goes on as the host stops and starts)`, ends().slice(k)); }
  // (after a power cut it's the next start that says so)
  if (!kept) ok(ends().at(-1).ended?.by === (KEPT ? "nobody" : "host"), `${agent}: (a wake's turn, its tool running, ended by the host)`, ends().at(-1));
  { const k = given(agent).length; C.wake(id, { id: `w${++n}`, text: "it's five" }); await until(() => given(agent).length > k); await idle(); t = given(agent).at(-1); }
  ok(HELD("an earlier turn of yours")(t), `${agent}: …also with a wake, after a restart that ended another turn`, t);
  t = await next("what now");
  ok(PERSON.test(t) && t.includes("stopped an earlier turn of yours. ") && t.endsWith("]\n\nwhat now"), `${agent}: …until the person writes`, t);
  t = await next("third", { from: "helper" });
  ok(!t.includes(FROM), `${agent}: …and not after that`, t);

  // ---- a Stop for a turn that was cut off already: it's that turn's, whatever was written of it
  for (const restart of [false, true]) {
    const T = await running();
    process.kill(pids.get(agent), "SIGTERM"); await idle();
    if (restart) await again();
    const had = C.interrupt(id, T), more = C.interrupt(id, T);
    ok(had === true && more === false && evs().filter((e) => e.method === "chat.stop" && e.params.turn_id === T).length === 1, `${agent}: Stop just after its program ended${restart ? " and the host restarted" : ""}: it counts, once`, [had, more]);
    if (restart) await again();
    t = await woken("it's five");
    ok(HELD("your last turn")(t), `${agent}: …a wake after it says that the person stopped the turn`, t);
    t = await next("what happened?");
    ok(PERSON.test(t), `${agent}: …and so does the person's next message, never "go on"`, t);
  }
  // (its program has ended, and the host still finds out why: nothing is written of its end yet. The turn is still the one
  //  that runs, so the Stop is its own. A keeper says both at once: that moment isn't there)
  if (!KEPT) {
    await again(); process.env.STUB_SLOW_END = "1";
    const T = await running(), k = ends().length; C.send(id, { id: `m${++n}`, text: "a question", from: "helper" });
    process.kill(pids.get(agent), "SIGTERM"); await until(() => !C[agent].running(id), 5000, 5);
    const gap = C.isRunning(id) && ends().length === k, had = C.interrupt(id, T); await idle(); await sleep(700);
    delete process.env.STUB_SLOW_END;
    const now = ends().slice(k), quiet = !C.isRunning(id); await again();
    t = await woken("it's five");
    ok(gap && had === true && now.length === 1 && now[0].ended?.by === "person" && quiet && HELD("your last turn")(t), `${agent}: Stop after its program ended and before that's written: it counts, and what waited doesn't run`, [gap, had, now, quiet, t]);
    await next("so"); }
  { // (as an older page sends it, without the turn)
    await running(); process.kill(pids.get(agent), "SIGTERM"); await idle();
    const had = C.interrupt(id); t = await next("what happened?");
    ok(had === true && PERSON.test(t), `${agent}: …also a Stop that doesn't name its turn`, [had, t]); }
  { // (what waited behind the turn has begun by then: another agent's message, or the person's own from before the Stop)
    for (const from of ["helper", undefined]) {
      const T = await running(); C.send(id, { id: `m${++n}`, text: `${from ? "slow" : "slower"} a question`, ...(from ? { from } : {}) });
      process.kill(pids.get(agent), "SIGTERM");
      await until(() => C.running.get(id)?.id !== T && C.isRunning(id), 5000, 2);
      const T2 = C.running.get(id)?.id, had = C.interrupt(id, T), on = !!T2 && C.running.get(id)?.id === T2;
      const hears = () => heardLate(agent) || PERSON.test(given(agent).at(-1)); await until(hears, 8000); const late = hears(); await idle();
      const end = ends().at(-1);
      t = await next("another", { from: "helper" });
      ok(had && on && end.outcome === "completed" && HELD("an earlier turn of yours")(t), `${agent}: Stop, its turn cut off and ${from ? "another agent's" : "the person's queued"} message begun: that turn isn't ended, and the Stop stands`, [had, on, end, t]);
      if (!from) ok(late, `${agent}: …and that turn hears of the Stop, in its message or after it`);
      await next("thanks");
    }
  }
  { // (…pressed as the next turn begins, before its agent is given anything)
    const T = await running(); C.send(id, { id: `m${++n}`, text: "a quick one", from: "helper" });
    const k = given(agent).length; let had = null, early = 0;
    heard = (e) => { if (e.params.event?.type === "turn_started" && e.params.turn_id !== T && had === null) { had = 0; setTimeout(() => { early = given(agent).length; had = C.interrupt(id, T); }, 0); } };
    process.kill(pids.get(agent), "SIGTERM"); await until(() => had !== null && had !== 0, 8000, 2); await until(() => given(agent).length > k && !C.isRunning(id), 15_000); heard = () => {};
    const l = given(agent).slice(k), first = l.find((x) => x.includes("a quick one"));
    ok(had === true && (HELD("your last turn")(first) || agent === "claude" && l.includes(LATE_STOP)) && (agent === "claude" || early === k), `${agent}: Stop, just before the next turn's agent is given its message: the message says so`, [had, early === k, l]);
    await next("thanks"); }
  { // (its turn completed, and what waited has begun as they pressed)
    // (a message that this turn takes no more, so it waits for the next)
    const T = await running(), takes = C.takesTold; C.takesTold = () => false; C.send(id, { id: `m${++n}`, text: "slow question", from: "helper" });
    await until(() => C.running.get(id)?.id !== T && C.isRunning(id), 8000, 2); C.takesTold = takes;
    const T2 = C.running.get(id)?.id, had = C.interrupt(id, T), on = !!T2 && C.running.get(id)?.id === T2; await idle();
    const end = ends().at(-1); t = await woken("it's six");
    ok(had && on && end.outcome === "completed" && HELD("an earlier turn of yours")(t), `${agent}: Stop, its turn just completed and another agent's message begun: it counts for that turn, the new one goes on, and it stands`, [had, on, end, t]);
    await next("thanks"); }
  { // (an old turn's id)
    const T = await running(); process.kill(pids.get(agent), "SIGTERM"); await idle(); await next("go on");
    const T2 = await running(), k = evs().length, had = C.interrupt(id, T), on = C.running.get(id)?.id === T2;
    process.kill(pids.get(agent), "SIGTERM"); await idle();
    const had2 = C.interrupt(id, T); t = await next("and?");
    ok(!had && on && !had2 && !evs().slice(k).some((e) => e.method === "chat.stop") && NOBODY("something on this computer ended your program")(t) || agent === "codex" && !had && on && !had2 && t.includes("received no Stop"), `${agent}: an old turn's Stop: a newer turn goes on, and what's kept of it stays`, [had, on, had2, t]); }

  // ---- Stop, step by step: on disk before what waited is dropped, or the turn ended
  { const T = await running(); C.send(id, { id: "behind", text: "a question", from: "helper" });
    C.send(id, { id: "own", text: "and then this" }); C.send(id, { id: "on-it", text: "on that", steer: true });
    const at = `${name}-stop`; let first = null;
    heard = (e) => { first ??= e; if (e.method === "chat.stop") cpSync(join(home, name), join(home, at), { recursive: true }); };
    C.interrupt(id, T); heard = () => {}; await idle(); await next("so");
    const was = name, C1 = C; name = at; C = open(name);
    { const k = given(agent).length; C.resume(); await sleep(300); const last = ends().at(-1);
      ok(!C.isRunning(id) && given(agent).length === k && last.outcome === "interrupted" && last.ended?.by === "person" && !evs().some((e) => e.params.turn_id === T && e.params.event?.code === "host_stopped") && evs().some((e) => e.params.id === "own" && e.params.state === "dropped"),
        `${agent}: …its turn ends as the person's, and nothing they had sent before the Stop runs at the next start`, [C.isRunning(id), given(agent).slice(k), last, evs().slice(-6).map((e) => e.params)]); }
    t = await woken("it's five");
    ok(first?.method === "chat.stop" && HELD("your last turn")(t) && evs().some((e) => e.params.id === "behind" && e.params.state === "dropped"), `${agent}: the host killed just as a Stop is written: it stands, and what waited doesn't run`, [first, t]);
    C.stopAll(); await idle(); name = was; C = C1; }
  { // (a log that can't be written as the person presses it)
    await running(); const l = C.get(id), append = l.append; l.append = () => { throw new Error("the disk is full"); };
    C.interrupt(id); await idle(); l.append = append;
    await again();
    t = await woken("it's five");
    ok(HELD("your last turn")(t), `${agent}: Stop while the log can't be written: kept once it can be`, t);
    await next("so"); }
  { // (nor as its program is ended, just before)
    const T = await running(), l = C.get(id), append = l.append; l.append = () => { throw new Error("the disk is full"); };
    process.kill(pids.get(agent), "SIGTERM"); await idle();
    const press = () => { try { return C.interrupt(id, T); } catch (e) { return e.message; } }, had = [press(), press()]; l.append = append;
    await again();
    t = await woken("it's five");
    ok(had.every((x) => /can't write that down now \(the disk is full\)/.test(x)) && evs().filter((e) => e.method === "chat.stop" && e.params.turn_id === T).length === 1 && HELD("your last turn")(t), `${agent}: …also one that comes after its program was ended: the person hears that it isn't written, and it's kept once it can be, once`, [had, t]);
    await next("so"); }
  { // (nor just as the next turn runs, told to go on)
    const T = await running(); process.kill(pids.get(agent), "SIGTERM"); await idle();
    const k = given(agent).length; say("slower go on"); await until(() => given(agent).length > k); await until(() => C.running.get(id)?.canSteer(), 5000);
    const l = C.get(id), append = l.append; let no = 0; const till = Date.now() + 500; l.append = (m, ...a) => { if (m === "chat.stop" && Date.now() < till && ++no) throw new Error("the disk is full"); return append.call(l, m, ...a); };
    const before = given(agent).at(-1), told = given(agent).filter((x) => x === LATE_STOP).length; let said = ""; for (const _ of [1, 2]) try { C.interrupt(id, T); } catch (e) { said = e.message; }
    const on = C.isRunning(id); await until(() => heardLate(agent), 9000); const late = heardLate(agent); await idle(); l.append = append;
    const times = agent === "claude" ? given(agent).filter((x) => x === LATE_STOP).length - told : 1;
    ok(times === 1 && before.includes("then go on") && no > 0 && /can't write that down now/.test(said) && late && on && evs().filter((e) => e.method === "chat.stop" && e.params.turn_id === T).length === 1, `${agent}: Stop for the turn before, not written at once: the turn that was told to go on hears of it all the same`, [before, no, said, late, on]);
    await next("so"); }
  if (agent === "codex") { // (its turn completed, the host started again, and a wake's turn whose program is slow to start: Codex is given it only then)
    await next("hello"); const T = ends().length && evs().filter((e) => e.params.event?.type === "turn_finished").at(-1).params.turn_id;
    await again(); process.env.STUB_INIT_DELAY_MS = "1500";
    const k = given(agent).length; C.wake(id, { id: `w${++n}`, text: "it's seven" }); await sleep(300);
    const early = given(agent).length === k, had = C.interrupt(id, T); await until(() => given(agent).length > k); await idle(); delete process.env.STUB_INIT_DELAY_MS;
    t = given(agent)[k];
    ok(early && had === true && HELD("your last turn")(t) && t.endsWith("it's seven"), `${agent}: Stop for a turn that completed, before the wake after it is given: the wake says so`, [early, had, t]);
    await next("so"); }
  { // (and a message of the person's right behind it: they wrote)
    await running(); C.interrupt(id); t = await next("do this instead");
    const u = await next("a question", { from: "helper" });
    ok(PERSON.test(t) && !u.includes(FROM), `${agent}: Stop and a message at once: heard with it, and not after`, [t, u]); }

  // ---- its last event can't be written, though it completed
  { const l = C.get(id), append = l.append; let no = 0; l.append = (m, p, ...r) => { if (p.event?.type === "turn_finished" && !no++) throw new Error("the disk is full"); return append.call(l, m, p, ...r); };
    await next("hello"); l.append = append; const left = C.enders.size;
    await again(); t = await next("again");
    ok(no > 0 && left === 0 && t === "again", `${agent}: a completed turn whose end couldn't be written at once: written later, and nothing was cut off`, [no, left, t]); }

  // ---- ended before it said anything
  for (const sig of ["SIGTERM", "SIGINT"]) {
    const k = given(agent).length; say("slower first"); await until(() => given(agent).length > k); await sleep(100);
    process.kill(pids.get(agent), sig); await idle();
    t = await next("next");
    ok(t.includes("received no Stop from the person") && t.endsWith("]\n\nnext"), `${agent}: ended by ${sig} before it said anything: its agent hears of it`, t);
  }
  // ---- the host stops while its program, ended, was still starting
  { await again(); process.env.STUB_INIT_DELAY_MS = "3000"; process.env.STUB_SLOW_END = "1"; pids.delete(agent);
    const k = evs().length; say("hello"); await until(() => pids.has(agent)); await sleep(500);
    process.kill(pids.get(agent), "SIGKILL"); await sleep(50); C.stopAll(); const said = evs().slice(k).map((e) => e.params.event).filter((e) => e?.type === "turn_finished");
    delete process.env.STUB_INIT_DELAY_MS; delete process.env.STUB_SLOW_END; await idle(); C = open(name);
    ok(said.length === 1 && (agent === "claude" || said[0].ended?.by === "host"), `${agent}: the host stops while its program was starting: the turn has an end`, said);
    await next("so"); await next("well"); }

  // ---- its program ended by something else on this computer
  for (const sig of ["SIGTERM", "SIGKILL", "SIGINT"]) {
    await running();
    process.kill(pids.get(agent), sig); await idle();
    ok(ends().at(-1).outcome === "error" && ends().at(-1).ended?.by === "program" && ["signal", ...(sig === "SIGKILL" ? ["memory"] : [])].includes(ends().at(-1).ended.why), `${agent}: its program ended by ${sig}: the log says so`, ends().at(-1));
    // (a SIGKILL while something else here runs out of memory is taken for that: the count is the whole computer's, where a
    //  program has no memory group of its own)
    const why = ends().at(-1).ended?.why === "memory" ? "your program was ended, probably as memory ran out" : "something on this computer ended your program";
    t = await next("go on");
    ok(NOBODY(why)(t) && t.endsWith("]\n\ngo on"), `${agent}: …and its agent hears that it wasn't the person`, t);
    await only("said");
  }

  // ---- the host stops (its service stopped or restarted), and what's given next is another agent's message, or a wake
  if (kept) {
    const k = ends().length;
    await running(); await goesOn();
    ok(ends().length === k + 1 && ends().at(-1).outcome === "completed" && !ends().at(-1).ended, `${agent}: the host stops and starts: the turn goes on, and ends as if nothing had been`, ends().slice(k));
    t = await next("the tests pass", { from: "helper" });
    ok(!t.includes(FROM), `${agent}: …and nothing is said of it`, t);
    // (both at once: the next host finds it ended, by what ended it)
    { const k = ends().length; await running(); process.kill(pids.get(agent), "SIGTERM"); await goesOn();
      ok(ends().length === k + 1 && ends().at(-1).ended?.by === "program" && ends().at(-1).ended.why === "signal", `${agent}: the host and its program stopped together: the turn has one end, its program's`, ends().slice(k)); }
    t = await next("go on");
    ok(NOBODY("something on this computer ended your program")(t), `${agent}: …and it wasn't the person`, t);
  } else if (KEPT) for (const update of [false, true]) {
    await running(); if (update) { C.paused = "restarting"; C.interruptAll(); }
    await again();
    ok(ends().at(-1).ended?.by === "nobody", `${agent}: the host ${update ? "restarts for an upgrade" : "stops"}, and the computer goes down: the turn has an end at the next start`, ends().at(-1));
    t = await next("the tests pass", { from: "helper" });
    ok(NOBODY("this host or this computer stopped without warning")(t) && /A message from @helper/.test(t), `${agent}: …said before whatever comes next`, t);
    await only("said");
  } else {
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
  ok(NOBODY("this host stopped or restarted")(t), `${agent}: …and it wasn't the person`, t);
  }

  // ---- the host killed (what's on disk at that moment is all there is)
  await running();
  const killed = `${name}-killed`;
  cpSync(join(home, name), join(home, killed), { recursive: true });
  C.interrupt(id); await idle(); C.stopAll();
  name = killed; C = open(name);
  C.stopAll(); C = open(name); // (and started twice)
  { const k = given(agent).length; C.wake(id, { id: `w${++n}`, text: "the build is green" }); await until(() => given(agent).length > k); await idle(); t = given(agent).at(-1); }
  ok(NOBODY("this host or this computer stopped without warning")(t) && t.endsWith("the build is green"), `${agent}: the host killed: the line says so, before a wake too`, t);
  await only("said");

  // ---- an upgrade that can't wait
  if (kept) {
    const k = ends().length; await running(); C.paused = "restarting"; const waits = C.busy(); C.interruptAll(); await goesOn();
    ok(waits === 0 && ends().length === k + 1 && ends().at(-1).outcome === "completed" && !ends().at(-1).ended, `${agent}: an upgrade doesn't wait for a turn that goes on over it, nor ends it`, [waits, ends().slice(k)]);
    t = await next("go on"); ok(t === "go on", `${agent}: …and nothing is said of it`, t);
  } else if (!KEPT) {
  await running();
  C.paused = "restarting"; C.interruptAll(); await idle();
  ok(ends().at(-1).ended?.by === "host" && ends().at(-1).ended.why === "upgrade", `${agent}: an upgrade that can't wait: the log says the host ended it`, ends().at(-1));
  C.stopAll(); C = open(name);
  t = await next("go on");
  ok(NOBODY("this host restarted for an upgrade")(t), `${agent}: …and so does its next turn`, t);
  await only("said");
  }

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
  ok(NOBODY("this host couldn't write the conversation to its disk")(t), `${agent}: a turn the host ended as its log couldn't be written: the line says so`, t);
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
  ok(q === "delivered" && w === "busy" && C.isRunning(id), `${agent}: another agent's message while its tool runs goes into its turn; a wake is held`, [q, w]);
  await idle();
  const after = evs().slice(from).filter((e) => e.method === "turn.event").map((e) => e.params.event);
  const tool = after.findIndex((e) => e.type === "tool_call_finished"), end = after.findIndex((e) => e.type === "turn_finished");
  ok(tool >= 0 && after[tool].status === "ok" && /made/.test(after[tool].body) && tool < end && after[end].outcome === "completed" && after.filter((e) => e.type === "turn_finished").length === 1 && evs().some((e) => e.method === "chat.receipt" && e.params.id === `m${n - 1}` && e.params.state === "read"), `${agent}: …the tool ran to its end, and its turn, which read the message, completed`, after.map((e) => [e.type, e.outcome ?? e.status]));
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

// ---- what a message is, by its last sending; and one that never ran, or was taken back, is no turn's
{
  const x = new Endings(), msg = (id, author, turn_id, command) => x.apply({ method: "chat.message", params: { id, author, text: "", ...(turn_id ? { turn_id } : {}), ...(command ? { command } : {}) } });
  const rec = (id, state, turn_id) => x.apply({ method: "chat.receipt", params: { id, state, turn_id } }), ev = (turn_id, event) => x.apply({ method: "turn.event", params: { turn_id, agent: "codex", event } });
  const run = (turn, ended) => { ev(turn, { type: "turn_started" }); ev(turn, { type: "tool_call_started" }); ev(turn, ended ? { type: "turn_finished", outcome: "error", ended } : { type: "turn_finished", outcome: "completed" }); };
  msg("a", "person", undefined, true); rec("a", "dropped"); msg("b", "person", "t1"); run("t1", { by: "program", why: "exit" });
  msg("a", "person", "t2"); run("t2");
  ok(x.line("codex", true) === "", "a command that was dropped, its id sent again as words: those hear the line, once");
  msg("c", "person", "t3"); run("t3", { by: "person" });
  msg("d", "agent", "t4"); ev("t4", { type: "turn_started" }); ev("t4", { type: "model_prep", state: "failed" }); ev("t4", { type: "turn_finished", outcome: "error" });
  msg("e", "person", "t5"); rec("d", "started", "t5"); ev("t5", { type: "turn_started" }); ev("t5", { type: "model_prep", state: "load" }); rec("e", "dropped"); ev("t5", { type: "model_prep", state: "ready" }); run("t5");
  ok(x.line("codex", false).includes("hasn't written since"), "the person's message taken back while the turn waited: their Stop still stands", x.line("codex", false));
  msg("f", "host", "t6"); msg("g", "person"); rec("g", "started", "t7"); run("t6"); run("t7");
  ok(x.line("codex", false) === "", "a queued message of theirs whose turn began after its receipt: they wrote");
}

// ---- a command into a turn that's running
{
  const x = new Endings(), msg = (id, text, more) => x.apply({ method: "chat.message", params: { id, author: "person", text, ...more } }), ev = (turn_id, event) => x.apply({ method: "turn.event", params: { turn_id, agent: "claude", event } });
  const rec = (id, state, turn_id) => x.apply({ method: "chat.receipt", params: { id, state, turn_id } });
  const run = (t, mid = () => {}, end = {}) => { ev(t, { type: "turn_started" }); ev(t, { type: "tool_call_started" }); mid(); ev(t, { type: "turn_finished", outcome: "completed", ...end }); };
  const stopped = (t) => run(t, () => x.apply({ method: "chat.stop", params: { turn_id: t, agent: "claude" } }), { outcome: "interrupted" });
  stopped("t1"); msg("a", "please resume", { turn_id: "t2" }); run("t2", () => { msg("b", "/compact", { command: true }); rec("b", "delivered", "t2"); });
  ok(x.line("claude", false) === "", "the person wrote, then sent /compact into that turn: their Stop is over", x.line("claude", false));
  stopped("t3"); msg("c", "/compact", { command: true, turn_id: "t4" }); run("t4");
  ok(x.line("claude", false).includes("your last turn, and hasn't written since"), "…a turn that is a command: it still stands, and isn't said to have been heard", x.line("claude", false));
}

// ---- what the person is offered: the last turn, cut off, that nobody has stopped
{
  const x = new Endings(), ev = (turn_id, event) => x.apply({ method: "turn.event", params: { turn_id, agent: "claude", event } }), J = JSON.stringify;
  const run = (t, end) => { ev(t, { type: "turn_started" }); ev(t, { type: "tool_call_started" }); if (end) ev(t, { type: "turn_finished", ...end }); };
  run("t1", { outcome: "completed" });
  ok(x.cut() === null, "a turn that completed isn't listed as cut off", x.cut());
  run("t2", { outcome: "error", ended: { by: "program", why: "signal" } });
  ok(J(x.cut()) === J({ turn: "t2", by: "program", why: "signal" }), "one cut off is, with who by", x.cut());
  x.apply({ method: "chat.stop", params: { turn_id: "t2", agent: "claude" } });
  ok(J(x.cut()) === J({ turn: "t2", by: "person" }) && x.line("claude", false).includes("the person stopped your last turn"), "…the person's Stop for it after that: by the person", x.cut());
  run("t3");
  ok(x.cut() === null, "none while a turn runs", x.cut());
  x.over();
  ok(J(x.cut()) === J({ turn: "t3", by: "nobody" }), "one the host was killed in, read again: by nobody", x.cut());
  run("t4", { outcome: "error" });
  ok(x.cut() === null, "one that failed with its program still there: not cut off", x.cut());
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
