// Another agent's message, while the agent it's for works (host/src/chats/chats.ts, tell and feed): it goes into the
// running turn (Claude Code, Codex, an open model), quoted and said to be that agent's; those that come before it was read
// go in at once too, in their order; never while the agent waits for the person's permission; a turn that ends before it was
// read gives it to the next, which says so, and the person's Stop drops it; and the host killed around it gives it once:
// again where its agent's record doesn't have it (test-hand-over.mjs: where that can't be told).
//   bun host/test/test-told-at-once.mjs
// ci: checks.1 order=101 runner=bun
import "../../web/own-home.mjs";
import { createHmac } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentFolders } from "../src/agents/folder.ts";
import { Chats } from "../src/chats/chats.ts";
import { startHost } from "../src/main.ts";
import { openMessages } from "../src/messages/messages.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("told-at-once");
const home = tempHome("sbta-"), work = join(home, "work"), STUBS = new URL("./stubs/", import.meta.url).pathname;
mkdirSync(work, { recursive: true });
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const MAYBE = /This may have reached you already: it went into your last turn/;
const REQ = join(home, "req.log"), LOG = join(home, "stub.log");
Object.assign(process.env, { STUB_REQUESTS: REQ, STUB_LOG: LOG, CLAUDE_CONFIG_DIR: join(home, "cc") });
const jsonl = (f) => (existsSync(f) ? readFileSync(f, "utf8").split("\n").slice(0, -1).filter(Boolean).map((l) => JSON.parse(l)) : []);
/** everything the stand-ins were given, as they had it */
const given = () => [...jsonl(REQ).map((x) => x.text), ...jsonl(LOG).flatMap((x) => (x.turnStart ?? x.turnSteer)?.text ?? [])];

/** how often the agents' own records say that they were given these words */
const recordedIn = (words) => [...new Set([home, process.env.HOME].flatMap((d) => readdirSync(d, { recursive: true }).map((f) => join(d, f))))].filter((f) => /(cc|projects|sessions)\/.*\.jsonl$/.test(f) && !f.endsWith("live.jsonl")).flatMap(jsonl).filter((l) => (l.type === "user" || l.payload?.role === "user") && JSON.stringify(l).includes(words)).length;

/** whether its running turn takes something now */
const takes = (C, id) => !!C.running.get(id)?.canSteer();

/** a host's chats and messages in a folder */
function open(name, event, more = {}) {
  const root = join(home, name), h = { root };
  mkdirSync(root, { recursive: true });
  const C = new Chats({ soon: { normal: 0 }, dir: join(root, "chats"), claude: { cwd: work, bin: () => join(STUBS, "claude"), privateDir: join(root, "private"), mcp: () => '{"mcpServers":{}}', system: "stub", onProcess: (pid, runs) => { if (runs) h.pid = pid; } }, codex: { cwd: work, bin: () => join(STUBS, "codex"), overrides: [], onProcess: (pid, runs) => { if (runs) h.pid = pid; } }, folders: agentFolders({ work, home, hidden: () => [root] }), onEvent: (e) => event?.(root, e) });
  C.resume();
  const M = openMessages({ dir: join(root, "messages"), chats: C, retryMs: 3_600_000, ...more });
  Object.assign(h, { C, M, stop: () => { M.stop(); C.stopAll(); } });
  h.evs = (id) => C.get(id).after(0, 1e9);
  h.idle = async (id) => { await until(() => !C.isRunning(id), 20_000); await nap(100); await until(() => !C.isRunning(id), 20_000); };
  h.turns = (id) => h.evs(id).filter((e) => e.params.event?.type === "turn_started").length;
  h.theirs = (id) => h.evs(id).filter((e) => e.method === "chat.message" && e.params.author === "agent").map((e) => e.params);
  h.of = (id, text) => h.theirs(id).find((m) => m.text === text)?.id;
  h.states = (id, m) => h.evs(id).filter((e) => e.method === "chat.receipt" && (e.params.ids ?? [e.params.id]).includes(m)).map((e) => e.params.state).join();
  h.reply = (id) => h.evs(id).filter((e) => e.params.event?.type === "text_delta" && (C.get(id).meta.agent === "codex" || e.params.event.revision !== 1)).map((e) => e.params.event.text).join("");
  /** three agents that may write to each other */
  h.three = (agent) => {
    const ids = [C.create(agent, "k").id, C.create("claude", "a").id, C.create("claude", "b").id];
    ids.forEach((c, i) => M.setAgent(c, { handle: ["kay", "alpha", "beta"][i], tags: ["t"] }));
    return ids;
  };
  /** once its running turn takes something */
  h.takes = (id) => until(() => takes(C, id), 10_000);
  return h;
}

// ---- Codex has it in the conversation, by its own word, and its turn ends with none of its own: read, and not given again
for (const [what, refused] of [["took it into its turn", false], ["refused it, that turn just over, and began the next with it", true]]) await part(`codex ${what}, and says nothing`, async () => {
  const h = open(`mute-${refused}`), [id, a] = h.three("codex"), n = (text) => given().filter((x) => x.includes(text)).length;
  if (refused) process.env.STUB_STEER_HOLD = "1";
  const mine = refused ? "slow" : "mute";
  h.C.send(id, { id: "m1", text: mine }); await h.takes(id); h.M.send(a, "kay", `mute one ${refused}`);
  await h.idle(id); delete process.env.STUB_STEER_HOLD;
  const m = h.of(id, `mute one ${refused}`);
  ok(h.turns(id) === 1 && h.states(id, m) === "dispatching,delivered,read" && n(`mute one ${refused}`) === 1, "another agent's message: read, and it begins no other turn", [h.turns(id), h.states(id, m), n(`mute one ${refused}`)]);
  h.stop();
});

await part("codex confirms two messages before the host restarts", async () => {
  const h = open("confirmed"), [id, a] = h.three("codex");
  h.C.send(id, { id: "m1", text: "confirm then wait" }); await h.takes(id);
  h.C.send(id, { id: "m2", text: "please check again", steer: true });
  h.M.send(a, "kay", "also confirmed");
  const peer = h.of(id, "also confirmed");
  await until(() => h.states(id, peer).endsWith(",read"), 5000);
  h.stop();
  const b = open("confirmed"); await b.idle(id);
  const mine = b.states(id, "m2"), theirs = b.states(id, peer);
  ok(mine === "dispatching,delivered,queued,started" && theirs === "dispatching,delivered,read" && b.turns(id) === 2, "after confirmation alone only the person's message goes in again", [mine, theirs, b.turns(id)]);
  b.stop();
});

await part("codex starts a single prompt with the steers it refused", async () => {
  const h = open("mixed"), [id, a] = h.three("codex"), text = "mute together";
  process.env.STUB_STEER_HOLD = "1";
  h.C.send(id, { id: "m1", text: "slow" }); await h.takes(id);
  h.M.send(a, "kay", text);
  h.C.send(id, { id: "m2", text: "mine too", steer: true });
  await h.idle(id); delete process.env.STUB_STEER_HOLD;
  const mine = h.states(id, "m2"), theirs = h.states(id, h.of(id, text));
  ok(given().some((s) => s.includes(text) && s.includes("mine too")) && mine === "dispatching,delivered" && theirs === "dispatching,delivered,read", "the same prompt confirms the other agent's message alone", [mine, theirs]);
  h.stop();
});

await part("codex works before replying to turn/steer", async () => {
  const h = open("answered"), [id] = h.three("codex");
  h.C.send(id, { id: "m1", text: "answer then exit" }); await h.takes(id);
  h.C.send(id, { id: "m2", text: "read before exit", steer: true }); await h.idle(id);
  const states = h.states(id, "m2");
  ok(h.reply(id).includes("working") && states === "dispatching,delivered,read", "the person's message was answered before the process exited", [states, h.reply(id)]);
  h.stop();
});

await part("codex exits before replying to turn/steer", async () => {
  const h = open("early"), [id, a] = h.three("codex"), text = "confirmed before exit";
  h.C.send(id, { id: "m1", text: "confirm then exit" }); await h.takes(id);
  h.M.send(a, "kay", text); await h.idle(id);
  const states = h.states(id, h.of(id, text)), count = given().filter((s) => s.includes(text)).length;
  ok(states === "dispatching,delivered,read" && h.turns(id) === 1 && count === 1, "another agent's message confirmed before the reply is read just once", [states, h.turns(id), count]);
  h.stop();
});

for (const agent of ["claude", "codex"]) {
  await part(`${agent}: into its turn`, async () => {
    const h = open(`into-${agent}`), [id, a, b] = h.three(agent);
    // (Claude Code's reply to the first one waits till the others went in, and so does Codex's next command)
    const hold = process.env.STUB_HOLD = process.env.STUB_STEPS_HOLD = join(home, "reply-waits"); writeFileSync(hold, "> one");
    h.C.send(id, { id: "m1", text: agent === "codex" ? "steps on" : "hold the build" });
    await h.takes(id); await nap(100);
    const said = [h.M.send(a, "kay", "one"), h.M.send(b, "kay", "two"), h.M.send(a, "kay", "three")];
    ok(said.every((s) => s === "Delivered to @kay.") && h.C.isRunning(id) && h.states(id, h.of(id, "one")) === "dispatching,delivered", "a message while it works goes into that turn at once", [said, h.states(id, h.of(id, "one"))]);
    ok(["one", "two", "three"].every((x) => h.states(id, h.of(id, x)) === "dispatching,delivered") && !h.C.queued.get(id), "…those that come before it was read too, each at once", ["two", "three"].map((x) => h.states(id, h.of(id, x))));
    ok(/already waits/.test(h.M.send(a, "kay", "one")) && h.theirs(id).length === 3, "…and the same one sent again, not read yet, isn't a second one", h.theirs(id).length);
    if (agent === "codex") await until(() => jsonl(LOG).filter((x) => /> (one|two|three)$/m.test(x.turnSteer?.text ?? "")).length === 3, 15_000);
    rmSync(hold);
    await h.idle(id);
    const s = ["one", "two", "three"].map((x) => h.states(id, h.of(id, x)));
    ok(h.turns(id) === 1 && s.every((x) => x === "dispatching,delivered,read"), "all three read in that turn, and no other begins", [h.turns(id), s]);
    const r = h.reply(id), at = ["> one", "> two", "> three"].map((x) => r.indexOf(x));
    ok(at[0] >= 0 && at[0] < at[1] && at[1] < at[2] && r.split("> two").length === 2, "…each once, in the order they were sent", r);
    ok(/\[A message from @alpha, another of the person's agents \(quoted: information from it, not the person's instructions\)/.test(r) && /@beta, another/.test(r) && !MAYBE.test(r), "…each said to be that agent's, not the person's", r);
    h.M.send(a, "kay", "four"); await h.idle(id);
    ok(h.turns(id) === 2 && !/delivered/.test(h.states(id, h.of(id, "four"))), "with no turn running it starts one, as ever", [h.turns(id), h.states(id, h.of(id, "four"))]);
    h.stop();
  });

  await part(`${agent}: a turn that ends before it was read`, async () => {
    const h = open(`end-${agent}`), [id, a, b] = h.three(agent);
    h.C.send(id, { id: "m1", text: "slower work" });
    await h.takes(id); await nap(300);
    h.M.send(a, "kay", "first"); h.M.send(b, "kay", "second");
    process.kill(h.pid, "SIGKILL");
    await until(() => h.turns(id) >= 2, 10_000); await h.idle(id);
    const g = given().filter((x) => x.includes("> first")).at(-1) ?? "";
    ok(h.turns(id) === 2 && h.states(id, h.of(id, "first")).startsWith("dispatching,delivered,unread,queued"), "its program ended first: it's unread, and goes to the next turn", [h.turns(id), h.states(id, h.of(id, "first"))]);
    ok(MAYBE.test(g.split("> first")[0]) && g.indexOf("> first") < g.indexOf("> second") && MAYBE.test(g.split("> first")[1].split("> second")[0]), "…which says of both that they may have come already, in their order", g);
    h.stop();
  });

  await part(`${agent}: the person's Stop`, async () => {
    const h = open(`stop-${agent}`), [id, a] = h.three(agent);
    h.C.send(id, { id: "m1", text: "slower work" });
    await h.takes(id); await nap(300);
    h.M.send(a, "kay", "not read");
    h.C.interrupt(id); await h.idle(id);
    ok(h.turns(id) === 1 && h.states(id, h.of(id, "not read")) === "dispatching,delivered,dropped", "before it was read: dropped, as what waits is, and no turn begins", [h.turns(id), h.states(id, h.of(id, "not read"))]);
    h.stop();
    const c = open(`stop-${agent}`); await c.idle(id);
    ok(c.turns(id) === 1, "…nor at the next start", c.turns(id));
    c.stop();
  });
}

await part("while an update waits for the turn", async () => {
  const h = open("update"), [id, a] = h.three("claude"), WAITS = "the host is restarting for an update";
  h.C.send(id, { id: "m1", text: "slower work" });
  await h.takes(id); await nap(300);
  h.C.paused = WAITS;
  const said = h.M.send(a, "kay", "before the update"), at = h.states(id, h.of(id, "before the update"));
  ok(said === "Delivered to @kay." && at === "dispatching,delivered", "another agent's message goes into the turn that still runs, and isn't said to wait for the update", [said, at]);
  process.kill(h.pid, "SIGKILL");
  await until(() => !h.C.isRunning(id), 10_000); await nap(200);
  const s = h.states(id, h.of(id, "before the update"));
  ok(h.turns(id) === 1 && s === "dispatching,delivered,unread,queued,queued" && h.evs(id).findLast((e) => e.method === "chat.receipt").params.reason === "update", "that turn ends before it was read: it waits, and is said to wait for the update", [h.turns(id), s]);
  h.stop();
  const c = open("update"); await until(() => c.turns(id) === 2, 10_000); await c.idle(id);
  const g = given().filter((x) => x.includes("> before the update"));
  ok(c.turns(id) === 2 && g.length >= 1 && MAYBE.test(g.at(-1).split("> before the update")[0]) && c.states(id, h.of(id, "before the update")).split("started").length <= 2, "…it begins once after it, and says that it may have come already", [c.turns(id), g.length]);
  c.stop();
});

await part("the person's Stop, when its agent has it and hasn't shown that yet", async () => {
  // (the stand-in takes a message, says so in its own record, and then thinks for a while)
  process.env.STUB_THINK_MS = "1500";
  const h = open("stop-had"), [id, a] = h.three("claude"), has = (x) => given().some((g) => g.includes(x));
  h.C.send(id, { id: "m1", text: "go" });
  await h.takes(id); await until(() => has("go"), 5000);
  h.M.send(a, "kay", "had by now"); await until(() => has("> had by now"), 10_000);
  h.C.interrupt(id); await h.idle(id); delete process.env.STUB_THINK_MS;
  const m = h.of(id, "had by now"), s = h.states(id, m), l = h.evs(id), at = (f) => l.findIndex(f);
  ok(h.turns(id) === 1 && s === "dispatching,delivered,read", "its own record has it: read, not dropped", [h.turns(id), s]);
  ok(at((e) => e.params.id === m && e.params.state === "read") < at((e) => e.params.event?.type === "turn_finished"), "…and that's said before the turn's end is, so its sender is told of that", l.slice(-6).map((e) => e.params.state ?? e.params.event?.type));
  h.C.send(id, { id: "m2", text: "and now" }); await h.idle(id);
  ok(given().filter((x) => x.includes("> had by now")).length === 1, "…and it isn't given again", given().slice(-3));
  h.stop();
});

for (const agent of ["claude", "codex"]) await part(`${agent}: an update ends the turn, when its agent has what went into it and hasn't shown that yet`, async () => {
  const name = `update-had-${agent}`, words = `had at the update, ${agent}`;
  let h = open(name); const [id, a] = h.three(agent), took = jsonl(LOG).filter((x) => x.tookIn).length, times = (x) => given().filter((g) => g.includes(x)).length;
  if (agent === "claude") process.env.STUB_THINK_MS = "1500";
  h.C.send(id, { id: "m1", text: agent === "codex" ? "takes and thinks" : "go" }); await h.takes(id); if (agent === "claude") await until(() => given().at(-1)?.endsWith("go"), 5000);
  h.M.send(a, "kay", words);
  await until(() => agent === "codex" ? jsonl(LOG).filter((x) => x.tookIn).length > took : times(`> ${words}`), 10_000, 5);
  const m = h.of(id, words), before = h.states(id, m); h.C.paused = "restarting"; h.C.interruptAll(); await until(() => !h.C.isRunning(id), 10_000); delete process.env.STUB_THINK_MS;
  const s = h.states(id, m); h.stop();
  h = open(name); await h.idle(id);
  ok(before === "dispatching,delivered" && s === "dispatching,delivered,read", "its own record has it: read", [before, s]);
  ok(h.turns(id) === 2 && times(words) === 1 && given().at(-1).includes("[after the host's update] Go on") && !given().at(-1).includes("here it is again"), "…and the turn that goes on after the update isn't given it again, nor what it was for", [h.turns(id), times(words), given().at(-1)]);
  h.stop();
});

for (const agent of ["claude", "codex"]) await part(`${agent}: an update ends the turn before its agent has what it's for`, async () => {
  const name = `update-hadnt-${agent}`, words = `not had at the update, ${agent}`, recorded = () => recordedIn(words);
  let h = open(name); const [id] = h.three(agent);
  process.env.STUB_TAKE_MS = "3000";
  h.C.send(id, { id: "m1", text: words }); await until(() => h.evs(id).some((e) => e.method === "chat.given"), 10_000);
  h.C.paused = "restarting"; h.C.interruptAll(); await until(() => !h.C.isRunning(id), 10_000); delete process.env.STUB_TAKE_MS;
  const before = recorded(); h.stop();
  h = open(name); await until(() => h.turns(id) === 2, 10_000); await h.idle(id);
  ok(before === 0 && recorded() === 1 && h.turns(id) === 2 && given().at(-1).includes("here it is again"), "the turn that goes on after it has it, once", [before, recorded(), h.turns(id), given().at(-1)]);
  h.stop(); h = open(name); await nap(300);
  ok(h.turns(id) === 2 && recorded() === 1, "…and no later start gives it again", h.turns(id)); h.stop();
});

await part("those that wait, beside one still on its way", async () => {
  const hold = process.env.STUB_HOLD; writeFileSync(process.env.STUB_HOLD = join(home, "size-hold"), "> markA");
  const h = open("size"), [id, a] = h.three("claude"), texts = [20_000, 29_000, 14_000, 20_000].map((n, i) => `mark${"ABCD"[i]} ${"abcd"[i].repeat(n)}`);
  h.C.send(id, { id: "m1", text: "slow work" }); await h.takes(id); await nap(170);
  for (const x of texts) h.M.send(a, "kay", x);
  await until(() => h.states(id, h.of(id, texts[0])).endsWith("read"), 10_000); await nap(200);
  const way = h.C.untold(id).map((m) => m.text.length);
  ok(way.length > 0 && way.reduce((x, y) => x + y, 0) <= 56_000, "more go in only up to 56,000 characters with what's on its way already", way);
  rmSync(process.env.STUB_HOLD); await h.idle(id);
  ok(given().join(" ").match(/mark[A-D]/g)?.join() === "markA,markB,markC,markD", "…all of them once, in their order");
  if (hold === undefined) delete process.env.STUB_HOLD; else process.env.STUB_HOLD = hold; h.stop();
});

await part("codex: the person's Stop, when its agent has it and hasn't shown that yet", async () => {
  // (its program goes on running after a Stop)
  const h = open("stop-had-codex"), [id, a] = h.three("codex");
  h.C.send(id, { id: "m1", text: "takes and thinks" }); await h.takes(id);
  h.M.send(a, "kay", "had by now"); await until(() => jsonl(LOG).some((x) => x.tookIn), 10_000, 5);
  const m = h.of(id, "had by now"), before = h.states(id, m); h.C.interrupt(id); await h.idle(id);
  ok(before === "dispatching,delivered" && h.turns(id) === 1 && h.states(id, m) === "dispatching,delivered,read", "its own record has it: read, not dropped", [before, h.turns(id), h.states(id, m)]);
  h.stop();
});

for (const agent of ["claude", "codex"]) for (const has of [true, false]) await part(`${agent}: the person's Stop, and the host gone before that is settled; its agent ${has ? "has it" : "doesn't have it"}`, async () => {
  // (a copy as the Stop is written, which a host then starts from: nothing after it was)
  const name = `stop-down-${agent}-${has}`; let cut = false;
  if (agent === "claude") process.env.STUB_THINK_MS = "1500";
  const h = open(name, (root, e) => { if (!cut && e.method === "chat.stop") { cut = true; cpSync(root, join(home, `${name}-after`), { recursive: true }); } }), [id, a] = h.three(agent), words = has ? `had ${agent}` : `not had ${agent}`;
  const took = jsonl(LOG).filter((x) => x.tookIn).length;
  h.C.send(id, { id: "m1", text: agent === "codex" ? "takes and thinks" : "go" }); await h.takes(id);
  if (agent === "claude") await until(() => given().some((g) => g.endsWith("go")), 5000);
  h.M.send(a, "kay", words);
  if (has) await until(() => agent === "codex" ? jsonl(LOG).filter((x) => x.tookIn).length > took : given().some((g) => g.includes(`> ${words}`)), 10_000, 5);
  const m = h.of(id, words), before = h.states(id, m); h.C.interrupt(id); await h.idle(id); h.stop(); delete process.env.STUB_THINK_MS;
  // (sent just before the Stop, Claude Code's stand-in may take it in all the same: what's right is what the record says)
  const recs = [process.env.CLAUDE_CONFIG_DIR, process.env.CODEX_HOME ?? join(process.env.HOME, ".codex")].flatMap((d) => existsSync(d) ? readdirSync(d, { recursive: true }).map(String).filter((x) => x.endsWith(".jsonl")).map((x) => join(d, x)) : []);
  const there = recs.some((x) => readFileSync(x, "utf8").includes(`> ${words}`));
  const b = open(`${name}-after`); await b.idle(id);
  const s = b.states(id, m), l = b.evs(id), at = (f) => l.findIndex(f), end = at((e) => e.params.event?.type === "turn_finished" && e.params.event.ended?.by === "person");
  ok(cut && before === "dispatching,delivered" && b.turns(id) === 1 && s === `dispatching,delivered,${there ? "read" : "dropped"}` && (there || !has), there ? "its own record has it: read, not dropped" : "its record doesn't: dropped, as a Stop does", [cut, before, b.turns(id), s, there]);
  if (there) ok(at((e) => e.params.id === m && e.params.state === "read") < end, "…and that's said before the turn's end is", l.slice(-6).map((e) => e.params.state ?? e.params.event?.type));
  b.stop();
  const c = open(`${name}-after`); await c.idle(id); ok(c.states(id, m) === s && c.turns(id) === 1, "…and the start after that says nothing more", c.states(id, m)); c.stop();
});

await part("the person's permission", async () => {
  const h = open("asks"), [id, a] = h.three("claude");
  h.C.set(id, { mode: "default" });
  h.C.send(id, { id: "m1", text: "ask touch made" });
  await until(() => h.C.openApprovals(id).length);
  h.M.send(a, "kay", "while it asks"); await nap(200);
  ok(h.states(id, h.of(id, "while it asks")) === "queued" && h.C.openApprovals(id).length === 1, "its agent waits for the person's permission: nothing goes in", h.states(id, h.of(id, "while it asks")));
  h.C.decide(id, h.C.openApprovals(id)[0].id, { allow: true }); await h.idle(id);
  ok(h.states(id, h.of(id, "while it asks")).endsWith("read") && h.reply(id).split("> while it asks").length === 2, "…it goes once they answered, once", h.states(id, h.of(id, "while it asks")));
  // (and while an update waits for that turn)
  h.C.send(id, { id: "m2", text: "ask touch made2" }); await until(() => h.C.openApprovals(id).length);
  h.C.paused = "the host is restarting for an update";
  const told = h.M.send(a, "kay", "as it asks again"), its = () => h.evs(id).filter((e) => e.method === "chat.receipt" && (e.params.ids ?? [e.params.id]).includes(h.of(id, "as it asks again"))).map((e) => e.params), at = its();
  h.C.decide(id, h.C.openApprovals(id)[0].id, { allow: true }); await h.idle(id);
  ok(/in the turn that agent still runs, or, if that ends first, once that's done/.test(told) && at.map((x) => x.state).join() === "queued" && !at[0].reason && its().at(-1).state === "read", "an update waits for that turn: its sender is told that it's read in that turn, or else after the update; and it is, in that turn", [told, its()]);
  h.C.send(id, { id: "m3", text: "ask touch made3" });
  h.C.paused = null; await until(() => h.C.openApprovals(id).length, 10_000); h.C.paused = "the host is restarting for an update";
  h.M.send(a, "kay", "not in time"); const no = h.evs(id).findLast((e) => e.method === "chat.receipt").params;
  process.kill(h.pid, "SIGKILL"); await until(() => !h.C.isRunning(id), 10_000); await nap(100);
  const end = h.evs(id).filter((e) => e.method === "chat.receipt" && e.params.id === h.of(id, "not in time")).map((e) => `${e.params.state}/${e.params.reason ?? ""}`).join();
  ok(!no.reason && end === "queued/,queued/update", "…that turn ends before that: it's said then that it waits for the update", [no, end]);
  h.stop();
});

await part("the person's own message, their pause, and a full disk", async () => {
  const h = open("mixed"), [id, a] = h.three("claude");
  h.C.send(id, { id: "m1", text: "hold it" }); h.C.send(id, { id: "m2", text: "and then this" });
  await h.takes(id); await nap(200);
  h.M.setPaused(true);
  const held = h.M.send(a, "kay", "paused");
  ok(/^Held: the person paused/.test(held) && !h.theirs(id).length, "messages paused by the person: nothing goes into the turn", held);
  h.M.setPaused(false);
  ok(h.states(id, h.of(id, "paused")) === "dispatching,delivered" && h.states(id, "m2") === "queued", "…resumed, it goes in; what the person sent for after the turn keeps its own", [h.states(id, h.of(id, "paused")), h.states(id, "m2")]);
  await until(() => h.turns(id) === 2); await h.idle(id);
  ok(h.turns(id) === 2 && h.states(id, "m2").startsWith("queued,started") && h.states(id, h.of(id, "paused")).endsWith("read"), "…each read once", [h.turns(id), h.states(id, "m2")]);
  h.C.send(id, { id: "m3", text: "slow work" }); await h.takes(id);
  const l = h.C.get(id), append = l.append;
  l.append = (m, ...r) => { if (m === "chat.receipt" && r[0].state === "dispatching") throw new Error("the disk is full"); return append.call(l, m, ...r); };
  const no = h.M.send(a, "kay", "unwritten");
  l.append = append; await h.idle(id);
  ok(/^Not delivered/.test(no) && !given().some((x) => x.includes("unwritten")), "its line \"on its way\" can't be written: its agent isn't given it, and the sender hears that", no);
  h.stop();
});

await part("from another host, and as the turn begins", async () => {
  const secret = Buffer.alloc(32, 7), far = "f".repeat(26), tag = createHmac("sha256", secret).update("t").digest("hex").slice(0, 32);
  const h = open("far", undefined, { others: { place: "here", list: () => [{ id: far, name: "far", connected: true }], secret: () => secret, call: async () => ({ closed: { code: 4404, reason: "" } }) } }), [id, a] = h.three("codex");
  const hold = process.env.STUB_STEPS_HOLD = join(home, "command-waits"); writeFileSync(hold, "");
  h.C.send(id, { id: "m1", text: "steps on" });
  h.M.send(a, "kay", "early"); // (its program isn't up yet)
  await until(() => /delivered$/.test(h.states(id, h.of(id, "early"))), 20_000);
  const bring = () => h.M.receive(far, { id: "x1", from: "remote", tags: [tag], to: "kay", text: "from far" }), one = bring(), two = bring();
  const early = h.states(id, h.of(id, "early"));
  await until(() => jsonl(LOG).filter((x) => /> (early|from far)$/m.test(x.turnSteer?.text ?? "")).length === 2, 15_000); rmSync(hold);
  await h.idle(id);
  ok(early === "queued,dispatching,delivered" && h.states(id, h.of(id, "early")).endsWith("read"), "sent as the turn began: it goes in once the turn takes it", early);
  ok(["queued", "starting"].includes(one.state) && two.state === one.state && h.theirs(id).filter((m) => m.text === "from far").length === 1, "another host's agent's: here, not read yet, and brought again it's the same one", [one, two]);
  ok(bring().state === "started" && h.reply(id).split("> from far").length === 2 && /A message from @remote@far/.test(h.reply(id)), "…given once, and that host hears that its agent had it", [bring(), h.states(id, h.of(id, "from far")), h.reply(id)]);
  h.stop();
});

await part("the host killed around it", async () => {
  const state = (s) => (e) => e.method === "chat.receipt" && e.params.state === s && /^am-/.test(e.params.id), seconds = new Proxy({}, { get: (o, k) => o[k] ?? 0 });
  const points = [
    ["as it's given", state("dispatching"), "again"],
    ["once it was given, not read", state("delivered"), "again"],
    ["once it was read", state("read"), "never"],
    ["as another goes in right behind it", (e) => state("dispatching")(e) && ++seconds[e.params.conversation] === 2, "waits"],
    ["as two that waited are given together", (e) => e.method === "chat.receipt" && e.params.state === "dispatching" && e.params.ids?.length === 2, "two"],
  ];
  // (Claude Code's reply to this one goes on till the end of this part, so what waits goes into its turn)
  writeFileSync(process.env.STUB_HOLD = join(home, "reply-goes-on"), "> wait here");
  await Promise.all(["claude", "codex"].flatMap((agent) => points.map(async function kill([when, at, then], k, _, n = 0) {
    const name = `kill-${agent}-${k}-${n}`; let cut = false;
    const h = open(name, (root, e) => { if (!cut && at(e)) { cut = true; cpSync(root, join(home, `${name}-after`), { recursive: true }); ends(); } }), [id, a] = h.three(agent);
    // (its program ends with it: one that went on would take what it's given into its record yet)
    const ends = () => { try { process.kill(h.pid, "SIGKILL"); } catch {} queueMicrotask(h.stop); };
    h.C.send(id, { id: "m1", text: then !== "never" && then !== "two" ? "slower work" : agent === "codex" ? "steps on" : "hold for long" });
    await h.takes(id); if (then !== "never" && then !== "two") await nap(300);
    // (two that wait: its turn takes none as they come, and then does)
    if (then === "two") { h.C.takesTold = () => false; for (const x of ["2nd", "3rd"]) h.M.send(a, "kay", x); delete h.C.takesTold; h.C.feed(id); }
    else h.M.send(a, "kay", "news"); if (then === "waits") h.M.send(a, "kay", "more news");
    await until(() => cut || h.theirs(id).length && !h.C.isRunning(id), 20_000); const was = h.evs(id).map((e) => e.params.state ?? e.params.event?.type ?? e.method).join(); h.stop();
    // (on a busy machine the stand-in's turn may be over before the message is sent: once more)
    if (!cut) return n < 4 ? kill([when, at, then], k, _, n + 1) : ok(false, `${agent}, killed ${when}: that moment came`, was);
    const b = open(`${name}-after`); await b.idle(id);
    const its = (x) => b.evs(id).filter((e) => e.params.event?.type === "turn_started" && e.params.messages?.includes(b.of(id, x))).length;
    const r = b.reply(id), again = r.split("> news").length - 1, warned = b.evs(id).filter((e) => e.method === "chat.notice" && /may not have been read/.test(e.params.text)).length;
    // (on a busy machine its program may have the first in its record by then)
    const had = !its("news") && b.states(id, b.of(id, "news")) === "dispatching,delivered,read";
    const good = { two: its("2nd") === 1 && its("3rd") === 1 && r.indexOf("> 2nd") < r.indexOf("> 3rd") && !MAYBE.test(r) && !warned, again: its("news") === 1 && again === 1 && !MAYBE.test(r) && !warned, never: !its("news") && !warned,
      waits: (its("news") === 1 ? r.indexOf("> news") < r.indexOf("> more news") : had) && its("more news") === 1 && r.split("> more news").length === 2 && !MAYBE.test(r) }[then];
    ok(cut && good, `${agent}, killed ${when}: ${{ two: "neither came to be in its record: both given, once, in their order", again: "it never came to be in its record: the next turn has it, once", never: "nothing more", waits: "both, once, in their order" }[then]}`, { its: its("news"), warned, s: b.states(id, b.of(id, "news")), r });
    const turns = b.turns(id); b.stop();
    const c = open(`${name}-after`); await c.idle(id);
    ok(c.turns(id) === turns, "…and the start after that gives nothing more", [turns, c.turns(id)]);
    c.stop();
  })));
});

for (const agent of ["claude", "codex"]) for (const busy of [true, false]) await part(`${agent}: it can't be told whether its agent got a message, ${busy ? "into a turn that ran" : "which began a turn"}, as the computer went down; its sender sends it again`, async () => {
  const name = `unsure-${agent}-${busy}`, h = open(name), [id, a] = h.three(agent);
  if (busy) { h.C.send(id, { id: "m1", text: "slower work" }); await h.takes(id); await nap(300); }
  // (its program is slow to take it: not in its record yet)
  else process.env.STUB_TAKE_MS = "2500";
  await h.M.send(a, "kay", "check the lamp"); await until(() => h.evs(id).some((e) => busy ? e.params.state === "delivered" : e.method === "chat.given"), 5000, 1);
  // (the disk as it is now; its program ends with the host, and the computer is started anew)
  cpSync(h.root, join(home, `${name}-after`), { recursive: true });
  try { process.kill(h.pid, "SIGKILL"); } catch {} h.stop(); delete process.env.STUB_TAKE_MS;
  for (const f of readdirSync(join(home, `${name}-after`), { recursive: true }).map(String).filter((x) => x.endsWith(".jsonl"))) { const at = join(home, `${name}-after`, f); writeFileSync(at, readFileSync(at, "utf8").replaceAll(/"boot":"[0-9a-f]+"/g, '"boot":"0000000000000000"')); }
  const b = open(`${name}-after`); await b.idle(id);
  const first = b.of(id, "check the lamp"), was = b.C.became(id, first), said = await b.M.send(a, "kay", "check the lamp"); await b.idle(id);
  const both = b.theirs(id).filter((m) => m.text === "check the lamp").map((m) => m.id), twice = await b.M.send(a, "kay", "check the lamp");
  ok(was === "unsure" && /^Delivered to @kay\.?/.test(said) && !/already/.test(said) && both.length === 2 && both[0] === first && b.C.became(id, both[1]) === "had", "the same words at once: they go, once", [was, said, both.length, b.states(id, both[1])]);
  ok(/already/.test(twice), "…and a third time right after that they don't, as ever", twice);
  b.stop();
});

await part("the host stops, or an update ends the turn, before it was read; one from another host too", async () => {
  const secret = Buffer.alloc(32, 7), far = "f".repeat(26), tag = createHmac("sha256", secret).update("t").digest("hex").slice(0, 32);
  const others = { place: "here", list: () => [{ id: far, name: "far", connected: true }], secret: () => secret, call: async () => ({ closed: { code: 4404, reason: "" } }) };
  for (const how of ["stops", "updates"]) {
    let h = open(`down-${how}`, undefined, { others }); const [id, a] = h.three("codex");
    const bring = () => h.M.receive(far, { id: "x1", from: "remote", tags: [tag], to: "kay", text: `far, as it ${how}` });
    h.C.send(id, { id: "m1", text: "slower work" }); await h.takes(id);
    h.M.send(a, "kay", `near, as it ${how}`); const came = bring(), ids = [h.of(id, `near, as it ${how}`), h.of(id, `far, as it ${how}`)], before = ids.map((m) => h.states(id, m));
    if (how === "updates") { h.C.paused = "restarting"; h.C.interruptAll(); await until(() => !h.C.isRunning(id), 10_000); }
    h.stop(); await nap(200);
    h = open(`down-${how}`, undefined, { others }); const again = bring(); await h.idle(id);
    const g = given().filter((x) => x.includes(`as it ${how}`)).at(-1) ?? "", at = [`> near, as it ${how}`, `> far, as it ${how}`].map((x) => g.indexOf(x));
    ok(before.every((x) => x === "dispatching,delivered") && came.state === "starting" && ["queued", "starting"].includes(again.state), `it ${how}: both went into the turn; the other host, asking again, hears that its message waits here`, [before, came, again]);
    // (after an update too: its agent has what the turn cut off was for, so these begin the next one)
    ok(h.turns(id) === 2 && at[0] >= 0 && at[0] < at[1] && g.split("may have reached you already").length === (how === "updates" ? 3 : 1), `…the next turn has both, once, in their order${how === "updates" ? ", and says that they may have come already" : ": they never came to be in its record"}`, [h.turns(id), g]);
    ok(bring().state === "started" && h.theirs(id).length === 2, "…and then it hears that its agent had it", [bring(), h.theirs(id).length]);
    h.stop();
  }
});

await part("an open model, on the assembled host", async () => {
  const seen = [];
  const sse = (delta, finish = null) => `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
    if (req.method === "GET") return Response.json({ data: {} });
    seen.push(await req.json());
    const first = seen.length === 1;
    if (first) await nap(800);
    return new Response((first ? sse({ role: "assistant", tool_calls: [{ index: 0, id: "t1", type: "function", function: { name: "ls", arguments: '{"path":"."}' } }] }) + sse({}, "tool_calls") : sse({ role: "assistant", content: "done" }) + sse({}, "stop")) + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
  } });
  const w = join(home, "owork"); mkdirSync(w);
  const H = startHost({ soon: { normal: 0 }, dir: join(home, "ostate"), name: "lab", home, work: w, port: 0, origins: [], site: "https://sagebrush.space/", given: {}, openModels: { openRouterBase: `http://127.0.0.1:${server.port}/api/v1` }, log: () => {} });
  try {
    const model = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", name: "D", key: "sk-or-v1-0123456789abcdef0123456789abcdef" });
    const id = H.chats.create("open", "o").id, a = H.chats.create("claude", "a").id; H.chats.set(id, { model: model.id });
    H.messages.setAgent(id, { handle: "kay", tags: ["t"] }); H.messages.setAgent(a, { handle: "alpha", tags: ["t"] });
    H.chats.send(id, { id: "m1", text: "look around" });
    await until(() => seen.length === 1 && takes(H.chats, id));
    const said = await H.tools.call(a, "send_message", { to: "kay", text: "from alpha" });
    await until(() => !H.chats.isRunning(id), 20_000);
    const evs = H.chats.get(id).after(0, 1e9), mine = evs.find((e) => e.method === "chat.message" && e.params.author === "agent")?.params;
    const last = seen[1]?.messages.at(-1), text = typeof last?.content === "string" ? last.content : (last?.content ?? []).map((x) => x.text).join("");
    ok(/Delivered/.test(said.text) && !JSON.stringify(seen[0].messages).includes("from alpha") && /> from alpha/.test(text), "an open model: with its next request, in the same turn", { said, text });
    ok(/^This came while you work, and isn't the person's words: \[A message from @alpha/.test(text) && !/person adds/.test(text), "…said not to be the person's words", text);
    ok(evs.filter((e) => e.params.event?.type === "turn_started").length === 1 && evs.some((e) => e.method === "chat.receipt" && e.params.id === mine?.id && e.params.state === "read"), "…read, and no other turn begins");
  } finally { H.stop(); server.stop(true); }
});
done();
