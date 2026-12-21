// Conversations on the host (host/src/chats/): the log (numbered events on disk before anyone hears of them, chunks
// closed at a turn's end, a crash's cut line dropped, a newer host's log refused), the model (a message starts a turn,
// is steered into a running one, or is queued for the next; a resend is harmless; interrupting drops the queue; the
// session and Codex's thread kept across restarts; choices taking effect at the next turn; removing moves aside), and
// the chat verbs over the transport with the stand-in agents: create, send, the events as notifications, catching up
// with chat.events, and bad params refused.
//   bun host/test/test-chats.mjs
// ci: checks.1 order=65 runner=bun
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Chats } from "../src/chats/chats.ts";
import { ConversationLog, validOption } from "../src/chats/log.ts";
import { ERR } from "../src/protocol.ts";
import { startTransport } from "../src/transport.ts";
import { registerChatVerbs } from "../src/verbs/chat.ts";
import { VerbTable } from "../src/verbs.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, freePort, tempHome } from "./kit.mjs";

const { ok, done } = check("chats");
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
const STUB_LOG = join(home, "stub.log");
process.env.STUB_LOG = STUB_LOG;
const argvs = () => (existsSync(STUB_LOG) ? readFileSync(STUB_LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.argv && l.argv.at(-1) !== "app-server" && !["--version", "auth"].includes(l.argv[0])).map((l) => l.argv) : []);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await sleep(25); } return !!f(); };
const dir = join(home, "chats");
const events = [];
let lists = 0;
const make = () => new Chats({
  dir,
  claude: { cwd: join(home, "work"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "stub instructions" },
  codex: { cwd: join(home, "work"), bin: () => join(STUBS, "codex"), overrides: [] },
  account: () => ({ id: "default", configDir: join(home, "codex-home") }),
  onEvent: (e) => events.push(e),
  onList: () => { lists++; },
});
const finishedTurns = (l) => l.after(0, 1e9).filter((e) => e.method === "turn.event" && e.params.event.type === "turn_finished");

// ================= the model
let C = make();
const m = C.create("claude", "first");
ok(/^[a-z2-7]{16}$/.test(m.id) && m.agent === "claude" && !m.started && /^[0-9a-f-]{36}$/.test(m.session) && lists > 0, "a new conversation: an id, its agent, its own Claude Code session (not started yet); the list said to change");
const L = C.get(m.id);
ok(C.send(m.id, { id: "m1", text: "hello" }) === "started", "a message with no turn running: starts one");
ok(await until(() => finishedTurns(L).length === 1), "the turn runs to its end");
const ev = L.after(0);
ok(ev[0].seq === 1 && ev[0].method === "chat.message" && ev[0].params.author === "person" && ev[0].params.text === "hello" && ev[0].params.conversation === m.id, "the message is the log's first event, numbered 1, with its conversation");
ok(ev.every((e, i) => e.seq === i + 1) && ev.filter((e) => e.method === "turn.event").every((e) => typeof e.params.turn_id === "string"), "every event numbered in order, each turn event with its turn's id");
ok(events.length === ev.length && events.every((e, i) => e.seq === ev[i].seq), "each event heard (onEvent) after it's logged, in order");
ok(ev.some((e) => e.params.event?.type === "text_delta" && e.params.event.text === "stub reply to: hello"), "the agent's reply is in the log");
ok(readdirSync(join(L.dir, "chunks")).length === 1 && readFileSync(join(L.dir, "live.jsonl"), "utf8") === "", "the turn's end closes a chunk (live.jsonl emptied)");
ok(JSON.parse(readFileSync(join(L.dir, "meta.json"), "utf8")).v === 1 && C.get(m.id).meta.started === true, "meta.json is a versioned state file; the session is now started");
ok(C.send(m.id, { id: "m1", text: "hello" }) === "duplicate" && L.after(0).filter((e) => e.params.id === "m1").length === 1, "the same message id again: 'duplicate', not logged or run twice");

// (steer into a running turn; a plain message while one runs is queued, then runs as the next turn)
ok(C.send(m.id, { id: "m2", text: "slow work" }) === "started");
await sleep(300);
ok(C.send(m.id, { id: "m3", text: "steer this", steer: true }) === "delivered", "a steer while the turn runs: delivered into it");
ok(L.after(0).some((e) => e.method === "chat.receipt" && e.params.id === "m3" && e.params.state === "delivered"), "…with a receipt");
ok(C.send(m.id, { id: "m4", text: "after that" }) === "queued" && C.list().find((c) => c.id === m.id).queued === 1, "a plain message while it runs: queued, and the list says so");
ok(await until(() => finishedTurns(L).length === 3), "the queued message ran as the next turn");
const texts = L.after(0).filter((e) => e.params.event?.type === "text_delta").map((e) => e.params.event.text);
ok(texts.includes("stub reply to: steer this") && texts.includes("stub reply to: after that"), "both answered");

// (interrupt drops the queue)
C.send(m.id, { id: "m5", text: "slow again" });
await sleep(300);
C.send(m.id, { id: "m6", text: "never runs" });
ok(C.interrupt(m.id) === true, "interrupt: the running turn ends");
await sleep(1500);
ok(finishedTurns(L).at(-1).params.event.outcome === "interrupted" && !L.after(0).some((e) => e.params.event?.text === "stub reply to: never runs") && !C.isRunning(m.id), "…and what was queued is dropped");
ok(C.interrupt(m.id) === false, "interrupting with nothing running: false");

// (choices at the next turn; the session resumed)
C.set(m.id, { model: "opus", title: "renamed" });
C.send(m.id, { id: "m7", text: "with opus" });
ok(await until(() => finishedTurns(L).length === 5));
const last = argvs().at(-1);
ok(last.includes("--resume") && last[last.indexOf("--resume") + 1] === m.session && last[last.indexOf("--model") + 1] === "opus" && C.get(m.id).meta.title === "renamed", "a model chosen: the next turn runs it, resuming the same session; the title changed", last);
let e = null; try { C.set(m.id, { model: "bad model!" }); } catch (x) { e = x; }
ok(e && /model:/.test(e.message), "a model name with odd characters: refused");
for (const [k, v] of [["model", "--add-dir"], ["model", "-x"], ["effort", "--dangerously-skip-permissions"], ["model", ".hidden"]]) {
  let r = null; try { C.set(m.id, { [k]: v }); } catch (x) { r = x; }
  ok(r && new RegExp(`${k}:`).test(r.message), `a ${k} starting with "${v[0]}" (${v}): refused, so it can never be read as a flag`, r?.message);
}
ok(validOption("claude-opus-4.5") && validOption("high") && validOption("4o") && !validOption("-x"), "a model or effort starting with a letter or digit: accepted; one starting with - is not");

// (restart: the conversation, its session and its log are all there)
C.stopAll();
const before = L.after(0).length;
C = make();
const L2 = C.get(m.id);
ok(L2 && L2.after(0).length === before && L2.last === before && L2.meta.session === m.session && L2.meta.started && L2.meta.model === "opus", "a restarted host: the conversation, every event, its session and choices");
ok(C.send(m.id, { id: "m1", text: "hello" }) === "duplicate", "…and a message it already had is still a duplicate");

// (Codex: a conversation on Codex keeps its thread across restarts)
const k = C.create("codex", "on codex");
C.send(k.id, { id: "k1", text: "hi codex" });
ok(await until(() => finishedTurns(C.get(k.id)).length === 1));
const th = C.get(k.id).meta.thread;
ok(typeof th === "string" && th.length > 0, "Codex's thread for it: kept in its meta");
C.stopAll();
C = make();
C.send(k.id, { id: "k2", text: "again" });
ok(await until(() => finishedTurns(C.get(k.id)).length === 2) && C.get(k.id).meta.thread === th, "after a restart, the same thread (resumed)");

// (a crash's cut line, a newer host's log, and removing)
const L3 = C.get(m.id);
appendFileSync(join(L3.dir, "live.jsonl"), '{"seq": 99999, "t": 1, "method": "chat.mess');
const reopened = new ConversationLog(L3.dir);
ok(reopened.last === L3.last, "a line cut short by a crash: dropped, everything before it stands");
writeFileSync(join(L3.dir, "live.jsonl"), "");
const x = C.create("claude", "newer");
const xdir = C.get(x.id).dir;
C.stopAll();
const meta = JSON.parse(readFileSync(join(xdir, "meta.json"), "utf8"));
meta.data.log = 2;
writeFileSync(join(xdir, "meta.json"), JSON.stringify(meta));
const logged = [];
C = new Chats({ dir, claude: { cwd: home, bin: () => join(STUBS, "claude"), mcp: () => "{}", system: "" }, codex: { cwd: home, bin: () => join(STUBS, "codex"), overrides: [] }, log: (l) => logged.push(l) });
ok(!C.get(x.id) && C.get(m.id) && logged.some((l) => l.includes(x.id) && /newer host/.test(l)), "a conversation whose log a newer host wrote: not opened (said in the log); the others are");
ok(C.remove(m.id) === true && !C.get(m.id) && !existsSync(L3.dir) && readdirSync(join(dir, ".removed")).some((n) => n.startsWith(m.id)), "removing: gone from the list, its folder moved aside (not deleted)");
C.stopAll();

// ================= the verbs, over the transport
{
  const verbs = new VerbTable();
  const chats = make();
  const T = startTransport({ stateDir: join(home, "state"), verbs, host: { name: "test host" }, loopback: { port: await freePort(), origins: [] }, log: () => {} });
  const C2 = new Chats({
    dir: join(home, "chats2"),
    claude: { cwd: join(home, "work2"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private2"), mcp: () => '{"mcpServers":{}}', system: "x" },
    codex: { cwd: join(home, "work2"), bin: () => join(STUBS, "codex"), overrides: [] },
    onEvent: (e) => T.notify("chat.event", { event: e }),
    onList: () => T.notify("chat.list", { chats: C2.list() }),
  });
  chats.stopAll();
  registerChatVerbs(verbs, C2);
  const at = { url: `ws://127.0.0.1:${T.loopbackPort}/sagebrush`, hostId: T.keys.id, hostKey: T.keys.noise.raw };
  const { client } = await pairedClient({ ...at, device: newDevice() }, { kind: "browser", code: T.pairing().code });
  const cr = await client.call("chat.create", { agent: "claude", title: "over the wire" });
  const id = cr.result?.conversation?.id;
  ok(/^[a-z2-7]{16}$/.test(id ?? ""), "chat.create: a conversation", cr);
  const sent = await client.call("chat.send", { conversation: id, id: "w1", text: "over the channel" });
  ok(sent.result?.state === "started", "chat.send: started");
  ok(await until(() => client.notes.some((n) => n.method === "chat.event" && n.params.event.params.event?.type === "turn_finished")), "the turn's events arrive as chat.event notifications, to its end");
  const evs = client.notes.filter((n) => n.method === "chat.event").map((n) => n.params.event);
  ok(evs.every((e, i) => e.seq === i + 1) && evs.some((e) => e.params.event?.text === "stub reply to: over the channel"), "…in order, with the reply");
  ok(client.notes.some((n) => n.method === "chat.list" && n.params.chats.some((c) => c.id === id)), "chat.list notifications when the list changes");
  const caught = await client.call("chat.events", { conversation: id, after: 2, max: 3 });
  ok(caught.result?.events.length === 3 && caught.result.events[0].seq === 3 && caught.result.last === evs.length, "chat.events: what came after N, at most max, and the last seq (catching up)", caught.result);
  const list = await client.call("chat.list", {});
  ok(list.result?.chats.length === 1 && list.result.chats[0].title === "over the wire" && list.result.chats[0].running === false, "chat.list: the conversations, with whether a turn runs");
  for (const [what, method, params] of [
    ["a conversation id that isn't one", "chat.send", { conversation: "../../etc", id: "a", text: "x" }],
    ["a conversation this host doesn't have", "chat.events", { conversation: "aaaaaaaaaaaaaaaa", after: 0 }],
    ["a message id with odd characters", "chat.send", { conversation: id, id: "a b", text: "x" }],
    ["an empty message", "chat.send", { conversation: id, id: "a2", text: "   " }],
    ["a message over 64,000 characters", "chat.send", { conversation: id, id: "a3", text: "x".repeat(64_001) }],
    ["an agent this host doesn't run", "chat.create", { agent: "gpt" }],
    ["steer that isn't true or false", "chat.send", { conversation: id, id: "a4", text: "x", steer: "yes" }],
    ["max over 2000", "chat.events", { conversation: id, after: 0, max: 5000 }],
  ]) {
    const r = await client.call(method, params);
    ok(r.error?.code === ERR.BAD_PARAMS, `${what}: refused (BAD_PARAMS)`, r);
  }
  const slow = await client.call("chat.send", { conversation: id, id: "w2", text: "slow one" });
  await sleep(200);
  const swap = await client.call("chat.set", { conversation: id, agent: "codex" });
  ok(slow.result?.state === "started" && swap.error?.code === ERR.NOT_ALLOWED, "changing the agent while a turn runs: refused (interrupt or wait first)", swap);
  ok((await client.call("chat.interrupt", { conversation: id })).result?.interrupted === true, "chat.interrupt");
  ok((await client.call("chat.remove", { conversation: id })).result?.removed === true && (await client.call("chat.list", {})).result.chats.length === 0, "chat.remove");
  client.close();
  C2.stopAll();
  T.stop();
}
done();
