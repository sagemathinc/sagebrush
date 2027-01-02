// The search index of the host's conversations (host/src/chats/search-index.ts) and its verb, chat.search: made from the
// logs, kept as events are logged, brought up to date after a kill, made again when damaged; a removed conversation found
// no more; the query is data, whatever is in it; tool calls never crowd out messages; everything it answers is bounded;
// the person's paired clients only.
//   bun host/test/test-chat-search.mjs
// ci: checks.1 order=67 runner=bun
import "../../web/own-home.mjs";
import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { ConversationLog } from "../src/chats/log.ts";
import { CHAT_TOOLS, CHAT_WORDS, ChatIndex, MAX_HITS, trigrams } from "../src/chats/search-index.ts";
import { startHost } from "../src/main.ts";
import { openXchat } from "../src/xchat/xchat.ts";
import { VerbTable } from "../src/verbs.ts";
import { ownEntries } from "../src/release/own.ts";
import { partKey } from "../../web/workspace/message-link.ts";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";
import { newDevice, pairedClient } from "./client.mjs";
import { chatId, synthChat } from "./synth-chats.mjs";

// (the child that's killed half way: it makes the index of the conversations it's given, and is killed as it reads a log
//  for the nth time, so at the same point on any machine)
if (process.argv[2] === "child") {
  const [, , , dir, idx, nth] = process.argv, logs = open(dir);
  let reads = 0;
  const read = () => { if (++reads === Number(nth)) process.kill(process.pid, "SIGKILL"); };
  const I = new ChatIndex({ dir: idx, ids: () => [...logs.keys()], get: (id) => { const l = logs.get(id); return l ? { get last() { return l.last; }, get meta() { return l.meta; }, after: (...a) => (read(), l.after(...a)), pick: (...a) => (read(), l.pick(...a)) } : null; } });
  await until(() => I.idle, 60_000);
  console.log(reads);
  process.exit(0);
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
  /** …and everything it has to do is done */
  w.quiet = () => until(() => w.I.idle, 20_000, 10);
  w.find = (query, o = {}) => w.I.search({ query, ...o });
  // (an agent's search, through the index or by reading every text)
  w.agents = (query, me = [...w.logs.keys()][0], by = () => w.I) => {
    const x = openXchat({ dir: join(home, "x"), chats: { get: (id) => w.logs.get(id) ?? null, titleOf: (id) => w.logs.get(id)?.meta.title ?? "", list: () => [...w.logs.values()].map((l) => l.meta), isRunning: () => false }, ...(by ? { index: by } : {}) });
    return x.search(me, query);
  };
  w.turn = (id, turn, event) => w.logs.get(id).append("turn.event", { turn_id: turn, agent: "claude", event });
  w.rows = () => { const db = new Database(join(idx, "index.db"), { readonly: true }); try { return db.query("SELECT c.id, d.seq, d.kind, d.by, u.entry, u.key, u.spans, u.stale, d.text FROM docs d JOIN units u ON u.n = d.unit JOIN chats c ON c.n = u.chat WHERE c.gone = 0 ORDER BY 1, 2, 3, 4, 5, 6").all(); } finally { db.close(); } };
  return w;
};
/** A conversation to log events into. */
const empty = (dir, id = A) => new ConversationLog(join(dir, id), { id, title: id, agent: "claude", created: 1, updated: 1, log: 1, session: randomUUID(), started: true });
const blank = (...ids) => { const w = world(() => {}); for (const id of ids.length ? ids : [A]) w.logs.set(id, empty(w.chats, id)); return w; };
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
  w.turn(B, "tl", { type: "tool_call_finished", call: "k1", status: "ok", duration_ms: 1, body: `${"a".repeat(40_000)}middlemost${"b".repeat(90_000)}tailmost` });
  ok((await w.find("zebra")).hits[0]?.field === "summary" && (await w.find("tailmost")).hits.length === 1 && (await w.find("middlemost")).hits.length === 1, "a tool call: its line, and all of its body");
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

// ---- where a message is: just said, and once its texts are in the file; one sent again, where it is now
{
  const p = blank(), log = () => p.logs.get(A), say = (id, text) => log().append("chat.message", { id, author: "person", text });
  await p.start();
  say("p1", "first"); say("p2", "taken back"); say("p2", "sent again"); p.turn(A, "t1", { type: "turn_started" });
  for (const m of ["a", "b"]) for (const text of [`said ${m}`, " and more"]) p.turn(A, "t1", { type: "text_delta", message: m, revision: 0, text });
  const last = log().last, seqs = [1, last - 5, last - 4, last - 3, last - 1], places = () => [p.I.seqOf(A, "p1"), p.I.seqOf(A, "p2"), p.I.seqOf(A, "t1"), ...["a", "b"].map((m) => p.I.seqOf(A, "t1", partKey(m)))];
  const now = places();
  p.turn(A, "t1", { type: "turn_finished", outcome: "completed" });
  await p.quiet(); p.I.stop(); await p.start(); await p.quiet();
  const kept = places();
  ok(JSON.stringify(now) === JSON.stringify(seqs) && JSON.stringify(kept) === JSON.stringify(seqs), "where a message is, as it's said and after a start: one sent again is where it was sent last", { seqs, now, kept });
  p.I.removed(A);
  ok(p.I.seqOf(A, "p1") === null, "…and nowhere once its conversation is removed");
  p.I.stop();
}

// ---- killed half way, and started again
{
  const x = world((d) => { for (let i = 1; i <= 12; i++) synthChat(d, { id: chatId(i), title: `k${i}`, turns: 120, say: () => ({ calls: 4 }) }); });
  // (each at another read; a whole run has 60 of them, so none of these comes to its end)
  const ends = [], sizes = [];
  for (const nth of [9, 10, 11, 12]) {
    const p = spawnTracked(process.execPath, [import.meta.filename, "child", x.chats, x.idx, String(nth)], { stdio: ["ignore", "inherit", "inherit"] });
    ends.push(await new Promise((r) => p.on("exit", (code, signal) => r(signal ?? code))));
    sizes.push(x.rows().length);
  }
  // (opened only: it's given no log to go on with)
  new ChatIndex({ dir: x.idx, ids: () => [...x.logs.keys()], get: () => null, log: (t) => x.said.push(t) }).stop();
  const opened = x.rows().length;
  await x.start(); await x.quiet();
  x.I.stop();
  const after = x.rows();
  const y = world(() => {});
  y.logs = x.logs;
  await y.start(); await y.quiet();
  y.I.stop();
  ok(ends.every((e) => e === "SIGKILL") && sizes[0] > 0 && sizes.every((n, i) => n >= (sizes[i - 1] ?? 0) && n < after.length), `killed ${ends.length} times on its way: what was in stays in`, { ends, sizes, all: after.length });
  ok(opened === sizes.at(-1) && !x.said.length, "…and is there as it's opened again, before anything is read anew", { opened, sizes, said: x.said });
  ok(JSON.stringify(after) === JSON.stringify(y.rows()), "…then all of it is, each text once, as in one made at once", { after: after.length, fresh: y.rows().length });
  await y.start();
  ok((await y.find("Question 7:")).hits.length > 10 && !y.said.length, "opened again with nothing new: as it was", y.said);

  // ---- killed with texts to be written again: those not in yet, as a turn goes on in the next part of the log; and one
  //      that was in, of a call that ends long after another began
  const long = (i, turn_id = `t${i}`, ev = (event) => ["turn.event", { turn_id, agent: "claude", event }], call = (call, o) => ev({ type: "tool_call_finished", call, status: "ok", duration_ms: 1, ...o })) => [
    ["chat.message", { id: `p${i}`, author: "person", text: "go", turn_id }], ev({ type: "turn_started" }),
    ...["a", "b"].map((c) => ev({ type: "tool_call_started", call: c, tool: "terminal", name: "Bash", summary: `run ${c}` })),
    ...Array.from({ length: 496 }, (_, n) => ev({ type: "tool_output", call: "b", text: `line ${n}\n` })),
    call("b", { body: "done" }), call("a", { body: "x".repeat(135_000) + "tailword" }), ev({ type: "turn_finished", outcome: "completed" }),
  ];
  for (const [what, make, nth, had] of [
    ["not in yet", { turns: 3, say: (i) => ({ calls: 4, ...(i === 2 ? { person: "x".repeat(1_048_600) } : {}) }) }, 2, false],
    ["that were in", { turns: 1, events: long }, 3, true],
  ]) {
    const big = world((d) => synthChat(d, { id: A, title: "long", ...make }));
    const p = spawnTracked(process.execPath, [import.meta.filename, "child", big.chats, big.idx, String(nth)], { stdio: ["ignore", "inherit", "inherit"] });
    const end = await new Promise((r) => p.on("exit", (code, signal) => r(signal ?? code)));
    const torn = new Database(join(big.idx, "index.db"), { readonly: true }), n = (sql) => torn.query(sql).get().n;
    const stale = n("SELECT count(*) AS n FROM units WHERE stale = 1"), docs = n("SELECT count(*) AS n FROM docs WHERE unit IN (SELECT n FROM units WHERE stale = 1)");
    torn.close();
    await big.start(); await big.quiet(); big.I.stop();
    const z = world(() => {});
    z.logs = big.logs;
    await z.start(); await z.quiet(); z.I.stop();
    ok(end === "SIGKILL" && stale > 0 && docs > 0 === had && JSON.stringify(big.rows()) === JSON.stringify(z.rows()), `killed with texts ${what}, to be written again: they are, as in one made at once`, { end, stale, docs, rows: big.rows().length, fresh: z.rows().length });
  }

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
  ok((await y.find("Question 7:")).hits.length > 10 && /is another version's: it's made again/.test(y.said.join()) && !/another version's.*can't be read/.test(y.said.join()), "another version's: made again, and that's what is said", y.said);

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
  const left = () => { const d = new Database(f, { readonly: true }); try { return d.query("SELECT COUNT(*) n FROM chats WHERE gone = 1").get().n + d.query("SELECT COUNT(*) n FROM units WHERE chat NOT IN (SELECT n FROM chats)").get().n + d.query("SELECT COUNT(*) n FROM docs WHERE unit NOT IN (SELECT n FROM units)").get().n; } finally { d.close(); } };
  let gone = 1;
  for (let i = 0; i < 200 && gone; i++) { await new Promise((r) => setTimeout(r, 100)); y.I.stop(); gone = left(); if (gone) await y.start(); }
  ok(gone === 0, "their texts are deleted from the file too", gone);
}

// ---- as the page has it: a conversation's texts as they are now, wherever the index stopped and began again
{
  const said = (r) => r.hits.map((h) => `${h.field} ${h.key ?? h.entry}`).join(), KEY = `sk-ant-${"Ab1".repeat(12)}`;
  const x = blank(), n = async (q, o) => (await x.find(q, o)).hits.length, tick = (k, call = "quiet") => { for (let i = 0; i < k; i++) x.turn(A, "t1", { type: "tool_output", call, text: "." }); };
  const call = (id, summary, tool = "terminal") => x.turn(A, "t1", { type: "tool_call_started", call: id, tool, name: tool === "terminal" ? "Bash" : "Wrote", summary });
  const over = (id, o = {}) => x.turn(A, "t1", { type: "tool_call_finished", call: id, status: "ok", duration_ms: 1, ...o });
  const write = (id, text, revision = 1) => { x.turn(A, "t1", { type: "message_revised", message: id, revision }); x.turn(A, "t1", { type: "text_delta", message: id, revision, text }); };
  const tell = (id, text, o = {}) => x.logs.get(A).append("chat.message", { id, author: "person", text, ...o });
  await x.start();
  x.turn(A, "t1", { type: "turn_started" });

  call("c1", "slow one");
  for (let i = 0; i < 249; i++) { call(`o${i}`, `other ${i}`); over(`o${i}`, { body: "nothing" }); }
  await x.quiet(); x.I.stop();
  over("c1", { body: "a discovery" });
  await x.start();
  ok(said(await x.find("discovery")) === "body c1", "a call that ended while the index was closed, begun long before: its output is found");

  call("c2", "loading the vegetables"); tick(230); over("c2", { summary: "finished asparagus" }); await x.quiet();
  ok(await n("asparagus") === 1 && await n("loading the") === 0 && (await x.agents("asparagus")).includes("> Bash: finished asparagus") && !(await x.agents("loading the")).includes("Bash"), "a call's line is its last one");
  write("m1", "a tulip draft"); tick(230); write("m1", "a tulip final", 2); await x.quiet();
  ok(await n("tulip draft") === 0 && await n("tulip final") === 1 && !(await x.agents("tulip")).includes("draft"), "a message said anew: not as it was, for either search");
  write("m2", `${"x".repeat(200_000)}albatross`); tick(230); await x.quiet();
  ok(await n("albatross") === 1 && (await x.agents("albatross")).includes("xalbatross"), "a very long answer, to its end");
  call("c3", "notes.md", "write"); over("c3", { status: "error", summary: "notes.md → permission denied" }); await x.quiet();
  ok((await x.agents("(failed)")).includes("permission denied (failed)"), "an agent finds a failed call by its being failed");
  write("m3", "the report draft"); write("m4", "the report final");
  ok((await x.find("the report", { max: 1 })).hits[0]?.key === "m4", "the newest first, also of two in the same moment");
  tell("u1", "აბგ and ᎠᎡᎢ and σίσυφος");
  ok(await n("ᲐᲑᲒ") === 1 && await n("ꭰꭱꭲ") === 1 && await n("ΣΊΣΥΦΟΣ") === 1 && (await x.agents("ᲐᲑᲒ")).includes("აბგ"), "any case in any script");
  tell("u2", "hello world"); tell("u3", "hello\0world"); await x.quiet();
  ok(said(await x.find("hello world")) === "text u2" && said(await x.find("hello\0world")) === "text u3" && (await x.agents("hello\0world")).includes("helloworld"), "a NUL isn't a space");

  write("m5", "kiwi rain");
  tell("s1", "a steer", { steer: true }); x.logs.get(A).append("chat.receipt", { id: "s1", state: "delivered" });
  x.turn(A, "t1", { type: "text_delta", message: "m5", revision: 1, text: "bow kiwi" }); await x.quiet();
  const kiwi = await x.find("kiwi", { conversation: A });
  ok(kiwi.hits.length === 2 && kiwi.hits[1].piece === 1 && await n("rainbow") === 0, "a message the person steered into: its two parts, apart", kiwi.hits);
  write("m6", "before");
  tell("woken", "sensor reading", { author: "host", steer: true });
  await x.quiet(); x.I.stop(); await x.start();
  x.logs.get(A).append("chat.receipt", { id: "woken", state: "delivered", turn_id: "t1" });
  x.turn(A, "t1", { type: "text_delta", message: "m6", revision: 1, text: " afterneedle" }); await x.quiet();
  const after = () => x.find("afterneedle", { conversation: A });
  const streamed = await after();
  ok(streamed.hits[0]?.piece === 1 && await n("before afterneedle") === 0 && await n("sensor reading") === 0, "a wake splits a reply where it was delivered and stays out of search", streamed.hits);
  write("m6", "before afterneedle", 2); await x.quiet();
  const revised = await after();
  ok(revised.hits[0]?.piece === 1 && await n("before afterneedle") === 1, "the whole revision is in the part after the wake", revised.hits);
  call("c4", "cat lemons.md"); over("c4", { body: "lemons.md is here" }); await x.quiet();
  ok(said(await x.find("lemons.md", { conversation: A })) === "summary c4,body c4", "a call's line, then its body, as in the chat");
  tell("d1", "a dropped pelican"); await x.quiet(); tell("d1", "a dropped heron"); await x.quiet();
  call("c5", "ls pelican"); over("c5", { body: "pelican.txt" }); await x.quiet(); call("c5", "ls heron"); over("c5", { body: "heron.txt" }); await x.quiet();
  ok(await n("pelican") === 0 && await n("heron") === 3, "a message sent again, and a call tried again: as they are now");
  // (taken back: before its texts are in the index, and after; by a host that was closed meanwhile; and in the log again)
  const back = (id) => x.logs.get(A).append("chat.receipt", { id, state: "dropped", reason: "withdrawn" }), none = async (q) => await n(q) === 0 && (await x.agents(q)).includes("nothing found") && (await x.agents(q, A, null)).includes("nothing found");
  tell("w1", "oops zebracorn"); const seen = await n("zebracorn"); back("w1"); const at0 = await none("zebracorn"); await x.quiet();
  tell("w2", "oops unihorse"); await x.quiet(); tell("w2", "oops unihorse once more"); await x.quiet(); back("w2");
  ok(seen === 1 && at0 && await none("unihorse"), "a message taken back: not found from then on, by the person or an agent");
  await x.quiet(); const later = await none("zebracorn") && await none("unihorse");
  tell("w3", "oops griffalo"); await x.quiet(); x.I.stop();
  ok(later && x.rows().some((r) => /griffalo/.test(r.text)) && !x.rows().some((r) => /zebracorn|unihorse/.test(r.text)), "…and its text isn't in the index");
  back("w3"); await x.start();
  ok(await none("griffalo"), "…one taken back while the index was closed, too");
  tell("w3", "a new griffalump"); await x.quiet();
  ok(await none("griffalo") && await n("griffalump") === 1 && (await x.agents("griffalump")).includes("griffalump"), "…the same one said again: as it is now");
  call("c6", "stream"); for (let i = 0; i < 204; i++) x.turn(A, "t1", { type: "tool_output", call: "c6", text: "." }); x.turn(A, "t1", { type: "tool_output", call: "c6", text: "streamend" }); over("c6"); await x.quiet();
  ok(await n("streamend") === 1, "output that came in many pieces");
  call("c7", "long"); over("c7", { body: `${"b".repeat(4200)}dragonfruit${"b".repeat(9000)}` }); call("c8", "a's"); over("c8", { body: "a".repeat(8050) }); await x.quiet();
  ok(await n("dragonfruit") === 1 && await n("…") === 0, "all of a long body, and nothing that isn't in it");

  // (a result of another kind than text)
  for (const [i, body] of [7, true, ["papaya"], { a: "papaya" }, { toString: 1 }].entries()) { call(`odd${i}`, `odd ${i}`); over(`odd${i}`, { body }); }
  call("odd9", "odd 9"); over("odd9", { diff: { path: { toString: 1 }, before: "", after: "" } });
  tell("odd", "after the papaya"); await x.quiet();
  ok(!x.I.problem && x.I.ready && await n("after the papaya") === 1 && await n("papaya") === 3 && await n("odd 3") === 1, "a tool's result that isn't text, and one that can't be read as one: everything else is found", x.said);

  // (the index holds the redacted text: whole first, then in parts)
  for (const [id, at] of [["k1", 5990], ["k2", 31_985], ["k3", 30_990]]) { call(id, id); over(id, { body: `${"c".repeat(at)} ${KEY} the ${id} end${"c".repeat(3000)}` }); }
  write("k4", KEY.slice(0, 20)); x.turn(A, "t1", { type: "text_delta", message: "k4", revision: 1, text: `${KEY.slice(20)} was it` }); await x.quiet();
  const parts = []; for (let i = 0; i + 6 <= KEY.length; i++) parts.push(await n(KEY.slice(i, i + 6)));
  ok(parts.every((k) => k === 0) && await n("[key] the k") === 3 && await n("[key] was it") === 1, "no part of a credential, wherever a long text is cut", parts);
  x.I.stop();
  ok(!x.rows().some((r) => r.text.includes(KEY.slice(0, 12))) && !readFileSync(join(x.idx, "index.db")).includes(KEY.slice(0, 12)), "…nor in its file");
}

// ---- an agent finds a text by what chat_read shows of it
{
  const x = blank(), KEY = `sk-ant-${"Ab1".repeat(12)}`, tell = (id, text) => x.logs.get(A).append("chat.message", { id, author: "person", text });
  await x.start();
  const inside = `${KEY.slice(0, 12)}\u200b${KEY.slice(12)}`, tail = `${KEY}\u200bplum`;
  tell("i1", `the lychee ${inside}`); tell("i2", `the lychee ${tail}`); tell("i3", "the \u{1f469}\u200d\u{1f680} lychee"); await x.quiet();
  for (const by of [() => x.I, null]) {
    const got = await x.agents("lychee", A, by), none = [await x.agents(KEY.slice(0, 10), A, by), await x.agents("plum", A, by)], astro = await x.agents("\u{1f469}\u200d\u{1f680} lychee", A, by);
    ok(got.split("the lychee [key]\n").length + (got.endsWith("the lychee [key]") ? 1 : 0) === 3 && none.every((r) => r.includes("(nothing found)")) && astro.includes("\u{1f469}\u{1f680} lychee"), `an agent finds a text by what it would read of it, ${by ? "through the index" : "or by reading every chat"}`, { got, none, astro });
  }
  // (hidden characters in a word: it's found by the word that is read; and in the query too)
  tell("i4", "the blue\u200bberry\r\npie"); x.turn(A, "t9", { type: "turn_started" });
  x.turn(A, "t9", { type: "message_revised", message: "m1", revision: 1 }); x.turn(A, "t9", { type: "text_delta", message: "m1", revision: 1, text: "a goose\u00ad" }); x.turn(A, "t9", { type: "text_delta", message: "m1", revision: 1, text: "\u2060berry too" });
  x.turn(A, "t9", { type: "tool_call_started", call: "k1", tool: "terminal", name: "Bash", summary: "pick rasp\ufeffberry" });
  for (const state of ["as it's written", "done"]) {
    if (state === "done") x.turn(A, "t9", { type: "turn_finished", outcome: "completed" });
    await x.quiet();
    for (const by of [() => x.I, null]) {
      const got = []; for (const q of ["blueberry", "BLUE\u200bberry", "blueberry\npie", "gooseberry too", "raspberry"]) got.push(await x.agents(q, A, by));
      const none = await x.agents("\u200b\u200b\u200b", A, by);
      ok(got.slice(0, 3).every((r) => r.includes("> the blueberry\n> pie") && r.split("UTC:").length === 2) && got[3].includes("> a gooseberry too") && got[4].includes("pick raspberry") && none.includes("(nothing found)"), `a word with hidden characters in it, ${state}: found as it's read, once, ${by ? "through the index" : "or by reading every chat"}`, { got, none });
    }
  }
  ok((await x.find("blue\u200bberry")).hits.length === 1 && (await x.find("berry")).hits.length === 3, "…the person's own search has each text once, as the page has it", (await x.find("berry")).hits);
  x.I.stop();
}

// ---- searched while it reads, and as conversations go
{
  const x = blank(A); for (let i = 0; i < 105; i++) x.logs.get(A).append("chat.message", { id: `m${i}`, author: "person", text: "a".repeat(24_000) });
  await x.start(); await x.quiet(); x.I.stop();
  x.logs.set(B, empty(x.chats, B)); x.logs.get(B).append("chat.message", { id: "n1", author: "person", text: "just a word" });
  const ready = x.start(); let wrong = 0, asked = 0;
  for (let i = 0; i < 40; i++) { const r = await x.find("a", { wholeWord: true }); asked++; if (!r.hits.length && !r.more && !r.reading) wrong++; }
  await ready;
  ok(asked === 40 && !wrong && (await x.find("a", { wholeWord: true })).hits.length === 1, "while a conversation is being read in, an answer without it says so", wrong);
  // (removed: while it was closed, and as a search is on its way)
  x.logs.get(A).append("chat.message", { id: "z1", author: "person", text: "a secret garden" }); await x.quiet(); x.I.stop();
  const gone = x.logs.get(A); x.logs.delete(A);
  const again = x.start();
  ok((await x.find("garden")).hits.length === 0, "one removed while it was closed isn't found, however soon it's asked");
  await again; await x.quiet();
  x.I.stop(); x.logs.set(A, gone); await x.start(); await x.quiet();
  const going = x.find("a ", {}), late = x.agents("aa", B); x.logs.delete(A); x.I.removed(A);
  ok((await going).hits.every((h) => h.conversation !== A) && !(await late).includes("aaa"), "nor one removed while the search is on its way");
  x.I.stop();
}

// ---- a search keeps to its time, and to its turn
{
  const x = blank(A, B); for (let i = 0; i < 480; i++) x.logs.get(i % 2 ? A : B).append("chat.message", { id: `m${i}`, author: "person", text: "a".repeat(64_000) });
  await x.start(); await x.quiet();
  const clock = performance.now.bind(performance); let held = 0, last = clock(); const beat = setInterval(() => { const t = clock(); held = Math.max(held, t - last); last = t; }, 1);
  // (the search's clock runs ten times as fast, so that its time is over before it is through on any machine)
  const t = clock(); performance.now = () => t + (clock() - t) * 10;
  let r; try { r = await x.find("a", { wholeWord: true }); } finally { performance.now = clock; }
  const took = clock() - t;
  ok(took < 2000 && held < 500 && r.more && !r.hits.length, "one that finds nothing in very long texts ends on time, says it isn't all, and lets the host do its other work", { took, held, more: r.more });
  clearInterval(beat); x.I.stop();
}
{
  const x = blank(A, B); x.logs.get(A).append("chat.message", { id: "m", author: "person", text: "a marmot" }); await x.start();
  let now = 0, most = 0; const slow = { texts: async (...a) => { most = Math.max(most, ++now); await new Promise((f) => setTimeout(f, 5)); now--; return x.I.texts(...a); } };
  const chats = { get: (id) => x.logs.get(id) ?? null, titleOf: (id) => x.logs.get(id)?.meta.title ?? "", list: () => [...x.logs.values()].map((l) => l.meta), isRunning: () => false }, X = openXchat({ dir: join(home, "x"), chats, index: () => slow });
  const all = await Promise.all(Array.from({ length: 20 }, () => X.search(A, "marmot"))), found = all.filter((t) => t.includes("a marmot")).length;
  ok(most === 1 && found >= 5 && all.every((t) => t.includes("a marmot") || /wait for/.test(t)) && (await X.search(A, "marmot")).includes("a marmot"), "an agent's searches: one at a time, the ones beyond a few refused, and then it can search again", { most, found });
  let open; const gate = new Promise((f) => { open = f; }), Y = openXchat({ dir: join(home, "x"), chats, index: () => ({ texts: async (q, ...a) => { if (q === "slow one") await gate; return x.I.texts(q, ...a); } }) });
  const mine = Y.search(A, "slow one"), theirs = await Y.search(B, "marmot"); open();
  ok(theirs.includes("a marmot") && (await mine).includes("nothing found"), "…another chat's agent isn't kept waiting by it");
  // (its texts aren't in yet: every chat is read instead, a piece at a time)
  ok((await x.agents("marmot", A, () => null)).includes("a marmot"), "while there's no index: found by reading the chats");
  x.I.stop();
}

// ---- a line of a log that can't be read: the others are searched. A log that can't be read at all: left out, and said
{
  const x = world((d) => { for (const id of [A, B, C]) synthChat(d, { id, title: id, turns: 120, say: (i) => (i === 100 ? { person: "where the badger is" } : {}) }); });
  const chunk = (id, k) => { const d = join(x.chats, id, "chunks"); return join(d, readdirSync(d).sort()[k]); };
  const f = chunk(A, 0), text = readFileSync(f, "utf8"), lines = text.split("\n"); lines[200] = lines[200].slice(0, 40); writeFileSync(f, lines.join("\n"));
  rmSync(chunk(B, 0));
  await x.start(); await x.quiet();
  const r = await x.find("badger"), one = await x.find("badger", { conversation: C }), lost = JSON.stringify([...(r.unread ?? [])].sort());
  ok(!x.I.problem && x.I.ready && r.hits.map((h) => h.conversation).sort().join() === [A, C].sort().join() && lost === JSON.stringify([B]) && !one.unread, "a line cut short in one: what follows it is found; a part that goes while it's open in another: that one is named", { r, said: x.said });
  const [a, b] = [await x.agents("badger", C), await x.agents("badger", C, null)];
  ok(a.includes("badger is") && b.includes("badger is") && /1 chat couldn't be read/.test(a) && /1 chat couldn't be read/.test(b), "…for an agent too, either way it's searched", { a, b });
  x.logs.get(A).append("chat.message", { id: "new", author: "person", text: "after the damage" });
  ok(x.logs.get(A).last > 0 && !x.I.problem, "…and the damaged one goes on");
  x.I.stop();
}

// ---- a log that has no events for some numbers: the others are found
for (const gone of [0, 1]) {
  const x = world((d) => { const l = empty(d); for (const t of ["an otter one", "two", "an otter three"]) { l.append("chat.message", { id: t.slice(-3), author: "person", text: t }); l.close(); } l.append("chat.message", { id: "end", author: "person", text: "an otter at the end" }); rmSync(l.chunks[gone].file); });
  await x.start(); await x.quiet();
  const r = await x.find("otter");
  x.logs.get(A).append("chat.message", { id: "new", author: "person", text: "a new otter" }); await x.quiet();
  const all = await x.find("otter");
  ok(r.hits.length === 3 - (gone === 0) && !r.unread && all.hits.length === r.hits.length + 1, `none in part ${gone + 1}: the others are found, and what comes after`, { r, all, said: x.said });
  x.I.stop();
}

// ---- a log whose last line can't be read: its number stays free, and what comes after is found
{
  const x = world((d) => { const l = empty(d); for (const t of ["an otter one", "an otter two"]) l.append("chat.message", { id: t.slice(-3), author: "person", text: t }); const f = join(l.dir, "live.jsonl"), s = readFileSync(f, "utf8").split("\n"); s[1] = s[1].slice(0, 30); writeFileSync(f, s.join("\n")); });
  await x.start(); await x.quiet();
  const r = await x.find("otter"), l = x.logs.get(A), e = l.append("chat.message", { id: "new", author: "person", text: "a new otter" }); await x.quiet();
  const all = await x.find("otter");
  ok(r.hits.length === 1 && !r.unread && x.I.ready && e.seq === 3 && all.hits.length === 2, "the last line of a log can't be read: the others are found, and what comes after", { r, all, seq: e.seq, said: x.said });
  x.I.stop();
}

// ---- its file: a version it doesn't know, tables or none; a disk that's nearly full
{
  const x = world((d) => synthChat(d, { id: A, title: "v", turns: 3 })), f = join(x.idx, "index.db");
  await x.start(); await x.quiet(); x.I.stop();
  const db = new Database(f); db.run("PRAGMA user_version = 0"); db.close();
  await x.start();
  ok(!x.I.problem && (await x.find("Question 2:")).hits.length === 1, "its version lost: made again", x.said);
  x.I.stop();
  const y = world((d) => synthChat(d, { id: A, title: "full", turns: 3 })), said = [];
  y.I = new ChatIndex({ dir: y.idx, ids: () => [...y.logs.keys()], get: (id) => y.logs.get(id) ?? null, log: (s) => said.push(s), room: () => 1e6 });
  ok(await until(() => y.I.problem, 5000) && /nearly full/.test(y.I.problem) && (await y.find("Question").catch((e) => e.message)) === y.I.problem, "no room for it: it says so, rather than leave things out", said);
  y.I.stop();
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
  const place = async (p) => (await client.call("chat.place", { conversation: C, ...p })), first = (await client.call("chat.events", { conversation: C, after: 0, max: 200 })).result.events;
  const began = (f) => first.find(f)?.seq, said = began((e) => e.method === "chat.message" && e.params.id === "p3"), told = began((e) => e.params.turn_id === "t3" && e.params.event?.type === "message_revised");
  const got = [await place({ entry: "p3" }), await place({ entry: "t3", part: partKey("m3") }), await place({ entry: "t3" })].map((x) => x.result?.seq);
  ok(said > 0 && got[0] === said && got[1] === told && got[2] > said && got[2] <= told, "chat.place: where the person's message, one of an agent's, and a turn began", { got, said, told });
  const nowhere = [await place({ entry: "p999" }), await place({ entry: "t3", part: "zzzzzzz" }), await place({ entry: "p3' OR 1=1 --" })];
  ok(nowhere.every((x) => x.result?.seq === null), "…null for one that isn't there, whatever the id is", nowhere);
  ok((await place({ entry: 5 })).error?.code === -32602 && (await place({ conversation: chatId(999), entry: "p3" })).error?.code === -32602, "…and refused for no id, or no conversation");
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
