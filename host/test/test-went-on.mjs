// Claude Code goes on by itself once work it left running has finished (agents/claude.ts onOwn, adopt; chats.ts wentOn):
// its reply is a turn of its own in the conversation, said to be that, which the person can stop, and into which what
// they send goes; nothing is sent to the agent for it; what it left running asks nobody; and not while the host is
// about to restart.
//   bun host/test/test-went-on.mjs
// ci: checks.1 order=102 runner=bun
import "../../web/own-home.mjs";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Chats } from "../src/chats/chats.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("went-on");
const home = tempHome("sbwo-"), work = join(home, "work"), STUBS = new URL("./stubs/", import.meta.url).pathname, REQ = process.env.STUB_REQUESTS = join(home, "req.log");
mkdirSync(work, { recursive: true });
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const asked = () => (existsSync(REQ) ? readFileSync(REQ, "utf8").trim().split("\n").map((l) => JSON.parse(l).text) : []);
function open(name) {
  const C = new Chats({ dir: join(home, name), claude: { cwd: work, bin: () => join(STUBS, "claude"), privateDir: join(home, `${name}-p`), mcp: () => '{"mcpServers":{}}', system: "stub" }, codex: { cwd: work, bin: () => join(STUBS, "codex"), overrides: [] } });
  const id = C.create("claude", "k").id, evs = () => C.get(id).after(0, 1e9);
  return { C, id, evs, turns: () => evs().filter((e) => e.params.event?.type === "turn_started").length, host: () => evs().filter((e) => e.method === "chat.message" && e.params.author === "host").map((e) => e.params),
    ends: () => evs().filter((e) => e.params.event?.type === "turn_finished").map((e) => e.params.event), text: (turn) => evs().filter((e) => e.params.turn_id === turn && e.params.event?.type === "text_delta").map((e) => e.params.event), idle: () => until(() => !C.isRunning(id), 10_000) };
}

await part("its own reply", async () => {
  const h = open("one");
  h.C.send(h.id, { id: "m1", text: "comeback later" }); await h.idle();
  const pid = h.C.claude.procs.get(h.id)?.p.pid;
  await until(() => h.ends().length === 2);
  const m = h.host();
  ok(m.length === 1 && m[0].text.startsWith("[work it left running has finished]") && m[0].turn_id && h.turns() === 2, "it replies with no turn: a turn begins, said to be its own going on", m);
  ok(h.text(m[0]?.turn_id).map((x) => x.text).join("|").endsWith("the build is over") && h.text(m[0]?.turn_id)[0].text.startsWith("the build") && h.ends()[1].outcome === "completed", "…with all it says, from its first word, to its end", h.text(m[0]?.turn_id));
  ok(asked().length === 1, "…and nothing is sent to the agent for it", asked());
  h.C.send(h.id, { id: "m2", text: "hello" }); await until(() => h.ends().length === 3);
  ok(h.C.claude.procs.get(h.id)?.p.pid === pid && asked().at(-1).startsWith("hello"), "the next message goes to the same program", [pid, asked().at(-1)]);
  await nap(400);
  ok(h.turns() === 3 && !h.C.isRunning(h.id), "and an ordinary turn has nothing after it");
  h.C.stopAll();
  const C2 = new Chats({ dir: join(home, "one"), claude: { cwd: work, bin: () => join(STUBS, "claude"), privateDir: join(home, "one-p"), mcp: () => "{}", system: "stub" }, codex: { cwd: work, bin: () => join(STUBS, "codex"), overrides: [] } });
  ok(!C2.get(h.id).after(0, 1e9).some((e) => e.method === "chat.receipt" && e.params.state === "dropped") && !C2.isRunning(h.id), "after a restart it's a turn that ran, like any");
  C2.stopAll();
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
await part("what isn't a reply", async () => {
  const h = open("three");
  h.C.send(h.id, { id: "m1", text: "behind it" }); await h.idle(); await nap(700);
  ok(h.turns() === 1 && !h.host().length, "a result alone, with nothing said before it: no turn");
  h.C.send(h.id, { id: "m2", text: "comeback soon" }); await h.idle(); h.C.paused = "the host restarts"; await nap(700);
  ok(h.turns() === 2 && !h.host().length, "the host is about to restart: no turn begins");
  h.C.paused = null; h.C.stopAll();
});
done();
