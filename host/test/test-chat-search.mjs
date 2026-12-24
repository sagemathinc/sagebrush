// The search index of the host's conversations (host/src/chats/search-index.ts) and its verb, chat.search: made from the
// logs, kept as events are logged, brought up to date after a kill, made again when damaged; a removed conversation found
// no more; the query is data, whatever is in it; tool calls never crowd out messages; everything it answers is bounded;
// the person's paired clients only.
//   bun host/test/test-chat-search.mjs
// ci: checks.1 order=67 runner=bun
import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, statSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { ConversationLog } from "../src/chats/log.ts";
import { CHAT_TOOLS, CHAT_WORDS, ChatIndex, MAX_HITS, TOOL_HEAD, trigrams } from "../src/chats/search-index.ts";
import { startHost } from "../src/main.ts";
import { VerbTable } from "../src/verbs.ts";
import { ownEntries } from "../src/release/own.ts";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";
import { newDevice, pairedClient } from "./client.mjs";
import { chatId, synthChat } from "./synth-chats.mjs";

// (the child a test kills half way: it makes the index of the conversations it's given, and says when it has begun)
if (process.argv[2] === "child") {
  const [, , , dir, idx] = process.argv, logs = open(dir);
  const I = new ChatIndex({ dir: idx, ids: () => [...logs.keys()], get: (id) => logs.get(id) ?? null });
  setInterval(() => { if (!I.ready) process.stdout.write("."); }, 5);
  await new Promise(() => {});
}
function open(dir) { return new Map(readdirSync(dir).map((id) => [id, new ConversationLog(join(dir, id))])); }

const { ok, done } = check("chat-search");
const home = tempHome();
let k = 0;
/** An index over the conversations in `chats` (made by `make`), its logs' events told to it as the host's are. */
const world = (make) => {
  const chats = join(home, `c${++k}`), idx = join(home, `i${k}`);
  mkdirSync(chats, { recursive: true });
  make(chats);
  const w = { chats, idx, logs: open(chats), said: [] };
  w.start = () => {
    w.I = new ChatIndex({ dir: idx, ids: () => [...w.logs.keys()], get: (id) => w.logs.get(id) ?? null, log: (s) => w.said.push(s) });
    for (const l of w.logs.values()) l.onEvent = (e) => w.I.added(e);
    return until(() => w.I.ready, 20_000);
  };
  w.find = (query, o = {}) => w.I.search({ query, ...o });
  w.turn = (id, turn, event) => w.logs.get(id).append("turn.event", { turn_id: turn, agent: "claude", event });
  w.rows = () => { const db = new Database(join(idx, "index.db"), { readonly: true }); try { return db.query("SELECT c.id, t.seq, t.who, t.entry, t.key, t.text FROM texts t JOIN chats c ON c.n = t.chat WHERE c.gone = 0 ORDER BY 1, 2, 3").all(); } finally { db.close(); } };
  return w;
};
const A = chatId(1), B = chatId(2), C = chatId(3);

// ---- made from the logs
const w = world((d) => {
  synthChat(d, { id: A, title: "one", turns: 30, at: 1_800_000_000_000, say: (i) => (i === 7 ? { person: "where is the goalpost?", agent: "The **goalpost** is in src/goal_post.ts", tool: "cat src/goal_post.ts", output: "export const goalpost = 1;" } : i === 20 ? { agent: "I moved the goalpost." } : {}) });
  synthChat(d, { id: B, title: "two", turns: 5, at: 1_900_000_000_000, say: (i) => (i === 2 ? { person: "会议纪要在哪里 👩‍🚀 ok?", agent: 'say "hi" * NEAR(a b) 100%_done \\ C:\\temp' } : {}) });
});
await w.start();
{
  const r = await w.find("goalpost");
  const said = r.hits.map((h) => `${h.conversation === A} ${h.kind} ${h.field} ${h.entry} ${h.key ?? ""} ${h.n}`);
  ok(JSON.stringify(said) === JSON.stringify(["true turn text t20 m20 1", "true turn text t7 m7 1", "true user text p7  1", "true turn body t7 c7_1 1", "true turn body t7 c7_0 1"]), "found: the messages first, newest first, then the tool calls, each by its place in the chat", said);
  ok(!r.more && !r.cut.length && !r.reading, "…all of them, and it says so", r);
  const s = r.hits[2].snippet;
  ok(s.text === "where is the goalpost?" && s.text.slice(s.start, s.end) === "goalpost", "a snippet: plain text and the match's place", s);
  const log = w.logs.get(A).after(r.hits[2].seq - 1, 1)[0];
  ok(log.method === "chat.message" && log.params.id === "p7", "seq: the event in the log");
  const part = await w.find("oal_po");
  ok(part.hits.length === 3 && part.hits.some((h) => h.field === "summary"), "any part of a word, an identifier or a path", part.hits.map((h) => h.snippet.text));
  ok((await w.find("GOALPOST")).hits.length === 5 && (await w.find("GOALPOST", { matchCase: true })).hits.length === 0 && (await w.find("goalpos", { wholeWord: true })).hits.length === 0, "any case, the case, or whole words, as asked");
  const one = await w.find("goalpost", { conversation: A });
  ok(one.hits.length === 5 && one.hits.every((h, i) => !h.snippet && (!i || h.seq >= one.hits[i - 1].seq)), "in one conversation: in its order, without snippets", one.hits);
  ok((await w.find("goalpost", { conversation: B })).hits.length === 0, "…that one only");
}

// ---- a query is data
{
  const n = async (q) => (await w.find(q)).hits.length;
  const got = { quote: await n('"hi"'), one: await n('"'), star: await n("* NEAR(a b)"), near: await n("NEAR(a b)"), percent: await n("%_d"), pct: await n("0%"), back: await n("C:\\temp"), cjk3: await n("会议纪"), cjk2: await n("会议"), cjk1: await n("纪"), emoji: await n("👩‍🚀"), man: await n("👩") };
  ok(Object.values(got).every((x) => x === 1), "quotes, *, NEAR(, %, _, a backslash, Chinese of one to three characters, an emoji: each found as itself", got);
  const not = { or: await n("goalpost OR hi"), col: await n("text:goalpost"), minus: await n("-goalpost"), neg: await n("NOT goalpost"), paren: await n("(goalpost)"), caret: await n("^goalpost"), wild: await n("goal*"), under: await n("goalpos_"), nul: await n("goal\0post"), half: await n("\ud83d"), dq: await n('""""""'), sql: await n("'; DROP TABLE texts; --") };
  ok(Object.values(not).every((x) => x === 0), "…and never as the search language's own: nothing found for what isn't there", not);
  ok(await n("goalpost") === 5, "…and all's as it was");
  ok(trigrams("ab") === null && trigrams('a"b') === '"a""b"' && trigrams("x".repeat(5000)).length < 300, "a long query asks for a few of its trigrams only");
  ok((await w.find("   ")).hits.length === 0, "blanks: nothing");
}

// ---- as events are logged
{
  w.logs.get(B).append("chat.message", { id: "live1", author: "person", text: "a brand new walrus" });
  ok((await w.find("walrus")).hits[0]?.entry === "live1", "a message just logged is found at once");
  w.turn(B, "tl", { type: "turn_started" });
  w.turn(B, "tl", { type: "message_revised", message: "ml", revision: 1 });
  w.turn(B, "tl", { type: "text_delta", message: "ml", revision: 1, text: "the wal" });
  w.turn(B, "tl", { type: "text_delta", message: "ml", revision: 1, text: "nut cake" });
  ok((await w.find("walnut")).hits[0]?.key === "ml", "what a turn is still saying, across its pieces");
  w.turn(B, "tl", { type: "message_revised", message: "ml", revision: 2 });
  w.turn(B, "tl", { type: "text_delta", message: "ml", revision: 2, text: "a pecan pie" });
  ok((await w.find("walnut")).hits.length === 0 && (await w.find("pecan")).hits.length === 1, "said anew: only as it is now");
  // (quiet for more than 200 events, so written; then it goes on)
  for (let i = 0; i < 230; i++) w.turn(B, "tl", { type: "tool_output", call: "none", text: "x" });
  w.turn(B, "tl", { type: "text_delta", message: "ml", revision: 2, text: "chart" });
  const pie = await w.find("piechart");
  ok(pie.hits.length === 1 && (await w.find("pecan pie")).hits.length === 1, "written while its turn went on, and added to after: one text still", pie.hits);
  w.turn(B, "tl", { type: "tool_call_started", call: "k1", tool: "terminal", name: "Bash", summary: "make zebra" });
  w.turn(B, "tl", { type: "tool_call_finished", call: "k1", status: "ok", duration_ms: 1, body: `${"a".repeat(TOOL_HEAD)}middlemost${"b".repeat(9000)}tailmost` });
  ok((await w.find("zebra")).hits[0]?.field === "summary" && (await w.find("tailmost")).hits.length === 1 && (await w.find("middlemost")).hits.length === 0, "a tool call: its line, and its long body's start and end");
  w.logs.get(B).append("chat.message", { id: "key1", author: "person", text: `use sk-ant-${"Ab1".repeat(12)} for the mongoose` });
  const m = (await w.find("mongoose")).hits[0]?.snippet.text;
  ok(m === "use [key] for the mongoose" && (await w.find("sk-ant-Ab1")).hits.length === 0, "a credential isn't in it", m);
  w.logs.get(B).append("chat.message", { id: "wake1", author: "host", text: "a wake about the mongoose" });
  ok((await w.find("mongoose")).hits.length === 1, "the host's own words to an agent aren't the person's results");
  w.turn(B, "tl", { type: "turn_finished", outcome: "completed" });
}

// ---- a long tool log doesn't drown what was said; bounds
{
  const x = world((d) => {
    synthChat(d, { id: A, title: "busy", turns: 40, at: 1_900_000_000_000, say: (i) => ({ person: i === 1 ? "about the otter" : undefined, agent: i % 2 ? `an otter, ${i}` : undefined, calls: 10, output: "otter ".repeat(300) }) });
    for (let i = 0; i < 40; i++) synthChat(d, { id: chatId(100 + i), title: `c${i}`, turns: 12, at: 1_800_000_000_000 + i, say: () => ({ agent: "otter ".repeat(200), output: "otter" }) });
  });
  await x.start();
  const r = await x.find("otter"), of = (f) => r.hits.filter((h) => h.conversation === A && f(h)).length;
  ok(of((h) => h.field === "text") === CHAT_WORDS && of((h) => h.field !== "text") <= CHAT_TOOLS && r.cut.includes(A) && r.more, "of one conversation, so many messages and few tool calls, and it's said there are more", { words: of((h) => h.field === "text"), tools: of((h) => h.field !== "text") });
  ok(r.hits.length === MAX_HITS && JSON.stringify(r).length < 200_000 && new Set(r.hits.map((h) => h.conversation)).size > 10, "in all, at most 300, of many conversations", { n: r.hits.length, bytes: JSON.stringify(r).length });
  ok(r.hits.every((h) => h.snippet.text.length < 200), "each snippet short");
  const all = await x.find("otter", { conversation: A, max: 50 });
  ok(all.hits.length === 50 && all.more, "in one conversation: as many as asked for, and that there are more");
  const [r1, r2] = await Promise.all([x.I.search({ query: "zz" }, "conn"), x.I.search({ query: "otter" }, "conn")]);
  ok(r1.hits.length === 0 && r2.hits.length === MAX_HITS, "a newer search of the same connection's isn't held up by the last");
  x.I.stop();
}

// ---- killed half way, and started again
{
  const x = world((d) => { for (let i = 1; i <= 12; i++) synthChat(d, { id: chatId(i), title: `k${i}`, turns: 120, say: () => ({ calls: 4 }) }); });
  let kills = 0;
  for (let i = 0; i < 4; i++) {
    const p = spawnTracked(process.execPath, [import.meta.filename, "child", x.chats, x.idx], { stdio: ["ignore", "pipe", "inherit"] });
    await new Promise((r) => p.stdout.once("data", r));
    await new Promise((r) => setTimeout(r, 120 + 90 * i));
    const gone = new Promise((r) => p.on("exit", r));
    p.kill("SIGKILL");
    await gone; kills++;
  }
  const half = x.rows().length;
  await x.start();
  x.I.stop();
  const after = x.rows();
  const y = world(() => {});
  y.logs = x.logs;
  await y.start();
  y.I.stop();
  ok(half > 0 && half < after.length, `killed ${kills} times on its way: what was in stays in`, { half, all: after.length });
  ok(JSON.stringify(after) === JSON.stringify(y.rows()), "…then all of it is, each text once, as in one made at once", { after: after.length, fresh: y.rows().length });
  await y.start();
  ok((await y.find("Question 7:")).hits.length > 10 && !y.said.length, "opened again with nothing new: as it was", y.said);

  // ---- damaged
  y.I.stop();
  const f = join(y.idx, "index.db");
  writeFileSync(f, "not a database at all, just some text ".repeat(100));
  await y.start();
  ok((await y.find("Question 7:")).hits.length > 10 && /made again/.test(y.said.join()), "its file overwritten: made again from the logs", y.said);
  y.I.stop();
  const fd = openSync(f, "r+"), junk = Buffer.alloc(4096, 0xa5), size = statSync(f).size;
  for (let at = 8192; at < size; at += 4096 * 2) writeSync(fd, junk, 0, 4096, at);
  closeSync(fd);
  y.said.length = 0;
  await y.start();
  let r = null;
  for (let i = 0; i < 100 && !(r?.hits.length > 10); i++) { r = await y.find("Question 7:").catch((e) => ({ hits: [], e: e.message })); await new Promise((f) => setTimeout(f, 100)); }
  ok(r.hits.length > 10, "damaged inside, found so as it's searched: made again too", { r, said: y.said });
  y.I.stop();
  const db = new Database(f); db.run("PRAGMA user_version = 99"); db.close();
  await y.start();
  ok((await y.find("Question 7:")).hits.length > 10, "another version's: made again");

  // ---- removed, now and while the index was closed; a log shorter than what was read of it
  const first = chatId(1), second = chatId(2), third = chatId(3), has = async (id) => (await y.find("Question", { conversation: id })).hits.length;
  const n1 = await has(first), n2 = await has(second);
  y.logs.delete(first);
  y.I.removed(first);
  ok(n1 === 120 && n2 === 120 && (await has(first)) === 0 && (await y.find("Question")).hits.every((h) => h.conversation !== first), "a conversation removed: found no more from then on");
  y.I.stop();
  ok(!y.rows().some((x) => x.id === first), "…and not after a stop right then");
  y.logs.delete(second);
  const dir = join(y.chats, "short");
  const short = new ConversationLog(dir, { id: third, title: "", agent: "claude", created: 1, updated: 1, log: 1, session: randomUUID(), started: false });
  short.append("chat.message", { id: "s1", author: "person", text: "only this platypus" });
  y.logs.set(third, short);
  await y.start();
  ok((await has(second)) === 0 && (await has(third)) === 0 && (await y.find("platypus")).hits.length === 1, "one removed while it was closed, and one whose log is another now: as the logs are");
  const left = () => { const d = new Database(f, { readonly: true }); try { return d.query("SELECT COUNT(*) n FROM chats WHERE gone = 1").get().n + d.query("SELECT COUNT(*) n FROM texts WHERE chat NOT IN (SELECT n FROM chats)").get().n; } finally { d.close(); } };
  let gone = 1;
  for (let i = 0; i < 200 && gone; i++) { await new Promise((r) => setTimeout(r, 100)); y.I.stop(); gone = left(); if (gone) await y.start(); }
  ok(gone === 0, "their texts are deleted from the file too", gone);
}

// ---- its folder can't be written: the conversations go on, and searching says why it can't
{
  const x = world((d) => synthChat(d, { id: A, title: "ro", turns: 2 }));
  writeFileSync(x.idx, "a file where its folder goes");
  void x.start();
  ok(!!x.I.problem && !x.I.ready, "no index: it says so", x.I.problem);
  x.logs.get(A).append("chat.message", { id: "z", author: "person", text: "still logged" });
  ok(x.logs.get(A).after(0, 1e6).at(-1).params.text === "still logged" && (await x.find("still").catch((e) => e)) instanceof Error, "…and the log goes on");
  x.I.stop();
}
w.I.stop();

// ---- the verb, on the assembled host
{
  const STUBS = new URL("./stubs/", import.meta.url).pathname;
  process.env.STUB_LOG = join(home, "stub.log");
  const dir = join(home, "state");
  synthChat(join(dir, "chats"), { id: C, title: "far back", turns: 60, say: (i) => (i === 3 ? { person: "the quokka question" } : {}) });
  let verbs = null;
  const register = VerbTable.prototype.register;
  VerbTable.prototype.register = function (v) { verbs = this; return register.call(this, v); };
  const H = startHost({ dir, name: "t", home, work: join(home, "work"), site: "http://x", port: 0, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
  const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
  const { client } = await pairedClient({ ...at, device: newDevice() }, { code: H.transport.pairing().code });
  const search = async (p) => { for (let i = 0; i < 100; i++) { const r = await client.call("chat.search", p); if (r.error || !r.result.reading) return r; await new Promise((f) => setTimeout(f, 50)); } };
  const r = await search({ query: "quokka" });
  ok(r.result?.hits.length === 1 && r.result.hits[0].conversation === C && r.result.hits[0].entry === "p3", "chat.search: a message far back in a conversation", r);
  const id = (await client.call("chat.create", { agent: "claude" })).result.conversation.id;
  await client.call("chat.send", { conversation: id, id: "q1", text: "tell me of the axolotl" });
  ok(await until(async () => (await client.call("chat.search", { query: "axolotl" })).result?.hits.length === 2, 10_000), "what's said now, and the agent's answer to it");
  const bad = {};
  for (const [n, p] of Object.entries({ none: {}, blank: { query: " " }, number: { query: 5 }, long: { query: "x".repeat(501) }, max: { query: "abc", max: 1e9 }, conv: { query: "abc", conversation: "../../etc" }, flag: { query: "abc", matchCase: "yes" } })) bad[n] = (await client.call("chat.search", p)).error?.code;
  ok(Object.values(bad).every((c) => c === -32602), "what isn't a search is refused", bad);
  ok((await client.call("chat.search", { query: "abc", conversation: chatId(999) })).error?.code === -32602, "…and one in no conversation");
  const stranger = await pairedClient({ ...at, device: newDevice() }, {});
  const sr = await stranger.client?.call("chat.search", { query: "quokka" }, 1500);
  ok(!sr?.result, "one that isn't paired gets nothing", sr);
  ok((await verbs.call("chat.search", { query: "quokka" }, { peer: { kind: "host", id: "x" }, protocol: 1, signal: new AbortController().signal })).error?.code === -32003, "nor does a peer host");
  ok(!H.tools.names().some((n) => /chat[._]?find|chat\.search/.test(n)), "no agent has it as a tool");
  const t = await H.tools.call(id, "chat_search", { query: "quokka" });
  ok(t.text.includes(`id ${C}`) && t.text.includes("> the quokka question"), "an agent's own chat_search finds it too, quoted", t.text);
  await client.call("chat.remove", { conversation: C });
  ok((await client.call("chat.search", { query: "quokka" })).result.hits.length === 0 && !(await H.tools.call(id, "chat_search", { query: "quokka question" })).text.includes(C), "removed: found no more, by either");
  client.close();
  H.stop();
  ok(existsSync(join(dir, "search", "index.db")) && ownEntries(dir).other.length === 0, "its file is one uninstall knows for the host's", ownEntries(dir).other);
}
done();
