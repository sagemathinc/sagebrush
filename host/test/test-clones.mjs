// Cloning an agent (clones/clones.ts, verbs/clone.ts, tools/clone-tools.ts): off by default, and off means refused; on,
// the person clones a conversation of theirs, and an agent can only ask. What the person approves is exactly what they
// saw: any change since voids it, they can only narrow it, and it's decided once, a restart in the middle included.
//   bun host/test/test-clones.mjs
// ci: checks.1 order=77 runner=bun
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLONE_LIMITS, openClones } from "../src/clones/clones.ts";
import { startHost } from "../src/main.ts";
import { ownEntries } from "../src/release/own.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("clones");
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
process.env.STUB_REQUESTS = join(home, "requests.jsonl");
writeFileSync(process.env.STUB_REQUESTS, "");
const requests = () => readFileSync(process.env.STUB_REQUESTS, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).text);
const VERBS = ["clone.make", "clone.list", "clone.get", "clone.approve", "clone.decline"];
const logs = [];
const open = async (dir, more = {}) => {
  const H = startHost({ dir: join(home, dir), name: "lite", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: (s) => logs.push(s), ...more });
  const p = H.pairingLink();
  const { client } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p.code });
  return { H, client };
};
const SPEC = { kind: "script", title: "disk", purpose: "watch the disk", language: "sh", script: "echo hi", schedule: { kind: "interval", minutes: 60 } };

// ---- off, as every host is unless it's started with it on
for (const [name, more] of [["by default", {}], ["with clone: false", { clone: false }], ["with a value that isn't true", { clone: "yes" }]]) {
  const { H, client } = await open(`off-${name.length}`, more);
  const c = (await client.call("chat.create", { agent: "claude", title: "a" })).result.conversation.id;
  const before = (await client.call("chat.list", {})).result.chats.length;
  const params = { "clone.make": { from: c }, "clone.list": {}, "clone.get": { id: "c00000000" }, "clone.approve": { id: "c00000000", sha: "0".repeat(64) }, "clone.decline": { id: "c00000000" } };
  const answers = [];
  for (const v of VERBS) answers.push((await client.call(v, params[v])).error);
  ok(answers.every((e) => e?.code === -32003 && e.message === "cloning agents is off on this host"), `off ${name}: every clone verb is refused, and says why`, answers);
  const call = await H.tools.call(c, "clone_agent", { reason: "x" });
  ok(!H.tools.names().includes("clone_agent") && !H.tools.list().some((t) => t.name === "clone_agent") && call.isError && /no tool clone_agent/.test(call.text), "…no agent is offered clone_agent, and a call to it is refused", call);
  ok(H.clones === null && !existsSync(join(home, `off-${name.length}`, "clones")) && (await client.call("chat.list", {})).result.chats.length === before, "…nothing is made, nothing is kept");
  H.stop();
}

// ---- on
let { H, client } = await open("state", { clone: true });
const call = async (m, p = {}) => { const r = await client.call(m, p); return r.error ? { error: r.error.message, code: r.error.code } : r.result; };
const mk = async (title, agent = "claude") => (await call("chat.create", { agent, title })).conversation.id;
const tool = async (chat, args) => H.tools.call(chat, "clone_agent", args);
const ask = async (chat, args) => { const r = await tool(chat, args); return { ...r, id: /\((c[0-9a-f]{8})\)/.exec(r.text)?.[1] }; };
const get = async (id) => (await call("clone.get", { id })).request;
const count = async () => (await call("chat.list")).chats.length;
const heard = (conv, re) => until(() => H.chats.get(conv).after(0, 1e9).some((e) => e.method === "chat.message" && e.params.author === "host" && re.test(e.params.text)), 15_000);
const finished = (conv, n) => until(() => client.notes.filter((x) => x.method === "chat.event" && x.params.event.params.conversation === conv && x.params.event.params.event?.type === "turn_finished").length >= n, 15_000);

const a = await mk("Lead"), b = await mk("Builder");
await call("messages.set", { conversation: a, handle: "lead", tags: ["proj", "ops"] });
await call("messages.set", { conversation: b, handle: "builder", tags: ["proj", "secret"] });
await call("chat.set", { conversation: b, effort: "high" });
for (const [i, t] of ["one far back", "two about quokkas", "three", "tool made.txt ghp_" + "z".repeat(36)].entries()) { await call("chat.send", { conversation: b, id: `b${i}`, text: t }); await finished(b, i + 1); }
const bMeta = (await call("chat.list")).chats.find((c) => c.id === b);
H.sensors.propose(b, SPEC);
{ const p = H.sensors.pending()[0]; H.sensors.approve(p.id, p.sha); }

// the person's own
{
  const m = await call("clone.make", { from: b, summary: true, sensors: true });
  const c = (await call("chat.list")).chats.find((x) => x.id === m.conversation);
  ok(m.handle === "builder-2" && m.tags.join() === "proj,secret" && c?.agent === "claude" && c.model === bMeta.model && c.effort === "high" && c.title === "Builder (clone)", "the person's clone: the source's agent, model, thinking level and tags, and the next free handle", { m, c });
  ok(m.sensors === 1 && m.sensorsLeft === 0 && H.sensors.list(m.conversation).every((s) => s.state === "pending" && !s.approved) && H.sensors.list(b)[0].state === "active", "…its sensors are copied as proposals: none runs until it's approved");
  ok(H.chats.get(m.conversation).after(0, 1e9).filter((e) => e.method === "chat.message").length === 0 && !H.chats.isRunning(m.conversation), "…it starts empty, and does nothing by itself");
  const brief = join(home, "state", "clones", `brief-${m.conversation}.txt`);
  ok(existsSync(brief) && (statSync(brief).mode & 0o777) === 0o600 && ownEntries(join(home, "state")).own.includes(join(home, "state", "clones")), "…its summary waits on disk, private to the host, in a folder that is the host's own");
  await call("chat.send", { conversation: m.conversation, id: "m1", text: "go on then" }); await finished(m.conversation, 1);
  const given = requests().at(-1);
  ok(given.includes("\n---\ngo on then") && /You are a clone of the agent in the conversation "Builder"/.test(given) && given.includes("> two about quokkas") && given.includes("> stub reply to: three") && !given.includes("one far back") && !given.includes("the agent's tool"), "…with the source's last three exchanges, quoted, its tool calls left out", given.slice(0, 600));
  ok(given.includes("[key]") && !given.includes("ghp_"), "…credentials in it replaced");
  await until(() => !existsSync(brief));
  await call("chat.send", { conversation: m.conversation, id: "m2", text: "and again" }); await finished(m.conversation, 2);
  ok(!existsSync(brief) && !requests().at(-1).includes("You are a clone"), "…given once");
  const n = await call("clone.make", { from: b, handle: "@Tester", tags: ["proj"], title: "Tests" });
  ok(n.handle === "tester" && n.tags.join() === "proj" && !n.summary && n.sensors === 0 && (await call("chat.list")).chats.find((x) => x.id === n.conversation).title === "Tests", "a handle, tags and a title of the person's choosing; no summary and no sensors unless asked", n);
  const plain = await mk("no handle"), p = await call("clone.make", { from: plain });
  ok(p.handle === null && p.tags.length === 0 && H.messages.handleOf(p.conversation) === undefined, "a conversation without a handle: neither has its clone");
  const before = await count();
  const bad = [await call("clone.make", { from: b, handle: "lead" }), await call("clone.make", { from: plain, tags: ["proj"] }), await call("clone.make", { from: "a".repeat(16) }), await call("clone.make", { from: b, tags: ["No Good"] }), await call("clone.make", { from: b, agent: "codex" }), await call("clone.make", { from: b, summary: 3 })];
  ok(bad.every((x) => x.code === -32602) && (await count()) === before, "refused, with nothing made: a taken handle, tags without a handle, no such conversation, a bad tag, an unknown field, a bad summary", bad);
  await call("chat.remove", { conversation: n.conversation });
  ok(/is taken on this host, or was/.test((await call("clone.make", { from: b, handle: "tester" })).error), "a removed conversation's handle is never given again");
}

// an agent asks
{
  const before = await count();
  const r = await ask(a, { reason: "Run the\u202e tests ghp_" + "y".repeat(36), source: "@builder", authority: "source", summary: true, sensors: true });
  ok(r.id && !r.isError && /within a day/.test(r.text) && (await count()) === before, "an agent asks: a request, and no clone", r.text);
  const q = await get(r.id);
  ok(q.facts.requester.conversation === a && q.facts.source.conversation === b && q.facts.source.agent === "claude" && q.facts.source.model === bMeta.model && q.facts.source.folder.endsWith("/work") && q.facts.source.open === null && q.facts.handle === "builder-3", "its facts are the host's: who asks, whom it clones, its agent, model, folder, and the clone's handle", q);
  ok(q.facts.tags.join() === "proj,secret" && q.wider.join() === "secret" && q.sensors === 1 && q.titles.source === "Builder", "the tags it would have, and those the asking agent hasn't, are told apart");
  ok(q.reason === "Run the tests [key]" && q.expires - q.at === 24 * 3_600_000 && /^[0-9a-f]{64}$/.test(q.sha), "the agent's words: invisible characters dropped, credentials replaced", q.reason);
  ok((await call("clone.list", { conversation: a })).requests.length === 1 && (await call("clone.list", { conversation: b })).requests.length === 0 && !("sha" in (await call("clone.list")).requests[0]), "clone.list: the requests, one conversation's; approving one needs clone.get's sha");
  const bad = [["a wrong sha", { sha: "0".repeat(64) }, /look again/], ["a tag that wasn't asked for", { tags: ["proj", "ops"] }, /only narrow/]];
  for (const [what, p, re] of bad) { const x = await call("clone.approve", { id: r.id, sha: q.sha, ...p }); ok(re.test(x.error) && (await count()) === before && (await get(r.id)).state === "waiting", `refused: ${what}`, x); }
  const [x, y] = await Promise.all([call("clone.approve", { id: r.id, sha: q.sha, tags: ["proj"] }), call("clone.approve", { id: r.id, sha: q.sha })]);
  ok(x.handle === "builder-3" && x.tags.join() === "proj" && /decided already/.test(y.error) && (await count()) === before + 1, "approved, narrowed to one tag: made once, a second approval refused", { x, y });
  ok(H.messages.tagsOf(x.conversation).join() === "proj" && x.summary === false && !existsSync(join(home, "state", "clones", `brief-${x.conversation}.txt`)) && x.sensors === 1, "…another agent's conversation isn't summed up for it unless the person says so; its sensors were asked for and left in");
  const after = await get(r.id);
  ok(after.state === "approved" && after.conversation === x.conversation && !after.sha, "…the request says what was made");
  await heard(a, new RegExp(`clone request ${r.id}\\] the person approved it: the clone is @builder-3, conversation ${x.conversation}, with the tags proj\\.`.replace("\\. ", ".")));
  ok(H.chats.get(a).after(0, 1e9).some((e) => e.method === "chat.message" && e.params.author === "host" && e.params.text.includes("the clone is @builder-3")), "…and the agent that asked is told");
  ok(logs.some((l) => l.includes(`${x.conversation} cloned from ${b} by ${a}, approved as ${r.id}, tags [proj]`)) && !logs.some((l) => l.includes("Run the")), "…the log has who, from what and with which tags, never the agent's words");
}
{
  const r = await ask(a, { reason: "a second look", source: "builder", summary: true });
  const q = await get(r.id);
  ok(q.facts.tags.join() === "proj" && q.wider.length === 0, "no authority named: only the tags both have");
  const m = await call("clone.approve", { id: r.id, sha: q.sha, summary: true });
  ok(m.summary === true && existsSync(join(home, "state", "clones", `brief-${m.conversation}.txt`)), "a summary of another agent's conversation, when the person says so");
  await call("chat.remove", { conversation: m.conversation });
  ok(!existsSync(join(home, "state", "clones", `brief-${m.conversation}.txt`)), "…gone with the clone");
  const s = await ask(a, { reason: "me again", summary: true }), sq = await get(s.id);
  ok(sq.facts.source.conversation === a && sq.facts.tags.join() === "ops,proj" && sq.facts.handle === "lead-2", "no source named: the agent itself");
  const none = await call("clone.approve", { id: s.id, sha: sq.sha, summary: false, tags: [] });
  ok(none.summary === false && none.tags.length === 0 && H.messages.handleOf(none.conversation) === "lead-2", "narrowed to no tags and no summary");
}
// what it may not ask
{
  const d = await mk("Fresh");
  await call("messages.set", { conversation: d, handle: "fresh", tags: ["proj"] });
  const n = (await call("clone.list")).requests.length;
  const bad = {
    "no reason": { reason: "  " }, "a reason too long": { reason: "x".repeat(1001) }, "an agent that isn't here": { reason: "x", source: "nobody" }, "a conversation's id as the source": { reason: "x", source: b },
    "a tag no agent has": { reason: "x", authority: ["root"] }, "every tag": { reason: "x", authority: ["*"] }, "a made-up authority": { reason: "x", authority: "all" }, "a taken name": { reason: "x", name: "lead" }, "a bad name": { reason: "x", name: "A b" },
    "a field that isn't there": { reason: "x", from: b }, "a summary that isn't yes or no": { reason: "x", summary: "yes" },
  };
  for (const [what, args] of Object.entries(bad)) { const r = await tool(d, args); ok(r.isError && (await call("clone.list")).requests.length === n, `not asked: ${what}`, r.text); }
  ok(H.tools.uses("clone_agent") === undefined, "the tool says nothing of what it reaches, so an open model is never offered it");
}

// anything different since it was shown: void
{
  const e = await mk("Changing"), f = await mk("Asker");
  await call("messages.set", { conversation: e, handle: "changing", tags: ["proj"] }); await call("messages.set", { conversation: f, handle: "asker", tags: ["proj"] });
  const cases = [
    ["the source's tags", () => call("messages.set", { conversation: e, tags: ["proj", "secret"] })],
    ["the asking agent's tags", () => call("messages.set", { conversation: f, tags: ["proj", "ops"] })],
    ["the source's model", async () => call("chat.set", { conversation: e, model: (await call("chat.list")).claudeModels.at(-1).id })],
    ["the source's agent", () => call("chat.set", { conversation: e, agent: "codex" })],
    ["the clone's handle, taken by the person's own clone", () => call("clone.make", { from: e, handle: "changing-2" })],
    ["the source, removed", () => call("chat.remove", { conversation: e })],
  ];
  for (const [what, change] of cases) {
    const r = await ask(f, { reason: `before ${what}`, source: "changing" });
    // (a request still open when its handle's gone: the next one's handle is another)
    const q = await get(r.id);
    const did = await change(), before = await count();
    const x = await call("clone.approve", { id: r.id, sha: q.sha });
    ok(!did.error && /decided already/.test(x.error) && (await count()) === before && (await get(r.id)).state === "void", `void: ${what} changed since it was shown`, { did, x });
  }
  await heard(f, /no clone was made: the handle, the tags, the model/);
  const r = await ask(f, { reason: "no thanks" }), q = await get(r.id);
  ok((await call("clone.decline", { id: r.id })).declined === true && (await call("clone.decline", { id: r.id })).declined === false && /decided already/.test((await call("clone.approve", { id: r.id, sha: q.sha })).error), "declined: decided, and it stays so");
}
ok(client.notes.some((x) => x.method === "clone.changed" && JSON.stringify(x.params) === "{}"), "clients are told that something changed, and nothing else");
{
  const f = join(home, "state", "clones", "clones.json");
  ok((statSync(f).mode & 0o777) === 0o600 && readdirSync(join(home, "state", "clones")).every((n) => /^(clones\.json|brief-[a-z2-7]{16}\.txt)$/.test(n)), "the requests are kept in the host's folder, private");
}

// an open model neither has the tool nor may ask (on another host: this one's agents asked ten times this hour)
H.stop();
({ H, client } = await open("state-open", { clone: true }));
{
  await call("messages.set", { conversation: await mk("Builder"), handle: "builder", tags: ["proj"] });
  const m = (await call("models.add", { provider: "endpoint", model: "small", base: "http://127.0.0.1:9/v1", key: "not-a-real-key" }));
  const id = m.model?.id ?? m.id, o = await mk("Open", "open");
  await call("chat.set", { conversation: o, model: id });
  await call("messages.set", { conversation: o, handle: "open-one", tags: ["proj"] });
  const r = await tool(o, { reason: "a wider one", source: "builder", authority: "source" });
  ok(r.isError && /an open model can't ask/.test(r.text), "an open model's call is refused", r);
  const asker = await mk("Asker 2"); await call("messages.set", { conversation: asker, handle: "asker-b", tags: ["proj"] });
  const w = await ask(asker, { reason: "clone the open one", source: "open-one" });
  const q = await get(w.id);
  ok(q.facts.source.agent === "open" && q.facts.source.open?.strict === true && q.facts.source.open.tools.length === 0 && !JSON.stringify(q).includes("not-a-real-key"), "a clone of an open model: what the person switched on for it is among the facts, its key isn't", q.facts);
  const did = await call("models.set", { id, run: true });
  ok(!did.error && /decided already/.test((await call("clone.approve", { id: w.id, sha: q.sha })).error), "…and switching one on voids the request", did);
  const z = (await get((await ask(asker, { reason: "again", source: "open-one" })).id)).facts.source.open;
  ok(z.strict === false && z.tools.join() === "run", "…asked again, the card says what it may do now", z);
}
H.stop();

// a file that isn't readable: off, and the file left as it is
{
  const dir = join(home, "state"), f = join(dir, "clones", "clones.json");
  writeFileSync(f, "{broken");
  const x = await open("state", { clone: true });
  const r = await x.client.call("clone.list", {});
  ok(r.error?.code === -32003 && /couldn't be read/.test(r.error.message) && !x.H.tools.names().includes("clone_agent") && readFileSync(f, "utf8") === "{broken", "requests that can't be read: cloning is off, the host runs, the file is left as it is", r);
  x.H.stop();
}

// ---- on its own: time, limits, a host that stops halfway, a file someone wrote
{
  let t = 1_800_000_000_000, k = 0, n = 0;
  const setup = (dir) => {
    const chats = new Map(), agents = new Map(), told = [], removed = [];
    const w = { chats, agents, told, removed, onCreate: null, failSet: false };
    const add = (id, handle, tags) => { chats.set(id, { id, title: id, agent: "claude", model: "m" }); if (handle) agents.set(id, { handle, tags }); };
    w.open = (d = dir) => openClones({
      dir: d, now: () => t, macKey: new Uint8Array(32).fill(7), log: () => {},
      chats: w.host = { paused: null, exists: (c) => chats.has(c), list: () => [...chats.values()], notice() {}, openModelsOf: () => null, set() {}, create: (agent, title) => { const id = "n".repeat(15) + "abcdefghijklmnopqrstuvwxyz"[n++]; chats.set(id, { id, title, agent }); return { id }; }, remove: (id) => { removed.push(id); agents.delete(id); return chats.delete(id); } },
      messages: { handleOf: (c) => agents.get(c)?.handle, tagsOf: (c) => agents.get(c)?.tags ?? [], directory: () => [...agents].map(([conversation, e]) => ({ conversation, ...e })), handleFree: (h) => ![...agents.values()].some((e) => e.handle === h), setAgent: (c, p) => { w.onSet?.(c, "before"); if (w.failSet) return { ok: false, why: "the disk is full" }; agents.set(c, p); w.onSet?.(c, "after"); return { ok: true }; } },
      sensors: { specs: () => [SPEC, SPEC], propose: () => (k++ % 2 ? { ok: false, why: "no" } : { ok: true }) },
      xchat: { digest: () => "> hello" }, reach: () => ({ folder: "/work", open: null }), tell: (c, line, key) => told.push({ c, line, key }),
    });
    for (let i = 0; i < 6; i++) add("abcdef"[i].repeat(16), `agent-${"abcdef"[i]}`, ["proj"]);
    return w;
  };
  const A = "a".repeat(16), at = (i) => "abcdef"[i].repeat(16);
  const w = setup(join(home, "u1")), C = w.open();
  const r1 = C.ask(A, { reason: "x" });
  t += CLONE_LIMITS.ttlMs; const q1 = C.get(r1.id); t += 1;
  ok(q1.state === "waiting" && !C.approve(r1.id, q1.sha).ok && C.get(r1.id).state === "void" && /within a day/.test(C.get(r1.id).why) && w.chats.size === 6, "a request is good for a day, then void");
  ok(w.told.length === 1 && w.told[0].key === `clone-${r1.id}`, "…and its agent is told, once");
  const three = [0, 1, 2, 3].map(() => C.ask(A, { reason: "x" }));
  ok(three.slice(0, 3).every((r) => r.ok) && /wait for the person already/.test(three[3].why), "three of a conversation's requests wait at most");
  ok(new Set(three.slice(0, 3).map((r) => C.get(r.id).facts.handle)).size === 3, "…each for a handle of its own");
  C.decline(three[0].id);
  for (let i = 1; i < 6; i++) { C.ask(at(i), { reason: "x" }); C.ask(at(i), { reason: "x" }); }
  ok(C.list().filter((r) => r.at === t).length === 10 && /in the last hour/.test(C.ask(at(5), { reason: "x" }).why) && /in the last hour/.test(w.open().ask(at(5), { reason: "x" }).why), "ten an hour from the whole host, a restart included, whatever was decided");
  t += 3_600_001;
  ok(C.ask(at(5), { reason: "x" }).ok, "…and more an hour later");

  // (a host killed at each step of making one: what's on disk then is what the next one starts from)
  for (const [step, whole] of [["create", false], ["before", false], ["after", true]]) {
    const v = setup(join(home, `u-${step}`)), D = v.open(), r = D.ask(A, { reason: "x" }), q = D.get(r.id);
    const d2 = join(home, `u-${step}-2`); let snap = null;
    const take = () => { mkdirSync(d2, { recursive: true }); writeFileSync(join(d2, "clones.json"), readFileSync(join(home, `u-${step}`, "clones.json"))); snap = { chats: new Map(v.chats), agents: new Map(v.agents) }; };
    if (step === "create") { const { set } = v.chats; v.chats.set = function (id, c) { take(); return set.call(this, id, c); }; } else v.onSet = (_c, when) => { if (when === step) take(); };
    D.approve(r.id, q.sha);
    v.onSet = null; delete v.chats.set;
    v.chats.clear(); v.agents.clear(); for (const [i, c] of snap.chats) v.chats.set(i, c); for (const [i, c] of snap.agents) v.agents.set(i, c);
    v.told.length = 0;
    const E = v.open(d2), s = E.get(r.id);
    ok(whole ? s.state === "approved" && s.tags.join() === "proj" && v.chats.size === 7 : s.state === "void" && /stopped while/.test(s.why) && v.chats.size === 6, `the host killed ${step === "create" ? "as it began" : step === "before" ? "before the clone had its tags" : "after it had them"}: ${whole ? "the clone stands, and is said to" : "void, and no half-made clone is left"}`, s);
    ok(!E.approve(r.id, q.sha).ok && v.told.length === 1, "…it can't be approved again, and its agent is told");
  }
  {
    const v = setup(join(home, "u-fail")), D = v.open(), r = D.ask(A, { reason: "x", summary: true, sensors: true }), q = D.get(r.id);
    v.failSet = true;
    const x = D.approve(r.id, q.sha);
    ok(!x.ok && /disk is full/.test(x.why) && v.chats.size === 6 && D.get(r.id).state === "failed" && !readdirSync(join(home, "u-fail")).some((f) => f.startsWith("brief-")), "a clone that can't be finished: nothing of it is left, and it says why", x);
    v.failSet = false;
    const y = D.ask(A, { reason: "x", summary: true, sensors: true }), m = D.approve(y.id, D.get(y.id).sha);
    ok(m.ok && m.made.sensors === 1 && m.made.sensorsLeft === 1 && m.made.summary, "the sensors that couldn't be copied are counted; its own conversation's summary goes in as asked", m);
  }
  // (a host about to restart: nothing is made, and the request keeps waiting)
  {
    const v = setup(join(home, "u-paused")), D = v.open(), r = D.ask(A, { reason: "x" }), q = D.get(r.id);
    v.host.paused = "restarting";
    ok(D.approve(r.id, q.sha).why === "restarting" && D.make(A, {}).why === "restarting" && v.chats.size === 6 && D.get(r.id).state === "waiting", "a host about to restart makes nothing: the request waits");
    v.host.paused = null;
    ok(D.approve(r.id, q.sha).ok, "…and is approved after");
  }
  // (only what was asked for, or less)
  {
    const v = setup(join(home, "u-narrow")), D = v.open(), r = D.ask(A, { reason: "x" }), q = D.get(r.id);
    const [s, n] = [D.approve(r.id, q.sha, { summary: true }), D.approve(r.id, q.sha, { sensors: true })];
    ok(/didn't ask for a summary/.test(s.why) && /didn't ask for the sensors/.test(n.why) && v.chats.size === 6, "a summary or sensors the agent didn't ask for can't be approved", { s, n });
    const both = D.ask(A, { reason: "x", summary: true, sensors: true }), m = D.approve(both.id, D.get(both.id).sha, { summary: false, sensors: false });
    ok(m.ok && !m.made.summary && m.made.sensors === 0 && m.made.sensorsLeft === 0, "…and what it asked for can be left out", m);
  }
  // (whose authority)
  {
    const v = setup(join(home, "u-auth")), D = v.open();
    v.agents.set(at(1), { handle: "agent-b", tags: ["proj", "other"] }); v.agents.set(A, { handle: "agent-a", tags: ["proj", "own"] });
    const of = (authority) => { const r = D.ask(A, { reason: "x", source: "agent-b", ...(authority ? { authority } : {}) }), g = D.get(r.id); D.decline(r.id); return `${g.facts.tags}|${g.wider}`; };
    const got = [undefined, "shared", "mine", "source", ["other"], []].map(of);
    ok(got.join(" ") === "proj| proj| own,proj| other,proj|other other|other |", "shared (the default), mine, the source's, or a list: each with what's wider than the asking agent's marked", got);
  }
  // (a request edited on disk)
  {
    const d = join(home, "u-mac"), v = setup(d), D = v.open(), r = D.ask(A, { reason: "x" }), keep = D.ask(A, { reason: "y" });
    const f = join(d, "clones.json"), j = JSON.parse(readFileSync(f, "utf8"));
    j.data.requests[0].facts.tags = ["proj", "secret"];
    writeFileSync(f, JSON.stringify(j));
    const E = v.open();
    ok(E.get(r.id) === null && E.get(keep.id)?.state === "waiting", "a request changed on disk is dropped; the others stand");
  }
}
done();
