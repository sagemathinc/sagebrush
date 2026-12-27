// Cloning an agent (clones/clones.ts, verbs/clone.ts, tools/clone-tools.ts): on unless a host is started with it off, and off means refused;
// the person clones a conversation of theirs, and an agent can only ask. What the person approves is exactly what they
// saw: any change since voids it, they can only narrow it, and it's decided once, a restart in the middle included.
//   bun host/test/test-clones.mjs
// ci: checks.1 order=77 runner=bun
import { createHmac } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mayDoMore, MODES } from "../src/agents/modes.ts";
import { CLONE_LIMITS, openClones } from "../src/clones/clones.ts";
import { startHost } from "../src/main.ts";
import { addText, noTexts } from "../src/xchat/texts.ts";
import { ownEntries } from "../src/release/own.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("clones");
// (a step that never comes back ends the program with nothing left to do: that's a failure, not a pass)
process.exitCode = 1;
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
process.env.STUB_REQUESTS = join(home, "requests.jsonl");
writeFileSync(process.env.STUB_REQUESTS, "");
const requests = () => readFileSync(process.env.STUB_REQUESTS, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).text);
const VERBS = ["clone.make", "clone.list", "clone.get", "clone.approve", "clone.decline"];
const logs = [];
const open = async (dir, more = {}) => {
  const H = startHost({ dir: join(home, dir), name: "lite", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, watches: { every: { batch: 1000 } }, log: (s) => logs.push(s), ...more });
  const p = H.pairingLink();
  const { client } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p.code });
  return { H, client };
};
const SPEC = { kind: "script", title: "disk", purpose: "watch the disk", language: "sh", script: "echo hi", schedule: { kind: "interval", minutes: 60 } };

// ---- off
for (const [name, more] of [["with clone: false", { clone: false }]]) {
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
let { H, client } = await open("state");
ok(H.clones !== null && H.tools.names().includes("clone_agent"), "on, unless it's said otherwise");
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

// one held back: its clone is too, in the same folder, on each program
{
  const h = await mk("Held"); mkdirSync(join(home, "work", "held"), { recursive: true });
  await call("chat.set", { conversation: h, mode: "plan", folder: join(home, "work", "held") });
  await call("chat.set", { conversation: h, agent: "codex" }); await call("chat.set", { conversation: h, mode: "read-only/never" });
  const m = await call("clone.make", { from: h }), c = (await call("chat.list")).chats.find((x) => x.id === m.conversation);
  ok(c?.agent === "codex" && c.mode === "read-only/never" && c.folder === realpathSync(join(home, "work", "held")), "a clone of one held back: the same mode, in the same folder", c);
  await call("chat.set", { conversation: m.conversation, agent: "claude" });
  ok((await call("chat.list")).chats.find((x) => x.id === m.conversation).mode === "plan", "…and on another program, that one's");
  const { id, text } = await ask(m.conversation, { reason: "x" }), q = id && await get(id);
  ok(q?.facts.source.folder === realpathSync(join(home, "work", "held")) && q.facts.source.mode === "plan", "…and an agent that asks for one: the person sees the folder it works in", q ?? text);
  if (id) await call("clone.decline", { id });
  for (const x of [h, m.conversation]) await call("chat.remove", { conversation: x });
}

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
  await until(() => !existsSync(brief)).catch(() => {});
  ok(!existsSync(brief), "…and gone from the disk as that turn ends");
  await call("chat.send", { conversation: m.conversation, id: "m2", text: "and again" }); await finished(m.conversation, 2);
  ok(!existsSync(brief) && !requests().at(-1).includes("You are a clone"), "…given once");
  {
    // (the host stops in the middle of the first turn: its agent had begun to answer, so it had the summary)
    const k = await call("clone.make", { from: b, handle: "twice", summary: true }), f = join(home, "state", "clones", `brief-${k.conversation}.txt`), kept = readFileSync(f);
    await call("chat.send", { conversation: k.conversation, id: "k1", text: "first" }); await finished(k.conversation, 1);
    writeFileSync(f, kept);
    await call("chat.send", { conversation: k.conversation, id: "k2", text: "second" }); await finished(k.conversation, 2);
    ok(!requests().at(-1).includes("You are a clone") && !existsSync(f), "a summary its agent has had isn't given again, though the host stopped before it noted that");
    // (a command first: it goes alone, and the summary with the message after it)
    const c = await call("clone.make", { from: b, handle: "command", summary: true });
    await call("chat.send", { conversation: c.conversation, id: "c1", text: "/context" }); await finished(c.conversation, 1);
    const first = requests().at(-1);
    await call("chat.send", { conversation: c.conversation, id: "c2", text: "please go on" }); await finished(c.conversation, 2);
    const next = requests().at(-1);
    await call("chat.send", { conversation: c.conversation, id: "c3", text: "and on" }); await finished(c.conversation, 3);
    ok(first === "/context" && next.includes("You are a clone") && next.includes("please go on") && !requests().at(-1).includes("You are a clone"), "a command as the first message goes as it is; the first ordinary one has the summary, once", [first, next.slice(0, 200)]);
    const key = "sk-or-v1-" + "cd34".repeat(12), t = await mk(`uses ${key} now`);
    await call("chat.send", { conversation: t, id: "t1", text: "hi" }); await finished(t, 1);
    const u = await call("clone.make", { from: t, summary: true });
    const said = JSON.stringify([(await call("chat.list")).chats.find((x) => x.id === u.conversation), H.chats.get(u.conversation).after(0, 1e9), readFileSync(join(home, "state", "clones", `brief-${u.conversation}.txt`), "utf8")]);
    ok(!said.includes(key) && said.includes("uses [key] now"), "a credential in the source's title is in neither the clone's title, its notice nor its summary", said.slice(0, 500));
  }
  {
    // (only what the source's agent knows: nothing from before it was cleared, nor what a sensor's new session did)
    const s = await mk("Cleared"), say = async (text, k) => { await call("chat.send", { conversation: s, id: `s${k}`, text }); await finished(s, k); };
    await say("the walrus plan", 1); await call("chat.clear", { conversation: s }); await say("the heron plan", 2);
    const fresh = { sensor: "s0123abcd", title: "disk", instructions: "Tidy the otter logs." };
    H.chats.wake(s, { id: "wake-1", text: "an otter woke it", fresh }); await finished(s, 3);
    const sum = (id) => readFileSync(join(home, "state", "clones", `brief-${id}.txt`), "utf8"), k = await call("clone.make", { from: s, summary: true });
    ok(sum(k.conversation).includes("heron") && !/walrus|otter/.test(sum(k.conversation)), "a summary begins where the source was cleared, and leaves out what new sessions of its sensors did", sum(k.conversation));
    // (one that waited for a sign-in runs in a later turn than its line names)
    const x = noTexts(); [["chat.message", { id: "w", author: "host", text: "otter", fresh, turn_id: "t1" }], ["turn.event", { turn_id: "t2", messages: ["w"], event: { type: "turn_started" } }], ["turn.event", { turn_id: "t2", event: { type: "text_delta", message: "a", revision: 1, text: "otters" } }]].forEach(([method, params], i) => addText(x, { seq: i + 1, t: 1, method, params }));
    ok(x.texts.length === 2 && x.texts.every((y) => y.fresh), "…in whichever turn it ran", x.texts);
    // (the clone's own new session first: its agent still gets the summary)
    H.chats.wake(k.conversation, { id: "wake-2", text: "woken early", fresh }); await finished(k.conversation, 1);
    const early = requests().at(-1);
    await call("chat.send", { conversation: k.conversation, id: "k1", text: "now you" }); await finished(k.conversation, 2);
    ok(!early.includes("You are a clone") && requests().at(-1).includes("heron"), "a new session of the clone's sensor isn't given the summary, and doesn't use it up", [early, requests().at(-1)]);
    const c = await call("clone.make", { from: s, summary: true }); await call("chat.clear", { conversation: c.conversation });
    await call("chat.send", { conversation: c.conversation, id: "c1", text: "hello" }); await finished(c.conversation, 1);
    ok(!requests().at(-1).includes("You are a clone"), "cleared before its first message: it starts with no summary", requests().at(-1));
  }
  const n = await call("clone.make", { from: b, handle: "@Tester", tags: ["proj"], title: "Tests" });
  ok(n.handle === "tester" && n.tags.join() === "proj" && !n.summary && n.sensors === 0 && (await call("chat.list")).chats.find((x) => x.id === n.conversation).title === "Tests", "a handle, tags and a title of the person's choosing; no summary and no sensors unless asked", n);
  const plain = await mk("no handle"), p = await call("clone.make", { from: plain });
  ok(p.handle === "no-handle-2" && p.tags.length === 0 && H.messages.handleOf(p.conversation) === "no-handle-2", "a conversation nobody gave a name: its clone is named after the host's name for it", p);
  const kept = await call("clone.make", { from: plain, tags: ["proj"] });
  ok(kept.handle === "no-handle-3" && H.messages.tagsOf(kept.conversation).join() === "proj" && H.messages.reachable(a).some((x) => x.handle === kept.handle), "…and with tags given: it's in their groups, where they can write to it", kept);
  const before = await count();
  const bad = [await call("clone.make", { from: b, handle: "lead" }), await call("clone.make", { from: "a".repeat(16) }), await call("clone.make", { from: b, tags: ["No Good"] }), await call("clone.make", { from: b, agent: "codex" }), await call("clone.make", { from: b, summary: 3 })];
  ok(bad.every((x) => x.code === -32602) && (await count()) === before, "refused, with nothing made: a taken handle, no such conversation, a bad tag, an unknown field, a bad summary", bad);
  await call("chat.remove", { conversation: n.conversation });
  ok(/is taken there, or was/.test((await call("clone.make", { from: b, handle: "tester" })).error), "a removed conversation's handle is never given again");
}

// an agent asks
{
  const before = await count();
  const r = await ask(a, { reason: "Run the\u202e tests ghp_" + "y".repeat(36), source: "@builder", authority: "source", summary: true, sensors: true });
  ok(r.id && !r.isError && /within a day/.test(r.text) && (await count()) === before, "an agent asks: a request, and no clone", r.text);
  const q = await get(r.id);
  ok(q.facts.requester.conversation === a && q.facts.source.conversation === b && q.facts.source.agent === "claude" && q.facts.source.model === bMeta.model && q.facts.source.folder.endsWith("/work") && q.facts.source.open === null && q.facts.handle === "builder-3", "its facts are the host's: who asks, whom it clones, its agent, model, folder, and the clone's handle", q);
  ok(q.facts.tags.join() === "proj,secret" && q.wider.join() === "secret" && q.facts.sensors.length === 1 && /^[0-9a-f]{64}$/.test(q.facts.sensors[0].sha) && q.facts.sensors[0].title === "disk" && q.facts.source.title === "Builder" && q.facts.source.effort === "high" && q.reaches.secret.includes("builder") && !q.reaches.secret.includes("lead"), "the tags it would have, those the asking agent hasn't told apart, and whom each lets it write to");
  ok(q.reason === "Run the tests [key]" && q.expires - q.at === 24 * 3_600_000 && /^[0-9a-f]{64}$/.test(q.sha), "the agent's words: invisible characters dropped, credentials replaced", q.reason);
  ok((await call("clone.list", { conversation: a })).requests.length === 1 && (await call("clone.list", { conversation: b })).requests.length === 0 && !("sha" in (await call("clone.list")).requests[0]), "clone.list: the requests, one conversation's; approving one needs clone.get's sha");
  const bad = [["a wrong sha", { sha: "0".repeat(64) }, /look again/], ["a tag that wasn't asked for", { tags: ["proj", "ops"] }, /only narrow/]];
  for (const [what, p, re] of bad) { const x = await call("clone.approve", { id: r.id, sha: q.sha, ...p }); ok(re.test(x.error) && (await count()) === before && (await get(r.id)).state === "waiting", `refused: ${what}`, x); }
  const [x, y] = await Promise.all([call("clone.approve", { id: r.id, sha: q.sha }), call("clone.approve", { id: r.id, sha: q.sha, tags: ["proj", "secret"] })]);
  ok(x.handle === "builder-3" && x.tags.join() === "proj" && /decided already/.test(y.error) && (await count()) === before + 1, "approved, naming no tags: only those the asking agent has too; made once, a second approval refused", { x, y });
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
  ok(q.facts.sensors === null, "(no sensors asked for)");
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
  await call("messages.set", { conversation: await mk("Apart"), handle: "apart", tags: ["hidden"] });
  const [there, not] = [await tool(d, { reason: "x", authority: ["hidden"] }), await tool(d, { reason: "x", authority: ["nowhere"] })].map((x) => x.text);
  ok(there.replace("hidden", "T") === not.replace("nowhere", "T"), "a tag it can't see and one that isn't there: the same answer", [there, not]);
  const bad = {
    "no reason": { reason: "  " }, "a reason too long": { reason: "x".repeat(1001) }, "an agent that isn't here": { reason: "x", source: "nobody" }, "a conversation's id as the source": { reason: "x", source: b },
    "a tag no agent has": { reason: "x", authority: ["root"] }, "a tag of agents it can't write to": { reason: "x", authority: ["hidden"] }, "every tag": { reason: "x", authority: ["*"] }, "a made-up authority": { reason: "x", authority: "all" }, "a taken name": { reason: "x", name: "lead" }, "a bad name": { reason: "x", name: "A b" },
    "a field that isn't there": { reason: "x", from: b }, "a summary that isn't yes or no": { reason: "x", summary: "yes" },
  };
  for (const [what, args] of Object.entries(bad)) { const r = await tool(d, args); ok(r.isError && (await call("clone.list")).requests.length === n, `not asked: ${what}`, r.text); }
  ok(H.tools.uses("clone_agent") === undefined, "the tool says nothing of what it reaches, so an open model is never offered it");
}

// anything different since it was shown: void (on another host: an hour's agents may ask ten times)
H.stop();
({ H, client } = await open("state-may"));
{
  // (what the clone may do, beside what the agent that asks may)
  const at = (d) => { mkdirSync(join(home, "work", d), { recursive: true }); return realpathSync(join(home, "work", d)); }, folder = at("one"), other = at("two");
  const free = await mk("Free"), low = await mk("Low");
  await call("messages.set", { conversation: free, handle: "free", tags: ["proj"] }); await call("messages.set", { conversation: low, handle: "low", tags: ["proj"] });
  await call("chat.set", { conversation: low, mode: "plan", folder });
  const r = await ask(low, { reason: "more hands", source: "free" }), q = await get(r.id), before = await count();
  ok(q.facts.freer === true && q.facts.requester.mode === "plan" && q.facts.requester.agent === "claude" && q.facts.requester.folder === folder && !("mode" in q.facts.source), "an agent that asks before acting asks for a clone of one that doesn't: the request says so, with both", q.facts);
  const no = [await call("clone.approve", { id: r.id, sha: q.sha }), await call("clone.approve", { id: r.id, sha: q.sha, freer: false }), await call("clone.approve", { id: r.id, sha: q.sha, freer: "yes" })];
  ok(no.slice(0, 2).every((x) => /the approval has to say so/.test(x.error)) && /true or false/.test(no[2].error) && (await count()) === before && (await get(r.id)).state === "waiting", "…an approval that doesn't say so makes nothing, and it still waits", no);
  const y = await call("clone.approve", { id: r.id, sha: q.sha, freer: true });
  ok(y.handle === "free-2" && !(await call("chat.list")).chats.find((c) => c.id === y.conversation).mode, "…one that does: made as the source is", y);
  // (its own mode is a fact: a change voids the request)
  const r2 = await ask(low, { reason: "again", source: "free" }), q2 = await get(r2.id);
  await call("chat.set", { conversation: low, mode: "default" });
  ok(/decided already/.test((await call("clone.approve", { id: r2.id, sha: q2.sha, freer: true })).error) && (await get(r2.id)).state === "void", "the mode of the agent that asks changed: void");
  await call("chat.set", { conversation: free, mode: "dontAsk", folder });
  const less = await get((await ask(low, { reason: "less", source: "free" })).id), own = await get((await ask(low, { reason: "me" })).id);
  await call("chat.set", { conversation: free, folder: other });
  const away = await get((await ask(low, { reason: "elsewhere", source: "free" })).id);
  ok(!less.facts.freer && !own.facts.freer && away.facts.freer, "one that may do less in the same folder, or its own clone: no more than it may; the same in another folder: more", [less, own, away].map((x) => x.facts.freer));
  ok((await call("clone.approve", { id: own.id, sha: own.sha })).handle === "low-2", "…and that one needs no such word");

  // (held back on an agent without modes: said, and kept)
  const m = (await call("models.add", { provider: "endpoint", model: "small", base: "http://127.0.0.1:9/v1", key: "not-a-real-key" })), id = m.model?.id ?? m.id;
  await call("chat.set", { conversation: free, agent: "open", model: id });
  const top = await mk("Top"); await call("messages.set", { conversation: top, handle: "top", tags: ["proj"] });
  const h = await get((await ask(top, { reason: "the open one", source: "free" })).id);
  ok(h.facts.source.held === true && h.facts.freer === false, "one held back on an open model: the request says that too; for an agent that may do everything it's no more", h.facts);

  const M = (agent, mode, f = "/w") => ({ agent, ...(mode ? { mode } : {}), folder: f }), odd = [];
  const is = (a, b, want) => { if (mayDoMore(a, b) !== want) odd.push([a, b, want]); };
  for (const agent of ["claude", "codex"]) {
    const all = MODES[agent].parts.reduce((l, p) => l.flatMap((x) => p.choices.map((c) => [...x, c.id])), [[]]).map((x) => x.join("/")).slice(1);
    for (const x of all) { is(M(agent, x), M(agent), false); is(M(agent), M(agent, x), true); is(M(agent, x), M(agent, x), false); is(M(agent, x, "/v"), M(agent, x), true); is(M(agent === "claude" ? "codex" : "claude", "plan"), M(agent, x), true); is(M(agent, "newer"), M(agent, x), true); is(M("open"), M(agent, x), true); }
    // (never both ways, but for the same)
    for (const x of all) for (const y of all) if (x !== y && !mayDoMore(M(agent, x), M(agent, y)) && !mayDoMore(M(agent, y), M(agent, x))) odd.push([x, y, "both within"]);
  }
  for (const [a, b, want] of [["plan", "default", true], ["plan", "acceptEdits", true], ["plan", "auto", true], ["plan", "dontAsk", true], ["default", "auto", true], ["dontAsk", "auto", true], ["dontAsk", "acceptEdits", false], ["dontAsk", "default", false], ["default", "plan", true], ["acceptEdits", "default", true], ["default", "acceptEdits", false], ["auto", "acceptEdits", true], ["acceptEdits", "auto", true]]) is(M("claude", a), M("claude", b), want);
  for (const [a, b, want] of [["read-only/never", "workspace-write/on-request", false], ["read-only/never", "workspace-write/never", false], ["workspace-write/never", "read-only/on-request", true], ["workspace-write/never", "workspace-write/untrusted", true], ["read-only/on-request", "read-only/never", true], ["workspace-write/untrusted", "workspace-write/on-request", false], ["danger-full-access/on-request", "workspace-write/on-request", true], ["workspace-write/on-request", "danger-full-access/on-request", false]]) is(M("codex", a), M("codex", b), want);
  is({ agent: "open", folder: "/w" }, { agent: "open", held: true, folder: "/w" }, true);
  ok(!odd.length, "may do more: every pair of modes, and no only where it's known", odd.slice(0, 5));
}
H.stop();
({ H, client } = await open("state-void", { clone: true }));
{
  const e = await mk("Changing"), f = await mk("Asker");
  await call("messages.set", { conversation: e, handle: "changing", tags: ["proj"] }); await call("messages.set", { conversation: f, handle: "asker", tags: ["proj"] });
  const cases = [
    ["the source's tags", () => call("messages.set", { conversation: e, tags: ["proj", "secret"] })],
    ["the asking agent's tags", () => call("messages.set", { conversation: f, tags: ["proj", "ops"] })],
    ["the source's model", async () => call("chat.set", { conversation: e, model: (await call("chat.list")).claudeModels.at(-1).id })],
    ["the source's agent", () => call("chat.set", { conversation: e, agent: "codex" })],
    ["the source's title", () => call("chat.set", { conversation: e, title: "Changed" })],
    ["the source's thinking level", () => call("chat.set", { conversation: e, effort: "low" })],
    ["a sensor of the source's", async () => { const r = H.sensors.propose(e, SPEC); return r.ok ? {} : { error: r.why }; }],
    ["the clone's handle, taken by the person's own clone", () => call("clone.make", { from: e, handle: "changing-2" })],
    ["the source, removed", () => call("chat.remove", { conversation: e })],
  ];
  for (const [what, change] of cases) {
    const r = await ask(f, { reason: `before ${what}`, source: "changing", sensors: true });
    // (a request still open when its handle's gone: the next one's handle is another)
    const q = await get(r.id);
    const did = await change(), before = await count();
    const x = await call("clone.approve", { id: r.id, sha: q.sha });
    H.sensors.list(e).forEach((s) => H.sensors.end(null, s.id));
    ok(!did.error && /decided already/.test(x.error) && (await count()) === before && (await get(r.id)).state === "void", `void: ${what} changed since it was shown`, { did, x });
  }
  // (each told: its word waits its turn)
  await heard(f, /no clone was made: something it says \(a title/);
  // (while the agent that asked works: into the turn it runs)
  const turns = () => H.chats.get(f).after(0, 1e9).filter((e) => e.params.event?.type === "turn_started").length, free = () => until(() => !H.chats.isRunning(f), 25_000);
  await free(); H.chats.send(f, { id: "m-works-on", text: "slower work" }); await until(() => H.chats.takesWake(f), 15_000); const k = turns();
  const r = await ask(f, { reason: "no thanks" }), q = await get(r.id);
  ok((await call("clone.decline", { id: r.id })).declined === true && (await call("clone.decline", { id: r.id })).declined === false && /decided already/.test((await call("clone.approve", { id: r.id, sha: q.sha })).error), "declined: decided, and it stays so");
  await heard(f, new RegExp(`${r.id}\\] the person declined it`)); await free(); await new Promise((r) => setTimeout(r, 1500)); await free();
  const l = H.chats.get(f).after(0, 1e9), m = l.find((x) => x.method === "chat.message" && x.params.text.includes(`${r.id}] the person declined it`))?.params;
  ok(m?.steer === true && turns() === k && l.some((x) => x.method === "chat.receipt" && x.params.id === m.id && x.params.state === "read"), "…said to the agent that asked in the turn it runs", [m, turns() - k]);
}
ok(client.notes.some((x) => x.method === "clone.changed" && JSON.stringify(x.params) === "{}"), "clients are told that something changed, and nothing else");
H.stop();
({ H, client } = await open("state-turn"));
// (what the agent that asks may do is its running turn's, whatever was chosen for the next one; a clone of it gets
//  what's chosen)
{
  const g = await mk("Turning"), [one, two] = ["one", "two"].map((x) => join(home, "work", x));
  for (const x of [one, two]) mkdirSync(x, { recursive: true });
  await call("chat.set", { conversation: g, mode: "default", folder: one });
  await call("chat.send", { conversation: g, id: "g1", text: "slower one" });
  await until(() => H.chats.isRunning(g));
  await call("chat.set", { conversation: g, mode: "acceptEdits", folder: two });
  const r = await ask(g, { reason: "as I run" }), q = await get(r.id), running = H.chats.isRunning(g);
  ok(running && q.state === "waiting" && q.facts.requester.mode === "default" && q.facts.requester.folder === realpathSync(one) && q.facts.source.mode === "acceptEdits" && q.facts.source.folder === realpathSync(two) && q.facts.freer === true, "asked in a turn: the turn's own mode and folder are the asking agent's, not those chosen since for the next", q);
  await finished(g, 1); await until(() => !H.chats.isRunning(g));
  ok((await get(r.id)).state === "void", "…and once that turn is over, it's another agent than the one that asked: void");
  await call("chat.remove", { conversation: g });
}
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
  {
    const y = await ask(asker, { reason: "then open", source: "builder" }), g = await get(y.id);
    await call("chat.set", { conversation: asker, agent: "open", model: id });
    ok(/decided already/.test((await call("clone.approve", { id: y.id, sha: g.sha })).error), "the agent that asked switched to an open model: void");
    await call("chat.set", { conversation: asker, agent: "claude" });
  }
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
    const chats = new Map(), agents = new Map(), told = [], removed = [], events = new Map();
    const w = { chats, agents, told, removed, events, failSet: false, hears: true };
    const add = (id, handle, tags) => { chats.set(id, { id, title: id, agent: "claude", model: "m" }); if (handle) agents.set(id, { handle, tags }); };
    w.open = (d = dir, more = {}) => openClones({
      dir: d, now: () => t, macKey: new Uint8Array(32).fill(7), log: () => {},
      chats: w.host = { paused: null, exists: (c) => chats.has(c), list: () => [...chats.values()], titleOf: (c) => chats.get(c)?.title ?? "", asRuns: (c) => chats.get(c), notice() {}, openModelsOf: () => null, set() {}, get: (id) => (chats.has(id) ? { after: () => events.get(id) ?? [] } : null), create: (agent, title, key) => { const id = "n".repeat(14) + "abcdefghijklmnopqrstuvwxyz"[n % 26] + "abcdefghijklmnopqrstuvwxyz"[Math.floor(n++ / 26)]; w.onSet?.(id, "uncreated"); chats.set(id, { id, title, agent, key }); w.onSet?.(id, "created"); return { id }; }, remove: (id) => { removed.push(id); agents.delete(id); return chats.delete(id); } },
      messages: { handleOf: (c) => agents.get(c)?.handle, tagsOf: (c) => agents.get(c)?.tags ?? [], directory: () => [...agents].map(([conversation, e]) => ({ conversation, ...e })), reachable: () => [...agents.values()], handleFree: (h) => ![...agents.values()].some((e) => e.handle === h), setAgent: (c, p) => { w.onSet?.(c, "before"); if (w.failSet) return { ok: false, why: "the disk is full" }; agents.set(c, p); w.onSet?.(c, "after"); return { ok: true }; } },
      sensors: { specs: () => [SPEC, SPEC], propose: () => (k++ % 2 ? { ok: false, why: "no" } : { ok: true }) },
      xchat: { digest: () => "> hello" }, reach: () => ({ folder: "/work", open: null }), tell: (c, line, key) => { w.onTell?.(); if (w.hears) told.push({ c, line, key }); return w.hears; }, ...more,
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

  // (a host killed at each step of making one: what's on disk then is what the next one starts from. Nobody was told of
  //  it yet, so nothing of it may be left)
  const killedAt = (name, step, act) => {
    const d = join(home, `k-${name}-${step}`), d2 = d + "-2", v = setup(d), D = v.open(), before = act.before?.(D); let snap = null;
    const take = () => { if (snap) return; mkdirSync(d2, { recursive: true }); for (const f of readdirSync(d)) writeFileSync(join(d2, f), readFileSync(join(d, f))); snap = [new Map(v.chats), new Map(v.agents)]; };
    v.onSet = (_c, when) => { if (when === step) take(); };
    act.run(D, before);
    v.onSet = null; v.chats.clear(); v.agents.clear(); for (const [i, c] of snap[0]) v.chats.set(i, c); for (const [i, c] of snap[1]) v.agents.set(i, c);
    v.told.length = 0;
    return { v, E: v.open(d2), before, d2 };
  };
  for (const step of ["uncreated", "created", "before", "after"]) {
    const a = killedAt("asked", step, { before: (D) => { const r = D.ask(A, { reason: "x", summary: true }); return { id: r.id, sha: D.get(r.id).sha }; }, run: (D, q) => D.approve(q.id, q.sha) }), s = a.E.get(a.before.id);
    ok(s.state === "void" && /the host stopped/.test(s.why) && a.v.chats.size === 6 && !a.E.approve(a.before.id, a.before.sha).ok && a.v.told.length === 1 && !readdirSync(a.d2).some((f) => /brief/.test(f)), `the host killed while making one (${step}): void, its agent told, nothing of the clone left`, s);
    const m = killedAt("own", step, { run: (D) => D.make(A, { summary: true }) });
    ok(m.v.chats.size === 6 && JSON.parse(readFileSync(join(m.d2, "clones.json"), "utf8")).data.making.length === 0, "…nor of the person's own");
  }
  // (its end can't be written: it's undone, and nobody is told that it's there)
  for (const how of ["asked", "own"]) {
    const d = join(home, `u-end-${how}`), v = setup(d), D = v.open(), r = D.ask(A, { reason: "x" }), q = D.get(r.id);
    v.agents.set(A, { handle: "agent-a", tags: [] });
    const z = D.ask(A, { reason: "z" }), zq = D.get(z.id);
    v.onSet = (_c, when) => { if (when === "after") chmodSync(d, 0o500); };
    const x = how === "asked" ? D.approve(z.id, zq.sha) : D.make(A, {});
    chmodSync(d, 0o700); v.onSet = null;
    ok(!x.ok && v.chats.size === 6 && r.ok && q, `a clone whose end can't be written (${how}): not made, and said so`, x);
    const E = v.open();
    ok(v.chats.size === 6 && (how === "own" || E.get(z.id).state === "void"), "…and so after a restart");
  }
  // (one begun that has messages all the same is the person's: left)
  {
    const m = killedAt("used", "created", { run: (D) => D.make(A, {}) }), id = [...m.v.chats.keys()].find((x) => x.startsWith("n"));
    ok(id === undefined, "(removed, having none)");
    const d = join(home, "u-kept"), v = setup(d); v.open();
    const key = "clone-" + "a".repeat(24); writeFileSync(join(d, "clones.json"), JSON.stringify({ v: 1, data: { requests: [], asked: [], making: [key] } }));
    v.chats.set("p".repeat(16), { id: "p".repeat(16), title: "t", agent: "claude", key }); v.events.set("p".repeat(16), [{ method: "chat.message", params: {} }]);
    v.open();
    ok(v.chats.has("p".repeat(16)), "one with messages in it is never removed");
  }
  // (a decision made as the host stopped, or while its word couldn't be kept: told at the next start, once)
  {
    const d = join(home, "u-told"), v = setup(d), D = v.open(), r = D.ask(A, { reason: "x" }), q = D.get(r.id);
    v.hears = false; D.approve(r.id, q.sha); v.hears = true;
    ok(v.told.length === 0, "(its word couldn't be kept)");
    v.open(); v.open();
    ok(v.told.length === 1 && /approved it/.test(v.told[0].line) && v.told[0].key === `clone-${r.id}`, "a decision whose word was lost is told at the next start, once", v.told);
  }
  // (a secret of the host's own, in any text of what's asked)
  {
    const v = setup(join(home, "u-known")), D = v.open(undefined, { known: () => ["marker-4711"], sensors: { specs: () => [{ ...SPEC, title: "watch marker-4711" }], propose: () => ({ ok: true }) }, reach: () => ({ folder: "/work/marker-4711", open: { base: "http://x/marker-4711", tools: ["marker-4711"] } }) });
    v.chats.get(A).title = "my marker-4711";
    const r = D.ask(A, { reason: "use marker-4711", sensors: true }), q = D.get(r.id);
    ok(q.state === "waiting" && q.facts.sensors[0].title === "watch [key]" && !JSON.stringify([q, D.list()]).includes("marker-4711") && !readFileSync(join(home, "u-known", "clones.json"), "utf8").includes("marker-4711"), "a secret of the host's is in no text of a request, its sensors' titles, the folder and an open model's settings included", q.facts);
    ok(D.approve(r.id, q.sha).ok, "…and it's approved by the sha of what was shown");
  }
  // (only the host's own files in its folder are tidied away; a removal goes on whatever happens here)
  {
    const d = join(home, "u-tidy"), v = setup(d); v.open();
    for (const f of ["brief-notes.md", ".brief-draft", `brief-${"z".repeat(16)}.txt`, `.brief-${"z".repeat(16)}.txt.${"0".repeat(12)}.tmp`]) writeFileSync(join(d, f), "x");
    const D = v.open();
    ok(readdirSync(d).filter((f) => /brief/.test(f)).sort().join() === ".brief-draft,brief-notes.md", "at start: summaries with no clone are tidied away, and no other file", readdirSync(d));
    D.ask(A, { reason: "x" }); v.chats.delete(A); writeFileSync(join(d, `brief-${A}.txt`), "x"); chmodSync(d, 0o500);
    let threw = false; try { D.forget(A); } catch { threw = true; } chmodSync(d, 0o700);
    ok(!threw && D.list().every((x) => x.state === "void"), "a conversation removed while the requests can't be written: no throw, and void once looked at");
  }
  {
    const v = setup(join(home, "u-fail")), D = v.open(), r = D.ask(A, { reason: "x", summary: true, sensors: true }), q = D.get(r.id);
    v.failSet = true;
    const x = D.approve(r.id, q.sha);
    ok(!x.ok && /disk is full/.test(x.why) && v.chats.size === 6 && D.get(r.id).state === "failed" && !readdirSync(join(home, "u-fail")).some((f) => f.startsWith("brief-")), "a clone that can't be finished: nothing of it is left, and it says why", x);
    const kept = () => JSON.parse(readFileSync(join(home, "u-fail", "clones.json"), "utf8")).data;
    ok(!D.make(A, {}).ok && v.chats.size === 6 && kept().making.length === 0, "…the person's own too, and neither is still noted as begun");
    v.failSet = false;
    const y = D.ask(A, { reason: "x", summary: true, sensors: true }), m = D.approve(y.id, D.get(y.id).sha);
    ok(m.ok && m.made.sensors === 1 && m.made.sensorsLeft === 1 && m.made.summary, "the sensors that couldn't be copied are counted; its own conversation's summary goes in as asked", m);
    const own = D.make(A, {}), E = v.open();
    ok(own.ok && [m, own].every((c) => v.chats.has(c.made.conversation)) && kept().making.length === 0, "clones that were made are there after a restart, though nobody has written to them yet");
    // (a turn that failed before its agent did anything: the summary is given with the next)
    const c = m.made.conversation, turn = (type) => ({ method: "turn.event", params: { event: { type } } });
    v.events.set(c, [turn("turn_started"), turn("turn_finished")]);
    ok(E.brief(c).includes("> hello") && E.brief(c).includes("> hello"), "a summary whose first turn came to nothing is given again");
    v.events.set(c, [{ method: "chat.message", params: { id: "c1", command: true, turn_id: "t1" } }, { method: "turn.event", params: { turn_id: "t1", event: { type: "text_delta" } } }, { method: "chat.message", params: { id: "c2", command: true } }, { method: "chat.receipt", params: { id: "c2", state: "started", turn_id: "t2" } }, { method: "turn.event", params: { turn_id: "t2", event: { type: "text_delta" } } }]);
    ok(E.brief(c).includes("> hello"), "…nor is a command's turn one it was given with, sent alone or after others");
    v.events.set(c, [turn("turn_started"), turn("text_delta")]);
    ok(E.brief(c) === "", "…and not once its agent had begun");
    // (the agent that asked is gone, and can't be told: that's not owed for ever)
    const z = E.ask(at(1), { reason: "x" }); v.chats.delete(at(1)); v.hears = false; E.get(z.id);
    ok(kept().requests.find((x) => x.id === z.id).state === "void" && kept().requests.every((x) => !x.untold), "a decision whose conversation is gone isn't kept to be told");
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
  // (requests an earlier version of the host wrote, which said nothing of what the agent that asks may do)
  {
    const d = join(home, "u-old"), v = setup(d); v.open();
    const canon = (x) => (Array.isArray(x) ? x.map(canon) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x);
    const party = { conversation: A, title: A, handle: "agent-a", tags: ["proj"] }, facts = { requester: party, source: { ...party, agent: "claude", model: "m", effort: null, folder: "/work", open: null }, handle: "agent-a-2", tags: ["proj"], summary: false, sensors: null };
    const requests = [{ id: "c00000001", at: t, reason: "x", facts, state: "waiting" }, { id: "c00000002", at: t, reason: "y", facts, state: "declined", decided: t }].map((r) => ({ ...r, mac: createHmac("sha256", Buffer.alloc(32, 7)).update(`sagebrush clone request v1\0${JSON.stringify(canon(r))}`).digest("hex") }));
    writeFileSync(join(d, "clones.json"), JSON.stringify({ v: 1, data: { requests, asked: [], making: [] } }));
    const D = v.open(), got = D.list().map((r) => `${r.id} ${r.state} ${r.why ?? ""}`), n = D.ask(A, { reason: "again" });
    ok(got.join() === "c00000001 void this host was upgraded since it was asked,c00000002 declined " && v.told.length === 1 && v.told[0].key === "clone-c00000001", "requests from before an upgrade are read: one still waiting is void, and its agent told; a decided one stays", { got, told: v.told });
    ok(n.ok && D.approve(n.id, D.get(n.id).sha).ok && v.open().list().length === 3, "…and cloning goes on");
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
