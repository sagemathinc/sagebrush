// What an agent is given of a turn that didn't end well, when it goes on with it: by itself after a passing fault, or
// after the person cleared its context (chats/turnends.ts workOf). All it had, whole, once; what had run already; and the
// person can see and stop it till then. Whole hosts, with stand-ins for the agents' programs (host/test/stubs): while
// $STUB_DOWN is there every turn ends as with the provider overloaded.
//   bun host/test/test-work-again.mjs
// ci: checks.1 order=63 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { wokenBy } from "../../web/workspace/hostlink/host-chats.ts";
import { givenAgain } from "../src/chats/given-again.ts";
import { Chats } from "../src/chats/chats.ts";
import { TurnEnds } from "../src/chats/turnends.ts";
import { startHost } from "../src/main.ts";
import { ENDS_HEAD } from "../src/messages/ends.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("work-again");
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), STUBS = new URL("./stubs/", import.meta.url).pathname;
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), STUB_DOWN: join(home, "down"), CODEX_HOME: join(home, "codex"), CLAUDE_CONFIG_DIR: join(home, "claude") });
const start = (dir, goesOn) => startHost({ dir: join(home, dir), name: "Studio", work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, watches: { every: { batch: 80, tick: 100 } }, ends: { gather: 300, quiet: 300, tick: 100 }, goesOn: { blocked: 50, look: 60, ...goesOn } });
const down = () => writeFileSync(join(home, "down"), ""), up = () => rmSync(join(home, "down"), { force: true }), open = (g) => writeFileSync(join(home, `gate-${g}`), "");
let n = 0;
const agent = (H, handle, kind = "claude") => { const { id } = H.chats.create(kind, `the ${handle} chat`), r = H.messages.setAgent(id, { handle, tags: ["work"] }); if (!r.ok) throw new Error(r.why); return id; };
const person = (H, chat, text) => H.chats.send(chat, { id: `p${++n}`, text });
const log = (H, chat) => H.chats.get(chat).after(0, 100_000);
const ends = (H, chat) => log(H, chat).filter((e) => e.params.event?.type === "turn_finished").map((e) => ({ turn: e.params.turn_id, ...e.params.event }));
const hosts = (H, chat, has = "") => log(H, chat).filter((e) => e.method === "chat.message" && e.params.author === "host" && e.params.text.includes(has)).map((e) => e.params);
const again = (H, chat) => hosts(H, chat).filter((m) => m.again), notices = (H, chat) => log(H, chat).filter((e) => e.method === "chat.notice").map((e) => e.params.text);
const row = (H, chat) => H.chats.list().find((c) => c.id === chat);
const ended = (H, chat, k) => until(() => ends(H, chat).length >= k && !H.chats.isRunning(chat), 15_000);
/** What the agents' programs were given, in order. */
const told = () => (existsSync(`${process.env.STUB_LOG}.told`) ? readFileSync(`${process.env.STUB_LOG}.told`, "utf8").trim().split("\n").map((l) => JSON.parse(l).text) : []);
const LOOK = /Its commands may have run, wholly or in part: look at what is there before you do one of them again\./, times = (s, x) => s.split(x).length - 1;

{
  // (one that went on with another's work, and couldn't, with many steps: both turns' work is in its record)
  const x = new TurnEnds(), ev = (method, params) => x.apply({ t: 1000, method, params }), turn = (turn_id, event, more) => ev("turn.event", { turn_id, event, ...more }), steps = (t, k) => { for (let i = 1; i <= k; i++) { turn(t, { type: "tool_call_started", call: `c${i}`, name: "Bash", summary: `${t} step ${i}` }); if (i < k) turn(t, { type: "tool_call_finished", call: `c${i}`, status: "ok" }); } };
  ev("chat.message", { id: "m1", author: "person", text: "x", turn_id: "t1" }); turn("t1", { type: "turn_started" }, { messages: ["m1"] }); steps("t1", 3); ev("chat.receipt", { id: "m2", state: "delivered", turn_id: "t1" }); ev("chat.message", { id: "w1", author: "host", text: "z", steer: true }); ev("chat.receipt", { id: "w1", state: "delivered", turn_id: "t1" }); for (const id of ["m2", "w1"]) ev("chat.receipt", { id, state: "unread", turn_id: "t1" }); turn("t1", { type: "turn_finished", outcome: "error", kind: "network", again: { at: 2e5, n: 1 } });
  ev("chat.message", { id: "again-t2", author: "host", text: "y", again: "t1", turn_id: "t2" }); turn("t2", { type: "turn_started" }, { messages: ["again-t2"] }); ev("chat.receipt", { id: "again-t2", state: "dispatching", turn_id: "t2" }); steps("t2", 19); turn("t2", { type: "turn_finished", outcome: "error", kind: "full" });
  const w = x.workOf("t2"); ok([...w.given].join() === "m1,m2" && w.n === 22 && w.steps.length === 20 && w.steps[0].what === "Bash: t1 step 3" && w.steps[0].done === null && w.steps[1].done === "ok", "a turn that went on with another's work: what both had been given and had begun, without the wake that its watch gives again", [[...w.given], w]);
}
await part("a cleared context, after commands had run", async () => {
  const H = start("a", { waits: [300, 300] });
  for (const kind of ["claude", "codex"]) {
    const c = agent(H, `${kind}-full`, kind); person(H, c, "do:step,full run make once"); await ended(H, c, 1);
    down(); ok(await H.chats.clearAndGoOn(c, row(H, c).stopped.turn, true), `${kind}: cleared to go on, with what it had been asked`); await ended(H, c, 2); up();
    let t = hosts(H, c)[0].text;
    ok(LOOK.test(t) && /Your last turn had begun a step already\./.test(t) && /\nThe steps your last turn had begun, as this host saw them:\n> [\w ]+: make \(done\)/.test(t) && t.endsWith("once more:\n> do:step,full run make once"), "…it's told which commands had run, and to look first", t);
    ok(wokenBy(t) === "Its host told it to start afresh and go on, with the last message", "…one line of it in the chat", wokenBy(t));
    // (the fresh one is cut short too, by a passing fault)
    await ended(H, c, 3); t = again(H, c)[0]?.text ?? "";
    ok(times(t, "do:step,full run make once") === 1 && times(t, "make (done)") === 1 && /The person had written:\n> do:step/.test(t) && /This host had told you:\n> \[From this host \(Sagebrush\): this chat had become too long/.test(t), "…and cut short in turn it goes on with the same, all of it once", t);
    // (without what it was asked)
    const d = agent(H, `${kind}-only`, kind); person(H, d, "do:step,filter run make twice"); await ended(H, d, 1); await H.chats.clearAndGoOn(d, row(H, d).stopped.turn, false); await ended(H, d, 2);
    t = hosts(H, d)[0].text; ok(LOOK.test(t) && /had begun a step already/.test(t) && !/make/.test(t), "…not given the message again, it's told that something had run, without its words", t);
  }
  H.stop();
});
await part("a long message", async () => {
  const H = start("b", { waits: [300, 300] }), body = `all tasks\n${"part of a log\n".repeat(4020)}LAST: ONLY READ`;
  for (const how of ["by itself", "cleared"]) {
    const c = agent(H, `long-${how.slice(0, 2)}`, "codex"), text = how === "cleared" ? `do:full\n${body}` : body;
    if (how !== "cleared") down(); person(H, c, text); await ended(H, c, 1); up();
    if (how === "cleared") await H.chats.clearAndGoOn(c, row(H, c).stopped.turn, true);
    await ended(H, c, 2); const all = `\n${text.replace(/^/gm, "> ")}`;
    ok(told().at(-1).includes(all) && hosts(H, c)[0].text.endsWith(all) && !notices(H, c).length, `${how}: a message of ${text.length} characters is given again to its last line`, told().at(-1).slice(-200));
  }
  // (several, more than an agent's program takes at once)
  const c = agent(H, "many", "codex"), big = (k) => `${"\n".repeat(62_000)}number ${k}`; person(H, c, "do:gate-many wait"); await until(() => told().at(-1).includes("gate-many")); for (const k of [1, 2, 3, 4]) person(H, c, big(k));
  down(); open("many"); await until(() => H.chats.goesOnAt(c) && ends(H, c).at(-1).again, 10_000); up(); await until(() => again(H, c).length && !H.chats.isRunning(c) && !H.chats.goesOnAt(c), 10_000);
  const t = again(H, c).at(-1).text, said = notices(H, c);
  ok(!/> number 1$/m.test(t) && [2, 3, 4].every((k) => t.includes(`> number ${k}`)) && /\[1 earlier message of those you had been given isn't here/.test(t) && t.length < 700_000, "more than a program takes: the oldest is left out, whole, and the agent hears that", [t.length, t.slice(0, 900)]);
  ok(said.length === again(H, c).length && /the oldest one was left out, and the agent was told so/.test(said[0]), "…the person too", said);
  const g = (person, text) => ({ from: "x", person, text }), two = givenAgain([g(true, "a".repeat(50)), g(false, "b".repeat(50)), g(true, "c".repeat(50))], 130);
  ok(two.out === 1 && two.text.includes("aaa") && !two.text.includes("bbb") && givenAgain([g(true, "a".repeat(500))], 100).out === 0, "…never the person's before another's, nor the only one", two);
  H.stop();
});
await part("a command before it goes on", async () => {
  const H = start("c", { waits: [1300] }), boss = agent(H, "boss"), all = [];
  for (const how of ["named", "plain", "running"]) {
    const c = agent(H, how); down(); await H.tools.call(boss, "send_message", { to: how, text: "sort the boxes" }); await ended(H, c, 1); up(); const t = ends(H, c)[0];
    if (how === "running") open("cost");
    person(H, c, "/cost"); if (how !== "running") await ended(H, c, 2); const shown = row(H, c).stopped;
    if (how !== "running") ok(shown?.turn === t.turn && shown.again === t.again.at && H.chats.stateOf(c).again === t.again.at, `${how}: after /cost the person, and other agents, still see that it goes on, and when`, shown);
    ok(H.chats.interrupt(c, how === "plain" ? undefined : t.turn) && !H.chats.goesOnAt(c), "…and can stop it"); all.push(c);
  }
  await sleep(1700);
  ok(all.every((c) => !again(H, c).length && !row(H, c).stopped && !H.chats.isRunning(c)), "none of them goes on after that", all.map((c) => ends(H, c)));
  ok(ends(H, all[2])[1]?.outcome === "completed", "a command that runs isn't stopped with it", ends(H, all[2]));
  person(H, all[0], "good morning"); await ended(H, all[0], 3); ok(/^\[From this host, not the person's words: the person stopped /.test(told().at(-1)), "…and its agent hears of the Stop", told().at(-1)); H.stop();
});
await part("a wake, and an answer, that came into the turn", async () => {
  const H = start("d", { waits: [500, 500] });
  for (const kind of ["claude", "codex"]) {
    const c = agent(H, `${kind}-w`, kind), g = `w${kind}`, from = told().length; person(H, c, `> do:gate-${g},network look into it`);
    await until(() => H.chats.takesWake(c) && told().slice(from).some((t) => t.includes(g)), 5000);
    H.watches.wakeSaved(c, '[job j00000001 "build"] ended after 2 min: exit 0. marker-job', `job:${kind}:end`, undefined, true); await until(() => hosts(H, c, "marker-job").length, 5000); open(g);
    await until(() => hosts(H, c, "marker-job").length > 1, 8000); await until(() => !H.chats.isRunning(c)); await sleep(500);
    const l = hosts(H, c, "marker-job"), a = again(H, c);
    ok(a.length === 1 && a[0].text.includes("look into it") && l.length === 2 && l[0].steer && !l[1].again, `${kind}: what a job said, its agent not known to have it: once more, not with the turn that goes on as well`, l);
  }
  for (const [how, kind] of [["full", "claude"], ["full", "codex"], ["network", "codex"]]) {
    const c = agent(H, `${how}-${kind}-q`, kind), g = `q${how}${kind}`, Q = `Keep a copy of the draft before editing it? ${"It is long. ".repeat(40)}`.trim(), from = told().length; person(H, c, `> do:gate-${g},${how} decide`);
    await until(() => H.chats.takesWake(c) && told().slice(from).some((t) => t.includes(g)), 5000);
    H.chats.ask(c, [{ text: Q }]); H.chats.answer(c, H.chats.openQuestions(c)[0].id, { id: `a-${g}`, text: "Yes" }); await sleep(150); open(g); await until(() => ends(H, c).length && !H.chats.isRunning(c), 5000);
    if (how === "full") await H.chats.clearAndGoOn(c, row(H, c).stopped.turn, true); await ended(H, c, 2);
    const t = hosts(H, c)[0].text; ok(t.includes(`${JSON.stringify(Q)}${how === "full" ? ", and they answered" : ""}:\n> Yes`), `${kind}, ${how}: an answer is given again with its question`, t.slice(-900));
    ok(!H.chats.openQuestions(c).length, "…which isn't open for the person any more", H.chats.openQuestions(c));
  }
  H.stop();
});
await part("a sender's own time, while it's to go on", async () => {
  const H = start("e", { waits: [2600] }), boss = agent(H, "boss"), c = agent(H, "worker");
  await H.tools.call(boss, "send_message", { to: "worker", text: "do:step,network task", tell_after_minutes: 0.02 }); await ended(H, c, 1); const at = Date.now(); await until(() => Date.now() > at + 1700, 5000);
  ok(H.chats.goesOnAt(c) && !hosts(H, boss, ENDS_HEAD).some((m) => m.text.includes("[not begun]")), "its turn had begun: nobody is told that it hasn't", hosts(H, boss)); H.chats.interrupt(c); H.stop();
});
await part("a host killed as it goes on", async () => {
  mkdirSync(join(home, "work"), { recursive: true });
  const chats = (dir) => new Chats({ dir, onEvent: () => {}, account: () => ({ id: "default", configDir: join(home, "accounts") }), goesOn: { waits: [500, 500], look: 60 }, claude: { cwd: join(home, "work"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "stub", configDirs: () => [undefined, join(home, "accounts")], onProcess: () => {} }, codex: { cwd: join(home, "work"), bin: () => "codex", overrides: [], homes: () => [undefined, join(home, "accounts")], onProcess: () => {} } }), evs = (C, id) => C.get(id).after(0, 1e9);
  {
    // (killed as the turn that goes on has begun, before and after its agent may have it)
    const dir = join(home, "c3"), C = chats(dir), id = C.create("claude", "t").id, m = "ap-goes", l = C.get(id), append = l.append; let k = 0;
    C.resume(); down(); C.send(id, { id: m, text: "the third parser", from: "docs@studio" }); await until(() => C.goesOnAt(id), 15_000); up();
    l.append = (...a) => { const r = append.apply(l, a), p = a[1]; if (k === 0 && p.again || k === 1 && p.event?.type === "turn_started" || k === 2 && p.state === "dispatching") cpSync(dir, `${dir}-${++k}`, { recursive: true }); return r; };
    await until(() => C.endsOf(id).length === 2 && !C.isRunning(id), 15_000); C.stopAll();
    const its = () => told().filter((x) => x.includes("the third parser")).length;
    for (const [j, what] of [[1, "with its message written"], [2, "with its turn begun"], [3, "as its agent may have it"]]) {
      const was = its(), D = chats(`${dir}-${j}`), plan = D.goesOnAt(id); D.resume(); await until(() => D.endsOf(id).at(-1)?.kind === null, j < 3 ? 15_000 : 800); await sleep(300);
      const f = D.fateOf(id, m), l = D.endsOf(id);
      if (j < 3) ok(plan && its() === was + 1 && f.is === "ended" && f.end.kind === null && l.length === 2, `killed as it goes on, ${what}: it goes on after the start, once`, [plan, its() - was, f, l]);
      else ok(!plan && its() === was && f.end?.kind === "host" && evs(D, id).some((e) => e.method === "chat.notice"), `…${what}: never a second time, and the person is told`, [plan, its() - was, f, evs(D, id).slice(-4)]);
      D.stopAll();
    }
  }
  {
    // (killed between the end of a turn and the word that its agent isn't known to have had a wake that came into it)
    const dir = join(home, "c4"), C = chats(dir), id = C.create("claude", "t").id, l = C.get(id), append = l.append, un = (X) => evs(X, id).filter((e) => e.params.state === "unread").length; let copied = false;
    l.append = (...a) => { const r = append.apply(l, a); if (!copied && a[1].event?.type === "turn_finished") { copied = true; cpSync(dir, `${dir}-k`, { recursive: true }); } return r; };
    C.resume(); C.send(id, { id: "p4", text: "do:gate-w,network the fourth parser" }); await until(() => C.takesWake(id) && told().some((x) => x.includes("the fourth parser")), 15_000);
    const into = C.wakeInto(id, { id: "wake-four", text: "[job] marker-four" }); await sleep(100); open("w"); await until(() => C.goesOnAt(id), 15_000); C.stopAll();
    const D = chats(`${dir}-k`), had = D.had(id, "wake-four"), once = un(D); D.resume(); await until(() => evs(D, id).some((e) => e.params.again) && !D.isRunning(id), 15_000); const m = evs(D, id).find((e) => e.params.again).params.text; D.stopAll(); const E = chats(`${dir}-k`), after = un(E); E.stopAll();
    ok(into === true && had === "unread" && once === 1 && after === 1 && m.includes("the fourth parser") && !m.includes("marker-four"), "killed as a turn ended that a wake had come into: its watch gives it again, the turn that goes on doesn't", [into, had, once, after, m]);
  }
});
await done();
