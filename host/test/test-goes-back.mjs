// Where its provider's filter refuses a message, a conversation's agent goes back to the end of its last turn that ended
// well (chats.ts goBack): at the person's press after one refused turn, by itself after two in a row; Claude Code, Codex
// and an open model, each as its program does it (stand-ins: host/test/stubs, and a server for the open model), whose
// context holds what was refused till it's gone back before it. What was refused is never sent again.
//   bun host/test/test-goes-back.mjs
// ci: checks.1 order=66 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stoppedOf } from "../../web/workspace/hostlink/host-chats.ts";
import { make as makeFile } from "../src/agentfile/make.ts";
import { ModelStore } from "../src/agents/openmodel/models.ts";
import { Chats } from "../src/chats/chats.ts";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("goes-back");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
process.env.STUB_LOG = join(home, "stub.log");
process.env.SB_OPENMODEL_RETRY_MS = "20";

// (the open model's provider: remembers nothing itself, and refuses a request with "poison" in it, wherever that is)
const asked = [];
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(q) {
  const b = await q.json().catch(() => null);
  if (!b?.messages) return new Response("{}", { status: 404 });
  const said = b.messages.filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : m.content.map((c) => c.text ?? "").join("")));
  asked.push(said);
  if (said.some((s) => /(^|\n)poison\b/.test(s))) return Response.json({ error: { code: 403, message: "flagged: violence", metadata: { provider_name: "X" } } }, { status: 403 });
  const fruit = said.flatMap((s) => /remember (\w+)/.exec(s)?.[1] ?? []).at(-1) ?? "unknown";
  const ev = (o) => `data: ${JSON.stringify({ id: "g", model: "a/b", choices: [], ...o })}\n\n`;
  return new Response(ev({ choices: [{ index: 0, delta: { role: "assistant", content: `it is ${fruit}` }, finish_reason: null }] }) + ev({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } }) + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
} });

/** A host's conversations in the folder `name`; the same one again: its next start. */
let who = "one";
const open = (name, more = {}) => {
  const dir = join(home, name), acc = (n) => ({ id: n, configDir: join(dir, `acc-${n}`) }), kept = (c) => join(dir, "chats", c, "agent");
  for (const d of ["work", "store"]) mkdirSync(join(dir, d), { recursive: true });
  const models = new ModelStore(join(dir, "store"), { openRouterBase: `http://127.0.0.1:${server.port}/api/v1` });
  for (const m of ["a/b", "c/d"]) if (!models.list().some((x) => x.model === m)) models.add({ provider: "openrouter", model: m, name: m, key: "sk-or-v1-0123456789abcdef0123" });
  const back = [], said = [];
  const C = new Chats({
    dir: join(dir, "chats"), alone: true, account: () => acc(who), onBack: (c) => back.push(c), log: (s) => said.push(s),
    claude: { cwd: join(dir, "work"), bin: () => join(STUBS, "claude"), privateDir: join(dir, "private"), mcp: () => '{"mcpServers":{}}', system: "stub", configDirs: () => ["one", "two"].map((n) => acc(n).configDir), kept: (c) => join(kept(c), "claude-transcript.jsonl"), onTranscript: (c, f) => { mkdirSync(kept(c), { recursive: true }); writeFileSync(join(kept(c), "claude-transcript.jsonl"), readFileSync(f)); } },
    codex: { cwd: join(dir, "work"), bin: () => join(STUBS, "codex"), overrides: [], homes: () => ["one", "two"].map((n) => acc(n).configDir), kept: (c) => (existsSync(join(kept(c), "rel")) ? { file: join(kept(c), "codex-rollout.jsonl"), rel: readFileSync(join(kept(c), "rel"), "utf8") } : null), onRollout: (c, f, rel) => { mkdirSync(kept(c), { recursive: true }); writeFileSync(join(kept(c), "codex-rollout.jsonl"), readFileSync(f)); writeFileSync(join(kept(c), "rel"), rel); } },
    open: { models, tools: () => ({ tools: { call: async () => ({ text: "", isError: false }) }, specs: [] }), standing: "stub", hostName: "h", strict: () => true },
    ...more,
  });
  return Object.assign(C, { back, said, models, folder: dir });
};
let n = 0;
const make = (C, agent) => { const { id } = C.create(agent, "x"); if (agent === "open") C.set(id, { model: C.models.list()[0].id }); return id; };
const evs = (C, c, m) => C.get(c).after(0, 1e9).filter((e) => !m || e.method === m), ends = (C, c) => evs(C, c).filter((e) => e.params.event?.type === "turn_finished").map((e) => e.params.event);
const say = (C, c, text) => C.send(c, { id: `p${++n}`, text });
/** The person says that, and its turn ends. */
const turn = async (C, c, text) => { const k = ends(C, c).length; say(C, c, text); await until(() => ends(C, c).length > k && !C.isRunning(c), 20_000); return ends(C, c).at(-1); };
const words = (C, c) => { const t = evs(C, c).findLast((e) => e.method === "turn.event").params.turn_id; return evs(C, c).filter((e) => e.params.turn_id === t && e.params.event?.type === "text_delta" && e.params.event.revision !== 2).map((e) => e.params.event.text).join(""); };
const knows = async (C, c) => { await turn(C, c, "what fruit"); return /(\w+)\W*$/.exec(words(C, c))?.[1]; };
const its = (C, c) => C.list().find((x) => x.id === c);
/** what its agent was given, each time, in order */
const told = (C, c) => { const s = C.get(c).meta, f = `${process.env.STUB_LOG}.told`; return s.agent === "open" ? asked.map((x) => x.at(-1)) : (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []).map((x) => x.text); };
const settled = (C, c) => until(() => !C.isRunning(c) && !C.backs.has(c) && !its(C, c).queued, 20_000);

for (const agent of ["claude", "codex", "open"]) {
  await part(`${agent}: at the person's press`, async () => {
    let C = open("press");
    const c = make(C, agent);
    await turn(C, c, "remember pear");
    const good = evs(C, c).at(-1).params.turn_id ?? evs(C, c).findLast((e) => e.params.turn_id).params.turn_id, was = { ...C.get(c).meta };
    ok(!its(C, c).stopped && !await C.backTo(c, good) && !("places" in its(C, c)), "a turn that ended well: nothing to go back from, and the list says nothing of places", its(C, c));
    const e = await turn(C, c, `poison ${"x".repeat(60)} ${"y".repeat(60)}`), s = its(C, c).stopped;
    ok(e.kind === "filter" && s?.back?.turn === good && !s.further && !s.stuck, "refused once: the list says that it can go back, and to where", s);
    ok(!evs(C, c, "chat.back").length, "…which it doesn't by itself after one");
    ok(await C.backTo(c, "another") === false, "a press for another turn does nothing");
    const [a, b] = await Promise.all([C.backTo(c, s.turn), C.backTo(c, s.turn)]), m = C.get(c).meta;
    ok(a === true && b === false && evs(C, c, "chat.back").length === 1 && evs(C, c, "chat.back")[0].params.to === good && !evs(C, c, "chat.back")[0].params.auto, "pressed (twice): it goes back once, and the log says to which turn", [a, b, evs(C, c, "chat.back")]);
    ok(agent === "claude" ? m.session !== was.session && !m.started && m.from.in === was.session : agent === "codex" ? m.thread !== was.thread : true, "…in a session of its own", m);
    ok(!its(C, c).stopped && !C.isRunning(c) && C.back.join() === c && evs(C, c, "chat.message").length === 2, "…nothing is said of the refusal any more, nothing runs, and the host gives again what it had given", its(C, c));
    if (agent === "claude") {
      // (its record as the real program's is)
      const at = C.get(c).meta.from.id, l = (type, uuid, parentUuid, content) => JSON.stringify({ type, uuid, parentUuid, sessionId: was.session, timestamp: new Date().toISOString(), message: { role: type, content } }) + "\n", u = (x) => `aaaaaaaa-0000-4000-8000-00000000000${x}`, f = join(C.folder, "chats", c, "agent", "claude-transcript.jsonl"), real = readFileSync(f);
      writeFileSync(f, l("user", u(1), null, "remember pear") + l("assistant", at, u(1), [{ type: "text", text: "I do" }]) + l("user", u(2), at, "poison me"));
      const out = join(home, "press.zip"); makeFile({ out, chat: join(C.folder, "chats", c), other: false, context: true, attachments: join(home, "none"), known: [], agent: { program: "claude", title: "x" }, from: { name: "h", id: "0".repeat(64) }, by: "me" });
      const had = Bun.spawnSync(["unzip", "-p", out, "context/claude.jsonl"]).stdout.toString();
      ok(/remember pear/.test(had) && !/poison/.test(had), "a file made of it meanwhile has its context as far as that", had);
      writeFileSync(f, real);
    }
    // ---- a host that stops here goes on from there
    C.stopAll(); C = open("press");
    ok(C.get(c).meta.back.person === true && !/poison/.test(JSON.stringify(C.get(c).meta)), "whose message was refused is kept, and nothing of its text", C.get(c).meta.back);
    const end = await turn(C, c, "what fruit");
    ok(end.outcome === "completed" && /pear/.test(words(C, c)), "after a restart: the next message is answered, with what it knew then", [end, words(C, c), C.said]);
    const g = told(C, c).at(-1);
    ok(/^\[From this host \(Sagebrush\): your provider's filter refused a message of the person's after your last turn here, so that and what came after it aren't in your context, though files changed since are as they were left\. The person may send it again in other words\.\]\n\nwhat fruit/.test(g), "…and it was told so, with nothing of the refused message", g);
    ok(await knows(C, c) === "pear" && !/^\[From this host/.test(told(C, c).at(-1)), "…once: the message after has it no more", told(C, c).at(-1));
    ok(C.get(c).meta.back === undefined && C.get(c).meta.from === undefined && C.get(c).meta.places.length === 3, "…and it can go back to each of its turns", C.get(c).meta);
    ok(told(C, c).filter((t) => t.startsWith("poison")).length === 1, "what was refused was sent once in all");
    // ---- a second time, in the new session
    await turn(C, c, "remember plum"); await turn(C, c, "poison again");
    ok(await C.backTo(c, its(C, c).stopped.turn) && await knows(C, c) === "plum", "a refusal later on: back to just before that", [words(C, c), C.said]);
    C.stopAll();
  });
  await part(`${agent}: by itself`, async () => {
    const C = open("self"), c = make(C, agent);
    await turn(C, c, "remember pear"); await turn(C, c, "poison one");
    // (the second one, with others behind it: another agent's, a wake, the person's)
    const k = ends(C, c).length;
    say(C, c, "and now?"); say(C, c, "what fruit");
    await until(() => ends(C, c).length === k + 2 || ends(C, c).length === k + 1 && !C.isRunning(c) && !C.backs.has(c), 20_000); await settled(C, c);
    const l = evs(C, c, "chat.back");
    ok(l.length === 1 && l[0].params.auto === true && l[0].params.times === 2, "refused twice in a row: it goes back by itself, and the log says so", [l, C.said]);
    ok(ends(C, c).at(-1).outcome === "completed" && /pear/.test(words(C, c)), "…and what waited is answered, with what it knew before", [ends(C, c), words(C, c)]);
    ok(told(C, c).filter((t) => t.startsWith("poison one")).length === 1 && told(C, c).filter((t) => t.startsWith("and now?")).length === 1, "neither refused message is sent again", told(C, c));
    ok(/filter refused a message of the person's after/.test(told(C, c).at(-1)) && !/poison|and now/.test(told(C, c).at(-1)), "…its agent is told that, and nothing of their text", told(C, c).at(-1));
    ok(evs(C, c, "chat.message").every((e) => e.params.author === "person") && !evs(C, c, "chat.notice").length, "…and nobody else says anything");
    ok(!C.isStuck(c) && C.wake(c, { id: "w1", text: "a watch saw something" }) === true, "what wakes it isn't held back"); await settled(C, c);
    // (one that isn't the person's)
    C.wake(c, { id: "w2", text: "poison w" }); await until(() => its(C, c).stopped?.back); await C.backTo(c, its(C, c).stopped.turn); await turn(C, c, "what fruit");
    ok(/filter refused a message after your last turn here, .* It may be sent again in other words\.\]/.test(told(C, c).at(-1)) && /pear/.test(words(C, c)), "a watch's refused: it isn't said to be the person's", [told(C, c).at(-1), words(C, c)]);
    C.stopAll();
  });
}

await part("wakes and a message as it goes back", async () => {
  const C = open("busy"), c = make(C, "codex");
  await turn(C, c, "remember pear"); await turn(C, c, "poison one");
  process.env.STUB_INIT_DELAY_MS = "1500";
  say(C, c, "again"); await until(() => C.backs.has(c), 20_000);
  ok(C.wake(c, { id: "w1", text: "a watch" }) === "busy" && !evs(C, c, "chat.notice").length && !C.isStuck(c), "while it goes back a wake waits with its watch, and nobody is told that it's stuck");
  ok(say(C, c, "what fruit") === "queued" && its(C, c).queued === 1 && !its(C, c).running && !its(C, c).stopped?.back, "a message then waits, and going back isn't offered", its(C, c));
  let no = ""; try { C.set(c, { agent: "claude" }); } catch (e) { no = e.message; }
  ok(/going back/.test(no), "nor can its agent be changed just then", no);
  await settled(C, c); delete process.env.STUB_INIT_DELAY_MS;
  ok(/pear/.test(words(C, c)) && ends(C, c).length === 4 && evs(C, c, "chat.back").length === 1, "…and is answered once it's back", [words(C, c), ends(C, c)]);
  // ---- Clear meanwhile: that comes after, and nothing goes back over it
  await turn(C, c, "poison two"); process.env.STUB_INIT_DELAY_MS = "1000"; say(C, c, "again"); await until(() => C.backs.has(c), 20_000);
  await C.clear(c); delete process.env.STUB_INIT_DELAY_MS;
  ok(evs(C, c).findLastIndex((e) => e.method === "chat.cleared") > evs(C, c).findLastIndex((e) => e.method === "chat.back") && C.get(c).meta.places === undefined && C.get(c).meta.back === undefined, "cleared as it goes back: it's cleared", evs(C, c).slice(-3));
  ok(await knows(C, c) === "unknown" && !/^\[From this host/.test(told(C, c).at(-1)), "…and knows nothing from before", words(C, c));
  C.stopAll();
});

await part("never beyond a Clear, nor to another agent's place", async () => {
  const C = open("clear"), c = make(C, "claude"), x = make(C, "codex");
  await turn(C, c, "remember pear"); await C.clear(c); await turn(C, c, "poison one");
  ok(!its(C, c).stopped.back && await C.backTo(c, its(C, c).stopped.turn) === false, "refused in the first turn after a Clear: there's nothing to go back to", its(C, c).stopped);
  await turn(C, c, "poison two");
  ok(!evs(C, c, "chat.back").length && its(C, c).stopped.stuck && C.isStuck(c), "…so after two it's stuck, as before, and can be cleared", its(C, c).stopped);
  ok(C.wake(c, { id: "w1", text: "a watch" }) === "busy" && /goes back to before that, or its context is cleared/.test(evs(C, c, "chat.notice").at(-1).params.text), "…what wakes it waits, and the chat says for what");
  // ---- another agent in between: each has its own places
  await turn(C, x, "remember pear"); C.set(x, { agent: "claude" }); await turn(C, x, "poison one");
  ok(!its(C, x).stopped.back, "another agent's first turn refused: it has no place of its own", its(C, x).stopped);
  C.set(x, { agent: "codex" }); await turn(C, x, "poison two"); await turn(C, x, "what fruit"); await settled(C, x);
  ok(evs(C, x, "chat.back").length === 1 && await knows(C, x) === "pear", "…the first one, back again, has", [evs(C, x, "chat.back"), words(C, x)]);
  C.stopAll();
});

await part("another model, another subscription", async () => {
  const C = open("model"), c = make(C, "claude"), x = make(C, "codex"), o = make(C, "open");
  for (const [id, m] of [[c, "claude-sonnet-5-6"], [x, "gpt-stub-mini"], [o, C.models.list()[1].id]]) {
    who = "one"; await turn(C, id, "remember pear"); C.set(id, { model: m }); who = "two"; await turn(C, id, "poison one");
    ok(await C.backTo(id, its(C, id).stopped.turn) && await knows(C, id) === "pear", `${its(C, id).agent}: another model and sign-in since: it goes back all the same`, [words(C, id), C.said]);
  }
  C.stopAll();
});

await part("no end of it", async () => {
  const C = open("again"), c = make(C, "codex"), backs = () => evs(C, c, "chat.back").length;
  for (const f of ["apple", "pear"]) await turn(C, c, `remember ${f}`);
  await turn(C, c, "poison one"); await turn(C, c, "hello"); await settled(C, c);
  await turn(C, c, "poison two"); await turn(C, c, "hello"); await settled(C, c); const s = its(C, c).stopped;
  ok(backs() === 1 && s.stuck && s.back?.further === true && C.isStuck(c), "refused twice after that too: it doesn't go back by itself another time", s);
  ok(await C.backTo(c, s.turn) && await knows(C, c) === "apple", "the person can have it go back one turn further", words(C, c));
  await turn(C, c, "poison four"); await turn(C, c, "hello"); await settled(C, c);
  ok(backs() === 3 && evs(C, c, "chat.back").at(-1).params.auto, "…and after a turn that ended well it goes back by itself again");
  // ---- turned off
  C.set(c, { goBack: false }); await turn(C, c, "what fruit"); await turn(C, c, "poison five"); await turn(C, c, "hello"); await sleep(300);
  ok(its(C, c).goBack === false && backs() === 3 && its(C, c).stopped.stuck && its(C, c).stopped.back, "turned off for this agent: only the person has it go back", its(C, c));
  C.set(c, { goBack: true }); ok(its(C, c).goBack === true, "…and on again");
  C.stopAll();
});

await part("Stop, a run of its own, and other ends", async () => {
  const C = open("stop"), c = make(C, "claude");
  await turn(C, c, "remember pear"); await turn(C, c, "poison one");
  const k = ends(C, c).length; say(C, c, "do:gate-never x"); await until(() => C.isRunning(c)); await sleep(400); C.interrupt(c); await until(() => ends(C, c).length > k);
  ok(ends(C, c).at(-1).kind === "stopped" && !evs(C, c, "chat.back").length && !its(C, c).stopped, "one refused, the next stopped by the person: nothing goes back by itself", its(C, c));
  await turn(C, c, "hello"); await settled(C, c);
  ok(evs(C, c, "chat.back").length === 1 && await knows(C, c) === "pear", "…refused once more: the second in a row, for the stopped one had no answer", evs(C, c, "chat.back"));
  await turn(C, c, "do:limit x"); await turn(C, c, "do:credit x");
  ok(!its(C, c).stopped.back && !await C.backTo(c, its(C, c).stopped.turn), "any other end has no such way back", its(C, c).stopped);
  C.stopAll();
});

for (const agent of ["claude", "codex"]) await part(`${agent}: what was done between two refusals`, async () => {
  const C = open("between"), c = make(C, agent);
  await turn(C, c, "remember pear"); await turn(C, c, "do:filter one");
  const k = ends(C, c).length; say(C, c, "do:step,gate-never x"); await until(() => evs(C, c).some((e) => e.params.event?.type === "tool_call_finished"), 15_000);
  C.interrupt(c); await until(() => ends(C, c).length > k && !C.isRunning(c)); await turn(C, c, "do:filter two"); await settled(C, c);
  ok(ends(C, c).map((e) => e.kind ?? e.outcome).join() === "completed,filter,stopped,filter" && !evs(C, c, "chat.back").length && its(C, c).stopped?.back, "refused, then a turn that did something till the person stopped it, then refused: not twice in a row, so it doesn't go back over that by itself", [ends(C, c), evs(C, c, "chat.back")]);
  C.stopAll();
});

await part("a command after a refusal", async () => {
  const C = open("command"), c = make(C, "claude");
  await turn(C, c, "remember pear"); const good = C.get(c).meta.places.at(-1).turn; await turn(C, c, "do:filter one");
  const k = ends(C, c).length; C.send(c, { id: "cmd", text: "/compact", command: true }); await until(() => ends(C, c).length > k && !C.isRunning(c), 15_000);
  ok(ends(C, c).at(-1).outcome === "completed" && C.get(c).meta.places.at(-1).turn === good, "its end is no place to go back to: what was refused is still in there", C.get(c).meta.places);
  C.stopAll();
});

await part("a program that can't", async () => {
  for (const [agent, how, why] of [["claude", "1", /this version of Claude Code can't go back/], ["codex", "none", /this version of Codex can't go back/], ["codex", "whole", /this version of Codex can't go back/]]) {
    const C = open(`cant-${agent}-${how}`), c = make(C, agent);
    await turn(C, c, "remember pear"); process.env.STUB_NO_BACK = how; const was = C.get(c).meta;
    await turn(C, c, "poison one"); let no = ""; const t = its(C, c).stopped.turn; try { await C.backTo(c, t); } catch (e) { no = e.message; }
    ok(why.test(no) && !evs(C, c, "chat.back").length && C.get(c).meta.session === was.session && C.get(c).meta.thread === was.thread, `${agent} (${how}): it's said why not, and its session is as it was`, no);
    ok(!its(C, c).stopped.back && its(C, c).stopped.kind === "filter", "…it isn't offered again: only Clear", its(C, c).stopped);
    C.stopAll();
    const D = open(`cant2-${agent}-${how}`), d = make(D, agent);
    delete process.env.STUB_NO_BACK; await turn(D, d, "remember pear"); process.env.STUB_NO_BACK = how;
    await turn(D, d, "poison one"); say(D, d, "two"); say(D, d, "three"); await until(() => ends(D, d).length === 4, 20_000); await settled(D, d);
    const l = evs(D, d, "chat.notice").map((e) => e.params.text);
    ok(l.filter((x) => why.test(x) && /Clear its context to go on\.$/.test(x)).length === 1 && !evs(D, d, "chat.back").length && D.isStuck(d), "…by itself: the chat says so once, what waited goes on as it was, and it's stuck", l);
    delete process.env.STUB_NO_BACK; D.stopAll();
  }
  // ---- its record is gone meanwhile
  const C = open("gone"), c = make(C, "claude");
  await turn(C, c, "remember pear"); await turn(C, c, "poison one");
  const m = C.get(c).meta; rmSync(join(C.folder, "acc-one", "projects"), { recursive: true }); rmSync(join(C.folder, "chats", c, "agent", "claude-transcript.jsonl"));
  let no = ""; try { await C.backTo(c, its(C, c).stopped.turn); } catch (e) { no = e.message; }
  ok(/isn't in its own record any more/.test(no) && C.get(c).meta.session === m.session, "its record is gone: said, and nothing is changed", no);
  C.stopAll();
});

await part("a host that stops as it goes back, or can't write", async () => {
  let C = open("halt"); const c = make(C, "codex");
  await turn(C, c, "remember pear"); await turn(C, c, "poison one");
  process.env.STUB_INIT_DELAY_MS = "1500"; say(C, c, "two"); await until(() => C.backs.has(c), 20_000); say(C, c, "what fruit");
  C.paused = "restarting"; C.stopAll(); await sleep(300); delete process.env.STUB_INIT_DELAY_MS;
  ok(!evs(C, c, "chat.back").length, "the host stops as it goes back: it hasn't", evs(C, c).slice(-2));
  C = open("halt"); C.resume(); await until(() => ends(C, c).length === 4, 20_000); await settled(C, c);
  ok(evs(C, c, "chat.back").length === 1 && /pear/.test(words(C, c)), "…its next start does, and what waited is answered after", [evs(C, c, "chat.back"), words(C, c)]);
  // ---- the log can't be written as it's said
  await turn(C, c, "poison three"); const l = C.get(c), append = l.append, was = l.meta.thread;
  l.append = (m, ...r) => { if (m === "chat.back") throw new Error("no space"); return append.call(l, m, ...r); };
  let no = ""; try { await C.backTo(c, its(C, c).stopped.turn); } catch (e) { no = e.message; } l.append = append;
  ok(/no space/.test(no) && l.meta.thread === was && its(C, c).stopped.back, "what can't be written isn't done, and can be tried again", no);
  ok(await C.backTo(c, its(C, c).stopped.turn) && await knows(C, c) === "pear", "…which does it");
  C.stopAll();
});

await part("on the whole host, as a page has it", async () => {
  Object.assign(process.env, { CLAUDE_CONFIG_DIR: join(home, "claude-config"), CODEX_HOME: join(home, "codex-home") });
  const H = startHost({ dir: join(home, "state"), name: "lab", home, work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
  const { client } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
  for (const agent of ["claude", "codex"]) {
    const c = H.chats.create(agent, "x").id, C = H.chats;
    await turn(C, c, "remember pear"); await turn(C, c, "poison one");
    const s = stoppedOf((await client.call("chat.list", {})).result.chats.find((x) => x.id === c));
    ok(s.back?.turn && s.back.at > 0, `${agent}: the page knows that it can go back`, s);
    ok((await client.call("chat.back", { conversation: c, turn: "t0" })).result?.back === false && (await client.call("chat.back", { conversation: c, turn: s.turn })).result?.back === true && await knows(C, c) === "pear", "…and has it do so", words(C, c));
    ok((await client.call("chat.set", { conversation: c, goBack: false })).result?.conversation.goBack === false && !!(await client.call("chat.set", { conversation: c, goBack: "no" })).error, "…and turns off that it does by itself");
  }
  H.stop();
});
server.stop(true);
done();
