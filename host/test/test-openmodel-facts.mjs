// What OpenRouter's catalogue says of a host's open models, and what a turn does with it: how much the model thinks (the
// conversation's level, "high" when none is chosen), its longest reply, its context. A stand-in OpenRouter on loopback.
//   bun host/test/test-openmodel-facts.mjs
// ci: checks.1 order=102 runner=bun
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { factsFrom, factsIn, levelsOf, replyRoom, sessionRoom, thinkingOf, usualLevel } from "../src/agents/openmodel/facts.ts";
import { ModelStore } from "../src/agents/openmodel/models.ts";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("openmodel-facts");
const home = tempHome("sbfacts-");
process.env.SB_OPENMODEL_RETRY_MS = "20";

const model = (id, reasoning, o = {}) => ({ id, context_length: o.context ?? 1_048_576, top_provider: { context_length: o.context ?? 1_048_576, max_completion_tokens: o.reply ?? 131_072 }, supported_parameters: ["tools", ...(reasoning ? ["reasoning"] : [])], ...(reasoning ? { reasoning } : {}) });
const LIST = [
  model("a/levels", { mandatory: false, supported_efforts: ["max", "high", "low", "none"] }),
  model("a/must", { mandatory: true, supported_efforts: ["max", "high", "low"] }),
  model("a/nohigh", { mandatory: false, supported_efforts: ["xhigh", "medium", "low"] }, { context: 262_144 }),
  model("a/onoff", { mandatory: false }),
  model("a/plain", null),
  model("a/small", { mandatory: false }, { context: 32_768, reply: 32_768 }),
];

{
  const F = Object.fromEntries(LIST.map((m) => [m.id.slice(2), factsIn(m)])), ask = (m, chosen) => thinkingOf(F[m], chosen)?.reasoning ?? null;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  ok(same(levelsOf(F.levels), ["none", "low", "high", "max"]) && same(levelsOf(F.must), ["low", "high", "max"]) && same(levelsOf(F.onoff), ["none", "on"]) && same(levelsOf(F.plain), []) && same(levelsOf(undefined), []), "the levels to choose from, the least first; no \"none\" where it must think, none at all for a model that can't", levelsOf(F.levels));
  ok(usualLevel(F.levels) === "high" && usualLevel(F.must) === "high" && usualLevel(F.nohigh) === "xhigh" && usualLevel(F.onoff) === "on" && usualLevel(F.plain) === null, "none chosen: high, or the nearest the model has, the higher of two");
  ok(same(ask("levels"), { effort: "high" }) && same(ask("levels", "none"), { effort: "none" }) && same(ask("nohigh", "none"), { enabled: false }) && same(ask("onoff"), { enabled: true }) && same(ask("onoff", "none"), { enabled: false }) && ask("plain", "high") === null, "what the request says of it");
  ok(same(ask("must", "none"), { effort: "low" }) && same(ask("levels", "medium"), { effort: "high" }) && same(ask("nohigh", "max"), { effort: "xhigh" }) && same(ask("onoff", "low"), { enabled: true }), "a level it hasn't: the nearest, and never off unless that was chosen", [ask("must", "none"), ask("levels", "medium")]);
  ok(thinkingOf(undefined, undefined) === null && same(thinkingOf(undefined, "low").reasoning, { effort: "low" }) && thinkingOf(undefined, "bogus") === null, "a model nothing is known of: only what was chosen");
  ok(replyRoom(F.levels, 32_000) === 131_072 && replyRoom(F.small, 32_000) === 32_000 && replyRoom(undefined, 32_000) === 32_000, "the longest reply: the model's own; no more than usual in a small context");
  ok(sessionRoom(undefined) === 240_000 && sessionRoom(F.small) === 240_000 && sessionRoom(F.nohigh) === 524_288 && sessionRoom(F.levels) === 1_000_000, "the conversation kept grows with the context, up to a million characters");
  ok(factsFrom({ at: "x" }) === null && same(factsFrom({ at: 1, context: -5, reply: "9", efforts: ["high", 3, "odd"], must: "yes" }), { at: 1, efforts: ["high"] }), "facts of another shape are left out");
}

let up = true, lists = 0, script = () => ({}), hold = null;
const seen = [], auths = [];
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  const path = new URL(req.url).pathname;
  if (path.endsWith("/models")) { lists++; auths.push(req.headers.get("authorization")); if (hold) await hold; return up ? Response.json({ data: LIST }) : new Response("no", { status: 503 }); }
  if (req.method === "GET") return Response.json({ data: {} });
  const body = await req.json(); seen.push(body);
  const no = script(body);
  if (no?.status) return Response.json({ error: no.error }, { status: no.status });
  const ch = (delta, finish = null) => `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return new Response(ch({ role: "assistant", content: "done" }) + ch({}, "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
} });
const OR = `http://127.0.0.1:${server.port}/api/v1`, KEY = "sk-or-v1-0123456789abcdef0123456789abcdef";

{
  const dir = join(home, "store"); mkdirSync(dir);
  const S = new ModelStore(dir, { openRouterBase: OR, keyInfo: async () => null });
  const v = S.add({ provider: "openrouter", model: "a/levels", key: KEY }), n = S.add({ provider: "openrouter", model: "a/must:nitro", key: KEY }), e = S.add({ provider: "endpoint", model: "a/levels", base: "http://127.0.0.1:9/v1" });
  ok(v.levels === undefined && v.facts === undefined, "a model just added: no levels yet");
  await Promise.all([S.refreshFacts(), S.refreshFacts(), S.refreshFacts()]); await S.refreshFacts();
  const of = (id) => S.list().find((m) => m.id === id);
  ok(lists === 1 && auths[0] === null, "the catalogue is asked once for all, without a key, and not again within the day", { lists, auths });
  ok(of(v.id).levels.join() === "none,low,high,max" && of(v.id).level === "high" && of(v.id).context === 1_048_576 && of(v.id).facts === undefined, "a client sees the levels, the usual one and the context", of(v.id));
  ok(of(n.id).levels.join() === "low,high,max" && of(e.id).levels === undefined, "a variant has its model's; an endpoint of one's own has none");
  S.set(v.id, { name: "N" }); S.add({ provider: "openrouter", model: "a/levels" });
  ok(new ModelStore(dir).list().find((m) => m.id === v.id).level === "high", "kept over a change and a restart");
  const f = join(dir, "open-models.json"), j = JSON.parse(readFileSync(f, "utf8")); j.data.models.forEach((m) => { if (m.facts) m.facts = "broken"; }); writeFileSync(f, JSON.stringify(j));
  up = false;
  const S2 = new ModelStore(dir, { openRouterBase: OR });
  ok(S2.list().length === 3 && S2.get(v.id).key === KEY && !S2.get(v.id).facts, "a damaged note of the catalogue's word costs no model");
  await S2.refreshFacts(); await S2.refreshFacts();
  ok(lists === 2 && !S2.get(v.id).facts, "a catalogue that can't be had isn't asked again at once", lists);
  up = true;
}

const H = startHost({ dir: join(home, "state"), name: "lab", home, work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: {}, openModels: { openRouterBase: OR }, log: () => {} });
const add = (m) => H.models.add({ provider: "openrouter", model: m, key: KEY }).id;
const events = (id) => H.chats.get(id).after(0, 1e9).map((e) => e.params.event ?? e.params).filter(Boolean);
let q = 0;
const turn = async (id, text = "hi") => { const n = events(id).filter((e) => e.type === "turn_finished").length, at = seen.length; H.chats.send(id, { id: `q${++q}`, text }); await until(() => events(id).filter((e) => e.type === "turn_finished").length > n); return seen.slice(at); };
const chat = (m, effort) => { const c = H.chats.create("open", "t"); H.chats.set(c.id, { model: m, ...(effort ? { effort } : {}) }); return c.id; };
{
  const id = add("a/levels"), c = chat(id);
  let [b] = await turn(c);
  ok(b.reasoning?.effort === "high" && !("temperature" in b) && b.max_tokens === 131_072, "a model's first turn already has the catalogue's word: it thinks at \"high\", with its own temperature and its own longest reply", { r: b.reasoning, t: b.temperature, m: b.max_tokens });
  ok(events(c).find((e) => e.type === "turn_info")?.effort === "high", "the turn says at which level it runs", events(c).find((e) => e.type === "turn_info"));
  H.chats.set(c, { effort: "low" }); [b] = await turn(c);
  ok(b.reasoning.effort === "low" && b.messages.length > 2, "a level chosen for the conversation holds from its next turn, the conversation going on", b.reasoning);
  H.chats.set(c, { effort: "none" }); [b] = await turn(c);
  ok(b.reasoning.effort === "none" && b.temperature === 0, "thinking turned off", b);
  H.chats.set(c, { effort: "" }); [b] = await turn(c);
  ok(b.reasoning.effort === "high", "back to the usual level");
  [b] = await turn(chat(add("a/plain")));
  ok(!("reasoning" in b) && b.temperature === 0, "a model that can't think isn't asked to");
}
{
  // (a conversation longer than a small context's share, also when the host's end cut its last turn off)
  const c = chat(add("a/levels")), dir = join(home, "state", "chats", c, "agent"), f = join(dir, "openmodel-session.json");
  await turn(c, "the first words " + "x".repeat(60_000)); for (let i = 0; i < 5; i++) await turn(c, "y".repeat(60_000));
  const kept = readFileSync(f), session = JSON.parse(kept);
  writeFileSync(join(dir, "openmodel-steps.jsonl"), [{ model: session.model, on: createHash("sha256").update(kept).digest("hex").slice(0, 16), follows: true }, { m: { role: "user", content: "cut off here", timestamp: 1 } }, { heard: true }].map((x) => JSON.stringify(x) + "\n").join(""));
  const [b] = await turn(c, "and now?"), all = JSON.stringify(b.messages);
  ok(all.length > 300_000 && all.includes("the first words") && all.includes("cut off here"), "a bigger context keeps a longer conversation, also over a turn that the host's end cut off", all.length);
}
{
  const c = chat(add("a/must"));
  script = (b) => (b.max_tokens > 32_000 ? { status: 402, error: { code: 402, message: "Too many requests are running for this key's limit", metadata: { limit_source: "openrouter_in_flight_budget" } } } : null);
  let bs = await turn(c);
  ok(bs.map((b) => b.max_tokens).join() === "131072,32000" && events(c).at(-1)?.outcome === "completed", "the key's limit has no room for so long a reply beside what runs already: a shorter one is asked for at once", bs.map((b) => b.max_tokens));
  script = (b) => (b.max_tokens > 40_000 ? { status: 400, error: { message: "max_tokens is too large for this model" } } : null);
  bs = await turn(chat(add("a/must")));
  ok(bs.map((b) => b.max_tokens).join() === "131072,32000", "a provider that gives less than the catalogue says: then 32,000", bs.map((b) => b.max_tokens));
  script = (b) => (b.reasoning ? { status: 400, error: { message: "Reasoning not supported" } } : null);
  bs = await turn(chat(add("a/onoff")));
  ok(bs.length === 2 && bs[0].reasoning.enabled === true && !bs[1].reasoning, "a provider that refuses the setting: asked without it", bs.map((b) => b.reasoning));
  script = () => null;
}
{
  // (the first turn waits a little for a slow catalogue, and Stop ends the waiting)
  const D = startHost({ dir: join(home, "state2"), name: "slow", home, work: join(home, "work2"), port: 0, origins: [], site: "https://sagebrush.space/", given: {}, openModels: { openRouterBase: OR }, log: () => {} });
  let go; hold = new Promise((r) => (go = r));
  const m = D.models.add({ provider: "openrouter", model: "a/levels", key: KEY }).id, evs = (id) => D.chats.get(id).after(0, 1e9).map((e) => e.params.event ?? e.params).filter(Boolean);
  const start = () => { const c = D.chats.create("open", "t").id; D.chats.set(c, { model: m }); D.chats.send(c, { id: `s${++q}`, text: "hi" }); return c; };
  const at = seen.length, c = start();
  await until(() => evs(c).some((e) => e.type === "turn_started"));
  await Bun.sleep(100); D.chats.interrupt(c);
  ok(await until(() => evs(c).some((e) => e.type === "turn_finished" && e.outcome === "interrupted"), 2000) && seen.length === at, "Stop while it waits for the catalogue: nothing is sent");
  const t0 = Date.now(), c2 = start();
  ok(await until(() => evs(c2).some((e) => e.type === "turn_finished"), 12_000) && Date.now() - t0 >= 4500 && !seen.at(-1).reasoning, "a catalogue that doesn't answer: the turn goes on without it after 5 s", { ms: Date.now() - t0, r: seen.at(-1).reasoning });
  go(); hold = null;
  await D.stop?.();
}
await H.stop?.(); server.stop(true);
done();
