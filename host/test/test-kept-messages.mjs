// What the person wrote is given to its agent once, in its order, whatever ends the turn it was for (chats/chats.ts): the
// host stopped or killed (a copy of its folder), twice in a row too; an agent that isn't signed in, with what was steered
// into that turn, the files that were open beside each message, and what a sensor left for the next turn; and the
// person's Stop, which wins over a host killed right after it. With the stand-ins of Claude Code and Codex.
//   bun host/test/test-kept-messages.mjs
// ci: checks.1 order=65 runner=bun
import { cpSync, existsSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Chats } from "../src/chats/chats.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("kept-messages");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
const REQUESTS = process.env.STUB_REQUESTS = join(home, "requests.log"), HOLD = process.env.STUB_HOLD = join(home, "hold"), OUT = process.env.STUB_OUT = join(home, "signed-out");
process.env.CLAUDE_CONFIG_DIR = join(home, "claude-config");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const all = [];
const open = (dir, more = {}) => {
  const C = new Chats({
    dir,
    claude: { cwd: join(home, "work"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "stub instructions" },
    codex: { cwd: join(home, "work"), bin: () => join(STUBS, "codex"), overrides: [] },
    account: () => ({ id: "default", configDir: join(home, "codex-home") }),
    contextNote: (_m, c) => `\n(shown: ${c.path})`,
    ...more,
  });
  all.push(C);
  return C;
};
const log = (C, id) => C.get(id).after(0, 1e9);
const receipts = (C, id, m) => log(C, id).filter((e) => e.method === "chat.receipt" && e.params.id === m).map((e) => e.params.state + (e.params.reason ? `:${e.params.reason}` : ""));
const turns = (C, id) => log(C, id).filter((e) => e.params.event?.type === "turn_started").length;
/** the texts its agent answered, in order, one of each turn */
const answered = (C, id) => { const t = new Map(); for (const e of log(C, id)) if (e.params.event?.type === "text_delta" && /reply to: /.test(e.params.event.text)) t.set(e.params.turn_id, e.params.event.text); return [...t.values()]; };
const times = (C, id, words) => answered(C, id).filter((t) => t.includes(words)).length;
const given = () => (existsSync(REQUESTS) ? readFileSync(REQUESTS, "utf8").trim().split("\n").map((l) => JSON.parse(l).text) : []);
const idle = (C, id) => until(() => !C.isRunning(id), 15_000);
const stop = async (C, id) => { C.stopAll(); await idle(C, id); };
const out = () => writeFileSync(OUT, ""), signIn = () => rmSync(OUT, { force: true });
/** its folder as a host killed now leaves it, opened by the next one */
let copies = 0;
const kill = (dir) => { const to = join(home, `killed-${++copies}`); cpSync(dir, to, { recursive: true }); return to; };

for (const how of ["stopped", "killed"]) await part(`${how} twice, a command between`, async () => {
  let dir = join(home, "twice"), C = open(dir); const id = C.create("claude", "t").id;
  const again = async () => { if (how === "killed") { dir = kill(dir); await stop(C, id); } else await stop(C, id); C = open(dir); C.resume(); };
  C.send(id, { id: "a", text: "slow start" }); await until(() => log(C, id).some((e) => e.params.event?.type === "turn_info"));
  C.send(id, { id: "b", text: "/compact" });
  ok(C.send(id, { id: "c", text: "also do this", steer: true }) === "delivered", "a command waits, and one more is steered into the turn", receipts(C, id, "c"));
  writeFileSync(HOLD, "/compact");
  await again();
  await until(() => receipts(C, id, "b").includes("started") && log(C, id).at(-1).params.event?.type !== "turn_started");
  // (under keepers the turn went on, and its agent read it there)
  ok(receipts(C, id, "c").join() === (how === "stopped" && globalThis.KEPT === "on" ? "dispatching,delivered,read" : "dispatching,delivered,queued:ended"), "the host starts again: the command runs, and the log says that the other waits again", receipts(C, id, "c"));
  await again(); rmSync(HOLD, { force: true });
  ok(await until(() => times(C, id, "also do this") === 1, 8000) && await idle(C, id), "…and stops in the command: what was steered runs at the next start", [answered(C, id), receipts(C, id, "c")]);
  await again(); await sleep(300); await idle(C, id);
  ok(times(C, id, "also do this") === 1 && C.send(id, { id: "c", text: "also do this" }) === "duplicate", "…once", answered(C, id));
});

for (const agent of ["claude", "codex"]) for (const how of ["running on", "started again", "killed"]) await part(`${agent} signed out with a steer: ${how}`, async () => {
  let dir = join(home, "out"), C = open(dir); const id = C.create(agent, "t").id;
  out();
  C.send(id, { id: "a", text: "slow check the backup" }); await until(() => log(C, id).some((e) => e.params.event?.type === "turn_info") || agent === "codex" && turns(C, id));
  C.send(id, { id: "q", text: "then the disk" });
  const live = how === "killed" && agent === "claude" ? [] : null;
  await until(() => C.send(id, { id: "s", text: "also check logs", steer: true }) !== null); C.send(id, { id: "z", text: "and tell me" });
  await idle(C, id);
  const errs = log(C, id).filter((e) => e.params.event?.type === "turn_error");
  ok(errs.length === 1 && errs[0].params.event.waits === true && C.list()[0].queued === 3 && !answered(C, id).length, "it isn't signed in: said, and all that was sent waits", [errs, C.list()[0].queued, receipts(C, id, "s")]);
  if (how !== "running on") {
    if (how === "killed") dir = kill(dir);
    await stop(C, id);
    if (live) {
      // (killed before it was written that the steer waits again)
      const f = join(dir, id, "live.jsonl"), chunk = existsSync(f) ? readFileSync(f, "utf8") : ""; const i = chunk.indexOf('"reason":"ended"');
      if (i > 0) truncateSync(f, Buffer.byteLength(chunk.slice(0, chunk.lastIndexOf("\n", i) + 1)));
    }
    C = open(dir); C.resume(); await sleep(150);
    ok(!C.isRunning(id) && C.list()[0].queued === 3, "the host starts again: all of it goes on waiting", [C.list()[0], receipts(C, id, "s")]);
  }
  signIn(); C.signedIn(agent); await sleep(50); await idle(C, id);
  const last = answered(C, id).join("\n"), at = ["check the backup", "then the disk", "also check logs", "and tell me"].map((w) => last.indexOf(w));
  ok(at.every((x, i) => x >= 0 && (!i || x > at[i - 1])) && last.split("also check logs").length === 2, "signed in: every one goes, in the order they were sent, once", [answered(C, id), at]);
  const n = turns(C, id); await stop(C, id); C = open(dir); C.resume(); await sleep(200);
  ok(turns(C, id) === n && !C.isRunning(id), "…and not again at a later start");
});

await part("the same words about another file", async () => {
  const dir = join(home, "files"); let C = open(dir);
  const files = () => [...given().join("\n").matchAll(/shown: (\w+\.md)/g)].map((m) => m[1]).join();
  for (const again of [false, true]) {
    const id = C.create("claude", "t").id, was = files().length; out();
    C.send(id, { id: "1", text: "Summarize this file", context: { path: "a.md" } }); await idle(C, id);
    if (again) { await stop(C, id); C = open(dir); C.resume(); }
    const from = given().length;
    signIn();
    C.send(id, { id: "2", text: "Summarize this file", context: { path: "b.md" } }); await sleep(50); await idle(C, id);
    const text = given().slice(from).join("\n");
    ok(/a\.md[^]*b\.md/.test(text) && !receipts(C, id, "1").some((r) => r.startsWith("dropped")), `sent about a.md while signed out${again ? ", the host started again" : ""}, then about b.md: both go, each with its own file`, [text, receipts(C, id, "1"), was]);
  }
  const id = C.create("claude", "t").id; out();
  C.send(id, { id: "1", text: "Summarize this file", context: { path: "a.md" } }); await idle(C, id);
  const from = given().length; signIn();
  C.send(id, { id: "2", text: "Summarize this file", context: { path: "a.md" } }); await sleep(50); await idle(C, id);
  ok(receipts(C, id, "1").at(-1) === "dropped:said_again" && given().slice(from).join().split("Summarize").length === 2, "…the same words about the same file are one message said again", [receipts(C, id, "1"), given().slice(from)]);
});

for (const again of ["running on", "started again", "started again, twice"]) await part(`what a sensor left: ${again}`, async () => {
  const dir = join(home, "notes"); let C = open(dir); const id = C.create("claude", "t").id;
  const restart = async () => { await stop(C, id); C = open(dir); C.resume(); };
  const told = () => given().filter((t) => t.includes("the build is red")).length;
  C.leaveNote(id, "[From a sensor: the build is red]");
  out(); C.send(id, { id: "a", text: "what now" }); await idle(C, id);
  if (again !== "running on") await restart();
  if (again.endsWith("twice")) { C.send(id, { id: "b", text: "and now" }); await idle(C, id); await restart(); }
  const was = told();
  signIn(); C.signedIn("claude"); await sleep(50); await idle(C, id);
  ok(/what now[^]*the build is red/.test(given().at(-1)) && told() === was + 1, "its agent wasn't signed in: it goes with the turn that has it", given().slice(-2));
  await restart(); C.send(id, { id: "c", text: "later" }); await sleep(50); await idle(C, id);
  ok(/later/.test(given().at(-1)) && !/build is red/.test(given().at(-1)), "…and no later one", given().slice(-1));
});

await part("what a sensor left, and a turn stopped before it began", async () => {
  const dir = join(home, "notes2"); let C = open(dir, { prepare: () => () => new Promise(() => {}) }); const id = C.create("claude", "t").id;
  C.leaveNote(id, "[From a sensor: the build is red]");
  C.send(id, { id: "a", text: "what now" }); await sleep(100); C.interrupt(id); await idle(C, id);
  const dead = kill(dir); await stop(C, id);
  for (const [how, D] of [["the host starts again", open(dir)], ["…or was killed", open(dead)]]) {
    D.resume(); D.send(id, { id: "b", text: `next ${how}` }); await sleep(50); await idle(D, id);
    ok(/the build is red/.test(given().at(-1) ?? ""), `stopped while its program was being looked for, ${how}: it goes with the next turn`, given());
    D.stopAll();
  }
});

for (const agent of ["claude", "codex"]) await part(`${agent}: Stop, and the host killed right after`, async () => {
  const dir = join(home, "stop"); let saved = null;
  const C = open(dir, { onEvent: () => saved?.push(kill(dir)) }), id = C.create(agent, "t").id;
  C.send(id, { id: "a", text: "slower work" }); await until(() => log(C, id).some((e) => e.params.event?.type === "turn_info") || agent === "codex" && turns(C, id)); await sleep(200);
  C.send(id, { id: "s", text: "steered in", steer: true }); C.send(id, { id: "q", text: "waits behind" }); C.send(id, { id: "k", text: "/compact" });
  saved = [];
  C.interrupt(id); await idle(C, id);
  const at = saved; saved = null;
  const ran = [];
  for (const [i, d] of at.entries()) for (const later of [1, 2]) {
    const D = open(d); D.resume(); await sleep(60);
    if (D.isRunning(id) || turns(D, id) !== 1 || D.list()[0].queued) ran.push([i, later, receipts(D, id, "q"), receipts(D, id, "s")]);
    await stop(D, id);
  }
  ok(at.length >= 4 && !ran.length, `killed after any line of it (${at.length}): nothing that waited runs, at this start or the next`, ran);
  const D = open(at[0]); D.resume();
  ok(D.send(id, { id: "q", text: "waits behind" }) === "started", "…and the person can send it again", receipts(D, id, "q"));
  await stop(D, id);
});

await part("Stop before the turn's first line", async () => {
  // (the message names its turn; the host is killed with no more written than that and the Stop)
  const dir = join(home, "first"); let first = null;
  const C = open(dir, { onEvent: (e) => { if (e.method === "chat.message" && e.params.id === "b") first = kill(dir); } }), id = C.create("claude", "t").id;
  C.send(id, { id: "a", text: "hello" }); await idle(C, id);
  C.send(id, { id: "b", text: "not this one" }); const turn = log(C, id).find((e) => e.params.id === "b").params.turn_id; await idle(C, id); C.stopAll();
  const D = open(first); D.get(id).append("chat.stop", { turn_id: turn, agent: "claude" }, true); const dead = kill(first); D.stopAll();
  const E = open(dead); E.resume(); await sleep(100);
  ok(!!turn && turns(E, id) === 1 && !E.isRunning(id) && !E.list()[0].queued, "it doesn't run at the next start", receipts(E, id, "b"));
  E.stopAll();
});

await part("Stop, as an agent that isn't signed in", async () => {
  const dir = join(home, "outstop"), C = open(dir), id = C.create("claude", "t").id; out();
  C.send(id, { id: "a", text: "slow words" }); await until(() => log(C, id).some((e) => e.params.event?.type === "turn_info"));
  C.send(id, { id: "s", text: "steered in", steer: true }); C.send(id, { id: "q", text: "waits behind" });
  C.interrupt(id); const dead = kill(dir); await idle(C, id); signIn(); C.signedIn("claude"); await sleep(150);
  ok(turns(C, id) === 1 && !C.isRunning(id), "stopped before it said so: signing in runs nothing", receipts(C, id, "s"));
  C.stopAll();
  const D = open(dead); D.resume(); D.signedIn("claude"); await sleep(150);
  ok(turns(D, id) === 1 && !D.isRunning(id), "…nor where the host was killed right after", receipts(D, id, "s"));
  D.stopAll();
});
await part("Clear context, and the host killed right after", async () => {
  const dir = join(home, "clear"); let saved = null;
  const C = open(dir, { onEvent: () => saved?.push(kill(dir)), onClear: () => { if (!saved) return; before = kill(dir); } }), id = C.create("claude", "t").id; let before = null; out();
  C.send(id, { id: "a", text: "slow words" }); await until(() => log(C, id).some((e) => e.params.event?.type === "turn_info"));
  C.send(id, { id: "s", text: "steered in", steer: true }); C.send(id, { id: "q", text: "waits behind" }); await idle(C, id);
  C.leaveNote(id, "[From a sensor: the build is red]");
  saved = []; await C.clear(id); const at = saved; saved = null; C.stopAll();
  // (…and just before its log said so: its agent's session is new already)
  const meta = readFileSync(join(dir, id, "meta.json"), "utf8"); writeFileSync(join(before, id, "meta.json"), meta);
  const ran = [];
  for (const [i, d] of [before, ...at].entries()) for (const later of [1, 2]) {
    const D = open(d); D.resume(); const n = turns(D, id); D.signedIn("claude"); await sleep(60);
    const last = log(D, id).findLast((e) => e.params.event?.type === "model_prep")?.params.event, r = ["a", "s", "q"].map((m) => receipts(D, id, m).at(-1)).join();
    if (D.isRunning(id) || turns(D, id) !== n || D.list()[0].queued || r !== "dropped,dropped,dropped" || !/chat was cleared/.test(last?.text) || log(D, id).filter((e) => e.method === "chat.cleared").length !== 1) ran.push([i, later, r, last, D.list()[0].queued]);
    await stop(D, id);
  }
  ok(at.length >= 4 && !ran.length, `killed after any line of it (${at.length}): nothing that waited is given to the new session, each is said to be dropped`, ran);
  signIn(); const D = open(at[0]); D.resume(); D.send(id, { id: "n", text: "a new start" }); await sleep(50); await idle(D, id);
  ok(/a new start/.test(given().at(-1)) && !/slow words|steered in|waits behind|build is red/.test(given().at(-1)), "…its agent has only what came after", given().at(-1));
  await stop(D, id);
});
for (const C of all) try { C.stopAll(); } catch {}
await done();
