// A host that's killed, or stopped, at any point of giving an agent a message (chats/chats.ts open, agents/given.ts): the
// agent has it once, never twice and never not at all. Whether it had it is read in the agent's own record; where that
// can't be told, it isn't given again: the person is told, and its sender, and the same words can be sent anew. Each host is
// a process of its own, which ends for real; the programs it leaves are ended as at a host's start (agents/left.ts).
//   bun host/test/test-hand-over.mjs
// ci: checks.1 order=62 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runningPrograms } from "../src/agents/left.ts";
import { hasEach, hasTurn, markOf, sumOf } from "../src/agents/given.ts";
import { lineOf } from "../src/agents/codex.ts";
import { ModelStore } from "../src/agents/openmodel/models.ts";
import { Chats } from "../src/chats/chats.ts";
import { check, tempHome, until } from "./kit.mjs";

const STUBS = new URL("./stubs/", import.meta.url).pathname;
/** what goes into a turn that runs: the person's guidance, another agent's, another host's */
const INTO = ["steer", "told", "far"];
const START = "hold the line", evs = (C, id) => C.get(id).after(0, 1e9);
const files = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : join(d, e.name))) : []);
const json = (f) => readFileSync(f, "utf8").split("\n").flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
const textOf = (c) => (typeof c === "string" ? c : (c ?? []).map((x) => x.text ?? "").join("\n"));
/** what the agents' own records have been told, each time */
const told = (dir) => files(dir).filter((f) => /\.jsonl$|openmodel-session\.json$/.test(f) && !/live\.jsonl$|chunks/.test(f)).flatMap((f) => json(f)).flatMap((l) => (l.data ?? l).messages ?? [l]).flatMap((l) => (l.type === "user" || l.role === "user" ? [textOf((l.message ?? l).content)] : l.payload?.role === "user" ? [textOf(l.payload.content)] : []));
const times = (dir, words) => told(dir).filter((t) => t.includes(words)).length;

if (process.argv[2]) {
  // ---- a host: `begin` gives the message and ends at that point; `again` is its next start
  const [, , mode, dir, agent, who, how, point, words, many] = process.argv, running = runningPrograms(join(dir, "programs")), alone = running.endLeft() && mode !== "notalone", acc = join(dir, "accounts"), open = agent === "open";
  for (const d of ["work", "accounts", "store"]) mkdirSync(join(dir, d), { recursive: true });
  const models = new ModelStore(join(dir, "store"), { openRouterBase: process.env.OR }), m1 = open ? models.list()[0]?.id ?? models.add({ provider: "openrouter", model: "a/b", name: "A", key: "sk-or-v1-0123456789abcdef0123" }).id : "";
  const C = new Chats({
    dir: join(dir, "chats"), alone, contextNote: (_m, c) => `\n(open beside: ${c.file})`, onEvent: () => {}, account: () => ({ id: "default", configDir: acc }), saysUnsure: () => mode === "hears",
    claude: { cwd: join(dir, "work"), bin: () => join(STUBS, "claude"), privateDir: join(dir, "private"), mcp: () => '{"mcpServers":{}}', system: "stub", configDirs: () => [acc], onProcess: running.onProcess },
    codex: { cwd: join(dir, "work"), bin: () => join(STUBS, "codex"), overrides: [], homes: () => [acc], onProcess: running.onProcess },
    open: { models, tools: () => ({ tools: { call: async () => ({ text: "", isError: false }) }, specs: [] }), standing: "stub", hostName: "h", strict: () => true },
  });
  const M = who === "away" || who === "far" ? "ap-1" : "m1";
  // (three of one sender's, one right behind the other: the host ends, or the person stops the turn, at a point of the second's)
  const three = !!many, AT = three ? `${M}-b` : M, theirs = three ? ["", "-b", "-c"].map((x) => M + x) : [M];
  const give = (id, m, more = "") => who === "wake" ? C.wake(id, { id: m, text: words }) : C.send(id, { id: m, ...(["person", "steer"].includes(who) ? { context: { file: `${m}.md` } } : {}), text: more === "c" ? `last: ${words.replace("words", "end")}` : more ? `next: ${words.replace("words", "then")}` : words, ...(who === "away" || who === "far" ? { from: "docs@studio" } : who === "agent" || who === "told" ? { from: "docs", fromConversation: C.list().find((c) => c.title === "from").id } : who === "steer" ? { steer: true } : {}), ...(who === "told" || who === "far" ? { priority: "urgent" } : {}) });
  if (mode === "begin") {
    C.create("claude", "from");
    const c = C.create(agent, "to"), l = C.get(c.id), append = l.append, into = INTO.includes(who);
    if (open) C.set(c.id, { model: m1 });
    if (into) { C.send(c.id, { id: "m0", text: START }); await until(() => evs(C, c.id).some((e) => e.params.event?.type === "tool_call_started" || open && e.params.event?.type === "text_delta"), 15_000); }
    let over = false;
    const update = async () => { C.paused = "restarting"; C.interruptAll(); await until(() => !C.isRunning(c.id), 5000); C.stopAll(); process.exit(0); };
    const end = () => { if (over) return; over = true; if (how === "update") return void update(); if (how === "halt" || how === "halted") return void setTimeout(() => { C.interrupt(c.id); setTimeout(() => process.kill(process.pid, "SIGKILL"), 300); }, 0); if (how === "kill") process.kill(process.pid, "SIGKILL"); setTimeout(() => { C.stopAll(); process.exit(0); }, 0); };
    let mine = false;
    l.append = (method, p, ...r) => {
      if (point === "reading" && method === "chat.receipt" && p.id === AT && p.state === "read") { if (how === "kill") process.kill(process.pid, "SIGKILL"); end(); }
      const x = append.call(l, method, p, ...r);
      if (how === "halted" && method === "chat.stop") process.kill(process.pid, "SIGKILL");
      if (method === "chat.message" && p.id === AT) mine = true;
      const at = !mine ? "" : method === "chat.message" ? "said" : method === "chat.receipt" && p.id === AT ? p.state : method === "chat.given" ? "noted" : p.event?.type === "turn_started" ? "began" : "";
      if (at === point) end();
      if (point === "written" && (at === "noted" || at === "dispatching")) setTimeout(end, 60);
      return x;
    };
    give(c.id, M);
    // (and one more of the same sender's, right behind it)
    if (three || process.env.BEHIND && !["steer", "wake"].includes(who)) give(c.id, `${M}-b`, "b");
    if (three) give(c.id, `${M}-c`, "c");
    if (point === "taken") await until(() => (open ? evs(C, c.id).length && existsSync(join(dir, "asked")) : times(acc, words) > 0), 15_000).then(end);
    await new Promise(() => setTimeout(() => { console.log("no such point"); process.exit(3); }, 20_000));
  }
  const id = C.list().find((c) => c.title === "to").id, was = C.became(id, M), wake = who === "wake", had = wake ? C.had(id, M) : undefined;
  // (killed before anything goes on)
  if (mode === "only") { console.log("{}"); process.kill(process.pid, "SIGKILL"); }
  C.resume();
  const idle = () => !C.isRunning(id) && !C.get(id).queued;
  // (as its watch does)
  if (had === false) { await until(() => idle() && C.wake(id, { id: `${M}b`, text: words }) === true, 15_000); }
  if (mode === "anew") give(id, `${M}-2`);
  if (mode === "more") C.send(id, { id: "m-more", text: "and what now?" });
  await until(() => idle(), 20_000); await Bun.sleep(150); await until(() => idle(), 20_000);
  const from = C.list().find((c) => c.title === "from").id;
  console.log(JSON.stringify({ was, had, now: C.became(id, M), each: theirs.map((m) => C.became(id, m)), notices: evs(C, id).flatMap((e) => (e.method === "chat.notice" ? e.params.text : [])), notes: evs(C, from).flatMap((e) => (e.method === "chat.note" ? e.params.text : [])), states: evs(C, id).flatMap((e) => (e.method === "chat.receipt" && e.params.id === M ? e.params.state : [])) }));
  C.stopAll(); process.exit(0);
}

const { ok, done } = check("hand-over");
const home = tempHome();
// ---- what a record says of several, each in a line of its own
{
  const at = markOf(), said = (...l) => l.map((x) => ({ said: x })), g = (...l) => l.map((words) => ({ words })), each = (l, ...its) => hasEach(l, g(...its), [], at).join();
  const r = [each(said("go on", "go on with\n the tests [a note]"), "go on with the tests", "go on"), each(said("go on with the tests [a note]"), "go on with the tests", "go on"), each(said("one\n\ntwo"), "one", "two"),
    each(said("one", "something else"), "one", "two"), each([{ said: "one" }, { anew: true }], "one", "two"), each([], "one"), each(null, "one"), each("none", "one"), hasEach([], g("one"), [], { ...at, boot: "x" }).join()];
  ok(r.join(" ") === "has,has has,hasnt has,unknown has,unknown has,unknown hasnt unknown hasnt unknown", "several put into a turn: one is taken as had by a line of its own, as not had only where every line is somebody else's", r);
  const first = "> go on\n\ngo", also = [{ words: "go" }, { words: "", sum: sumOf(first) }], w = [hasEach(said(first), g("go on"), also, at), hasEach(said(first, "go on [a note]"), g("go on"), also, at)];
  ok(w.join(" ") === "hasnt has", "…nor by the turn's first line, which is known whole, though it has the same words in it", w);
  // (…and some given as one, beside another)
  const as = (l) => hasEach(l, [{ words: "one", sum: sumOf("one and two"), as: "m1" }, { words: "two", sum: sumOf("one and two"), as: "m1" }, { words: "go on" }], [], at).join(), u = [as(said("one and two")), as(said("one and two, a note", "go on")), as(said("go on")), as(said("one and two", "else"))];
  ok(u.join(" ") === "has,has,hasnt has,has,has hasnt,hasnt,has has,has,unknown", "…some that were given as one: all of them, or none", u);
  // (the same words twice: the line there is that of the one it's known to have)
  ok(hasEach(said("yes"), g("yes"), [{ words: "yes", had: true }], at).join() === "hasnt" && hasEach(said("yes", "yes"), g("yes"), [{ words: "yes", had: true }], at).join() === "has", "…the same words said again: had only by a line of their own");
  const t = (l, more = {}) => hasTurn(l, ["one", "two"], sumOf("one two and a note"), { ...at, ...more }), s = [t(said("one two and a note")), t(said("before that: two")), t([]), t([{ did: true, at: at.at - 5 }]), t([{ did: true, at: at.at + 5 }]), t(said("another")), t("none"), t(null), t([], { boot: "x" })];
  ok(s.join() === "has,has,hasnt,hasnt,unknown,unknown,hasnt,unknown,unknown", "…and a turn's own, which go as one", s);
}
// ---- in Codex's record, what Codex itself says of its folder isn't a prompt; a person's own message that begins the same is
{
  const at = markOf(), rec = (...texts) => [lineOf({ type: "response_item", payload: { type: "message", role: "user", content: texts.map((text) => ({ type: "input_text", text })) } })].flat().filter(Boolean);
  const mine = "# AGENTS.md instructions for this folder\nPlease reformat them.", pasted = "<environment_context>\n  <cwd>/w</cwd>\n</environment_context>", own = rec("# AGENTS.md instructions for /w\n\n<INSTRUCTIONS>\nPlease reformat them. go on\n</INSTRUCTIONS>", pasted);
  const turn = (l, ...its) => hasTurn(l, its, sumOf(its.join("\n\n")), at), into = (l, ...its) => hasEach(l, its.map((words) => ({ words, sum: sumOf(words) })), [], at).join();
  const r = [turn, into].map((f) => [f([...own, ...rec(mine)], mine), f(own, mine), f(own, "go on"), f(own, "# AGENTS.md instructions"), f([...own, ...rec("go on")], "go on"), f(rec(`${mine}\n(open beside: a.md)`), mine), f([...own, ...rec(`${pasted}\nwhat is this?`)], `${pasted}\nwhat is this?`)].join());
  ok(r.every((x) => x === "has,hasnt,hasnt,hasnt,has,has,has"), "Codex's record: a person's message that begins like Codex's own words was had, and Codex's own aren't taken for one, whatever they quote", r);
}
for (const s of ["claude", "codex"]) chmodSync(join(STUBS, s), 0o755);
// (an open model's provider: a turn that's cut off waits for its answer)
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  const u = new URL(req.url), dir = join(home, u.pathname.split("/")[1]);
  if (req.method === "GET") return Response.json({ data: {} });
  await req.json(); writeFileSync(join(dir, "asked"), "");
  if (!existsSync(join(dir, "quick"))) await Bun.sleep(4000);
  const ch = (x) => `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", ...x })}\n\n`;
  return new Response(ch({ choices: [{ index: 0, delta: { role: "assistant", content: "Hello!" } }] }) + ch({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }) + ch({ choices: [], usage: { prompt_tokens: 1, completion_tokens: 1 } }) + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
} });
const run = async (mode, dir, slow, ...a) => {
  if (mode !== "begin") writeFileSync(join(dir, "quick"), "");
  const p = Bun.spawn([process.execPath, import.meta.path, mode, dir, ...a], { stdout: "pipe", stderr: "pipe", env: { ...process.env, OR: `http://127.0.0.1:${server.port}/${dir.split("/").at(-1)}/api/v1`, STUB_REQUESTS: join(dir, "requests"), STUB_LOG: join(dir, "stub.log"), STUB_TAKE_MS: slow === "take" ? "900" : "", STUB_THINK_MS: slow === "think" ? "5000" : "" } });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  try { return JSON.parse(out.trim().split("\n").at(-1)); } catch { return { out, err: err.slice(-600), code: await p.exited }; }
};
let n = 0;
const jobs = [], at = (f) => jobs.push(f);
/** A message at a point where the host ends, then its next start(s). between: what happens while it's off. */
async function one(agent, who, how, point, between, next = ["again"], behind = !between, three = false, begins = "") {
  const dir = join(home, `h${++n}`), words = `${begins}words ${n} for ${agent}`; mkdirSync(dir);
  const slow = point === "taken" ? "think" : point === "written" || point === "dispatching" || point === "delivered" ? "take" : "", a = [agent, who, how, point, words, three ? "3" : ""];
  process.env.BEHIND = behind ? "1" : ""; const first = await run("begin", dir, slow, ...a);
  between?.(dir, words);
  const r = [];
  for (const m of next) {
    if (typeof m === "function") { m(dir, words); continue; }
    if (m === "anew") for (const f of files(join(dir, "accounts"))) chmodSync(f, 0o600);
    r.push(await run(m, dir, "", ...a));
  }
  // (what an open model remembers is in its next request)
  if (agent === "open") await run("more", dir, "", ...a);
  for (const f of files(join(dir, "accounts"))) chmodSync(f, 0o600);
  // (what came behind it: once, and after it)
  const all = told(dir).join("\n"), then = `next: ${words.replace("words", "then")}`, sent = files(join(dir, "chats")).some((f) => f.endsWith(".jsonl") && readFileSync(f, "utf8").includes(then)), b = times(dir, then);
  const l = told(dir), w3 = [words, then, `last: ${words.replace("words", "end")}`];
  return { ns: w3.map((w) => times(dir, w)), pos: w3.map((w) => all.indexOf(w)), record: l.length, n: times(dir, words), /** …with what was open beside it */ beside: l.filter((t) => t.includes(`${words}\n(open beside: m1.md)`)).length, all, order: !sent || b === 1 && all.lastIndexOf(words) < all.indexOf(then), sent, r, first, words };
}
const WHO = { person: "the person's message", agent: "another agent's", away: "another host's", wake: "a wake", steer: "the person's guidance into a running turn", told: "another agent's into a running turn", far: "another host's into a running turn" };
const POINTS = { said: "as it's in the log", began: "as its turn begins", noted: "as it's noted what is given", dispatching: "as it's noted that it goes", written: "as it was written to its agent", delivered: "as it went in", taken: "as its agent took it", reading: "as its agent had read it", read: "as that's noted" };
for (const [agent, whos] of [["claude", ["person", "agent", "away", "wake", "steer", "told", "far"]], ["codex", ["person", "away", "wake"]], ["open", ["person", "away"]]])
  for (const who of whos) at(async () => {
    const into = INTO.includes(who), points = into ? ["dispatching", "written", "delivered", "reading", "read"] : ["said", "began", "noted", ...(who === "away" || who === "wake" ? ["dispatching"] : []), "written", "taken"], wrong = [];
    await Promise.all(points.flatMap((p) => ["kill", "stop"].map(async (how) => {
      const x = await one(agent, who, how, p), r = x.r[0], had = who === "wake" ? true : r.now === "had";
      // (a wake its agent had and didn't answer: the person hears that)
      if (x.n !== 1 || ["person", "steer"].includes(who) && x.beside !== 1 || !x.order || ["written", "taken"].includes(p) && !["wake", "steer"].includes(who) && !x.sent || !had || r.notices?.length && !(["written", "taken"].includes(p) && who === "wake") || r.states?.includes("possibly_delivered")) wrong.push([p, how, x.n, x.beside, r, x.first]);
    })));
    ok(!wrong.length, `${agent}: ${WHO[who]}, its host killed or stopped ${points.map((p) => POINTS[p]).join(", ")}: its agent has it, once${["person", "steer"].includes(who) ? ", with what was open beside it" : ""}${["wake", "steer"].includes(who) ? "" : ", and before the next one of the same sender's"}`, wrong);
  });
at(async () => {
  const x = await one("codex", "person", "kill", "taken", undefined, ["again", "again"], false, false, "# AGENTS.md instructions for this folder: ");
  ok(x.n === 1 && x.r.every((r) => r.now === "had" && !r.notices.length), `codex: ${WHO.person}, which begins like what Codex itself tells a model, its host killed as its agent took it: it isn't given again`, x);
});
// ================= three of one sender's on their way at once
const doubts = (r) => r.notices?.filter((t) => /isn't known whether|may not have been/.test(t)).length;
// (an open model's stand-in answers whole, so the first begins a turn of its own there, and the others go into that one)
const BETWEEN = ["dispatching", "written", "delivered", "reading", "read"];
for (const [agent, who] of [["claude", "told"], ["claude", "far"], ["codex", "told"], ["open", "told"]]) at(async () => {
  const wrong = [];
  await Promise.all(BETWEEN.flatMap((p) => ["kill", "stop"].map(async (how) => {
    const x = await one(agent, who, how, p, undefined, ["again", "again"], false, true), r = x.r[1];
    // (what the host hadn't got to when it was killed was never sent)
    const sent = r.each?.map((s) => s !== undefined && s !== null) ?? [], pos = x.pos.filter((k) => k >= 0);
    if (!sent[0] || !sent[1] || sent.some((s, i) => x.ns[i] !== (s ? 1 : 0)) || r.each.some((s, i) => sent[i] && s !== "had") || pos.some((k, i) => i && k < pos[i - 1]) || r.states.includes("possibly_delivered") || doubts(r)) wrong.push([p, how, x.ns, x.pos, r, x.first]);
  })));
  ok(!wrong.length, `${agent}: three of ${WHO[who]}, its host killed or stopped at any point of the second's: its agent has each once, in their order`, wrong);
});
for (const agent of ["claude", "codex", "open"]) at(async () => {
  const wrong = [], seen = new Set();
  await Promise.all(BETWEEN.flatMap((p) => ["halt", "halted"].map(async (how) => {
    const x = await one(agent, "told", how, p, undefined, ["again", "again"], false, true), [a, b] = x.r;
    for (const r of [a, b]) for (const [i, s] of (r.each ?? ["none"]).entries()) { if (s === undefined || s === null) continue;
      // (killed in the very moment the Stop is logged, before the model's request hears of it, and nothing answered yet:
      //  what began that turn isn't given again, as the person stopped it, and the model may not remember it)
      if (agent === "open" && how === "halted" && i === 0 && s === "had" && x.ns[0] === 0) continue;
      seen.add(s); if (x.ns[i] > 1 || (s === "had") !== (x.ns[i] === 1) || s === "unsure" || s === "queued") wrong.push([p, how, i, x.ns, r, x.first]); }
  })));
  ok(!wrong.length && seen.has("stopped"), `${agent}: three on their way, and the person's Stop at any point of the second's, its host killed after or right then: those its record has were read, the others are dropped, and none comes again`, { seen: [...seen], wrong: wrong.slice(0, 3), n: wrong.length });
});
// ================= it can't be told: its record is shorter than it was, so it isn't the same one
const lost = (dir) => { for (const f of files(join(dir, "accounts"))) if (f.endsWith(".jsonl")) chmodSync(f, 0); };
for (const [agent, who] of [["claude", "person"], ["claude", "agent"], ["claude", "away"], ["claude", "wake"], ["claude", "steer"], ["claude", "told"], ["claude", "far"], ["codex", "away"]]) at(async () => {
  const x = await one(agent, who, "kill", INTO.includes(who) ? "written" : "taken", lost, ["again", "again"]), [a, b] = x.r;
  ok(x.n <= 1 && x.r.every((r) => who === "wake" || r.now === "unsure") && doubts(a) === 1 && doubts(b) === 1 && b.states.filter((s) => s === "possibly_delivered").length === 1, `${agent}: ${WHO[who]} ${INTO.includes(who) ? "written to its agent" : "its agent took"}, whose record can't be read: it isn't given again, and the person is told so, once, also over another start`, x);
  if (who === "agent" || who === "told") ok(b.notes.length === 1 && /may not have been read/.test(b.notes[0]), "…and the agent that sent it", b.notes);
});
at(async () => {
  const x = await one("claude", "agent", "kill", "taken", lost, ["hears", "hears"]), [a, b] = x.r;
  ok(b.now === "unsure" && doubts(a) === 1 && doubts(b) === 1 && !b.notes.length, "…who isn't told it twice, where it hears of its messages' ends (messages/ends.ts)", b);
});
// (a program that a killed host left and that couldn't be ended may take it yet)
at(async () => {
  const x = await one("claude", "person", "kill", "written", () => {}, ["notalone"]);
  ok(x.n === 0 && x.r[0].now === "unsure" && doubts(x.r[0]) === 1, "a program that a killed host left may still run: what it has can't be told yet, so that's said", x);
});
// (that a steer was read is told by what its agent's program does next: where nothing followed, its record has the last word)
for (const who of INTO) at(async () => {
  const x = await one("claude", who, "kill", "read", (dir, words) => { let k = 0; for (const f of files(join(dir, "accounts"))) if (f.endsWith(".jsonl")) { const l = readFileSync(f, "utf8").split("\n"); k += l.length; writeFileSync(f, l.filter((y) => !y.includes(words)).join("\n")); k -= readFileSync(f, "utf8").split("\n").length; } if (k > 1) throw new Error(`${k} lines`); });
  ok(x.n === 1 && !doubts(x.r[0]), `claude: ${WHO[who]}, taken as read, and it never came to be in its agent's record: it's given now, once`, x);
});
// (what a start has found stays so at the next one, whatever becomes of that record: here a turn an update cut off, whose
//  agent had the message; the host is killed right after that start)
at(async () => {
  const x = await one("claude", "person", "update", "taken", () => {}, ["only", (dir, words) => { for (const f of files(join(dir, "accounts"))) if (f.endsWith(".jsonl")) writeFileSync(f, readFileSync(f, "utf8").replaceAll(words, "something else")); }, "again"]);
  ok(x.n === 0 && x.all.includes("something else") && x.r[1].now === "had", "what a start has found stays so at a later one: its agent had the message, so it isn't given it once more", x);
});
// (an older host's log, whose person was told nothing of it then: nor are they now, of every one there ever was)
at(async () => {
  const x = await one("claude", "person", "kill", "taken", (dir) => { lost(dir); });
  const dir = join(home, readdirSync(home).find((d) => existsSync(join(home, d, "chats")) && files(join(home, d, "chats")).some((f) => readFileSync(f, "utf8").includes(x.words)))), live = files(join(dir, "chats")).find((f) => f.endsWith("live.jsonl") && readFileSync(f, "utf8").includes("possibly_delivered"));
  writeFileSync(live, readFileSync(live, "utf8").split("\n").filter((l) => !l.includes('"chat.notice"')).join("\n").replace(',"say":true', ""));
  const y = await run("again", dir, "", "claude", "person", "kill", "taken", x.words);
  ok(doubts(x.r[0]) === 1 && y.now === "unsure" && !doubts(y), "what an older host wasn't sure of, long ago: nothing is said of it now", [x, y]);
});
for (const who of ["person", "agent"]) at(async () => {
  const x = await one("claude", who, "kill", "taken", lost, ["again", "anew"]), y = x.r[1];
  ok(x.r[0].now === "unsure" && x.n === 2 && y.notices.length === 1, `${WHO[who]}: the same words sent again after that go to its agent`, x);
});
// (a computer that was started anew since: what isn't in the record may have been lost with it, but not where the host
//  stopped in an orderly way)
const anew = (dir) => { let k = 0; for (const f of files(join(dir, "chats"))) if (f.endsWith(".jsonl")) { const s = readFileSync(f, "utf8"), t = s.replace(/"boot":"[0-9a-f]+"/g, () => (k++, '"boot":"0000000000000000"')); if (t !== s) writeFileSync(f, t); } if (!k) throw new Error("no mark"); };
for (const agent of ["claude", "codex", "open"]) at(async () => {
  const [x, y] = await Promise.all(["kill", "stop"].map((how) => one(agent, "away", how, "dispatching", anew)));
  ok(x.n === 0 && x.r[0].now === "unsure" && doubts(x.r[0]) === 1, `${agent}: the computer went down with the host: what its agent hasn't in its record may have been there, so that's said`, x);
  ok(y.n === 1 && y.r[0].now === "had" && !y.r[0].notices.length, "…but if the host had stopped before, in an orderly way, it's known, and given now", y);
});
let i = 0;
await Promise.all(Array.from({ length: 4 }, async () => { while (i < jobs.length) await jobs[i++](); }));
server.stop(true);
done();
