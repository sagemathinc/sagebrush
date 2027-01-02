// A provider's filter stops an agent: from then on nothing but the person's own words is given to it, till they've seen to
// that (host/src/chats/chats.ts stopHeld). What others send waits, in order, also over a restart; what was refused is never
// given again by the program. Whole hosts, with stand-ins for the agents' programs and a server for the open model.
//   bun host/test/test-hold.mjs
// ci: checks.1 order=110 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { TurnEnds } from "../src/chats/turnends.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("hold", { atOnce: 1 });
const home = tempHome("sbho-"), STUBS = new URL("./stubs/", import.meta.url).pathname, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), CLAUDE_CONFIG_DIR: join(home, "cc"), CODEX_HOME: join(home, "cx"), SB_OPENMODEL_RETRY_MS: "20" });
const asked = [];
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(q) {
  const b = await q.json().catch(() => null);
  if (!b?.messages) return new Response("{}", { status: 404 });
  const said = b.messages.filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : m.content.map((c) => c.text ?? "").join("")));
  // (what it was given now: what came before is in its record, as in any agent's)
  asked.push(said.at(-1) ?? "");
  for (const gate = /do:(gate-\w+)/.exec(said.at(-1) ?? "")?.[1]; gate && !existsSync(join(home, gate));) await sleep(25);
  if (/(^|\n(> )?)poison\b|do:[\w,-]*filter/.test(said.at(-1) ?? "")) return Response.json({ error: { code: 403, message: "flagged: violence", metadata: { provider_name: "X" } } }, { status: 403 });
  const fruit = said.flatMap((s) => /remember (\w+)/.exec(s)?.[1] ?? []).at(-1) ?? "unknown";
  const ev = (o) => `data: ${JSON.stringify({ id: "g", model: "a/b", choices: [], ...o })}\n\n`;
  return new Response(ev({ choices: [{ index: 0, delta: { role: "assistant", content: `it is ${fruit}` }, finish_reason: null }] }) + ev({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } }) + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
} });
const boot = (dir) => { mkdirSync(join(home, `${dir}-w`), { recursive: true }); return startHost({ dir: join(home, dir), name: "lab", home, work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: `http://127.0.0.1:${server.port}/api/v1` }, goesOn: { waits: [] }, goesBack: false, ends: { tick: 100, more: 200 }, watches: { every: { batch: 60, tick: 100 } }, log: () => {} }); };
let n = 0, H;
const evs = (c, m) => H.chats.get(c).after(0, 1e9).filter((e) => !m || e.method === m), ends = (c) => evs(c).filter((e) => e.params.event?.type === "turn_finished").map((e) => e.params.event);
const agent = (kind, name) => { const c = H.chats.create(kind, name).id; if (kind === "open") H.chats.set(c, { model: (H.models.list()[0] ?? H.models.add({ provider: "openrouter", model: "a/b", name: "a", key: ["sk-or-v1", "0123456789abcdef0123"].join("-") })).id }); H.messages.setAgent(c, { handle: name, tags: ["t"] }); return c; };
const idle = (c) => until(() => !H.chats.isRunning(c), 20_000), its = (c) => H.chats.list().find((x) => x.id === c), waits = (c) => its(c).filterHeld?.waits;
const turn = async (c, text) => { const k = ends(c).length; H.chats.send(c, { id: `p${++n}`, text }); await until(() => ends(c).length > k && !H.chats.isRunning(c), 20_000); return ends(c).at(-1); };
const send = async (from, to, text, priority) => String(await H.messages.send(from, to, text, undefined, undefined, undefined, priority ? { priority } : {}));
/** all that any agent's program, or the open model's provider, was given, each time */
const given = () => [...(existsSync(`${process.env.STUB_LOG}.told`) ? readFileSync(`${process.env.STUB_LOG}.told`, "utf8").trim().split("\n") : []), ...asked];
const last = (kind) => (kind === "open" ? asked.at(-1) : readFileSync(`${process.env.STUB_LOG}.told`, "utf8").trim().split("\n").at(-1));
const hostSaid = (c) => evs(c, "chat.message").filter((e) => e.params.author === "host").map((e) => e.params.text);

for (const kind of ["claude", "codex", "open"]) await part(kind, async () => {
  H = boot(kind);
  const A = agent(kind, `${kind}-a`), B = agent("claude", `${kind}-b`), a = `${kind}-a`, W = `violet-${kind}`;
  await turn(A, "remember pear");
  await send(B, a, `poison ${W}`); await until(() => ends(A).length === 2); await idle(A);
  const h = its(A).filterHeld;
  ok(ends(A)[1].kind === "filter" && ends(A)[1].held === true && h?.waits === 0 && JSON.stringify(h.from) === `["@${kind}-b"]`, "refused: held, and the list says so, with who sent it by name alone", [ends(A)[1], h]);
  ok(!JSON.stringify(h).includes(W), "…and none of its words");
  const k = ends(A).length, r1 = await send(B, a, "first of the held"), r2 = await send(B, a, "second of the held", "urgent");
  ok([r1, r2].every((r) => r.startsWith(`Held: @${a} was stopped by its provider's filter. Your message waits until the person has looked at it. Don't send it again, nor to another agent.`)), "who writes to it is told so, also of an urgent one", [r1, r2]);
  ok(H.chats.wake(A, { id: "w1", text: "a watch saw it" }) === "busy" && H.chats.wake(A, { id: "w2", text: "x", fresh: { sensor: "s", title: "t" } }) === "busy" && H.chats.holdsWakes(A), "a watch waits, and so does a sensor's own run");
  await sleep(300);
  ok(!H.chats.isRunning(A) && ends(A).length === k && waits(A) === 2, "nothing begins, and what was sent waits", [ends(A).length, waits(A)]);
  ok(evs(A, "chat.notice").filter((e) => /provider's filter stopped this agent/.test(e.params.text)).length === 1, "the chat says it, once");
  await H.stop(); H = boot(kind); await sleep(300);
  ok(H.chats.stopHeld(A) && waits(A) === 2 && ends(A).length === k && !H.chats.isRunning(A), "over a restart too", its(A));
  // ---- the person writes
  const e = await turn(A, "what fruit");
  if (kind === "open") {
    // (its record keeps nothing of what was refused, so this one gets past the filter)
    ok(e.outcome === "completed" && !/of the held/.test(asked.findLast((x) => x.includes("what fruit") && !x.includes("of the held")) ?? "of the held"), "the person's message goes alone, and gets through", e);
  } else {
    ok(e.kind === "filter" && !/of the held/.test(last(kind)) && H.chats.stopHeld(A) && waits(A) === 2, "the person's message goes at once and alone; refused, it's held anew with all that waits", [e, last(kind), waits(A)]);
    ok(await H.chats.backTo(A, its(A).stopped.turn) === true, "it goes back");
  }
  ok(await until(() => !H.chats.stopHeld(A) && given().some((x) => x.includes("first of the held") && x.includes("second of the held")), 10_000), "then what waited goes, together", its(A));
  await idle(A);
  { const x = given().findLast((y) => y.includes("first of the held")); ok(evs(A, "chat.message").filter((y) => /of the held/.test(y.params.text)).length === 2 && !x.includes(W), "…each once, and nothing of what was refused with it", x.slice(Math.max(0, x.indexOf(W) - 300), x.indexOf(W) + 200)); }
  await turn(A, "what fruit"); ok(!last(kind).includes(W), "nor after that");
  // ---- cleared
  await turn(A, "poison again"); await send(B, a, "third, which waits"); ok(waits(A) === 1, "refused again: held", waits(A));
  await H.chats.clear(A); ok(await until(() => given().some((x) => x.includes("third, which waits"))) && !H.chats.stopHeld(A), "its context cleared: what waited is given to it"); await idle(A);
  // ---- a turn on top that ended well
  await turn(A, "remember plum"); await turn(A, "do:filter now"); const on = its(A);
  ok(on.filterHeld && on.stopped?.back, "refused once more", on);
  const top = await turn(A, "hello there");
  ok(top.outcome === "completed" && !H.chats.stopHeld(A) && its(A).refused?.turn === on.stopped.turn && its(A).refused.back.turn === on.stopped.back.turn, "the person's own turn got past the filter: it's over, and it can still go back", [top, its(A)]);
  await send(B, a, "from a colleague"); await until(() => given().some((x) => x.includes("from a colleague"))); await idle(A);
  ok(its(A).refused?.back.turn === on.stopped.back.turn, "…also after others' turns", its(A));
  await H.stop(); H = boot(kind); ok(its(A).refused?.back.turn === on.stopped.back.turn && !H.chats.stopHeld(A), "…and after a restart", its(A));
  await turn(A, "go on"); ok(!its(A).refused, "till the person writes the next one", its(A));
  // ---- what went into the turn that was refused
  if (kind !== "open") {
    const g = `gate-${kind}`, t = ends(A).length; H.chats.send(A, { id: `p${++n}`, text: `do:${g},filter it` }); await until(() => H.chats.takesWake(A), 10_000);
    const r = await send(B, a, `amber-${kind} comes into it`, "urgent"), q = send(B, a, "and one more of these", "urgent"); await q; writeFileSync(join(home, g), "");
    await until(() => ends(A).length > t); await idle(A); await sleep(200);
    const state = (x) => evs(A, "chat.receipt").filter((y) => evs(A, "chat.message").some((m) => m.params.id === y.params.id && m.params.text.includes(x))).at(-1)?.params;
    const read = state(`amber-${kind}`); ok(/^Delivered/.test(r) && (read.state === "read" || read.state === "dropped" && read.reason === "refused") && !waits(A), "what went into the turn that was refused doesn't wait to be given again", [r, read, waits(A)]);
    const c0 = given().filter((x) => x.includes(`amber-${kind}`)).length; await turn(A, "hello again"); await idle(A);
    ok(given().filter((x) => x.includes(`amber-${kind}`)).length === c0, "…nor is it");
    ok(hostSaid(B).some((x) => x.includes("[turn ended]") && /with your message of [^(]* UTC( and 1 more of yours)?\. /.test(x)) && !hostSaid(B).some((x) => x.includes(`amber-${kind}`)), "…and who sent it hears how that turn ended, without its words", hostSaid(B).at(-1).slice(180));
  }
  ok(given().filter((x) => x.includes(W)).length === 1, "what was refused was given to the agent once, ever", given().filter((x) => x.includes(W)).map((x) => x.slice(Math.max(0, x.indexOf(W) - 200), x.indexOf(W) + 100)));
  await H.stop();
});

await part("who waited when it was stopped; a limit; a copy; a job", async () => {
  H = boot("more");
  const A = agent("claude", "held-one"), B = agent("claude", "sender-b"), C = agent("claude", "sender-c");
  await turn(A, "remember pear"); await turn(A, "poison me");
  // (queued by hand as if they had come before the stop: they aren't marked as told)
  for (const [from, x] of [[B, "b"], [C, "c"]]) await send(from, "held-one", `note ${x}`);
  H.chats.o.queueMax = 2; const no = await send(B, "held-one", "one too many");
  ok(/^Not delivered: not taken, 2 messages wait there already, as its provider's filter stopped that agent/.test(no) && waits(A) === 2, "past what may wait it isn't taken, and its sender is told how many wait", no); H.chats.o.queueMax = undefined;
  const made = H.clones.make(A, { title: "copy", summary: true, tags: [] }), c = made.made?.conversation, brief = c ? readFileSync(join(home, "more", "clones", `brief-${c}.txt`), "utf8") : "";
  ok(made.ok && H.chats.stopHeld(c) && /pear/.test(brief) && !/poison/.test(brief), "a clone that has the end of its chat is held too, and isn't given what was refused", [made, brief]);
  const bare = H.clones.make(A, { title: "bare", summary: false, tags: [] }); ok(bare.ok && !H.chats.stopHeld(bare.made.conversation), "one that has nothing of it isn't");
  // ---- a job that waits in the queue
  await turn(A, "do:filter not yet"); await H.chats.clear(A); await idle(A);
  const go = join(home, "go"), start = async (x) => (await H.tools.call(A, "job", { command: x, title: "one" })).text, mark = join(home, "began"), l = [];
  for (let i = 0; i < 40 && !/wait|queue/i.test(l.at(-1) ?? ""); i++) l.push(await start(`while [ ! -e ${go} ]; do sleep 0.1; done; ${`true ${i}`}`));
  await start(`touch ${mark}`);
  await turn(A, "do:filter now"); ok(H.chats.stopHeld(A) && H.jobs.waiting(A).length >= 1, "refused, with jobs in the queue", [l.length, l.at(-1), H.jobs.waiting(A).length]);
  writeFileSync(go, ""); await until(() => H.jobs.running(A).length === 0, 10_000); await sleep(400);
  ok(H.jobs.waiting(A).length >= 1 && !existsSync(mark), "its queued jobs don't start while it's held", H.jobs.waiting(A).length);
  await H.chats.clear(A); ok(await until(() => existsSync(mark), 10_000), "…and do as that is over");
  H.chats.interrupt(A); await H.stop();
});

await part("what its log says", async () => {
  const T = () => { const t = new TurnEnds(); let k = 0; const e = (method, params) => t.apply({ t: ++k, method, params }); return { t, say: (id, author, more = {}) => e("chat.message", { id, author, text: "x", ...more }), turn: (id, m, end, did) => { e("turn.event", { turn_id: id, agent: "claude", messages: m, event: { type: "turn_started" } }); if (did) e("turn.event", { turn_id: id, event: { type: "text_delta", text: "hm" } }); e("turn.event", { turn_id: id, event: { type: "turn_finished", outcome: end ? "error" : "completed", ...(end ? { kind: end } : {}), ...(end === "filter" ? { held: true, from: ["@x"] } : {}) } }); }, e }; };
  const a = T(); a.say("1", "agent"); a.turn("t1", ["1"], "filter");
  for (const kind of ["network", "limit", "stopped", "host"]) { a.say(kind, "person"); a.turn(`t-${kind}`, [kind], kind); ok(a.t.heldBy?.turn === "t1", `the person's turn ended without an answer (${kind}): still held`); }
  a.say("w", "host"); a.turn("tw", ["w"], null); ok(!!a.t.heldBy, "a turn that an older version began by itself on top doesn't end it");
  a.say("2", "person"); a.turn("t2", ["2"], "network", true); ok(!a.t.heldBy && a.t.refusedTurn?.turn === "t1", "one in which the provider answered does");
  const b = T(); b.say("1", "agent"); b.e("turn.event", { turn_id: "t1", agent: "claude", messages: ["1"], event: { type: "turn_started" } }); b.e("turn.event", { turn_id: "t1", event: { type: "turn_error", kind: "filter", message: "no" } });
  ok(b.t.refusing === "t1", "refused, and the host killed before it said how the turn ended: that's known");
  const c = T(); c.say("1", "agent"); c.turn("t1", ["1"], null); c.e("turn.event", { turn_id: "t2", agent: "claude", messages: ["1"], event: { type: "turn_started" } }); c.e("turn.event", { turn_id: "t2", event: { type: "turn_finished", outcome: "error", kind: "filter" } });
  ok(!c.t.heldBy && !!c.t.mayGoBack, "one that an older version saw refused isn't held, and can go back");
});
server.stop(true);
done();
