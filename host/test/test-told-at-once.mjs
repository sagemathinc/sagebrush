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
import { BOARD_WAKE } from "../src/board/words.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("told-at-once");
const home = tempHome("sbta-"), work = join(home, "work"), STUBS = new URL("./stubs/", import.meta.url).pathname;
mkdirSync(work, { recursive: true });
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const MAYBE = /This may have reached you already: it went into your last turn/;
const REQ = join(home, "req.log"), LOG = join(home, "stub.log");
Object.assign(process.env, { STUB_REQUESTS: REQ, STUB_LOG: LOG, CLAUDE_CONFIG_DIR: join(home, "cc") });
const jsonl = (f) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
/** everything the stand-ins were given, as they had it */
const given = () => [...jsonl(REQ).map((x) => x.text), ...jsonl(LOG).flatMap((x) => (x.turnStart ?? x.turnSteer)?.text ?? [])];

/** a host's chats and messages in a folder */
function open(name, event, more = {}) {
  const root = join(home, name), h = { root };
  mkdirSync(root, { recursive: true });
  const C = new Chats({ dir: join(root, "chats"), claude: { cwd: work, bin: () => join(STUBS, "claude"), privateDir: join(root, "private"), mcp: () => '{"mcpServers":{}}', system: "stub", onProcess: (pid, runs) => { if (runs) h.pid = pid; } }, codex: { cwd: work, bin: () => join(STUBS, "codex"), overrides: [], onProcess: (pid, runs) => { if (runs) h.pid = pid; } }, folders: agentFolders({ work, home, hidden: () => [root] }), onEvent: (e) => event?.(root, e) });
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
  h.takes = (id) => until(() => C.takesWake(id), 10_000);
  return h;
}

for (const agent of ["claude", "codex"]) {
  await part(`${agent}: into its turn`, async () => {
    const h = open(`into-${agent}`), [id, a, b] = h.three(agent);
    // (Claude Code's reply to the first one waits till the others went in)
    const hold = process.env.STUB_HOLD = join(home, "reply-waits"); writeFileSync(hold, "> one");
    h.C.send(id, { id: "m1", text: agent === "codex" ? "steps on" : "hold the build" });
    await h.takes(id); await nap(100);
    const said = [h.M.send(a, "kay", "one"), h.M.send(b, "kay", "two"), h.M.send(a, "kay", "three")];
    ok(said.every((s) => s === "Delivered to @kay.") && h.C.isRunning(id) && h.states(id, h.of(id, "one")) === "dispatching,delivered", "a message while it works goes into that turn at once", [said, h.states(id, h.of(id, "one"))]);
    ok(["one", "two", "three"].every((x) => h.states(id, h.of(id, x)) === "dispatching,delivered") && !h.C.queued.get(id), "…those that come before it was read too, each at once", ["two", "three"].map((x) => h.states(id, h.of(id, x))));
    ok(/already waits/.test(h.M.send(a, "kay", "one")) && h.theirs(id).length === 3, "…and the same one sent again, not read yet, isn't a second one", h.theirs(id).length);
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
  const name = `update-had-${agent}`, words = `had at the update, ${agent}`, wake = `[watch] seen at the update`;
  let h = open(name); const [id, a] = h.three(agent), took = jsonl(LOG).filter((x) => x.tookIn).length, times = (x) => given().filter((g) => g.includes(x)).length;
  if (agent === "claude") process.env.STUB_THINK_MS = "1500";
  h.C.send(id, { id: "m1", text: agent === "codex" ? "takes and thinks" : "go" }); await h.takes(id); if (agent === "claude") await until(() => given().at(-1)?.endsWith("go"), 5000);
  // (Codex's stand-in takes in only the first)
  h.M.send(a, "kay", words); if (agent === "claude") h.C.wakeInto(id, { id: "wake-1", text: wake });
  await until(() => agent === "codex" ? jsonl(LOG).filter((x) => x.tookIn).length > took : times(`> ${words}`) && times(wake), 10_000, 5);
  // (Claude Code's takes in the second once it had the first)
  const m = h.of(id, words), before = h.states(id, agent === "codex" ? m : "wake-1"); h.C.paused = "restarting"; h.C.interruptAll(); await until(() => !h.C.isRunning(id), 10_000); delete process.env.STUB_THINK_MS;
  const s = h.states(id, m), w = agent === "codex" || h.C.had(id, "wake-1") === true && h.states(id, "wake-1") === "dispatching,delivered,read"; h.stop();
  h = open(name); await until(() => h.turns(id) === 2, 10_000); await h.idle(id);
  ok(before === "dispatching,delivered" && s === "dispatching,delivered,read" && w, "its own record has it: read", [before, s, h.states(id, "wake-1")]);
  ok(h.turns(id) === 2 && times(words) === 1 && (agent === "codex" || times(wake) === 1), "…the turn goes on after it, and isn't given it again", [h.turns(id), times(words), times(wake)]);
  h.stop();
});

await part("an update, when its agent has what its watch saw, and a message sent after that is still on its way", async () => {
  // (the message's place in the record is after the watch's line)
  process.env.STUB_THINK_MS = "2500"; const h = open("update-order"), [id, a] = h.three("claude"), wake = "[watch] seen before the message", has = () => given().filter((g) => g.includes(wake)).length;
  h.C.send(id, { id: "m1", text: "go" }); await h.takes(id); await until(() => given().at(-1)?.endsWith("go"), 5000);
  h.C.wakeInto(id, { id: "wake-o", text: wake }); await until(() => has() === 1, 10_000, 5); await nap(50);
  h.M.send(a, "kay", "after the watch"); const m = h.of(id, "after the watch"), before = [h.states(id, "wake-o"), h.states(id, m)];
  h.C.paused = "restarting"; h.C.interruptAll(); await until(() => !h.C.isRunning(id), 10_000); delete process.env.STUB_THINK_MS;
  ok(before.every((x) => x === "dispatching,delivered") && h.C.had(id, "wake-o") === true && h.states(id, m).endsWith("queued"), "the first is read, the other waits", [before, h.states(id, "wake-o"), h.states(id, m)]);
  h.stop();
});

await part("those that wait, beside one still on its way", async () => {
  const hold = process.env.STUB_HOLD; writeFileSync(process.env.STUB_HOLD = join(home, "size-hold"), "> markA");
  const h = open("size"), [id, a] = h.three("claude"), texts = [20_000, 29_000, 14_000, 20_000].map((n, i) => `mark${"ABCD"[i]} ${"abcd"[i].repeat(n)}`);
  h.C.send(id, { id: "m1", text: "slow work" }); await h.takes(id); await nap(170);
  for (const x of texts) h.M.send(a, "kay", x);
  await until(() => h.states(id, h.of(id, texts[0])).endsWith("read"), 10_000); await nap(200);
  const way = h.C.onWay(id).map((m) => m.text.length);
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
  h.C.send(id, { id: "m1", text: "steps on" });
  h.M.send(a, "kay", "early"); // (its program isn't up yet)
  await until(() => /delivered$/.test(h.states(id, h.of(id, "early"))), 5000);
  const bring = () => h.M.receive(far, { id: "x1", from: "remote", tags: [tag], to: "kay", text: "from far" }), one = bring(), two = bring();
  const early = h.states(id, h.of(id, "early"));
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
    if (then === "two") { h.C.takesMore = () => false; for (const x of ["2nd", "3rd"]) h.M.send(a, "kay", x); delete h.C.takesMore; h.C.feed(id); }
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

await part("an open model, on the assembled host", async () => {
  const seen = []; let again = 0;
  const sse = (delta, finish = null) => `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
    if (req.method === "GET") return Response.json({ data: {} });
    seen.push(await req.json());
    const first = seen.length === 1 || seen.length === again;
    if (first) await nap(800);
    return new Response((first ? sse({ role: "assistant", tool_calls: [{ index: 0, id: "t1", type: "function", function: { name: "ls", arguments: '{"path":"."}' } }] }) + sse({}, "tool_calls") : sse({ role: "assistant", content: "done" }) + sse({}, "stop")) + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
  } });
  const w = join(home, "owork"); mkdirSync(w);
  const H = startHost({ dir: join(home, "ostate"), name: "lab", home, work: w, port: 0, origins: [], site: "https://sagebrush.space/", given: {}, openModels: { openRouterBase: `http://127.0.0.1:${server.port}/api/v1` }, watches: { every: { batch: 50 } }, log: () => {} });
  try {
    const model = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", name: "D", key: "sk-or-v1-0123456789abcdef0123456789abcdef" });
    const id = H.chats.create("open", "o").id, a = H.chats.create("claude", "a").id; H.chats.set(id, { model: model.id });
    H.messages.setAgent(id, { handle: "kay", tags: ["t"] }); H.messages.setAgent(a, { handle: "alpha", tags: ["t"] });
    H.chats.send(id, { id: "m1", text: "look around" });
    await until(() => seen.length === 1 && H.chats.takesWake(id));
    const said = await H.tools.call(a, "send_message", { to: "kay", text: "from alpha" });
    await until(() => !H.chats.isRunning(id), 20_000);
    const evs = H.chats.get(id).after(0, 1e9), mine = evs.find((e) => e.method === "chat.message" && e.params.author === "agent")?.params;
    const last = seen[1]?.messages.at(-1), text = typeof last?.content === "string" ? last.content : (last?.content ?? []).map((x) => x.text).join("");
    ok(/Delivered/.test(said.text) && !JSON.stringify(seen[0].messages).includes("from alpha") && /> from alpha/.test(text), "an open model: with its next request, in the same turn", { said, text });
    ok(/^This came while you work, and isn't the person's words: \[A message from @alpha/.test(text) && !/person adds/.test(text), "…said not to be the person's words", text);
    ok(evs.filter((e) => e.params.event?.type === "turn_started").length === 1 && evs.some((e) => e.method === "chat.receipt" && e.params.id === mine?.id && e.params.state === "read"), "…read, and no other turn begins");
    // (the person's post on the message board: it says itself whose words it is)
    const n = seen.length; again = n + 1;
    H.chats.send(id, { id: "m2", text: "look again" }); await until(() => seen.length === n + 1 && H.chats.takesWake(id));
    const p = H.board.personPost({ title: "Now", text: "Use the quagga branch.", to: ["kay"] }, { device: "phone-key" });
    H.watches.wakeSaved(id, `[the message board] The person posted ${p.post?.id}: do what it asks.`, `${BOARD_WAKE}${p.post?.id}`, undefined, true);
    await until(() => !H.chats.isRunning(id), 20_000);
    const l2 = seen[n + 1]?.messages.at(-1), t2 = typeof l2?.content === "string" ? l2.content : (l2?.content ?? []).map((x) => x.text).join("");
    ok(/^\[From this host \(Sagebrush\)[^]*The person posted[^]*From the person, on the message board[^]*> Use the quagga branch\./.test(t2) && !/isn't the person's words/.test(t2), "the person's post on the message board: in the turn it runs too, and not said to be somebody else's words", t2);
  } finally { H.stop(); server.stop(true); }
});
done();
