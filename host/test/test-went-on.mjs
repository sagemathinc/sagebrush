// Claude Code goes on by itself once work it left running has finished (agents/claude.ts onOwn, adopt; chats.ts wentOn):
// its reply is a turn of its own in the conversation, said to be that, which the person can stop, and into which what
// they send goes; nothing is sent to the agent for it; and none begins while the host is about to restart.
//   bun host/test/test-went-on.mjs
// ci: checks.1 order=108 runner=bun
import "../../web/own-home.mjs";
import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Chats } from "../src/chats/chats.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("went-on");
const home = tempHome("sbwo-"), work = join(home, "work"), STUBS = new URL("./stubs/", import.meta.url).pathname, REQ = process.env.STUB_REQUESTS = join(home, "req.log");
mkdirSync(work, { recursive: true });
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const asked = () => (existsSync(REQ) ? readFileSync(REQ, "utf8").trim().split("\n").map((l) => JSON.parse(l).text) : []);
function open(name, was, more = {}) {
  const C = new Chats({ ...more, dir: join(home, name), claude: { cwd: work, bin: () => join(STUBS, "claude"), privateDir: join(home, `${name}-p`), mcp: () => '{"mcpServers":{}}', system: "stub" }, codex: { cwd: work, bin: () => join(STUBS, "codex"), overrides: [] } });
  const id = was ?? C.create("claude", "k").id, evs = () => C.get(id).after(0, 1e9);
  return { C, id, evs, turns: () => evs().filter((e) => e.params.event?.type === "turn_started").length, host: () => evs().filter((e) => e.method === "chat.message" && e.params.author === "host").map((e) => e.params),
    ends: () => evs().filter((e) => e.params.event?.type === "turn_finished").map((e) => e.params.event), text: (turn) => evs().filter((e) => e.params.turn_id === turn && e.params.event?.type === "text_delta").map((e) => e.params.event), idle: () => until(() => !C.isRunning(id), 10_000) };
}

await part("its own reply", async () => {
  const h = open("one");
  h.C.send(h.id, { id: "m1", text: "comeback later" }); await h.idle();
  const pid = h.C.claude.procs.get(h.id)?.p.pid;
  await until(() => h.ends().length === 2);
  const m = h.host();
  ok(m.length === 1 && m[0].text.startsWith("[went on after its turn]") && m[0].turn_id && h.turns() === 2, "it replies with no turn: a turn begins, said to be its own going on", m);
  ok(h.text(m[0]?.turn_id).map((x) => x.text).join("|").endsWith("the build is over") && h.text(m[0]?.turn_id)[0].text.startsWith("the build") && h.ends()[1].outcome === "completed", "…with all it says, from its first word, to its end", h.text(m[0]?.turn_id));
  ok(asked().length === 1, "…and nothing is sent to the agent for it", asked());
  h.C.send(h.id, { id: "m2", text: "hello" }); await until(() => h.ends().length === 3);
  ok(h.C.claude.procs.get(h.id)?.p.pid === pid && asked().at(-1).startsWith("hello"), "the next message goes to the same program", [pid, asked().at(-1)]);
  await nap(400);
  ok(h.turns() === 3 && !h.C.isRunning(h.id), "and an ordinary turn has nothing after it");
  h.C.stopAll();
  const g = open("one", h.id); g.C.resume(); await nap(200);
  ok(g.text(m[0]?.turn_id).map((x) => x.text).join("|").endsWith("the build is over") && !g.evs().some((e) => e.method === "chat.receipt" && e.params.state === "dropped") && !g.C.isRunning(h.id), "after a restart it's a turn that ran, like any");
  g.C.stopAll();
});
await part("both replies in one write", async () => {
  // (prepare: a turn that waits for its program ends by one more step)
  for (const [how, more] of [["", {}], ["", { prepare: () => async () => {} }], [" cut", {}], [" cut", { prepare: () => async () => {} }]]) {
    const what = `${how ? "cut in the middle of a line" : "whole"}${more.prepare ? ", after its program was looked for" : ""}`, h = open(`w${how.trim()}${!!more.prepare}`, undefined, more);
    h.C.send(h.id, { id: "m1", text: `at once${how} please` }); await until(() => h.ends().length === 2).catch(() => {}); await nap(300);
    const turns = h.evs().filter((e) => e.params.event?.type === "turn_started").map((e) => h.text(e.params.turn_id).at(-1)?.text);
    ok(turns.length === 2 && turns[0]?.includes("at once") && turns[1] === "the build is over" && h.ends().every((e) => e.outcome === "completed"), `${what}: each has its turn, with its words`, turns);
    h.C.stopAll();
  }
});
await part("what it had said as it's ended", async () => {
  for (const [said, words] of [["slow comeback", "the build "], ["cutoff", ""]]) for (const how of ["Stop", "an update", "the host's stop", "its program killed"]) {
    const h = open(`e${said}${how}`.replace(/\W/g, "")), got = () => [...(h.C.claude.procs.get(h.id)?.live?.buf.values() ?? [])].join("");
    h.C.send(h.id, { id: "m1", text: said });
    for (const t0 = Date.now(); !(got() && (!words || got() === words)) && Date.now() - t0 < 8000;) await nap(3);
    const had = got(), pid = h.C.claude.procs.get(h.id)?.p.pid;
    if (how === "Stop") h.C.interrupt(h.id); else if (how === "an update") { h.C.paused = "the host restarts"; h.C.interruptAll(); } else if (how === "the host's stop") h.C.stopAll(); else process.kill(pid, "SIGKILL");
    await h.idle(); h.C.stopAll();
    const g = open(`e${said}${how}`.replace(/\W/g, ""), h.id), kept = g.evs().filter((e) => e.params.event?.type === "text_delta").map((e) => e.params.event.text).join("|"); g.C.stopAll();
    ok(had && kept.endsWith(had), `${words ? "its own reply" : "an ordinary one"}, ${how}: the words that had come are kept`, [had, kept]);
  }
});
await part("while it goes on", async () => {
  const h = open("two");
  h.C.send(h.id, { id: "m1", text: "slow comeback" }); await until(() => h.host().length === 1);
  ok(h.C.isRunning(h.id) && h.C.send(h.id, { id: "m2", text: "one more thing", steer: true }) === "delivered", "what the person sends goes into that turn");
  await until(() => h.ends().length === 2);
  ok(asked().some((x) => x.startsWith("one more thing")) && h.turns() === 2, "…and is answered in it", asked());
  h.C.send(h.id, { id: "m3", text: "slow comeback" }); await until(() => h.host().length === 2);
  h.C.interrupt(h.id); await h.idle();
  ok(h.ends().at(-1).outcome === "interrupted" && h.ends().at(-1).ended?.by === "person", "the person's Stop ends it", h.ends().at(-1));
  await nap(1800);
  ok(!h.C.isRunning(h.id) && h.turns() === 4, "…and nothing more comes of it", h.turns());
  h.C.stopAll();
});
await part("its session is to be begun again, while it goes on", async () => {
  const h = open("anew"), A = h.C.claude;
  h.C.send(h.id, { id: "n1", text: "slow comeback" }); await until(() => h.ends().length === 1);
  A.renewed.add(h.id); await until(() => h.turns() === 2 && A.procs.get(h.id)?.owner);
  const before = asked().length;
  ok(A.renewed.has(h.id), "what a new session is to be told waits for the next message, not for this turn");
  ok(A.procs.get(h.id).owner.anew() === false && h.C.isRunning(h.id), "there is nothing to send again, and the turn goes on");
  await h.idle();
  ok(h.ends().length === 2 && h.ends()[1].outcome === "completed" && asked().length === before, "…to its end, with nothing sent", [h.ends(), asked().slice(before)]);
  h.C.stopAll();
});

await part("what isn't a reply", async () => {
  const h = open("three");
  h.C.send(h.id, { id: "m1", text: "behind it" }); await h.idle(); await nap(700);
  ok(h.turns() === 1 && !h.host().length, "a result alone, with nothing said before it: no turn");
  h.C.send(h.id, { id: "m2", text: "comeback soon" }); await h.idle(); h.C.paused = "the host restarts"; await nap(700);
  ok(h.turns() === 2 && !h.host().length, "the host is about to restart: no turn begins");
  h.C.paused = null; h.C.stopAll();
});
await part("the host stops in it", async () => {
  for (const [how, words] of [["killed", true], ["killed", false], ["updated", true], ["updated", false]]) {
    const name = `${how}-${words}`, h = open(name), what = `${how}, ${words ? "with words said" : "before its first word"}`;
    h.C.send(h.id, { id: "m1", text: "slow comeback" });
    const turn = () => h.host()[0]?.turn_id;
    if (words) await until(() => turn() && h.text(turn()).length);
    else { const l = h.C.get(h.id), append = l.append; let stop; const at = new Promise((r) => (stop = r)); l.append = (method, ...a) => { const x = append.call(l, method, ...a); if (method === "turn.event" && a[0].event?.type === "turn_started" && a[0].turn_id === turn()) stop(); return x; }; await at; }
    if (how === "updated") { h.C.paused = "the host restarts"; h.C.interruptAll(); await h.idle(); h.C.stopAll(); }
    const dir = how === "killed" ? `${name}-after` : name;
    if (how === "killed") { cpSync(join(home, name), join(home, dir), { recursive: true }); h.C.stopAll(); }
    const before = asked().length, g = open(dir, h.id); g.C.resume(); await nap(500); await g.idle();
    g.C.send(h.id, { id: "m2", text: `hello ${name}` }); await until(() => asked().some((x) => x.includes(`hello ${name}`))); await g.idle();
    const given = asked().slice(before);
    ok(!given.some((x) => x.includes("[went on after its turn]")), `${what}: the host's own line is never given to the agent`, given);
    ok(given.length === (how === "updated" ? 2 : 1) && (how !== "updated" || given[0].includes("[after the host's update]")), `${what}: ${how === "updated" ? "it goes on after it, once" : "nothing runs by itself"}, and the next message is answered`, given);
    ok(g.host().some((x) => x.own && x.turn_id === turn()) && (!words || g.text(turn()).some((x) => x.text.startsWith("the build"))), `${what}: what it had said is there`, g.host());
    g.C.stopAll();
  }
});
done();
