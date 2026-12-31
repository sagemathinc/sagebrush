// ci: web-runner order=613 runner=bun
// Since when a chat's agent works or rests, and the first line of its last reply, as chat.list has them (chats/fates.ts lately):
// read from the log alone, so the same after a restart; new only as a turn begins or ends, as its agent goes back, or starts
// afresh; credentials masked; and the reply for the person's pages alone, not for a program, which an agent can run.
//   bun host/test/test-chat-lately.mjs
import "../../web/own-home.mjs";
import { join } from "node:path";
import { Fates } from "../src/chats/fates.ts";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("chat-lately");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- from a log's events
{
  const log = [], F = () => { const f = new Fates(5); for (const e of log) f.apply(e); return f; }, f = new Fates(5);
  const put = (t, method, params) => { const e = { t, method, params }; log.push(e); f.apply(e); }, ev = (t, turn_id, event) => put(t, "turn.event", { turn_id, event });
  const say = (t, turn, message, text) => ev(t, turn, { type: "text_delta", message, text });
  const is = (want, what) => ok(same(f.lately, want) && same(F().lately, want), what, [f.lately, F().lately]);
  is({}, "no turn yet: neither");
  ev(10, "t1", { type: "turn_started" }); is({ activeSince: 10 }, "its first turn runs: since when");
  say(11, "t1", "a", "I look first.\nThen"); ev(12, "t1", { type: "tool_call_finished", call: "c" }); say(13, "t1", "b", "\n  The answer "); say(14, "t1", "b", "is 4\nand more");
  is({ activeSince: 10 }, "…what it writes isn't its reply while the turn runs");
  ev(20, "t1", { type: "turn_finished", outcome: "completed" }); is({ activeSince: 20, lastReply: "The answer is 4" }, "it ended: then, and the first line of the last thing it wrote");
  ev(30, "t2", { type: "turn_started" }); say(31, "t2", "c", "Half"); is({ activeSince: 30, lastReply: "The answer is 4" }, "the next one runs: the last reply stays");
  ev(40, "t2", { type: "turn_finished", outcome: "error", kind: "filter" }); is({ activeSince: 40, lastReply: "Half" }, "…that was cut short: what it had written");
  put(41, "chat.back", { to: "t1", at: 5 }); is({ activeSince: 40 }, "its agent goes back before that one: its reply isn't shown any more");
  ev(50, "t3", { type: "turn_started" }); say(51, "t3", "d", "Again"); ev(60, "t3", { type: "turn_finished", outcome: "completed" });
  ev(70, "t4", { type: "turn_started" }); ev(80, "t4", { type: "turn_finished", outcome: "error", kind: "filter" }); is({ activeSince: 80, lastReply: "Again" }, "a turn that wrote nothing leaves the reply as it was");
  put(81, "chat.back", { to: "t3", at: 9 }); is({ activeSince: 80, lastReply: "Again" }, "…and so does going back to the end of the turn that has it");
  // (an open model's text that turns out to be a tool's call is taken back, and the person stops the turn before it writes again)
  const back = (t, turn, message, revision) => ev(t, turn, { type: "message_revised", message, revision }), call = JSON.stringify({ name: "write", arguments: { path: "notes.txt", content: "sample ".repeat(20) } });
  ev(82, "u1", { type: "turn_started" }); back(82, "u1", "f", 1); say(82, "u1", "f", call); back(83, "u1", "f", 2); ev(83, "u1", { type: "turn_finished", outcome: "interrupted", kind: "stopped" });
  is({ activeSince: 83, lastReply: "Again" }, "all that a turn wrote was taken back: the reply before it stays"); ok(f.wrote === "Again", "…also as what it wrote last", f.wrote);
  ev(84, "u2", { type: "turn_started" }); back(84, "u2", "g", 1); say(84, "u2", "g", "I write it down."); back(84, "u2", "h", 1); say(84, "u2", "h", call); back(85, "u2", "h", 2); ev(85, "u2", { type: "turn_finished", outcome: "interrupted", kind: "stopped" });
  is({ activeSince: 85, lastReply: "I write it down." }, "…only its last message: the one before that, of the same turn");
  ev(86, "u3", { type: "turn_started" }); back(86, "u3", "i", 1); say(86, "u3", "i", call); back(86, "u3", "i", 2); say(87, "u3", "i", "Written."); ev(88, "u3", { type: "turn_finished", outcome: "completed" });
  is({ activeSince: 88, lastReply: "Written." }, "…and written anew: the new words");
  const key = `sk-ant-api03-${"Ab1".repeat(20)}`;
  ev(90, "t5", { type: "turn_started" }); say(91, "t5", "e", `The key is ${key} ${"é😀".repeat(200)}`); ev(95, "t5", { type: "turn_finished", outcome: "completed" });
  const l = f.lately.lastReply; ok(!l.includes(key) && !l.includes("Ab1Ab1") && l.startsWith("The key is ") && [...l].length === 180 && l.endsWith("…") && !/[\ud800-\udbff]$/.test(l.slice(0, -1).slice(-1)) && F().lately.lastReply === l, "a credential is masked, and a long line cut between characters", l);
  put(96, "chat.cleared", {}); is({ activeSince: 95 }, "its context was cleared: no reply");
}

// ---- on a host: who is given it, and after a restart
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const start = () => startHost({ dir: join(home, "state"), name: "test host", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
let H = start();
const client = async (kind, device = newDevice()) => { const r = await pairedClient({ yes: H, url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device }, { kind, code: H.pairingLink().code }); if (!r.client) throw new Error(`no ${kind}`); return r.client; };
try {
  const page = await client("browser"), old = await client("browser"), cli = await client("cli"), cli2 = await client("cli");
  const A = (await page.call("chat.create", { agent: "claude", title: "one" })).result.conversation.id;
  const row = async (c, more = {}) => (await c.call("chat.list", more)).result.chats.find((x) => x.id === A);
  const r0 = await row(page, { changes: true }); await cli2.call("chat.list", { changes: true });
  ok(r0.activeSince === undefined && r0.lastReply === undefined, "a new chat has neither", r0);
  const before = Date.now();
  await page.call("chat.send", { conversation: A, id: "m1", text: "what is it" });
  await until(async () => { const r = await row(page); return !r.running && !r.queued && r.lastReply; }, 20_000);
  const r1 = await row(page), end = H.chats.get(A).after(0, 1e9).findLast((e) => e.params.event?.type === "turn_finished").t;
  ok(typeof r1.lastReply === "string" && r1.lastReply.length > 0 && r1.activeSince === end && end >= before, "after a turn: its reply, and when it ended", [r1, end]);
  const told = (c, method) => c.notes.filter((n) => n.method === method).flatMap((n) => n.params.chats).filter((x) => x.id === A);
  // (a change is told at once, and what changes right after it together, a little later: main.ts spaced)
  await until(() => [[page, "chat.changed"], [old, "chat.list"], [cli, "chat.list"], [cli2, "chat.changed"]].every(([c, m]) => told(c, m).at(-1)?.activeSince === end), 20_000).catch(() => {});
  ok(told(page, "chat.changed").at(-1)?.lastReply === r1.lastReply && told(old, "chat.list").at(-1)?.lastReply === r1.lastReply, "the person's pages are told of it", [told(page, "chat.changed").at(-1), told(old, "chat.list").at(-1)]);
  const its = [await row(cli), await row(cli2, { changes: true }), told(cli, "chat.list").at(-1), told(cli2, "chat.changed").at(-1), (await cli.call("chat.set", { conversation: A, effort: "high" })).result.conversation];
  ok(its.every((x) => x?.id === A && !("lastReply" in x)) && its.slice(0, 4).every((x) => x.activeSince === end), "a program isn't given it: not in the list, its changes, or an answer", its);
  await H.stop(); H = start();
  const r2 = await row(await client("browser"));
  ok(r2.lastReply === r1.lastReply && r2.activeSince === end, "the same after a restart", r2);
} finally { await H.stop(); }
done();
