// Where its provider's filter refuses a message, a conversation's agent goes back to the end of its last turn that ended
// well (chats.ts goBack): at the person's press; Claude Code, Codex
// and an open model, each as its program does it (stand-ins: host/test/stubs, and a server for the open model), whose
// context holds what was refused till it's gone back before it. What was refused is never sent again.
//   bun host/test/test-goes-back.mjs
// ci: checks.1 order=66 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stoppedOf } from "../../web/workspace/hostlink/host-chats.ts";
import { make as makeFile } from "../src/agentfile/make.ts";
import { isMark } from "../src/agents/given.ts";
import { ModelStore } from "../src/agents/openmodel/models.ts";
import { Chats } from "../src/chats/chats.ts";
import { PLACES, thinned } from "../src/chats/log.ts";
import { startHost } from "../src/main.ts";
import { ERR } from "../src/protocol.ts";
import { AND_HOSTS, VerbTable } from "../src/verbs.ts";
import { registerChatVerbs } from "../src/verbs/chat.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("goes-back");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
process.env.STUB_LOG = join(home, "stub.log");
process.env.STUB_DOWN = join(home, "down");
process.env.SB_OPENMODEL_RETRY_MS = "20";

// (the open model's provider: remembers nothing itself, and refuses a request with "poison" in it, wherever that is, once the
//  model has made a step on it: what's refused before any step doesn't stay in its record, so nothing would be refused again)
const asked = [];
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(q) {
  const b = await q.json().catch(() => null);
  if (!b?.messages) return new Response("{}", { status: 404 });
  const said = b.messages.filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : m.content.map((c) => c.text ?? "").join("")));
  if (b.messages.at(-1)?.role !== "tool") asked.push(said);
  for (const gate = /^do:(gate-\w+)/.exec(said.at(-1) ?? "")?.[1]; gate && !existsSync(join(home, gate));) await sleep(25);
  if (existsSync(process.env.STUB_DOWN)) return Response.json({ error: { message: "busy" } }, { status: 503 });
  const bad = b.messages.findIndex((m) => m.role === "user" && /(^|\n(> )?)poison\b/.test(typeof m.content === "string" ? m.content : m.content.map((c) => c.text ?? "").join("")));
  if (bad >= 0 && !b.messages.slice(bad).some((m) => m.role === "tool")) return new Response(`data: ${JSON.stringify({ id: "g", model: "a/b", choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: `c${asked.length}`, type: "function", function: { name: "read", arguments: '{"path":"a.txt"}' } }] }, finish_reason: "tool_calls" }] })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
  if (bad >= 0) return Response.json({ error: { code: 403, message: "flagged: violence", metadata: { provider_name: "X" } } }, { status: 403 });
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
    dir: join(dir, "chats"), alone: true, goesBack: false, account: () => acc(who), onBack: (c) => back.push(c), log: (s) => said.push(s),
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
const settled = (C, c) => until(() => !C.isRunning(c) && !its(C, c).queued, 20_000);

for (const agent of ["claude", "codex", "open"]) await part(`${agent}: requests it never got, before and after going back`, async () => {
  Object.assign(process.env, { CLAUDE_CONFIG_DIR: join(home, "claude-config"), CODEX_HOME: join(home, "codex-home") });
  const boot = () => startHost({ dir: join(home, `unheard-${agent}`), name: "lab", home, work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: `http://127.0.0.1:${server.port}/api/v1` }, goesOn: { waits: [30] }, log: () => {} });
  let H = boot(), C = H.chats; const c = C.create(agent, "x").id, times = (s, x) => s.split(x).length - 1, last = () => told(C, c).at(-1);
  if (agent === "open") C.set(c, { model: H.models.add({ provider: "openrouter", model: "a/b", name: "a", key: "sk-or-v1-0123456789abcdef0123" }).id });
  /** the provider is down for it, and for the host's own try after it */
  const lost = async (text) => { const k = ends(C, c).length; writeFileSync(process.env.STUB_DOWN, ""); say(C, c, text); await until(() => ends(C, c).length >= k + 2 && !C.isRunning(c), 20_000); rmSync(process.env.STUB_DOWN); return ends(C, c).at(-1); };
  // (given again to each: whether an agent's own record has such a request isn't known, and the agent is told that it may)
  const along = 1;
  await turn(C, c, "remember pear");
  const a = await lost("paint the gate"), e = await turn(C, c, "poison one"), g1 = last();
  ok(!!a.unanswered === !!along && !a.again && e.kind === "filter" && times(g1, "paint the gate") === along, "a request it never got goes with the next message, which is refused", [a, e, g1]);
  // (it was given to a turn that was refused: it may be what the filter refused, so the host gives it to nobody again)
  const again = await turn(C, c, "sweep the yard"), g2 = last();
  ok(again.kind === "filter" && !/paint the gate|poison/.test(g2), "till it goes back it's refused again; what its session has isn't given again", [g2, again]);
  ok(await C.backTo(c, its(C, c).stopped?.turn), "it goes back", its(C, c));
  const b = await lost("oil the lock"); H.stop(); H = boot(); C = H.chats;
  await turn(C, c, "count the hens"); const g3 = last();
  ok(!!b.unanswered === !!along && times(g3, "oil the lock") === along && times(g3, "count the hens") === 1 && !/paint the gate|poison|sweep the yard/.test(g3), "after it only what came since goes along: nothing of what was cut away", [b, g3]);
  ok(times(g3, "your provider's filter refused") === 1, "…and it's told that it went back, as nothing answered it before", g3);
  ok(await knows(C, c) === "pear" && !/oil the lock|filter refused/.test(last()), "it has what it knew before, and the message after is an ordinary one", last());
  H.stop();
});
for (const agent of ["claude", "codex", "open"]) {
  await part(`${agent}: at the person's press`, async () => {
    let C = open("press");
    const c = make(C, agent);
    await turn(C, c, "remember pear");
    const good = evs(C, c).at(-1).params.turn_id ?? evs(C, c).findLast((e) => e.params.turn_id).params.turn_id, was = { ...C.get(c).meta };
    ok(!its(C, c).stopped && !await C.backTo(c, good) && !("places" in its(C, c)), "a turn that ended well: nothing to go back from, and the list says nothing of places", its(C, c));
    const e = await turn(C, c, `poison ${"x".repeat(60)} ${"y".repeat(60)}`), s = its(C, c).stopped;
    ok(e.kind === "filter" && s?.back?.turn === good && !s.further && !s.stuck, "refused once: the list says that it can go back, and to where", s);
    ok(await C.backTo(c, "another") === false, "a press for another turn does nothing");
    const [a, b] = await Promise.all([C.backTo(c, s.turn), C.backTo(c, s.turn)]), m = C.get(c).meta;
    ok(a === true && b === false && evs(C, c, "chat.back").length === 1 && evs(C, c, "chat.back")[0].params.to === good, "pressed (twice): it goes back once, and the log says to which turn", [a, b, evs(C, c, "chat.back")]);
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
    ok(/^\[From this host \(Sagebrush\): your provider's filter refused a message of the person's after your last turn here, so that and what came after it aren't in your context, though files changed since are as they were left\. The person may send it again\.\]\n\nwhat fruit/.test(g), "…and it was told so, with nothing of the refused message", g);
    ok(await knows(C, c) === "pear" && !/^\[From this host/.test(told(C, c).at(-1)), "…once: the message after has it no more", told(C, c).at(-1));
    ok(C.get(c).meta.back === undefined && C.get(c).meta.from === undefined && C.get(c).meta.places.length === 3, "…and it can go back to each of its turns", C.get(c).meta);
    ok(told(C, c).filter((t) => t.startsWith("poison")).length === 1, "what was refused was sent once in all");
    // ---- a second time, in the new session
    await turn(C, c, "remember plum"); await turn(C, c, "poison again");
    ok(await C.backTo(c, its(C, c).stopped.turn) && await knows(C, c) === "plum", "a refusal later on: back to just before that", [words(C, c), C.said]);
    C.stopAll();
  });
}

for (const agent of ["claude", "codex", "open"]) await part(`${agent}: pressed while the next message runs, and others wait`, async () => {
  const C = open(`behind-${agent}`), c = make(C, agent), gate = (x) => writeFileSync(join(home, `gate-${agent}${x}`), ""), runs = () => until(() => C.isRunning(c), 5000), row = () => its(C, c);
  await turn(C, c, "remember pear"); const good = evs(C, c).findLast((e) => e.params.turn_id).params.turn_id;
  await turn(C, c, "poison one"); const s = row().stopped, at = s.back.at;
  say(C, c, `do:gate-${agent}1`); await runs(); say(C, c, "what fruit"); say(C, c, "is it raining");
  ok(row().running && row().queued === 2 && !row().stopped && JSON.stringify(row().refused) === JSON.stringify({ turn: s.turn, back: { turn: good, at } }), "the list says that the agent can go back, though a turn runs", row());
  ok(await C.backTo(c, "another") === false && await C.backTo(c, s.turn) === "soon" && await C.backTo(c, s.turn) === "soon" && row().refused.soon === true && !evs(C, c, "chat.back").length, "pressed: it says that it will once that turn has ended, and nothing is cut off", row());
  const k = ends(C, c).length; gate(1);
  await until(() => ends(C, c).length >= k + 2 && !C.isRunning(c) && !row().queued, 20_000);
  const all = evs(C, c), back = all.findIndex((e) => e.method === "chat.back"), next = all.findIndex((e) => e.method === "chat.receipt" && e.params.state === "started" && all.find((x) => x.method === "chat.message" && x.params.id === e.params.id)?.params.text === "what fruit");
  ok(ends(C, c)[k].kind === "filter" && back > 0 && next > back && all[back].params.to === good && evs(C, c, "chat.back").length === 1, "that turn is refused as well: the agent goes back once, before it's given what waits", [back, next, ends(C, c)]);
  ok(ends(C, c).slice(k + 1).every((e) => e.outcome === "completed") && evs(C, c).some((e) => e.params.event?.type === "text_delta" && /pear/.test(e.params.event.text)) && !row().refused && !row().stopped, "…which is answered, with what it knew before the refusal", [ends(C, c), C.said]);
  await turn(C, c, "remember fig");
  // (it can't go back after all: said, and what waits is given to it all the same)
  await turn(C, c, "poison two"); const s2 = row().stopped, n0 = evs(C, c, "chat.notice").length, d = agent === "open" ? C.openModels : C[agent], real = d.back;
  say(C, c, `do:gate-${agent}2`); await runs(); say(C, c, "is it raining"); await C.backTo(c, s2.turn);
  d.back = async () => { throw new Error("no such place"); }; const k2 = ends(C, c).length; gate(2);
  await until(() => ends(C, c).length >= k2 + 2 && !C.isRunning(c), 20_000); d.back = real;
  ok(evs(C, c, "chat.notice").slice(n0).some((e) => /^The agent didn't go back: no such place/.test(e.params.text)) && ends(C, c).length === k2 + 2 && !row().queued && row().stopped?.back?.turn === s2.back.turn, "it can't go back: the chat says so, what waited is given to it, and it can be pressed again", [evs(C, c, "chat.notice").slice(n0), row()]);
  // (cleared, or stopped by the person, while it's to go back)
  say(C, c, `do:gate-${agent}3`); await runs(); const s3 = row().refused; await C.backTo(c, s3.turn); C.interrupt(c);
  await until(() => evs(C, c, "chat.back").length === 2 && !C.isRunning(c), 20_000);
  ok(evs(C, c, "chat.back").length === 2 && await knows(C, c) === "fig", "the turn that ran is stopped by the person: it goes back then", [evs(C, c, "chat.back"), C.said]);
  await turn(C, c, "poison three"); say(C, c, `do:gate-${agent}4`); await runs(); await C.backTo(c, row().refused.turn); await C.clear(c, true);
  ok(!row().refused && evs(C, c, "chat.back").length === 2 && await knows(C, c) !== "fig", "cleared meanwhile: there's nothing to go back to any more", row());
  if (agent === "claude") {
    // (that turn ends well after all)
    await turn(C, c, "remember plum"); await turn(C, c, "poison four"); const f = join(C.folder, "acc-one"), files = [...new Bun.Glob("**/*.jsonl").scanSync(f)].map((x) => join(f, x)).filter((x) => readFileSync(x, "utf8").includes('{"poison":true}'));
    for (const x of files) writeFileSync(x, readFileSync(x, "utf8").replaceAll('{"poison":true}\n', ""));
    say(C, c, `do:gate-${agent}5`); await runs(); const r = await C.backTo(c, row().refused.turn), k5 = ends(C, c).length; say(C, c, "what fruit"); gate(5);
    await until(() => ends(C, c).length >= k5 + 2 && !C.isRunning(c), 20_000);
    ok(files.length > 0 && r === "soon" && ends(C, c)[k5].outcome === "completed" && evs(C, c, "chat.back").length === 2 && !row().refused, "that turn ends well: nothing is refused any more, so the agent stays where it is", [files, r, ends(C, c).slice(k5), row()]);
  }
  C.stopAll();
});
for (const agent of ["claude", "codex", "open"]) for (const how of ["is refused", "is refused, and another waits"]) await part(`${agent}: pressed, and the turn that runs ends as its provider is busy; the host's own try ${how}`, async () => {
  Object.assign(process.env, { CLAUDE_CONFIG_DIR: join(home, "claude-config"), CODEX_HOME: join(home, "codex-home") });
  const key = `${agent}b${how.length}`, H = startHost({ dir: join(home, `busy-${key}`), name: "lab", home, work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: `http://127.0.0.1:${server.port}/api/v1` }, goesOn: { waits: [1500] }, log: () => {} });
  const C = H.chats, c = C.create(agent, "x").id;
  if (agent === "open") C.set(c, { model: H.models.add({ provider: "openrouter", model: "a/b", name: "a", key: "sk-or-v1-0123456789abcdef0123" }).id });
  await turn(C, c, "remember pear"); await turn(C, c, "poison one"); const s = its(C, c).stopped, k = ends(C, c).length, k0 = told(C, c).length;
  say(C, c, `do:gate-${key} paint the gate`); await until(() => C.isRunning(c), 5000);
  const r = await C.backTo(c, s.turn);
  writeFileSync(process.env.STUB_DOWN, ""); await sleep(50); writeFileSync(join(home, `gate-${key}`), "");
  await until(() => ends(C, c).length > k && !C.isRunning(c), 20_000); rmSync(process.env.STUB_DOWN, { force: true });
  const e = ends(C, c)[k], first = its(C, c), backs = () => evs(C, c, "chat.back").length;
  ok(r === "soon" && e.kind === "overloaded" && !!e.again && backs() === 0 && !!first.stopped, "it doesn't go back yet: the host tries that message again first, as ever", [r, e, first]);
  if (how.includes("another")) say(C, c, "what fruit");
  await until(() => ends(C, c).length > k + 1 && !C.isRunning(c) && !its(C, c).queued, 20_000); await sleep(300);
  const l = ends(C, c).slice(k), last = told(C, c).at(-1);
  ok(l.length === 2 && l[1].kind === "filter" && last.includes("paint the gate") && last.includes("what fruit") === how.includes("another"), "it's given that message again, with what waited", [l, last]);
  ok(backs() === 1 && !its(C, c).stopped && await knows(C, c) === "pear", "…and as that is refused it goes back, once, to what it knew before", [backs(), its(C, c)]);
  H.stop();
});
await part("never beyond a Clear, nor to another agent's place", async () => {
  const C = open("clear"), c = make(C, "claude"), x = make(C, "codex");
  await turn(C, c, "remember pear"); await C.clear(c); await turn(C, c, "poison one");
  ok(!its(C, c).stopped.back && await C.backTo(c, its(C, c).stopped.turn) === false, "refused in the first turn after a Clear: there's nothing to go back to", its(C, c).stopped);
  await turn(C, c, "poison two");
  ok(!evs(C, c, "chat.back").length && its(C, c).stopped.stuck && C.isStuck(c), "…so after two it's stuck, as before, and can be cleared", its(C, c).stopped);
  ok(C.wake(c, { id: "w1", text: "a watch" }) === "busy" && /waits here, until you have the agent go back to before that, clear its context, or write to it/.test(evs(C, c, "chat.notice").at(-1).params.text), "…what wakes it waits, and the chat says for what");
  // ---- another agent in between: each has its own places
  await turn(C, x, "remember pear"); C.set(x, { agent: "claude" }); await turn(C, x, "poison one");
  ok(!its(C, x).stopped.back, "another agent's first turn refused: it has no place of its own", its(C, x).stopped);
  C.set(x, { agent: "codex" }); await turn(C, x, "poison two");
  ok(await C.backTo(x, its(C, x).stopped.turn) && await knows(C, x) === "pear", "…the first one, back again, has", [evs(C, x, "chat.back"), words(C, x)]);
  C.stopAll();
});

await part("two agents in turns: each goes back to its own places, for its own refusal", async () => {
  let C = open("both"); const c = make(C, "claude"), x = make(C, "codex"), y = make(C, "codex"), as = (id, agent) => C.set(id, { agent });
  // ---- another agent is chosen, from another page say, after the refusal
  await turn(C, c, "remember pear"); as(c, "codex"); await turn(C, c, "remember apple"); await turn(C, c, "poison one");
  const refused = its(C, c).stopped.turn; as(c, "claude"); const m = JSON.stringify(C.get(c).meta);
  ok(!its(C, c).stopped?.back && await C.backTo(c, refused) === false && !evs(C, c, "chat.back").length && JSON.stringify(C.get(c).meta) === m, "Codex was refused, and Claude Code is next: that one has nothing to go back from, and a press from before does nothing", [its(C, c).stopped, evs(C, c, "chat.back")]);
  as(c, "codex");
  ok(its(C, c).stopped.back && await C.backTo(c, refused) === true && await knows(C, c) === "apple", "…Codex, chosen again, can still go back", [words(C, c), C.said]);
  // ---- one goes back: the other's later places stay
  await turn(C, x, "remember apple"); as(x, "claude"); await turn(C, x, "remember fig"); await turn(C, x, "remember pear"); as(x, "codex"); await turn(C, x, "poison one");
  ok(await C.backTo(x, its(C, x).stopped.turn) && C.get(x).meta.places.map((p) => p.agent).join() === "codex,claude,claude", "Codex goes back to before Claude Code's turns: those are places still", C.get(x).meta.places);
  as(x, "claude"); await turn(C, x, "poison two"); const once = its(C, x).stopped; await turn(C, x, "poison three"); const twice = its(C, x).stopped;
  ok(once.back && !once.back.further && twice.stuck && twice.back && !twice.back.further && twice.back.turn === once.back.turn, "…Claude Code is refused, once and twice: it hasn't gone back itself yet, so it's offered its last place, not one further", [once, twice]);
  ok(await C.backTo(x, twice.turn) && await knows(C, x) === "pear", "…and has what it knew there", [words(C, x), C.said]);
  // ---- killed after it was noted, before its log says so
  await turn(C, y, "remember apple"); as(y, "claude"); await turn(C, y, "remember pear"); as(y, "codex"); await turn(C, y, "poison one");
  const l = C.get(y), own = l.meta.places.find((p) => p.agent === "codex").turn, save = l.saveMeta, append = l.append; let noted;
  l.saveMeta = (v) => { save.call(l, v); if (v?.back && !noted) noted = readFileSync(join(l.dir, "meta.json")); };
  l.append = (k, ...r) => { if (k === "chat.back") throw new Error("no space"); return append.call(l, k, ...r); };
  try { await C.backTo(y, its(C, y).stopped.turn); } catch {}
  l.append = append; l.saveMeta = save; C.stopAll(); writeFileSync(join(l.dir, "meta.json"), noted); C = open("both");
  ok(evs(C, y, "chat.back").length === 1 && evs(C, y, "chat.back")[0].params.to === own, "killed before its log said so: the next start says to which of its own turns", [own, evs(C, y, "chat.back")]);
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

await part("a command after a refusal", async () => {
  const C = open("command"), c = make(C, "claude");
  await turn(C, c, "remember pear"); const good = C.get(c).meta.places.at(-1).turn; await turn(C, c, "do:filter one");
  const k = ends(C, c).length; C.send(c, { id: "cmd", text: "/compact", command: true }); await until(() => ends(C, c).length > k && !C.isRunning(c), 15_000);
  ok(ends(C, c).at(-1).outcome === "completed" && C.get(c).meta.places.at(-1).turn === good, "its end is no place to go back to: what was refused is still in there", C.get(c).meta.places);
  C.stopAll();
});

await part("an id its program made that no host knows the form of", async () => {
  let C = open("odd"), c = make(C, "claude");
  await turn(C, c, "remember pear"); const l = C.get(c), good = l.meta.places.at(-1), save = l.saveMeta;
  for (const spot of [{ in: good.in, id: "../../x" }, { in: "a b", id: good.id }, { in: good.in }]) C.keepPlace(l, good.turn, "claude", spot);
  ok(JSON.stringify(l.meta.places) === JSON.stringify([good]), "it's no place to go back to, and isn't written", l.meta.places);
  // (written all the same, by another host say)
  save.call(l, { ...l.meta, places: [good, { ...good, id: "../../x" }, null], back: { at: "x" }, from: { in: "a b" }, put: "../../x", goes: 7 }); C.stopAll();
  C = open("odd");
  const m = C.get(c)?.meta;
  ok(m && JSON.stringify(m.places) === JSON.stringify([good]) && !["back", "from", "put", "goes"].some((k) => k in m), "a chat whose file has such ones opens, without them", m);
  ok(await knows(C, c) === "pear", "…and goes on", words(C, c));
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
  }
  // ---- it answers in a way no host knows: a sentence, and all is as it was
  for (const agent of ["claude", "codex"]) for (const how of ["odd", "silent"]) {
    process.env.STUB_NO_BACK = ""; const C = open(`${how}-${agent}`), c = make(C, agent);
    await turn(C, c, "remember pear"); process.env.STUB_NO_BACK = how; const was = { ...C.get(c).meta };
    await turn(C, c, "poison one"); let no = ""; const t = its(C, c).stopped.turn, had = evs(C, c, "chat.message").map((e) => e.params.text); try { await C.backTo(c, t); } catch (e) { no = e.message; }
    ok(/^the agent didn't go back: ./i.test(no) && !evs(C, c, "chat.back").length && C.get(c).meta.session === was.session && C.get(c).meta.thread === was.thread && !C.isRunning(c), `${agent}, an unexpected answer (${how}): it says so, with the program's own words if it had any, and its session is as it was`, no);
    ok(had.length === 2 && JSON.stringify(evs(C, c, "chat.message").map((e) => e.params.text)) === JSON.stringify(had) && its(C, c).stopped?.turn === t, "…the chat has all its messages, and still says what was refused", its(C, c).stopped);
    process.env.STUB_NO_BACK = ""; await C.clear(c); const e = await turn(C, c, "what fruit");
    ok(e.outcome === "completed", "…and it goes on once its context is cleared", e);
    C.stopAll();
  }
  // ---- its record is gone meanwhile
  const C = open("gone"), c = make(C, "claude");
  await turn(C, c, "remember pear"); await turn(C, c, "poison one");
  const m = C.get(c).meta; rmSync(join(C.folder, "acc-one", "projects"), { recursive: true }); rmSync(join(C.folder, "chats", c, "agent", "claude-transcript.jsonl"));
  let no = ""; try { await C.backTo(c, its(C, c).stopped.turn); } catch (e) { no = e.message; }
  ok(/isn't in its own record any more/.test(no) && C.get(c).meta.session === m.session, "its record is gone: said, and nothing is changed", no);
  C.stopAll();
});

for (const agent of ["claude", "codex", "open"]) await part(`${agent}: a watch's message refused, and twice in a row`, async () => {
  const C = open("twice"), c = make(C, agent);
  for (const f of ["apple", "pear"]) await turn(C, c, `remember ${f}`);
  const first = C.get(c).meta.places[0].turn;
  C.wake(c, { id: "w1", text: "poison w" }); await until(() => its(C, c).stopped?.back); await C.backTo(c, its(C, c).stopped.turn); await turn(C, c, "poison one");
  ok(/filter refused something after your last turn here, .* It may come again\.\]/.test(told(C, c).at(-1)) && its(C, c).stopped.back?.further === true && its(C, c).stopped.back.turn === first, "a watch's: it isn't said to be the person's; refused once after that: that place didn't help, and the one before it is offered", [told(C, c).at(-1), its(C, c).stopped]);
  await turn(C, c, "what fruit"); const s = its(C, c).stopped;
  ok(/filter refused something after/.test(told(C, c).at(-1)) === (agent !== "open"), "…refused before it did anything: it's told so again (the open model had made a step: it has it)", told(C, c).at(-1));
  ok(s.stuck && s.back?.further === true && C.isStuck(c), "refused twice after it went back: still that one", s);
  ok(C.wake(c, { id: "w2", text: "a watch" }) === "busy" && C.holdsWakes(c), "what wakes it waits");
  ok(await C.backTo(c, s.turn) && !C.isStuck(c) && C.wake(c, { id: "w3", text: "a watch" }) === true, "back there, it doesn't any more"); await settled(C, c);
  ok(/filter refused something after/.test(told(C, c).at(-1)) && await knows(C, c) === "apple", "…and its agent has what it knew then", [told(C, c).at(-1), words(C, c)]);
  C.stopAll();
});

for (const agent of ["claude", "codex", "open"]) await part(`${agent}: refused again right after it went back: which places are offered, and the one that's chosen`, async () => {
  let C = open("choose"); const c = make(C, agent), fruits = ["apple", "fig", "plum", "pear"], turns = [], t0 = Date.now();
  for (const f of fruits) { await turn(C, c, `remember ${f}`); turns.push(C.get(c).meta.places.at(-1).turn); }
  await turn(C, c, "poison one"); const s1 = its(C, c).stopped, b1 = s1.back;
  ok(b1.turn === turns[3] && !b1.further && !b1.earlier, "the first time: its last good turn alone", b1);
  ok(await C.backTo(c, s1.turn, turns[1]) === false && await C.backTo(c, s1.turn, "nosuch") === false && !evs(C, c, "chat.back").length, "…and no other can be asked for");
  ok(await C.backTo(c, s1.turn, turns[3]) === true && C.whyNot(c, s1.turn) === "done" && await C.backTo(c, s1.turn) === false, "it goes back, once: another press for that turn does nothing, and it's said that it was done", C.whyNot(c, s1.turn));
  await turn(C, c, "poison two"); C.stopAll(); C = open("choose"); const s2 = its(C, c).stopped, b2 = s2?.back;
  const starts = turns.map((t) => evs(C, c).find((e) => e.params.turn_id === t && e.params.event?.type === "turn_started").t);
  ok(b2?.further === true && b2.turn === turns[2] && b2.earlier?.map((x) => x.turn).join() === [turns[1], turns[0]].join(), "refused at once again, also after a restart: the place before that one, and those before it, the latest first", [b2, turns]);
  ok(b2.earlier.every((x, i) => Math.abs(x.at - starts[1 - i]) < 1000 && x.at >= t0) && b2.earlier.every((x) => !("yours" in x)), "…each with when that turn began", [b2, starts]);
  ok(stoppedOf({ stopped: s2 })?.back?.further === true, "a page that knows nothing of the list reads it as before", stoppedOf({ stopped: s2 }));
  ok(await C.backTo(c, s2.turn, turns[3]) === false && await C.backTo(c, s2.turn, turns[0]) === true && evs(C, c, "chat.back").at(-1).params.to === turns[0], "not the place that didn't help; the earliest can be chosen", evs(C, c, "chat.back"));
  ok(await knows(C, c) === "apple", "…and its agent has what it knew then, and nothing after it", words(C, c));
  const n = C.get(c).meta.places.map((p) => p.turn);
  ok(n[0] === turns[0] && n.length === 2, "the places after it are gone", n);
  // ---- with nothing before it: that one once more, for what came after it, and then none
  C.clear(c); await turn(C, c, "remember fig"); await turn(C, c, "poison one"); const only = its(C, c).stopped; await C.backTo(c, only.turn); await turn(C, c, "poison two"); const again = its(C, c).stopped;
  ok(again.back?.turn === only.back.turn && !again.back.further && !again.back.earlier, "with no earlier place, refused once: the same one, not said to be another", again);
  await turn(C, c, "what fruit"); ok(its(C, c).stopped.stuck && !its(C, c).stopped.back && its(C, c).stopped.afresh, "…refused twice: none, only an empty context", its(C, c).stopped);
  C.stopAll();
});

await part("another turn runs by then: the chosen place holds till that one ends", async () => {
  const C = open("soon"), c = make(C, "open"); const turns = [];
  for (const f of ["apple", "fig", "pear"]) { await turn(C, c, `remember ${f}`); turns.push(C.get(c).meta.places.at(-1).turn); }
  await turn(C, c, "poison one"); await C.backTo(c, its(C, c).stopped.turn); await turn(C, c, "poison two"); const t = its(C, c).stopped.turn, k = ends(C, c).length;
  say(C, c, "do:gate-soon"); await until(() => C.isRunning(c)); const r = its(C, c).refused;
  ok(r?.turn === t && r.back.turn === turns[1] && r.back.further && r.back.earlier?.[0].turn === turns[0], "while the next turn runs, the same places are offered", its(C, c));
  ok(await C.backTo(c, t, turns[2]) === false && await C.backTo(c, t, turns[0]) === "soon" && its(C, c).refused?.soon === true, "one is chosen: soon", its(C, c));
  writeFileSync(join(home, "gate-soon"), ""); await until(() => ends(C, c).length > k && !C.isRunning(c) && evs(C, c, "chat.back").length === 2, 15_000);
  ok(evs(C, c, "chat.back").at(-1).params.to === turns[0] && await knows(C, c) === "apple", "…and it goes back to that one", evs(C, c, "chat.back"));
  C.stopAll();
});

await part("after Codex's summary, the person's messages are still in there", async () => {
  const C = open("summed"), c = make(C, "codex"), x = make(C, "claude");
  await turn(C, c, "remember apple"); await turn(C, c, "remember fig please compact"); await turn(C, c, "remember plum"); await turn(C, c, "remember pear");
  const y = C.get(c).meta.places.map((p) => p.yours === true).join();
  ok(y === "false,true,true,true", "the places from the summary on say so", C.get(c).meta.places);
  await turn(C, c, "poison one"); await C.backTo(c, its(C, c).stopped.turn); await turn(C, c, "poison two"); const b = its(C, c).stopped;
  ok(b.back.yours === true && b.back.earlier.map((p) => p.yours === true).join() === "true,false", "…and so does the list", b);
  await C.backTo(c, b.turn, b.back.earlier[1].turn); await turn(C, c, "remember lime");
  ok(!("summed" in its(C, c)) && !C.get(c).meta.places.at(-1).yours, "back before the summary: it's no longer so", C.get(c).meta);
  await turn(C, x, "remember apple please compact"); ok(!C.get(x).meta.places.at(-1).yours, "Claude Code's isn't said to keep them", C.get(x).meta.places);
  C.stopAll();
});

await part("Claude Code: to before a summary, after it went back already", async () => {
  // (the session it's in then began from another one, and has nothing from before the summary: that place is in the first)
  for (const gone of [false, true]) {
    let C = open(`before-${gone}`); const c = make(C, "claude"), file = (s) => { const d = join(C.folder, "acc-one", "projects"); return join(d, readdirSync(d)[0], `${s}.jsonl`); };
    for (const t of ["remember apple", "remember fig", "compact it", "remember plum", "remember pear"]) await turn(C, c, t);
    const turns = C.get(c).meta.places.map((p) => p.turn), first = C.get(c).meta.session, had = readFileSync(file(first), "utf8");
    await turn(C, c, "poison one"); await C.backTo(c, its(C, c).stopped.turn); ok(await knows(C, c) === "pear", "it went back once");
    await turn(C, c, "remember lime"); await turn(C, c, "poison two"); await C.backTo(c, its(C, c).stopped.turn); await turn(C, c, "poison three"); C.stopAll(); C = open(`before-${gone}`);
    ok(readFileSync(file(first), "utf8").startsWith(had) && C.get(c).meta.places.filter((p) => turns.includes(p.turn)).every((p) => p.of === first && p.in === C.get(c).meta.session), "the first session's file is as it was, and its places say so", C.get(c).meta.places);
    const s = its(C, c).stopped, all = [s.back, ...s.back.earlier].map((p) => p.turn);
    if (!gone) { ok(all.includes(turns[1]) && await C.backTo(c, s.turn, turns[1]) === true && await knows(C, c) === "fig" && readFileSync(file(first), "utf8").startsWith(had), "…to before the summary: it has what it knew then", [words(C, c), C.said]); C.stopAll(); continue; }
    rmSync(file(first)); let no = ""; try { await C.backTo(c, s.turn, turns[1]); } catch (e) { no = e.message; }
    const left = its(C, c).stopped.back, still = [left, ...left?.earlier ?? []].map((p) => p?.turn);
    ok(/isn't in its own record any more/.test(no) && !still.includes(turns[1]) && !still.includes(turns[0]) && still.includes(turns[3]), "the first session is gone: it's said, that place and those before it aren't offered any more, and those after are", [no, still, turns]);
    ok(await C.backTo(c, its(C, c).stopped.turn, turns[3]) === true && await knows(C, c) === "plum", "…and one of them does", [words(C, c), C.said]);
    C.stopAll();
  }
});

await part("which places are kept", async () => {
  const H = 3_600_000, now = 1_800_000_000_000, at = (ms, agent = "claude") => ({ in: "s", id: `i${ms}`, turn: `t${ms}`, at: now - ms, agent });
  const many = Array.from({ length: 3000 }, (_, i) => at((3000 - i) * 5 * 60_000)), k = thinned(many, now), older = k.slice(0, -PLACES);
  ok(k.length <= 40 && k.slice(-PLACES).every((p, i) => p === many.at(i - PLACES)), "the last eight, all of them, and forty at most", k.length);
  const hours = older.filter((p) => now - p.at <= 24 * H), days = older.filter((p) => now - p.at > 24 * H);
  ok(hours.length >= 23 && new Set(hours.map((p) => Math.floor(p.at / H))).size === hours.length && days.length >= 6 && new Set(days.map((p) => Math.floor(p.at / (24 * H)))).size === days.length, "before them one of each hour for a day, then one of each day", [hours.length, days.length]);
  let step = []; for (const p of many) step = thinned([...step, p], p.at); const s = thinned(step, now);
  ok(s.length >= 36 && s.slice(-PLACES).every((p, i) => p === many.at(i - PLACES)) && s.at(0).at < now - 6 * 24 * H, "the same as they come one by one", [s.length, (now - s[0].at) / H]);
  const two = thinned([...many.map((p) => ({ ...p, agent: "codex" })).slice(0, 5), ...many.slice(-30)], now);
  ok(two.filter((p) => p.agent === "codex").length === 5, "another agent's are counted by themselves", two.length);
  // ---- an open model's sessions are files: just those
  const C = open("files"), c = make(C, "open"); for (let i = 0; i < 11; i++) await turn(C, c, `remember f${i}`);
  const files = () => readdirSync(join(C.folder, "chats", c, "agent")).filter((f) => f.startsWith("openmodel-after-")).map((f) => f.slice(16, -5)).sort().join(), kept = () => C.get(c).meta.places.map((p) => p.turn).sort().join();
  ok(files() === kept() && C.get(c).meta.places.length >= PLACES, "an open model's: a file of each, and no other", [files(), kept()]);
  C.stopAll();
});

await part("what comes as it goes back", async () => {
  const C = open("busy"), c = make(C, "codex"), slow = () => { process.env.STUB_INIT_DELAY_MS = "1200"; }, off = () => { delete process.env.STUB_INIT_DELAY_MS; };
  await turn(C, c, "remember pear"); await turn(C, c, "poison one"); slow();
  let p = C.backTo(c, its(C, c).stopped.turn); await sleep(100);
  ok(C.wake(c, { id: "w1", text: "a watch" }) === "busy" && !evs(C, c, "chat.notice").length && !C.isStuck(c), "a wake waits with its watch");
  ok(say(C, c, "what fruit") === "queued" && its(C, c).queued === 1 && !its(C, c).running && !its(C, c).stopped?.back, "a message waits, and going back isn't offered", its(C, c));
  let no = ""; try { C.set(c, { agent: "claude" }); } catch (e) { no = e.message; }
  ok(!!no && C.get(c).meta.agent === "codex", "its agent can't be changed just then", no);
  ok(!C.interrupt(c) && !evs(C, c, "chat.stop").length, "a Stop has nothing to stop", evs(C, c).slice(-2));
  ok(await p === true, "…it's back"); off(); await until(() => ends(C, c).length === 3); await settled(C, c);
  ok(/pear/.test(words(C, c)) && evs(C, c, "chat.back").length === 1, "…and the message that waited is answered, with what it knew", [words(C, c), ends(C, c)]);
  await turn(C, c, "poison two"); slow(); p = C.backTo(c, its(C, c).stopped.turn); await sleep(100); await C.clear(c, true); off();
  ok(await p === true && evs(C, c).findLastIndex((e) => e.method === "chat.cleared") > evs(C, c).findLastIndex((e) => e.method === "chat.back") && C.get(c).meta.places === undefined && C.get(c).meta.back === undefined, "cleared meanwhile: that comes after it", evs(C, c).slice(-3));
  ok(await knows(C, c) === "unknown" && !/^\[From this host/.test(told(C, c).at(-1)), "…and its agent knows nothing from before", words(C, c));
  // ---- archived as it goes back
  { const d = make(C, "codex"); await turn(C, d, "remember plum"); await turn(C, d, "poison one"); slow(); p = C.backTo(d, its(C, d).stopped.turn); await sleep(100); say(C, d, "what fruit");
    const gone = C.archive(d); off(); const did = [await p, await gone]; await sleep(200);
    const log = C.awayLog(d).after(0, Number.MAX_SAFE_INTEGER), waited = log.findLast((e) => e.method === "chat.message"), fell = log.filter((e) => e.method === "chat.receipt" && e.params.id === waited.params.id).at(-1)?.params;
    ok(did[0] === true && did[1] === true && !C.busy() && fell?.state === "dropped" && fell.reason === "archived" && log.filter((e) => e.params.event?.type === "turn_started").length === 2, "archived meanwhile: it goes back first, and what waited isn't given", [did, log.slice(-6)]);
    const out = C.unarchive(d); await turn(C, d, "hello"); ok(out && await knows(C, d) === "plum", "…back out, its agent has what it knew then", words(C, d)); }
  { const d = make(C, "codex"), runs = () => until(() => C.isRunning(d), 5000); await turn(C, d, "remember plum"); await turn(C, d, "poison one");
    say(C, d, "do:gate-archived"); await runs(); const s = await C.backTo(d, its(C, d).refused.turn); let why = ""; const gone = await C.archive(d).catch((e) => { why = e.message; }); await sleep(200);
    ok(s === "soon" && gone === true && !C.busy() && !C.awayLog(d).after(0, Number.MAX_SAFE_INTEGER).some((e) => e.method === "chat.back"), "archived in the turn after which it was to go back: that turn is stopped, and it's archived where it was", [s, gone, why]); }
  // ---- an update that waits for what runs
  await turn(C, c, "remember fig"); await turn(C, c, "poison three"); slow(); p = C.backTo(c, its(C, c).stopped.turn); await sleep(100);
  const n0 = C.busy(); C.paused = "updating"; C.interruptAll(); const n1 = C.busy(); off(); const back = await p; C.paused = null; await sleep(200); await settled(C, c);
  ok(n0 === 1 && n1 === 0 && back === true && !C.busy() && !evs(C, c, "chat.stop").length && evs(C, c, "chat.message").every((e) => e.params.author === "person") && await knows(C, c) === "fig", "an update waits for it, and one that can't wait has nothing to go on with there", [n0, words(C, c)]);
  C.stopAll();
});

await part("a host that stops as it goes back, is killed, or can't write", async () => {
  let C = open("halt"); const c = make(C, "claude"), x = make(C, "codex");
  await turn(C, x, "remember pear"); await turn(C, x, "poison one");
  process.env.STUB_INIT_DELAY_MS = "1200"; const was = C.get(x).meta.thread; let no = "", p = C.backTo(x, its(C, x).stopped.turn).catch((e) => { no = e.message; });
  await sleep(100); C.stopAll(); await p; delete process.env.STUB_INIT_DELAY_MS;
  ok(/stopped/.test(no) && !evs(C, x, "chat.back").length && C.get(x).meta.thread === was, "the host stops: it hasn't gone back", no);
  C = open("halt"); ok(await C.backTo(x, its(C, x).stopped.turn) && await knows(C, x) === "pear", "…and can after its next start", words(C, x));
  // ---- the log can't be written as it's said
  await turn(C, c, "remember pear"); await turn(C, c, "poison one"); const l = C.get(c), append = l.append, before = JSON.stringify(l.meta);
  l.append = (m, ...r) => { if (m === "chat.back") throw new Error("no space"); return append.call(l, m, ...r); };
  no = ""; try { await C.backTo(c, its(C, c).stopped.turn); } catch (e) { no = e.message; }
  ok(/no space/.test(no) && JSON.stringify(l.meta) === before && its(C, c).stopped.back, "what can't be written isn't done, and can be tried again", no);
  // ---- killed between the two writes
  const save = l.saveMeta; let noted; l.saveMeta = (m) => { save.call(l, m); if (m?.back && !noted) noted = readFileSync(join(l.dir, "meta.json")); };
  try { await C.backTo(c, its(C, c).stopped.turn); } catch {}
  l.append = append; l.saveMeta = save; C.stopAll(); writeFileSync(join(l.dir, "meta.json"), noted);
  C = open("halt");
  ok(evs(C, c, "chat.back").length === 1 && evs(C, c, "chat.back")[0].params.to === C.get(c).meta.places.at(-1).turn && !its(C, c).stopped, "killed after it was noted, before its log says so: that says it at the next start", evs(C, c).slice(-2));
  ok(await knows(C, c) === "pear", "…and it's back", words(C, c));
  C.stopAll(); C = open("halt"); ok(evs(C, c, "chat.back").length === 1, "…once"); C.stopAll();
});

await part("an open model: both or neither, whatever stops it", async () => {
  // (its session is a file of the host's own, put back after what says so is written: a copy of the folder at each step is a kill there)
  for (const further of [false, true]) {
    const name = `step${further}`, before = further ? "apple" : "pear", C = open(name), c = make(C, "open"), D = C.driver("open");
    await turn(C, c, "remember apple"); await turn(C, c, "remember pear"); await turn(C, c, "poison one");
    if (further) { await C.backTo(c, its(C, c).stopped.turn); await turn(C, c, "poison two"); await turn(C, c, "poison three"); }
    const l = C.get(c), backs = evs(C, c, "chat.back").length, now = its(C, c).stopped, at = [], real = { back: D.back, put: D.put, save: l.saveMeta, append: l.append };
    const copy = (step, then) => { const d = `${name}-${step}`; cpSync(C.folder, join(home, d), { recursive: true }); at.push([d, then]); };
    // ---- what can't be written isn't done, and what couldn't be put back yet is before the next turn
    for (const fails of ["note", "log"]) {
      l.saveMeta = (m) => { if (fails === "note" && m?.back) throw new Error("no space"); return real.save.call(l, m); };
      l.append = (m, ...r) => { if (fails === "log" && m === "chat.back") throw new Error("no space"); return real.append.call(l, m, ...r); };
      let no = ""; try { await C.backTo(c, now.turn); } catch (e) { no = e.message; }
      copy(fails, false);
      ok(/no space/.test(no) && !!now.back.further === further && its(C, c).stopped?.back?.turn === now.back.turn, `${further ? "one turn further" : "once"}: the ${fails} can't be written: it says so, and can be tried again`, [no, its(C, c).stopped]);
    }
    D.back = async (...r) => { const x = await real.back.apply(D, r); copy("looked", false); return x; };
    l.saveMeta = (m) => { real.save.call(l, m); copy(m?.put ? "noted" : "done", true); };
    l.append = (m, ...r) => { const x = real.append.call(l, m, ...r); if (m === "chat.back") copy("said", true); return x; };
    D.put = (...r) => { real.put.apply(D, r); copy("put", true); };
    ok(await C.backTo(c, now.turn) === true && at.map(([d]) => d.split("-")[1]).join() === "note,log,looked,noted,said,put,done", "each step, in order", at);
    Object.assign(D, { back: real.back, put: real.put }); Object.assign(l, { saveMeta: real.save, append: real.append }); C.stopAll();
    for (const [d, went] of at) {
      const K = open(d), was = evs(K, c, "chat.back").length - backs, e = await turn(K, c, "what fruit"), pear = asked.at(-1).some((x) => x.includes("remember pear"));
      ok(went ? was === 1 && e.outcome === "completed" && words(K, c) === `it is ${before}` && /filter refused/.test(asked.at(-1).at(-1)) && K.get(c).meta.put === undefined : was === 0 && e.kind === "filter" && pear, `…the host stops at "${d.split("-")[1]}": ${went ? "it's back, and says so" : "all is as it was"}`, [was, e, words(K, c), K.get(c).meta]);
      await K.stopAll();
    }
  }
  const C = open("later"), c = make(C, "open"), D = C.driver("open"), put = D.put; await turn(C, c, "remember pear"); await turn(C, c, "poison one");
  D.put = () => { throw new Error("no space"); };
  const did = await C.backTo(c, its(C, c).stopped.turn), n0 = asked.length; let no = ""; try { say(C, c, "what fruit"); } catch (e) { no = e.message; }
  await sleep(300);
  ok(did && asked.length === n0, "it's written down, and its session can't be put back yet: no turn runs with the one it had", [did, no, asked.length - n0]);
  D.put = put; ok(await knows(C, c) === "pear", "…and once it can, the next message is answered", words(C, c)); C.stopAll();
});

await part("a host killed as the first message after it is given", async () => {
  // (Claude Code's new session begins with a copy of the old one: the same words in there aren't the new message's)
  const C = open("kill"), c = make(C, "claude"), D = C.claude;
  await turn(C, c, "remember pear"); await turn(C, c, "poison one"); await C.backTo(c, its(C, c).stopped.turn);
  const m = D.mark(c), { from, session } = C.get(c).meta;
  ok(m?.from === from.id && m.f === undefined && isMark(m), "its place in the record: after what it copies", m);
  const at = join(C.folder, "acc-one", "projects", "x"), f = join(at, `${session}.jsonl`), l = (x) => JSON.stringify({ sessionId: session, timestamp: new Date().toISOString(), ...x }) + "\n", user = (uuid, text, more = {}) => l({ type: "user", uuid, message: { role: "user", content: text }, ...more }), theirs = (uuid, more = {}) => l({ type: "assistant", uuid, message: { role: "assistant", content: [{ type: "text", text: "I do" }] }, ...more });
  mkdirSync(at, { recursive: true });
  const has = (text) => { writeFileSync(f, text); return D.after(m, true)?.filter?.((x) => "said" in x).map((x) => x.said) ?? null; };
  ok(JSON.stringify(has(user("a", "go on") + theirs(from.id))) === "[]", "the copy alone: it wasn't given anything");
  ok(JSON.stringify(has(user("a", "go on") + theirs(from.id) + user("b", "what fruit"))) === '["what fruit"]', "…and what comes after it was");
  ok(JSON.stringify(has(user("a", "go on") + theirs("z", { forkedFrom: { sessionId: from.in, messageUuid: from.id } }) + user("b", "what fruit"))) === '["what fruit"]', "…also where the copies have names of their own");
  ok(has(user("a", "go on")) === null, "a copy that isn't whole says nothing");
  rmSync(f); C.stopAll();
});

await part("who may give a note: whoever may send a message, and nobody else", async () => {
  const C = open("who"), c = make(C, "claude"), t = new VerbTable(); registerChatVerbs(t, C); await turn(C, c, "remember pear");
  const may = async (kind, m, o) => (await t.call(m, { conversation: c, ...o }, { peer: { kind, id: "x" }, protocol: 1, signal: new AbortController().signal })).error?.code !== ERR.NOT_ALLOWED;
  for (const kind of AND_HOSTS) { const send = await may(kind, "chat.send", { id: `w-${kind}`, text: "what fruit" }), note = await may(kind, "chat.afresh", { turn: "t0", note: "x" }); ok(send === note && send === (kind !== "host"), `${kind}: both or neither`, [send, note]); }
  await settled(C, c); C.stopAll();
});

await part("on the whole host, as a page has it", async () => {
  Object.assign(process.env, { CLAUDE_CONFIG_DIR: join(home, "claude-config"), CODEX_HOME: join(home, "codex-home") });
  const H = startHost({ dir: join(home, "state"), name: "lab", home, work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
  const { client } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
  for (const agent of ["claude", "codex"]) {
    const c = H.chats.create(agent, "x").id, C = H.chats;
    await turn(C, c, "remember pear"); await turn(C, c, "poison one");
    const s = stoppedOf((await client.call("chat.list", {})).result.chats.find((x) => x.id === c));
    ok(s.back?.further === false, `${agent}: the page knows that it can go back`, s);
    ok((await client.call("chat.back", { conversation: c, turn: "t0" })).result?.back === false && (await client.call("chat.back", { conversation: c, turn: s.turn })).result?.back === true && await knows(C, c) === "pear", "…and has it do so", words(C, c));
    // ---- refused again: another place by its turn, and then an empty context with the person's words
    const row = async () => (await client.call("chat.list", {})).result.chats.find((x) => x.id === c).stopped, call = async (m, o) => client.call(m, { conversation: c, ...o });
    await turn(C, c, "remember fig"); await turn(C, c, "poison two"); const s2 = await row(); await call("chat.back", { turn: s2.turn }); await turn(C, c, "poison three"); const s3 = await row(), p = s3.back;
    ok(p.further && (await call("chat.back", { turn: s3.turn, to: "t0" })).result?.why === "gone" && !!(await call("chat.back", { turn: s3.turn, to: 7 })).error, "a place that isn't offered: gone; an odd one: an error", p);
    const last = p.earlier?.at(-1)?.turn ?? p.turn;
    ok((await call("chat.back", { turn: s3.turn, to: last })).result?.back === true && (await call("chat.back", { turn: s3.turn })).result?.why === "done", "…one that is, by its turn; pressed again: done", [s3, evs(C, c, "chat.back")]);
    const k = ends(C, c).length; await turn(C, c, "poison four"); const s4 = await row();
    ok(typeof (await call("chat.afreshNote", { turn: s4.turn })).result?.note === "string" && (await call("chat.afreshNote", { turn: "t0" })).result?.note === "" && !!(await call("chat.afresh", { turn: s4.turn, note: 7 })).error, "a beginning for a note, or none; a note that's no text: an error");
    ok((await call("chat.afresh", { turn: s4.turn, note: "remember lime" })).result?.cleared === true && (await call("chat.afresh", { turn: s4.turn, note: "remember lime" })).result?.why === "done", "an empty context with a note, once");
    await until(() => ends(C, c).length === k + 2 && !C.isRunning(c), 15_000); const m = evs(C, c, "chat.message").filter((e) => e.params.id === `note-${s4.turn}`);
    ok(m.length === 1 && m[0].params.author === "person" && !!m[0].params.by && /The message below is theirs, for you to begin with\./.test(told(C, c).at(-1)) && told(C, c).at(-1).split("remember lime").length === 2, "it's the person's message, from that browser, and its agent has it, once", [m, told(C, c).at(-1)]);
    await turn(C, c, "poison five"); const s5 = await row(), n = ends(C, c).length; await call("chat.afresh", { turn: s5.turn, note: "  " }); await until(() => ends(C, c).length > n && !C.isRunning(c), 15_000);
    ok(!evs(C, c, "chat.message").some((e) => e.params.id === `note-${s5.turn}`), "an empty note is none");
  }
  H.stop();
});
server.stop(true);
done();
