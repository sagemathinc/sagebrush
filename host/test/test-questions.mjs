// An agent's questions to the person (host/src/chats/questions.ts, ask_person, chat.questions, chat.answer,
// chat.dismiss): asking never waits; each question stays open until its own answer is taken or it's dismissed, over
// other messages, new turns and a restart; an answer goes into the running turn, or starts one, quoting its question;
// one that never reached the agent leaves its question open; answered twice (two devices): one message.
//   bun host/test/test-questions.mjs
// ci: checks.1 order=66 runner=bun
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Chats } from "../src/chats/chats.ts";
import { askedOf, inShort, Questions } from "../src/chats/questions.ts";
import { steerReads } from "../src/agents/turn.ts";
import { registerChatTools } from "../src/tools/chat-tools.ts";
import { ToolTable } from "../src/tools/table.ts";
import { registerChatVerbs } from "../src/verbs/chat.ts";
import { VerbTable } from "../src/verbs.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("questions");
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_REQUESTS = join(home, "requests.log");
/** while this file is there, the reply of the stand-in for Claude Code to a message with its words in it stops after its first piece */
const HOLD = process.env.STUB_HOLD = join(home, "hold");
/** what the stand-in agent was given, each message in turn */
const given = () => (existsSync(process.env.STUB_REQUESTS) ? readFileSync(process.env.STUB_REQUESTS, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l).text) : []);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await sleep(25); } return !!f(); };
let lists = 0, broken = false;
const make = () => new Chats({
  dir: join(home, "chats"),
  claude: { cwd: join(home, "work"), bin: () => (broken ? "/no/such/claude" : join(STUBS, "claude")), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "x" },
  codex: { cwd: join(home, "work"), bin: () => join(STUBS, "codex"), overrides: [] },
  account: () => ({ id: "default", configDir: join(home, "codex-home") }),
  onList: () => { lists++; },
});
let C, tools, verbs;
const wire = () => { C = make(); tools = new ToolTable(); registerChatTools(tools, C); verbs = new VerbTable(); registerChatVerbs(verbs, C); };
const restart = () => { C.stopAll(); wire(); C.resume(); };
wire();
const verb = async (name, params) => { const r = await verbs.call(name, params, { peer: { kind: "browser", id: "x" }, protocol: 1, signal: new AbortController().signal }); return r.error ? { refused: r.error.message } : r.result; };
const ask = (chat, questions) => tools.call(chat, "ask_person", { questions });
const open = (chat) => C.openQuestions(chat).map((q) => q.id).join(" ");
const inList = (chat) => (C.list().find((c) => c.id === chat).questions ?? []).map((q) => q.id).join(" ");
/** what the log alone says: the open questions, and the dismissals the agent hasn't heard of */
const fromLog = (chat) => { const q = new Questions(); for (const e of C.get(chat).after(0, 1e9)) q.apply(e); for (const x of q.waiting()) q.lost(x); return JSON.stringify([q.open(), q.toTell([]).map((x) => x.id)]); };
let differed = null;
/** The turn over; and what the host holds is what a restart would read. */
const idle = async (chat) => {
  await until(() => !C.isRunning(chat));
  const q = C.questions.get(chat), live = JSON.stringify([q.open(), q.toTell([]).map((x) => x.id)]);
  if (live !== fromLog(chat)) differed ??= [chat, live, fromLog(chat)];
};
const evs = (chat, method) => C.get(chat).after(0, 1e9).filter((e) => e.method === method);

const m = C.create("claude", "asks"), id = m.id;
{
  // ---- asked, and what the person sees
  const before = lists;
  const r = await ask(id, [
    { question: "Which branch should the fix go to?", title: "Branch", options: [{ label: "main" }, { label: "release", description: "ships on Friday" }] },
    { question: "Shall I delete the old logs?" },
  ]);
  ok(!r.isError && /^Asked \(q1, q2\)\./.test(r.text) && /go on with everything/.test(r.text), "two questions in one call: asked at once, each with its id, and told to go on", r.text);
  ok(!C.isRunning(id) && given().length === 0 && lists > before, "asking starts no turn; the list is said to have changed");
  const q = (await verb("chat.questions", { conversation: id })).questions;
  ok(q.length === 2 && q[0].title === "Branch" && q[0].options[1].description === "ships on Friday" && q[0].at > 0 && q[1].text === "Shall I delete the old logs?" && !q[1].options, "chat.questions: both whole, in the order asked", q);
  const again = await ask(id, [{ question: "Shall I delete the old logs?" }]);
  ok(!again.isError && /still open: q2/.test(again.text) && open(id) === "q1 q2", "the same question again while it's open: the one already there", again.text);
}
{
  // ---- nothing but its own answer closes a question
  ok(C.send(id, { id: "m1", text: "by the way, hello" }) === "started" && open(id) === "q1 q2", "another message from the person: both still open");
  await idle(id);
  ok(open(id) === "q1 q2" && inList(id) === "q1 q2", "…also after its turn");
  C.send(id, { id: "a1", text: "from an agent", from: "helper" });
  await idle(id);
  restart();
  ok(open(id) === "q1 q2" && inList(id) === "q1 q2" && C.openQuestions(id)[0].options.length === 2, "…and after another agent's message, and a restart of the host");
}
{
  // ---- an answer starts a turn when none runs, and says which question it answers
  const r = await verb("chat.answer", { conversation: id, question: "q2", id: "ans2", text: "Yes, those before May." });
  ok(r.state === "started" && open(id) === "q1", "q2 answered: a turn starts with it, and only q2 is closed", r);
  await idle(id);
  ok(given().at(-1) === "[The person's answer to your question q2, \"Shall I delete the old logs?\"]\nYes, those before May.", "the agent is given the answer with the question it answers", given().at(-1));
  const e = evs(id, "chat.message").at(-1).params;
  ok(e.text === "Yes, those before May." && e.answers === "q2" && e.author === "person", "the log has the person's own words, and which question they answer", e);
  ok((await verb("chat.answer", { conversation: id, question: "q2", id: "ans2", text: "Yes, those before May." })).state === "duplicate", "the same answer sent again: a duplicate");
  const n = evs(id, "chat.message").length;
  ok((await verb("chat.answer", { conversation: id, question: "q2", id: "other", text: "No!" })).state === "closed" && evs(id, "chat.message").length === n, "answered on another device meanwhile: closed, and nothing is sent");
  ok((await verb("chat.answer", { conversation: id, question: "q9", id: "x9", text: "?" })).refused && (await verb("chat.answer", { conversation: id, question: "../q", id: "x9", text: "?" })).refused && (await verb("chat.answer", { conversation: id, question: "q1", id: "x9", text: "  " })).refused, "a question that never was, a malformed id, an empty answer: refused");
}
{
  // ---- into the running turn
  C.send(id, { id: "s1", text: "slow work" });
  await sleep(300);
  const r = await verb("chat.answer", { conversation: id, question: "q1", id: "ans1", text: "main" });
  ok(r.state === "delivered" && open(id) === "" && C.list().find((c) => c.id === id).questions === undefined, "an answer while a turn runs goes into it, and nothing waits for the person any more", r);
  await idle(id);
  restart();
  ok(open(id) === "" , "…also after a restart");
}
{
  // ---- dismissed: closed everywhere, no turn; the agent hears it with its next message, once
  await ask(id, [{ question: "Rename it?" }, { question: "Which\ncolour \"exactly\"?" }]);
  const n = given().length;
  ok((await verb("chat.dismiss", { conversation: id, question: "q3" })).dismissed === true && open(id) === "q4" && !C.isRunning(id) && given().length === n, "dismissed: closed, and no turn starts");
  ok((await verb("chat.dismiss", { conversation: id, question: "q3" })).dismissed === false && evs(id, "chat.dismiss").length === 1, "…dismissed again: nothing more");
  restart();
  C.send(id, { id: "m2", text: "go on" }); await idle(id);
  ok(/^go on\n\n\[The person closed your question q3, "Rename it\?", without an answer/.test(given().at(-1)), "the agent hears it with the next message, a restart between them", given().at(-1));
  C.send(id, { id: "m3", text: "and on" }); await idle(id);
  ok(given().at(-1) === "and on", "…once", given().at(-1));
  await verb("chat.dismiss", { conversation: id, question: "q4" });
  C.send(id, { id: "m3b", text: "/context" }); await idle(id);
  ok(given().at(-1) === "/context", "a command of the agent's own program goes as it is: the note waits for the next message", given().at(-1));
  C.send(id, { id: "s2", text: "slow again" }); await until(() => given().at(-1).startsWith("slow again"));
  // (commands sent meanwhile: into the turn as it is; or queued, each a turn of its own, in the order it all came)
  await ask(id, [{ question: "Which hat?" }]); await verb("chat.dismiss", { conversation: id, question: "q5" });
  ok(C.send(id, { id: "k0", text: " /context", steer: true, context: { v: 1 } }) === "delivered", "a command steered into a turn");
  const was = given().length;
  for (const [i, text] of ["and this", "this too", "/compact", "/model opus", "/etc/hosts is wrong"].entries()) C.send(id, { id: `k${i + 1}`, text });
  await until(() => given().length >= was + 5);
  await idle(id);
  const out = given().slice(-5);
  ok(out[0] === " /context" && /^and this\n\nthis too\n\n\[The person closed your question q5/.test(out[1]) && out[2] === "/compact" && out[3] === "/model opus" && out[4] === "/etc/hosts is wrong", "a command goes alone and as it is, steered or queued; the messages around it, and the note, in turns of their own", out);
  ok(evs(id, "chat.receipt").filter((e) => /^k[1-5]$/.test(e.params.id) && e.params.state === "started").map((e) => e.params.turn_id).filter((x, i, a) => a.indexOf(x) === i).length === 4, "…each with its receipt");
  restart();
  C.send(id, { id: "m4", text: "later" }); await idle(id);
  ok(given().find((x) => x.startsWith("slow again")).includes("Which colour 'exactly'?") && given().at(-1) === "later", "…and not again after a restart", given().slice(-2));
}
{
  // ---- the agent takes one back
  await ask(id, [{ question: "Is it raining?" }]);
  const w = await tools.call(id, "withdraw_question", { id: "q6" });
  ok(!w.isError && open(id) === "" && evs(id, "chat.dismiss").at(-1).params.by === "agent", "withdraw_question: no longer waits for the person", w.text);
  ok((await tools.call(id, "withdraw_question", { id: "q6" })).isError && (await tools.call(id, "withdraw_question", { id: "nope" })).isError, "…again, or an unknown id: an error that says so");
  C.send(id, { id: "m5", text: "plain" }); await idle(id);
  ok(given().at(-1) === "plain", "…and it isn't told of its own withdrawal");
}
{
  // ---- an answer that never reached the agent leaves its question open
  const k = C.create("codex", "queue").id;
  await ask(k, [{ question: "One?" }, { question: "Two?" }, { question: "Three?" }]);
  // (its file can't be written: the answer isn't taken)
  const dir = C.get(k).dir;
  chmodSync(join(dir, "live.jsonl"), 0o400);
  const r = await verb("chat.answer", { conversation: k, question: "q2", id: "b1", text: "yes" });
  chmodSync(join(dir, "live.jsonl"), 0o600);
  ok(r.refused && open(k) === "q1 q2 q3", "the log can't be written: refused, the question still open, in its place", r);
  // (its receipt can't be written: it waits for the turn, isn't taken, and the question is open again)
  C.send(k, { id: "s", text: "slow" }); await until(() => C.isRunning(k));
  const L = C.get(k), append = L.append.bind(L);
  L.append = (method, p, sync) => { if (method === "chat.receipt") throw new Error("no space"); return append(method, p, sync); };
  const r2 = await verb("chat.answer", { conversation: k, question: "q2", id: "b2", text: "yes" });
  L.append = append;
  ok(r2.refused && open(k) === "q1 q2 q3", "its receipt can't be written: not taken, the question open again", r2);
  C.interrupt(k); await idle(k);
}
{
  const k = C.create("claude", "dropped").id;
  C.send(k, { id: "s0", text: "hello" }); await idle(k); // (a whole turn first: the stand-in's session is there to go on with)
  await ask(k, [{ question: "One?" }, { question: "Two?" }]);
  C.send(k, { id: "s", text: "slow" }); await sleep(200);
  // (this turn takes no more steering, so an answer waits for the next)
  C.running.get(k).canSteer = () => false;
  ok((await verb("chat.answer", { conversation: k, question: "q1", id: "c1", text: "yes" })).state === "queued" && open(k) === "q2", "an answer the turn can't take waits, and its question is closed");
  C.interrupt(k);
  ok(open(k) === "q1 q2" && inList(k) === "q1 q2", "the person stops the turn, which drops it: its question is open again");
  await idle(k);
  C.send(k, { id: "s2", text: "slow" }); await sleep(200);
  C.running.get(k).canSteer = () => false;
  await verb("chat.answer", { conversation: k, question: "q1", id: "c1", text: "yes" });
  restart();
  ok(open(k) === "q2", "the host restarts before the agent had it: it goes on its way then", open(k));
  ok((await verb("chat.answer", { conversation: k, question: "q1", id: "c1", text: "yes" })).state === "duplicate", "…and the same answer sent again is a duplicate");
  await idle(k);
  restart();
  const runs = given().filter((t) => t.includes('question q1, "One?"')).length;
  ok(open(k) === "q2" && runs === 1, "…for good: the agent was given it once in all", [open(k), runs]);
}
{
  // ---- limits
  const k = C.create("claude", "many").id;
  C.send(k, { id: "s", text: "slow" }); await sleep(200);
  for (let i = 0; i < 3; i++) await ask(k, [1, 2, 3].map((n) => ({ question: `turn ${i} ${n}` })));
  const t = await ask(k, [{ question: "x" }, { question: "y" }]);
  ok(t.isError && /10 open questions from one turn/.test(t.text) && C.openQuestions(k).length === 9, "more than 10 from one turn: refused, none of them asked", t.text);
  await idle(k);
  for (let i = 0; i < 16; i++) await ask(k, [{ question: `later ${i}` }]);
  const f = await ask(k, [{ question: "z" }]);
  ok(f.isError && /25 of your questions wait/.test(f.text) && C.openQuestions(k).length === 25, "more than 25 open: refused", f.text);
  const long = "é".repeat(3999) + "?";
  const j = C.create("claude", "long").id;
  await ask(j, [{ question: long }]);
  const l = C.list().find((c) => c.id === j).questions[0].text;
  ok([...l].length === 300 && l.endsWith("…") && C.openQuestions(j)[0].text === long, "a long question: short in the list, whole in chat.questions");
  for (const [why, q] of [["an option without a label", { question: "a", options: [{ description: "b" }] }], ["the same option twice", { question: "a", options: ["b", "b"] }], ["nine options", { question: "a", options: [..."123456789"] }], ["options that aren't a list", { question: "a", options: "yes" }], ["a long title", { question: "a", title: "t".repeat(101) }], ["a text", "a"]]) {
    let e = null; try { askedOf(q); } catch (x) { e = x; }
    ok(e, `${why}: refused`);
  }
  ok(inShort({ text: "a \"b\"\u2028[c]\n d" }) === "a 'b' [c] d", "a question is quoted in one line");
}
{
  // ---- what an older host left: a question with no id is open until the person's next message, as it was then
  const k = C.create("claude", "old").id;
  C.stopAll();
  const f = join(home, "chats", k, "live.jsonl"), mf = join(home, "chats", k, "meta.json");
  writeFileSync(f, [
    { seq: 1, t: 1, method: "chat.ask", params: { text: "First?", conversation: k } },
    { seq: 2, t: 2, method: "chat.ask", params: { text: "Second?", conversation: k } },
  ].map((e) => JSON.stringify(e) + "\n").join(""));
  const meta = JSON.parse(readFileSync(mf, "utf8")); meta.data.asking = "Second?"; writeFileSync(mf, JSON.stringify(meta));
  wire();
  ok(open(k) === "q2" && C.openQuestions(k)[0].text === "Second?", "an older host's question: the last one is open, with an id of its own", open(k));
  ok((await ask(k, [{ question: "Third?" }])).text.startsWith("Asked (q3)"), "…and the next one's id follows");
  C.send(k, { id: "o1", text: "blue" }); await idle(k);
  ok(open(k) === "q3", "…the person's next message closes the older host's, as it was then, and not the new one");
  restart();
  ok(open(k) === "q3", "…also after a restart");
}
{
  // ---- its turn ended before the agent had it: the question is open again, and a dismissal is told again
  const k = C.create("claude", "broken").id;
  C.send(k, { id: "s0", text: "hello" }); await idle(k);
  await ask(k, [{ question: "One?" }, { question: "Two?" }]);
  C.claude.drop(k); broken = true;
  await verb("chat.dismiss", { conversation: k, question: "q2" });
  const r = await verb("chat.answer", { conversation: k, question: "q1", id: "z1", text: "yes" });
  await idle(k);
  ok(open(k) === "q1" && evs(k, "turn.event").some((e) => e.params.event.type === "turn_error"), "the agent couldn't start: the answered question is open again", [r, open(k)]);
  restart();
  ok(open(k) === "q1", "…also after a restart");
  broken = false;
  ok((await verb("chat.answer", { conversation: k, question: "q1", id: "z1", text: "yes" })).state === "started", "…and the same answer can be sent again");
  await idle(k);
  ok(open(k) === "" && given().at(-1).includes('"One?"]\nyes') && given().at(-1).includes("The person closed your question q2"), "…the agent has it now, and hears of the one dismissed before", given().at(-1));
}
{
  // ---- a message queued before a dismissal carries it; told once, also over a restart
  const k = C.create("claude", "order").id;
  C.send(k, { id: "s0", text: "hello" }); await idle(k);
  await ask(k, [{ question: "One?" }, { question: "Two?" }]);
  C.send(k, { id: "s1", text: "slow" }); await sleep(200);
  C.send(k, { id: "n1", text: "next" });
  await verb("chat.dismiss", { conversation: k, question: "q1" });
  await until(() => given().at(-1).startsWith("next")); await idle(k);
  restart();
  C.send(k, { id: "n2", text: "after" }); await idle(k);
  ok(given().at(-2).includes("The person closed your question q1") && given().at(-1) === "after", "told with the queued message, and not again after a restart", given().slice(-2));
  // (an answer dropped, then its id sent as an ordinary message: that isn't the answer)
  C.send(k, { id: "s2", text: "slow" }); await sleep(200);
  C.running.get(k).canSteer = () => false;
  await verb("chat.answer", { conversation: k, question: "q2", id: "same", text: "yes" });
  C.interrupt(k); await idle(k);
  C.send(k, { id: "same", text: "yes" }); await idle(k);
  restart();
  ok(open(k) === "q2", "a dropped answer sent again as an ordinary message closes nothing, before or after a restart", open(k));
}
{
  // ---- the host's computer stopped in the middle of an answer's turn: open again unless the agent had begun on it
  const k = C.create("claude", "crash").id, j = C.create("claude", "crash2").id;
  C.stopAll();
  const log = (chat, more) => writeFileSync(join(home, "chats", chat, "live.jsonl"), [
    ["chat.ask", { id: "q1", text: "One?" }], ["chat.message", { id: "a", author: "person", text: "yes", answers: "q1", turn_id: "t1" }], ["turn.event", { turn_id: "t1", agent: "claude", event: { type: "turn_started" } }], ...more,
  ].map(([method, params], i) => JSON.stringify({ seq: i + 1, t: i + 1, method, params: { ...params, conversation: chat } }) + "\n").join(""));
  log(k, []); log(j, [["turn.event", { turn_id: "t1", agent: "claude", event: { type: "text_delta", message: "m", revision: 0, text: "Right" } }]]);
  wire();
  ok(open(k) === "q1" && open(j) === "", "stopped before the agent did anything: open again; after it began: closed", [open(k), open(j)]);
}
{
  // ---- into a running turn: "delivered" isn't read. The person stops the turn before the agent took it in: open again
  const k = C.create("claude", "midway").id;
  C.send(k, { id: "s0", text: "hello" }); await idle(k);
  await ask(k, [{ question: "One?" }, { question: "Two?" }]);
  C.send(k, { id: "s1", text: "slow" }); await until(() => C.isRunning(k)); await sleep(200);
  await verb("chat.dismiss", { conversation: k, question: "q2" });
  const r = await verb("chat.answer", { conversation: k, question: "q1", id: "w1", text: "yes" });
  // (the agent goes on with what it was saying)
  C.get(k).append("turn.event", { turn_id: C.running.get(k).id, agent: "claude", event: { type: "text_delta", message: "m", revision: 1, text: "and so" } });
  ok(r.state === "delivered" && open(k) === "", "an answer into a running turn: on its way", r);
  C.interrupt(k); await idle(k);
  ok(open(k) === "q1" && C.questions.get(k).toTell([]).map((q) => q.id).join() === "q2", "stopped before the agent took it in: the question is open again, and the dismissal still to tell", open(k));
  restart();
  ok(open(k) === "q1" && C.questions.get(k).toTell([]).length === 1, "…also after a restart");
  // (the same answer sent again; this time the turn goes on until the agent has it, and is stopped after)
  C.send(k, { id: "s2", text: "slow" }); await until(() => C.isRunning(k)); await sleep(200);
  ok((await verb("chat.answer", { conversation: k, question: "q1", id: "w1", text: "slow yes" })).state === "delivered", "…the same answer again: taken");
  ok(await until(() => evs(k, "chat.receipt").some((e) => e.params.id === "w1" && e.params.state === "read")), "the agent answers with it in hand: a receipt says it was read", evs(k, "chat.receipt").map((e) => e.params));
  await idle(k); restart();
  ok(open(k) === "" && C.questions.get(k).toTell([]).length === 0, "…and it's closed for good");
}
for (const [after, now] of [["found it", "q1"], ["and so", ""]]) {
  // ---- Codex: the answer it was giving (a web search and all) isn't it reading the steer; the one after its command is
  const k = C.create("codex", `codex ${now}`).id, has = (t) => evs(k, "turn.event").some((e) => e.params.event.text === t);
  await ask(k, [{ question: "One?" }]);
  C.send(k, { id: "s1", text: "steps" }); await until(() => C.running.get(k)?.canSteer());
  const r = await verb("chat.answer", { conversation: k, question: "q1", id: "w1", text: "yes" });
  const early = !has("found it") && await until(() => has(after));
  C.interrupt(k); await idle(k);
  ok(r.state === "delivered" && early && open(k) === now, `Codex stopped after "${after}": ${now ? "the question is open again" : "it had the answer"}`, [r, early, open(k)]);
}
{
  // (which request a steer went into: Claude Code and Codex take it in between two steps)
  const got = [], r = steerReads();
  r.add(() => got.push("a")); r.request(); r.work();
  ok(!got.length, "a steer sent while a request was on its way: not read by its answer");
  r.step(); r.work(); ok(!got.length, "…nor by the end of that step");
  r.add(() => got.push("b")); r.request(); r.work();
  ok(got.join() === "a", "…but by the next request's answer; one sent after the step ended waits for the one after", got);
  r.step(); r.request(); r.work(); r.work(); ok(got.join() === "a,b", "…each once", got);
  got.length = 0; for (const x of ["c", "d", "e"]) r.add(() => got.push(x), x);
  r.next(); r.next(); r.request(); r.work(); ok(got.join() === "c", "after a reply's end, the first one waiting has a request of its own, not the ones behind it", got);
  r.took("e"); r.work(); ok(got.join() === "c,e", "one the program says it took is in what it does next", got);
  const acceptedF = r.sending("f", () => got.push("f"), false); r.took("f"); acceptedF(true); ok(got.at(-1) === "e", "…also when that's said before it's known here"); r.work(); ok(got.at(-1) === "f", "…read once the agent does something", got);
  const acceptedG = r.sending("g", () => got.push("g"), false); r.took("g"); r.work(); acceptedG(true); ok(got.at(-1) === "g", "…or has already", got);
}
{
  // ---- several messages while one reply runs: Claude Code answers them one after another
  const k = C.create("claude", "several").id;
  C.send(k, { id: "s0", text: "hello" }); await idle(k);
  await ask(k, [{ question: "One?" }, { question: "Two?" }, { question: "Three?" }]);
  C.send(k, { id: "s1", text: "slow" }); await sleep(200);
  await verb("chat.answer", { conversation: k, question: "q1", id: "v1", text: "yes" });
  C.send(k, { id: "s2", text: "slow too", steer: true });
  await verb("chat.dismiss", { conversation: k, question: "q3" });
  await verb("chat.answer", { conversation: k, question: "q2", id: "v2", text: "no" });
  const m = given().length;
  await until(() => given().at(-1).startsWith("slow too")); await sleep(100);
  C.interrupt(k); await idle(k);
  const left = () => [open(k), C.questions.get(k).toTell([]).map((q) => q.id).join()].join("|");
  const now = left(); restart();
  ok(now === "q2|q3" && left() === now, "stopped after the first was answered: what the later ones carried is open, and told, again", [now, left(), given().slice(m)]);
}
for (const worked of [false, true]) {
  // When Codex acts on the answer, that counts even before it replies to turn/steer.
  const k = C.create("codex", "format").id;
  C.send(k, { id: "s0", text: "hello" }); await idle(k);
  await ask(k, [{ question: "Which format?" }]);
  C.send(k, { id: "s1", text: worked ? "answer then exit" : "confirm then fail" }); await until(() => C.running.get(k)?.canSteer());
  const answer = (id, text) => verb("chat.answer", { conversation: k, question: "q1", id, text });
  const first = await answer("u1", "PDF"); await idle(k);
  const before = open(k); restart();
  const after = open(k), second = await answer("u2", "HTML"); await idle(k);
  if (worked) {
    const read = evs(k, "chat.receipt").some((e) => e.params.id === "u1" && e.params.state === "read");
    ok(read && before === "" && after === "" && second.state === "closed", "Codex worked on the answer before exiting without a steering reply: the question stays closed", [read, before, after, second]);
  } else ok(first.state === "delivered" && before === "q1" && after === "q1" && second.state === "started", "Codex confirmed the answer but failed before work: ask again, even after restart", [first, before, after, second]);
}
for (const [text, now] of [["quiet", "|"], ["quiet one", "q2|"]]) {
  // ---- Codex acts on an answer without a word
  const k = C.create("codex", text).id;
  C.send(k, { id: "s0", text: "hello" }); await idle(k);
  await ask(k, [{ question: "Which file?" }, { question: "Which folder?" }, { question: "Which name?" }]);
  await verb("chat.dismiss", { conversation: k, question: "q3" });
  C.send(k, { id: "s1", text: "hello again" }); await idle(k);
  C.send(k, { id: "s2", text });
  // (till Codex has begun on it: an answer given before that waits for the next turn)
  await until(() => C.running.get(k)?.canSteer?.());
  await verb("chat.answer", { conversation: k, question: "q1", id: "u1", text: "summary.txt" });
  await sleep(50);
  await verb("chat.answer", { conversation: k, question: "q2", id: "u2", text: "docs" });
  await until(() => evs(k, "turn.event").some((e) => e.params.event.type === "tool_call_finished")); await sleep(50);
  C.interrupt(k); await idle(k);
  const left = [open(k), C.questions.get(k).toTell([]).map((q) => q.id).join()].join("|"); restart();
  ok(left === now && open(k) === now.split("|")[0], text === "quiet" ? "Codex took the answers in and ran a command, saying nothing: it had them" : "…one it hasn't taken in yet is open again", [left, open(k)]);
}
{
  // ---- an older host's question: its answer had, and the message after it never
  const k = C.create("claude", "older").id, L = C.get(k);
  C.send(k, { id: "s0", text: "hello" }); await idle(k);
  L.append("chat.ask", { text: "Old one?" }, true);
  await idle(k);
  C.send(k, { id: "o1", text: "slow yes" }); await sleep(200);
  C.running.get(k).canSteer = () => false;
  C.send(k, { id: "o2", text: "slow and this" });
  await until(() => given().at(-1).startsWith("slow and this")); await sleep(50);
  C.interrupt(k); await idle(k);
  const now = open(k); restart();
  ok(now === "" && open(k) === "", "an older host's question, answered; the next message stopped before anything came of it: still closed", [now, open(k)]);
  // (and neither had: open again)
  C.get(k).append("chat.ask", { text: "Old two?" }, true);
  C.send(k, { id: "o3", text: "slow yes" }); await sleep(200); C.running.get(k).canSteer = () => false;
  C.send(k, { id: "o4", text: "and this" }); C.interrupt(k); await idle(k);
  ok(open(k) === "q2", "…neither had: open again", open(k));
}
{
  // ---- one id is one message
  const k = C.create("claude", "ids").id;
  C.send(k, { id: "s0", text: "hello" }); await idle(k);
  await ask(k, [{ question: "One?" }, { question: "Two?" }]);
  C.send(k, { id: "s1", text: "slow" }); await sleep(200);
  C.running.get(k).canSteer = () => false;
  const a = await verb("chat.answer", { conversation: k, question: "q1", id: "one", text: "yes" }), b = await verb("chat.answer", { conversation: k, question: "q2", id: "one", text: "no" });
  ok(a.state === "queued" && b.state === "duplicate" && open(k) === "q2", "another question answered with the same message id: a duplicate, nothing sent, that question still open", [a, b, open(k)]);
  C.interrupt(k); await idle(k);
  ok(open(k) === "q1 q2", "…and stopped, both are open", open(k));
  restart();
  ok(open(k) === "q1 q2", "…also after a restart");
}
{
  // ---- the limits hold when an answer on its way never arrives
  for (const [old, now, words] of [[20, 5, /at most 25/], [0, 10, /at most 10 open questions from one turn/]]) {
    const k = C.create("claude", `room${old}`).id;
    C.send(k, { id: "s0", text: "hello" }); await idle(k);
    for (let i = 0; i < old; i++) await ask(k, [{ question: `old ${i}` }]);
    C.send(k, { id: "s1", text: "slow" }); await sleep(200);
    for (let i = 0; i < now; i++) await ask(k, [{ question: `new ${i}` }]);
    C.running.get(k).canSteer = () => false;
    await verb("chat.answer", { conversation: k, question: `q${old + 1}`, id: "r1", text: "yes" });
    const x = await ask(k, [{ question: "one more" }]);
    C.interrupt(k); await idle(k);
    ok(x.isError && words.test(x.text) && C.openQuestions(k).length === old + now, `${old + now} questions, ${now} of this turn, one with its answer waiting: no room for another, and all are there when the answer is dropped`, [x.text, C.openQuestions(k).length]);
  }
}
{
  // ---- stopped in an answer's turn, started again, answered anew: what's written says the same at every later start
  const k = C.create("claude", "twice").id, j = C.create("claude", "twice2").id;
  C.stopAll();
  const T = (type, more = {}) => ["turn.event", { turn_id: "t1", agent: "claude", event: { type, ...more } }];
  const log = (chat, rows) => writeFileSync(join(home, "chats", chat, "live.jsonl"), rows.map(([method, params], i) => JSON.stringify({ seq: i + 1, t: i + 1, method, params: { ...params, conversation: chat } }) + "\n").join(""));
  for (const c of [k, j]) log(c, [["chat.ask", { id: "q1", text: "One?" }], ["chat.ask", { id: "q2", text: "Two?" }], ["chat.dismiss", { question: "q2" }], ["chat.message", { id: "a", author: "person", text: "yes", answers: "q1", turn_id: "t1" }], T("turn_started")]);
  wire();
  ok(open(k) === "q1" && open(j) === "q1", "stopped as an answer's turn started: its question is open again");
  await verb("chat.answer", { conversation: k, question: "q1", id: "b", text: "yes, really" }); await idle(k);
  await verb("chat.dismiss", { conversation: j, question: "q1" });
  ok(given().some((t) => t.includes("yes, really") && t.includes("The person closed your question q2")), "answered anew: the agent has it, and hears of the dismissal");
  restart();
  ok(open(k) === "" && C.questions.get(k).toTell([]).length === 0, "a second restart: still closed, nothing told twice", open(k));
  ok(open(j) === "" && C.questions.get(j).toTell([]).length === 2, "…and one dismissed after the first restart stays dismissed", open(j));
}
{
  // ---- an older host's question, and a message that never reached the agent
  const k = C.create("claude", "old2").id;
  C.stopAll();
  writeFileSync(join(home, "chats", k, "live.jsonl"), [["chat.ask", { text: "Which one?" }], ["chat.message", { id: "a", author: "person", text: "this" }], ["chat.receipt", { id: "a", state: "dropped", reason: "not_started" }]].map(([method, params], i) => JSON.stringify({ seq: i + 1, t: i + 1, method, params: { ...params, conversation: k } }) + "\n").join(""));
  wire();
  ok(open(k) === "q1", "an older host's question, and a message after it whose turn never started: still open", open(k));
  C.send(k, { id: "b", text: "this" }); await idle(k); restart();
  ok(open(k) === "", "…closed by the one that ran");
  // (one closed long ago, by a message steered into a turn that host never saw the end of)
  const j = C.create("claude", "old3").id, n = C.create("claude", "old4").id;
  C.stopAll();
  const w = (chat, rows) => writeFileSync(join(home, "chats", chat, "live.jsonl"), rows.map(([method, params], i) => JSON.stringify({ seq: i + 1, t: i + 1, method, params: { ...params, conversation: chat } }) + "\n").join(""));
  const T = (turn_id, type, more = {}) => ["turn.event", { turn_id, agent: "claude", event: { type, ...more } }];
  const start = [["chat.message", { id: "s", author: "person", text: "go", turn_id: "t1" }], T("t1", "turn_started"), ["chat.ask", { text: "Which one?" }], ["chat.message", { id: "a", author: "person", text: "this", steer: true }], ["chat.receipt", { id: "a", state: "dispatching", turn_id: "t1" }], ["chat.receipt", { id: "a", state: "delivered", turn_id: "t1" }]];
  w(j, [...start, ["chat.message", { id: "b", author: "person", text: "next", turn_id: "t2" }], T("t2", "turn_started"), T("t2", "turn_finished", { outcome: "completed" })]);
  w(n, start);
  wire();
  ok(open(j) === "", "an older host's question its person went past long ago: not open again", open(j));
  // (its answer, stopped before the agent had it, sent again)
  await idle(n);
  const say = () => verb("chat.answer", { conversation: n, question: "q1", id: "again", text: "this" });
  const r1 = open(n) === "q1" && await say(); C.interrupt(n); await idle(n);
  const r2 = open(n) === "q1" && await say(); await idle(n);
  ok(r1.state === "started" && r2.state === "started" && open(n) === "", "an older host's question answered, stopped before the agent had it, and the same answer again: it runs", [r1, r2, open(n)]);
}
{
  // ---- receipts that can't be written for a while: what's held here is still what's written in the end
  const k = C.create("claude", "full").id;
  C.send(k, { id: "s0", text: "hello" }); await idle(k);
  await ask(k, [{ question: "One?" }, { question: "Two?" }]);
  const L = C.get(k), append = L.append.bind(L);
  // (the "read" receipt: refused once, then written before the turn's next event, never after its end)
  C.send(k, { id: "s1", text: "slow" }); await sleep(200);
  let no = 1;
  L.append = (method, p, sync) => { if (method === "chat.receipt" && p.state === "read" && no) { no--; throw new Error("no space"); } return append(method, p, sync); };
  await verb("chat.answer", { conversation: k, question: "q1", id: "f1", text: "yes" });
  await idle(k);
  const at = evs(k, "chat.receipt").find((e) => e.params.id === "f1" && e.params.state === "read")?.seq, end = evs(k, "turn.event").filter((e) => e.params.event.type === "turn_finished").at(-1).seq;
  ok(no === 0 && at < end && open(k) === "q2", "a receipt that couldn't be written: written before the turn's next event", [no, at, end]);
  // (the next turn's "started", and that turn never starts its agent)
  C.send(k, { id: "s2", text: "slow" }); await sleep(200);
  C.running.get(k).canSteer = () => false;
  await verb("chat.answer", { conversation: k, question: "q2", id: "f2", text: "yes" });
  let full = false;
  writeFileSync(HOLD, "[The person's answer");
  L.append = (method, p, sync) => { if (full || (method === "chat.receipt" && p.state === "started")) { full = true; throw new Error("no space"); } return append(method, p, sync); };
  await until(() => full); await until(() => !C.isRunning(k)); await sleep(100);
  const was = open(k);
  L.append = append;
  rmSync(HOLD);
  C.send(k, { id: "s3", text: "hello again" }); await idle(k);
  ok(was === "q2" && open(k) === "q2", "the log full as an answer's turn starts: its question is open again, at once and in the log", [was, open(k)]);
}
{
  // ---- a folder of this computer's isn't a command, nor is a dropped one's id sent again to another agent
  const y = C.create("claude", "y").id;
  await ask(y, [{ question: "Which sock?" }, { question: "Which glove?" }]); await verb("chat.dismiss", { conversation: y, question: "q1" });
  C.send(y, { id: "y1", text: "/tmp is full, clean it up" }); await idle(y);
  ok(/^\/tmp is full, clean it up\n\n\[The person closed your question q1/.test(given().at(-1)), "a message that starts with a folder of this computer's carries the note", given().at(-1));
  C.send(y, { id: "y2", text: "slow" }); C.send(y, { id: "y3", text: "/status" }); C.interrupt(y); await idle(y);
  await verb("chat.dismiss", { conversation: y, question: "q2" });
  C.set(y, { agent: "codex" });
  const said = () => evs(y, "turn.event").filter((e) => e.params.agent === "codex").map((e) => e.params.event?.text ?? "").join("|");
  C.send(y, { id: "y3", text: "/status" }); await idle(y); C.send(y, { id: "y4", text: "and then" }); await idle(y);
  ok(said().split("closed your question q2").length === 2 && /codex reply to: and then\|*$/.test(said()), "a dropped command sent again to another agent: an ordinary message, and the note once", said());
}
{
  // ---- a Codex message that looks like a command is words like any other: the note goes with it
  const x = C.create("codex", "x").id;
  await ask(x, [{ question: "Which shoe?" }]); await verb("chat.dismiss", { conversation: x, question: "q1" });
  C.send(x, { id: "x1", text: "/status is the route to check" }); await idle(x);
  const said = evs(x, "turn.event").map((e) => e.params.event?.text ?? "").join("");
  ok(/\/status is the route to check\n\n\[The person closed your question q1/.test(said) && !evs(x, "chat.message").at(-1).params.command, "Codex: a message that starts with a slash carries the note", said);
}
ok(differed === null, "after every turn, what the host held was what a restart would read from the log", differed);
C.stopAll();
done();
