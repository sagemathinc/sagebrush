// What OpenRouter's catalogue says of a host's open models, and what a turn does with it: how much the model thinks (the
// conversation's level, "high" when none is chosen), its longest reply, its context. A stand-in OpenRouter on loopback.
//   bun host/test/test-openmodel-facts.mjs
// ci: checks.1 order=102 runner=bun
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { factsFrom, factsIn, levelsOf, replyRoom, thinkingOf, usualLevel } from "../src/agents/openmodel/facts.ts";
import { ModelStore } from "../src/agents/openmodel/models.ts";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("openmodel-facts");
const home = tempHome("sbfacts-");
process.env.SB_OPENMODEL_RETRY_MS = "20";

const model = (id, reasoning, o = {}) => ({ id, context_length: o.context ?? 1_048_576, top_provider: { context_length: o.context ?? 1_048_576, max_completion_tokens: o.reply ?? 131_072 }, supported_parameters: ["tools", ...(reasoning ? ["reasoning"] : [])], ...(reasoning ? { reasoning } : {}) });
const LIST = [
  { ...model("a/levels", { mandatory: false, supported_efforts: ["max", "high", "low", "none"] }), canonical_slug: "a/levels-20260101" },
  { ...model("a/levels:batch", { mandatory: true }, { reply: 16_384 }), canonical_slug: "a/levels-20260101" },
  model("a/must", { mandatory: true, supported_efforts: ["max", "high", "low"] }),
  model("a/nohigh", { mandatory: false, supported_efforts: ["xhigh", "medium", "low"] }, { context: 262_144 }),
  model("a/onoff", { mandatory: false }),
  model("a/plain", null),
  { ...model("a/tight", { mandatory: false }, { context: 262_144 }), context_length: 1_048_576 },
  model("a/tiny", null, { context: 16_384, reply: 8192 }),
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
  ok(replyRoom(F.levels, 32_000) === 65_536 && replyRoom({ ...F.levels, reply: 40_000 }, 32_000) === 40_000 && replyRoom(F.small, 32_000) === 32_000 && replyRoom(undefined, 32_000) === 32_000, "the longest reply: the model's own, up to what nearly every provider of it allows; no more than usual in a small context");
  ok(factsFrom({ at: "x" }) === null && same(factsFrom({ at: 1, context: -5, reply: "9", efforts: ["high", 3, "odd"], must: "yes" }), { at: 1, efforts: ["high"] }), "facts of another shape are left out");
  ok(levelsOf(factsIn(model("a/all", { mandatory: false, supported_efforts: null }))).join() === "none,minimal,low,medium,high,xhigh,max" && levelsOf(factsIn(model("a/all", { mandatory: true, supported_efforts: null })))[0] === "minimal", "levels given as null: every one");
  ok(F.tight.context === 262_144, "of two contexts the catalogue gives, the smaller", F.tight);
}

let up = true, lists = 0, late = null, script = () => ({}), hold = null, ones = [], slow = null;
let rate = 1;
const seen = [], auths = [], names = [], priced = () => [{ ...model("a/priced", null), pricing: { prompt: String(rate / 1e6), completion: String(4 * rate / 1e6), web_search: "0.01" } }, { ...model("a/router", null), pricing: { prompt: "-1", completion: "-1" } }];
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  const path = new URL(req.url).pathname;
  if (path.endsWith("/models")) { lists++; auths.push(req.headers.get("authorization")); if (hold) await hold; return up ? Response.json({ data: [...LIST, ...priced(), ...(late ? [late] : [])] }) : new Response("no", { status: 503 }); }
  if (path.includes("/api/v1/model/")) { ones.push(path.split("/model/")[1]); auths.push(req.headers.get("authorization")); return path.endsWith("/a/on-off") ? Response.json({ data: { ...model("a/onoff", { mandatory: false }, { context: 1_000_000, reply: 64_000 }) } }) : path.endsWith("/a/slow") ? (await slow, new Response("no", { status: 503 })) : path.endsWith("/a/late") ? (await slow, Response.json({}, { status: 404 })) : path.endsWith("/a/ill") ? new Response("no", { status: 503 }) : Response.json({ error: { message: "Not Found", code: 404 } }, { status: 404 }); }
  if (req.method === "GET") return Response.json({ data: {} });
  const body = await req.json(); seen.push(body); names.push(req.headers.get("x-session-id"));
  const no = await script(body);
  if (no?.status) return Response.json({ error: no.error }, { status: no.status, headers: no.headers });
  if (no?.call) return new Response(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: `t${seen.length}`, type: "function", function: { name: "ls", arguments: "{\"path\":\".\"}" } }] }, finish_reason: "tool_calls" }] })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
  const ch = (delta, finish = null) => `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return new Response(ch({ role: "assistant", content: "done" }) + ch({}, "stop") + (no?.usage ? `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", choices: [], usage: no.usage })}\n\n` : "") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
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
  // (another name of a model isn't in the list: asked for by itself; one OpenRouter doesn't know: said so)
  mkdirSync(join(home, "store3"));
  const S3 = new ModelStore(join(home, "store3"), { openRouterBase: OR }), put = (m) => S3.add({ provider: "openrouter", model: m, key: KEY }).id;
  const [al, no, ill, slug] = ["a/on-off:nitro", "a/nowhere", "a/ill", "a/levels-20260101"].map(put); auths.length = 0;
  await S3.refreshFacts();
  const f3 = (id) => S3.get(id).facts;
  ok(S3.view(S3.get(al)).levels.join() === "none,on" && f3(al).context === 1_000_000 && f3(al).reply === 64_000 && f3(slug).efforts?.length === 4 && f3(slug).reply === 131_072 && ones.sort().join() === "a/ill,a/nowhere,a/on-off" && auths.every((a) => a === null), "another name of a model has its model's levels, context and reply, asked for without a key", [ones, f3(al), f3(slug)]);
  ok(f3(no).unlisted === true && S3.view(S3.get(no)).levels === undefined && f3(ill) === undefined && thinkingOf(f3(no), "low").reasoning.effort === "low" && thinkingOf(f3(no), "none").reasoning.effort === "none" && thinkingOf(f3(no), undefined) === null, "one OpenRouter doesn't know: only what was chosen is asked; one it couldn't say anything of is left for later", [f3(no), f3(ill)]);
  // (one that can't be asked for holds up neither the others here nor one added later)
  let goSlow; slow = new Promise((r) => (goSlow = r)); const sl = put("a/slow"), must = put("a/must"), l0 = lists, both = S3.refreshFacts();
  await S3.refreshFacts("a/must"); ok(f3(must)?.must === true && f3(sl) === undefined && S3.factsWait(5000, "a/must") === 0 && S3.factsWait(5000, "a/slow") > 4000, "a name that isn't answered holds up no listed model", [f3(must), S3.factsWait(5000, "a/slow")]);
  goSlow(); await both; const nohigh = put("a/nohigh"); await S3.refreshFacts();
  ok(f3(nohigh)?.context === 262_144 && lists === l0 + 2, "…nor, failed, one added after it", [f3(nohigh), lists - l0]);
  const n0 = ones.length; await S3.refreshFacts(); ok(ones.length === n0, "…and not at every turn");
  // (a name that fails isn't asked for again soon, whatever is added; and an answer that comes after a newer list's word)
  put("a/tiny"); await S3.refreshFacts(); ok(!ones.slice(n0).some((x) => x === "a/ill" || x === "a/slow"), "…nor, having failed, when another model is added", ones.slice(n0));
  slow = new Promise((r) => (goSlow = r)); const lt = put("a/late"); void S3.refreshFacts(); await until(() => ones.includes("a/late"));
  late = model("a/late", null, { reply: 60_000 }); put("a/small"); await S3.refreshFacts("a/small"); const newer = f3(lt)?.reply; goSlow(); await S3.refreshFacts(); late = null;
  ok(newer === 60_000 && f3(lt).reply === 60_000 && !f3(lt).unlisted, "a late answer for one name never replaces a newer list's word", [newer, f3(lt)]);
  const S4 = new ModelStore(join(home, "store3"), { openRouterBase: OR });
  ok(thinkingOf(S4.get(no).facts, "low")?.reasoning.effort === "low", "that OpenRouter doesn't know one is kept over a restart: the level chosen is still asked for", S4.get(no).facts);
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
  ok(b.reasoning?.effort === "high" && !("temperature" in b) && b.max_tokens === 65_536, "a model's first turn already has the catalogue's word: it thinks at \"high\", with its own temperature and a long reply", { r: b.reasoning, t: b.temperature, m: b.max_tokens });
  ok(events(c).find((e) => e.type === "turn_info")?.effort === "high", "the turn says at which level it runs", events(c).find((e) => e.type === "turn_info"));
  const other = chat(id); await turn(other);
  const [first, second] = names.slice(-2); await turn(c);
  ok(/^[0-9a-f]{32}$/.test(first) && names.at(-1) === first && second !== first && !first.includes(c), "each conversation has a name of its own for OpenRouter, the same at every request, and not its address", names.slice(-3));
  H.chats.set(c, { effort: "low" }); [b] = await turn(c);
  ok(b.reasoning.effort === "low" && b.messages.length > 2, "a level chosen for the conversation holds from its next turn, the conversation going on", b.reasoning);
  H.chats.set(c, { effort: "none" }); [b] = await turn(c);
  ok(b.reasoning.effort === "none" && b.temperature === 0, "thinking turned off", b);
  H.chats.set(c, { effort: "" }); [b] = await turn(c);
  ok(b.reasoning.effort === "high", "back to the usual level");
  // (a switch: a model with a large context gets a long conversation whole)
  const LONG = `begin ${"word ".repeat(6000)}end`; await turn(c, LONG); await turn(c, "a short one"); H.chats.set(c, { model: add("a/must") }); [b] = await turn(c, "and now?");
  const texts = (b) => b.messages.slice(1).map((m) => (typeof m.content === "string" ? m.content : (m.content ?? []).map((x) => x.text ?? "").join("")));
  ok(texts(b).includes(LONG) && texts(b).at(-1).endsWith("and now?") && !events(c).some((e) => /left out/.test(e.text ?? "")), "a switch to a model with a large context: a question of 30,000 characters goes over whole", texts(b).map((x) => x.length));
  // (…and is still there after more turns than the session keeps; and a paste too long for a small one leaves the turn whole)
  const c5 = chat(add("a/levels")); for (let i = 1; i < 6; i++) await turn(c5, `FACT${i} ${"word ".repeat(9000)}`); H.chats.set(c5, { model: add("a/must") });
  for (let i = 1; i < 5; i++) [b] = await turn(c5, `NEW${i} ${"text ".repeat(9000)}`);
  const marks = [...new Set(JSON.stringify(b.messages).match(/(?:FACT|NEW)\d/g))].join(); ok(/FACT5/.test(marks) && /NEW1,NEW2,NEW3,NEW4/.test(marks), "…and, later, what the other model was told isn't dropped at once", marks);
  const cp = chat(add("a/must")); await turn(cp, "my name is Kim"); await turn(cp, `begin ${"\u6570".repeat(40_000)} end`); H.chats.set(cp, { model: add("a/small") });
  script = (b) => (JSON.stringify(b.messages).length > 32_768 ? { status: 400, error: { message: "This endpoint's maximum context length is 32768 tokens" } } : null);
  let bs = await turn(cp, "and?"), was = texts(bs.at(-1)).join("|");
  ok(bs.length === 1 && events(cp).at(-1).outcome === "completed" && /my name is Kim/.test(was) && /begin \u6570/.test(was) && /\u6570 end/.test(was) && events(cp).some((e) => /Earlier messages were shortened or left out/.test(e.text ?? "")), "a paste longer than a small model has room for: its beginning, its end and what was before it, and the chat says so", [bs.length, was.length]);
  // (another agent's long report after the person's question, its last line empty: the question stays, in the request, the kept session and the next turn)
  const cr = chat(add("a/must")), ask = `begin ${"q".repeat(3000)} end`; script = () => null; await turn(cr, ask);
  { const n = events(cr).filter((e) => e.type === "turn_finished").length; H.chats.send(cr, { id: `q${++q}`, text: `${Array.from({ length: 700 }, (_, i) => `line ${i} of the report`).join("\n")}\n`, from: "beta" }); await until(() => events(cr).filter((e) => e.type === "turn_finished").length > n); }
  H.chats.set(cr, { model: add("a/tiny") }); [b] = await turn(cr, "so?"); const had = texts(b), saved = readFileSync(join(home, "state", "chats", cr, "agent", "openmodel-session.json"), "utf8"); [b] = await turn(cr, "and?");
  ok(had.includes(ask) && saved.includes(ask) && texts(b).includes(ask) && had.some((x) => /^\[A message from @beta/.test(x) && (/left out/.test(x) || x.length < 13_000)), "another agent's report never displaces the person's question", had.map((x) => x.length));
  // (said once, also when the provider refuses the length of what was shortened already)
  const cs = chat(add("a/must")); for (let i = 1; i < 4; i++) await turn(cs, `OLD${i} ${"o".repeat(9000)}`); H.chats.set(cs, { model: add("a/small") });
  script = (b) => (JSON.stringify(b.messages.slice(1)).length > 8000 ? { status: 400, error: { message: "context length exceeded" } } : null); bs = await turn(cs, "short"); script = () => null;
  const lines = events(cs).filter((e) => /Earlier messages were/.test(e.text ?? "")); ok(bs.length > 1 && events(cs).at(-1).outcome === "completed" && lines.length === 1, "that something was left out is said once, also when the model refuses the rest", [bs.length, lines]);
  // (a session as long as one gets, then a switch and a long question: none of it goes in one piece)
  const c4 = chat(add("a/must")); script = () => null; for (let i = 1; i < 5; i++) await turn(c4, `LONG${i} ${"y".repeat(57_000)}`); H.chats.set(c4, { model: add("a/levels") }); await turn(c4, `FIRST ${"z".repeat(15_000)}`); [b] = await turn(c4, "and then?");
  ok(/LONG4/.test(texts(b).join()) && /FIRST/.test(texts(b).join()) && texts(b).length > 4, "after a switch with a long conversation and a long question, the next turn has both", texts(b).map((x) => x.length));
  // (an endpoint that takes less than it says: what goes first is the oldest, not the turn)
  const c6 = chat(add("a/must")); await turn(c6, `OLD ${"o".repeat(13_000)}`); await turn(c6, "SHORT"); H.chats.set(c6, { model: H.models.add({ provider: "endpoint", model: "a/own", base: OR }).id });
  let kept = null; script = (b) => { kept = JSON.parse(readFileSync(join(home, "state", "chats", c6, "agent", "openmodel-session.json"), "utf8")); return JSON.stringify(b.messages.slice(1)).length > 20_000 ? { status: 400, error: { message: "context length exceeded" } } : null; };
  bs = await turn(c6, `NEW ${"n".repeat(9000)}`); was = texts(bs.at(-1)).join("|"); script = () => null;
  ok(events(c6).at(-1).outcome === "completed" && /SHORT/.test(was) && /NEW n/.test(was) && !/OLD/.test(was), "a switch to one that refuses the length: the oldest messages are left out, and it answers", [bs.length, was.length]);
  ok(/a\/own/.test(kept.model) && kept.messages.length === 4 && /^OLD/.test(kept.messages[0].content), "what it took over is its session before it answers: a turn that's cut off loses none of it", [kept.model, kept.messages.length]);
  [b] = await turn(chat(add("a/plain")));
  ok(!("reasoning" in b) && b.temperature === 0, "a model that can't think isn't asked to");
  const whole = JSON.stringify(b.messages[0]).length; [b] = await turn(chat(add("a/tiny")));
  ok(JSON.stringify(b.messages[0]).length < whole - 300 && b.max_tokens === 8192, "a model whose context the catalogue says is small: the short instructions, and its own reply", [whole, JSON.stringify(b.messages[0]).length, b.max_tokens]);
}
{
  const c = chat(add("a/must"));
  script = (b) => (b.max_tokens > 32_000 ? { status: 402, error: { code: 402, message: "Too many requests are running for this key's limit", metadata: { limit_source: "openrouter_in_flight_budget" } } } : null);
  let bs = await turn(c);
  ok(bs.map((b) => b.max_tokens).join() === "65536,32000" && events(c).at(-1)?.outcome === "completed", "the key's limit has no room for so long a reply beside what runs already: a shorter one is asked for", bs.map((b) => b.max_tokens));
  // (…after the wait OpenRouter asks for)
  const when = []; script = (b) => { when.push(Date.now()); return b.max_tokens > 32_000 ? { status: 402, headers: { "retry-after": "1" }, error: { code: 402, message: "in flight", metadata: { reason: "in_flight_budget_exhausted", limit_source: "openrouter_in_flight_budget" } } } : null; };
  bs = await turn(chat(add("a/must")));
  ok(bs.length === 2 && when[1] - when[0] >= 990, "…once the time it says is over", when[1] - when[0]);
  // (…again and again, though it says a moment: longer each time, said meanwhile, and gone when it's over)
  const FLIGHT = { status: 402, headers: { "retry-after": "0.01" }, error: { code: 402, message: "This request would exceed your available credits given your current in-flight requests. Retry after in-flight requests settle, or add credits.", metadata: { limit_source: "openrouter_in_flight_budget" } } };
  let left = 4; when.length = 0; script = () => { when.push(Date.now()); return left-- > 0 ? FLIGHT : null; };
  const cw = chat(add("a/must")); bs = await turn(cw);
  const gaps = when.slice(1).map((x, i) => x - when[i]), said = events(cw).filter((e) => String(e.message).startsWith("credit-"));
  ok(events(cw).at(-1).outcome === "completed" && bs.length === 5 && gaps[1] >= 195 && gaps[2] >= 395 && gaps[3] >= 595, "…again and again, though it says a moment: longer each time", gaps);
  ok(said.filter((e) => e.type === "text_delta" && /Waiting for the OpenRouter account's credit/.test(e.text)).length === 4 && said.at(-1).type === "message_revised" && said.at(-1).revision === 2, "…said while it lasts, and taken back", said);
  // (it doesn't end: the reason, and what was done before it is kept. The same with no word of whose limit)
  for (const f of [FLIGHT, { ...FLIGHT, error: { code: 402, message: FLIGHT.error.message } }]) {
    script = (b) => (b.messages.some((m) => m.role === "tool") ? f : { call: true });
    const c = chat(add("a/must")); bs = await turn(c); const err = events(c).find((e) => e.type === "turn_error");
    ok(bs.length === 6 && err?.code === "credit_busy" && /doesn't cover this request together with those still running/.test(err.message), "…about a minute, and then the turn ends with that reason", [bs.length, err]);
    script = () => null; const [n] = await turn(c, "go on");
    ok(n.messages.some((m) => m.role === "tool") && n.messages.some((m) => m.tool_calls), "…its work kept for the next turn", n.messages.map((m) => m.role));
  }
  {
    script = () => ({ ...FLIGHT, headers: { "retry-after": "1.4" } });
    const c = chat(add("a/must")); H.chats.send(c, { id: `q${++q}`, text: "hi" }); await until(() => events(c).some((e) => /Waiting for/.test(e.text ?? "")));
    const t = Date.now(); H.chats.interrupt(c); await until(() => events(c).some((e) => e.type === "turn_finished"));
    const evs = events(c), note = evs.filter((e) => String(e.message).startsWith("credit-"));
    ok(evs.at(-1).outcome === "interrupted" && Date.now() - t < 500 && note.at(-1).type === "message_revised" && note.at(-1).revision === 2, "Stop ends the wait, and its notice is taken back", [Date.now() - t, note]);
  }
  // (the same said another way: words of credits beside it, another status)
  for (const [status, message, metadata] of [[402, "Insufficient credits due to in-flight requests. Retry after they settle."], [403, "This request would exceed your limit", { limit_source: "openrouter_in_flight_budget" }]]) {
    let no = 2; script = () => (no-- > 0 ? { status, error: { code: status, message, ...(metadata ? { metadata } : {}) } } : null);
    const c = chat(add("a/must")); bs = await turn(c);
    ok(bs.length === 3 && events(c).at(-1)?.outcome === "completed", `${status}, "${message.slice(0, 40)}": waited for too`, [bs.length, events(c).at(-1)]);
  }
  // (another endpoint's 402 is its own, in its own words)
  for (const [message, metadata] of [["Too many in-flight requests on your plan"], ["Insufficient credits on your plan"], ["Over the plan's credit limit", { limit_source: "openrouter_in_flight_budget" }]]) {
    script = () => ({ status: 402, error: { message, ...(metadata ? { metadata } : {}) } });
    const c = chat(H.models.add({ provider: "endpoint", model: "a/must", base: OR }).id); bs = await turn(c); const err = events(c).find((e) => e.type === "turn_error");
    ok(bs.length === 1 && err?.code === "open_model" && err.message.includes(message) && !/OpenRouter/.test(err.message) && !events(c).some((e) => String(e.message).startsWith("credit-")), `an endpoint of one's own, "${message}": its error, at once`, [bs.length, err]);
  }
  // (a reply so long costs more than the credits, or the key's limit, have left: the usual one may not)
  for (const [status, src] of [[402, "openrouter_credits"], [402, "openrouter_key_limit"], [403, "openrouter_key_limit"]]) {
    script = (b) => (b.max_tokens > 32_000 ? { status, error: { code: status, message: "This request would exceed your available credits", metadata: { reason: "weight_exceeds_budget", limit_source: src } } } : null);
    const c = chat(add("a/must")); bs = await turn(c);
    ok(bs.map((b) => b.max_tokens).join() === "65536,32000" && events(c).at(-1)?.outcome === "completed", `${status}, ${src}: what doesn't pay for the longest reply can pay for the usual one`, bs.map((b) => b.max_tokens));
  }
  script = (b) => (b.max_tokens > 32_000 ? { status: 402, error: { code: 402, message: "Insufficient credits" } } : null);
  bs = await turn(chat(add("a/must")));
  ok(bs.map((b) => b.max_tokens).join() === "65536,32000", "402 without a word of whose limit: the same", bs.map((b) => b.max_tokens));
  script = () => ({ status: 402, error: { code: 402, message: "no", metadata: { limit_source: "openrouter_credits" } } });
  { const c = chat(add("a/must")); bs = await turn(c); ok(bs.length === 2 && /credit/i.test(events(c).find((e) => e.type === "turn_error")?.message), "…and with none left: said, after that one more try", [bs.length, events(c).find((e) => e.type === "turn_error")]); }
  script = (b) => (b.max_tokens > 40_000 ? { status: 400, error: { message: "max_tokens is too large for this model" } } : null);
  bs = await turn(chat(add("a/must")));
  ok(bs.map((b) => b.max_tokens).join() === "65536,32000", "a provider that gives less than the catalogue says: then 32,000", bs.map((b) => b.max_tokens));
  script = (b) => (b.reasoning ? { status: 400, error: { message: "Reasoning not supported" } } : null);
  bs = await turn(chat(add("a/onoff")));
  ok(bs.length === 2 && bs[0].reasoning.enabled === true && !bs[1].reasoning, "a provider that refuses the setting: asked without it", bs.map((b) => b.reasoning));
  script = (b) => (b.reasoning ? { status: 400, error: { code: 400, message: "Provider returned error", metadata: { raw: JSON.stringify({ message: "max_tokens must be greater than thinking.budget_tokens" }) } } } : null);
  bs = await turn(chat(add("a/tight")));
  ok(bs.length === 2 && !bs[1].reasoning && bs[1].max_tokens === bs[0].max_tokens, "…and one whose words are of the room thinking needs: the reply as long as before", bs.map((b) => [b.reasoning, b.max_tokens]));
  script = (b) => (b.reasoning ? { status: 400, error: { message: "max_tokens must be greater than thinking.budget_tokens" } } : null);
  bs = await turn(chat(add("a/tight")));
  ok(bs.length === 2 && !bs[1].reasoning && bs[1].max_tokens === bs[0].max_tokens, "…also in the error's own words", bs.map((b) => [b.reasoning, b.max_tokens]));
  script = (b) => (b.max_tokens > 4096 ? { status: 400, error: { message: "max_tokens cannot be greater than 4096 including reasoning tokens" } } : null);
  bs = await turn(chat(add("a/must")));
  ok(bs.length === 2 && bs[1].max_tokens === 4096 && bs[1].reasoning?.effort === "high", "the most a reply may have, thinking included: a shorter reply, thinking as before", bs.map((b) => [b.reasoning, b.max_tokens]));
  script = (b) => (b.reasoning ? { status: 400, error: { message: "Reasoning not supported" } } : b.messages.some((m) => m.role === "tool") ? null : { call: true });
  const st = chat(add("a/onoff")); bs = await turn(st);
  ok(bs.map((b) => !!b.reasoning).join() === "true,false,false" && events(st).at(-1)?.outcome === "completed", "…and so are the turn's later steps, at once", bs.map((b) => b.reasoning));
  // (in the provider's own words, that OpenRouter has apart; and the turn doesn't say a level that didn't run)
  script = (b) => (b.reasoning ? { status: 400, error: { code: 400, message: "Provider returned error", metadata: { raw: JSON.stringify({ error: { message: "Reasoning not supported" } }), provider_name: "P" } } } : null);
  const w = chat(add("a/levels")); bs = await turn(w);
  ok(bs.length === 2 && !bs[1].reasoning && bs[1].max_tokens === 65_536 && events(w).at(-1)?.outcome === "completed", "…also when only the provider's words, passed on, say so", bs.map((b) => [b.reasoning, b.max_tokens]));
  ok(events(w).filter((e) => e.type === "turn_info").map((e) => e.effort).join() === "high,default", "…and the turn then says that the model's default ran", events(w).filter((e) => e.type === "turn_info"));
  script = () => null;
}
{
  // (a switch to a model the catalogue must be asked about: the message is written down before that, and how much of the
  //  conversation goes over is known after it)
  const LONG = `ALPHA ${"word ".repeat(6000)}OMEGA`, at = { dir: join(home, "state5"), name: "switch", home, work: join(home, "work5"), port: 0, origins: [], site: "https://sagebrush.space/", given: {}, openModels: { openRouterBase: OR }, log: () => {} };
  const said = (b) => (b?.messages ?? []).filter((x) => x.role !== "system").map((x) => (typeof x.content === "string" ? x.content : (x.content ?? []).map((p) => p.text ?? "").join("")));
  let W = startHost(at), id = "", n = 0, answer = () => {};
  const evs = () => W.chats.get(id).after(0, 1e9).map((e) => e.params.event ?? e.params).filter(Boolean), ends = () => evs().filter((e) => e.type === "turn_finished").length;
  const send = (text, mid = `w${++q}`) => (W.chats.send(id, { id: mid, text }), mid), turn = async (text) => { const k = ends(); send(text); await until(() => ends() > k, 12_000); return seen.at(-1); };
  const own = W.models.add({ provider: "endpoint", model: "a/levels", base: OR }).id;
  // (a conversation with a long message in it, then a switch: its model's facts are not here, and the catalogue holds)
  const switched = async (before = async () => {}) => {
    id = W.chats.create("open", "t").id; W.chats.set(id, { model: own }); await turn(LONG); await turn("a short one"); await before();
    hold = new Promise((r) => (answer = () => { hold = null; r(); })); n = seen.length;
    for (const x of W.models.list().filter((x) => x.provider === "openrouter")) W.models.remove(x.id);
    W.chats.set(id, { model: W.models.add({ provider: "openrouter", model: "a/must", key: KEY }).id });
  };
  const once = (b, ...words) => { const l = said(b).join("\n"); return words.every((w) => l.split(w).length === 2); };
  await switched(); setTimeout(() => answer(), 1000); let b = await turn("BRAVO"), l = said(b);
  ok(seen.length === n + 1 && l.includes(LONG) && once(b, "ALPHA", "a short one", "BRAVO") && l.at(-1).endsWith("BRAVO") && !evs().some((e) => /left out/.test(e.text ?? "")), "a switch, and the catalogue answers after a second that the context is large: all of the conversation goes over, the message once", l.map((x) => x.length));
  b = await turn("CHARLIE"); ok(said(b).includes(LONG) && once(b, "a short one", "BRAVO", "CHARLIE"), "…and the turn after that has the same", said(b).map((x) => x.length));
  // (Stop in that wait)
  await switched(); send("BRAVO"); await Bun.sleep(200); const early = seen.length - n; W.chats.interrupt(id); await until(() => ends() === 3, 3000); answer(); await Bun.sleep(200);
  b = await turn("CHARLIE"); ok(early === 0 && said(b).includes(LONG) && once(b, "ALPHA", "a short one", "BRAVO", "CHARLIE"), "a Stop in that wait: the next turn has the message once, and all that was said before the switch", [early, said(b).map((x) => x.length)]);
  // (the host's end in that wait, and another start)
  await switched(); send("BRAVO"); await Bun.sleep(200); const none = seen.length - n; await W.stop(); answer(); await Bun.sleep(200);
  W = startHost(at); await until(() => !W.chats.busy(), 12_000); b = await turn("CHARLIE");
  ok(none === 0 && said(b).includes(LONG) && once(b, "ALPHA", "a short one", "BRAVO", "CHARLIE"), "the host's end in that wait, and another start: the same", [none, said(b).map((x) => x.length)]);
  // (a message an update cut off before the model did anything is given again; now the model is another, and the host ends in the wait)
  let free; await switched(async () => { script = () => new Promise((r) => (free = () => r(null))); send("DELTA"); await until(() => !!free, 3000); W.chats.paused = "restarting"; W.chats.interruptAll(); await until(() => ends() === 3, 3000); free(); script = () => null; await Bun.sleep(200); });
  const its = JSON.parse(readFileSync(join(at.dir, "chats", id, "agent", "openmodel-session.json"), "utf8")).its; await W.stop();
  W = startHost(at); await until(() => evs().filter((e) => e.type === "turn_started").length === 4, 5000); await Bun.sleep(200); const still = seen.length - n; await W.stop(); answer(); await Bun.sleep(200);
  W = startHost(at); await until(() => !W.chats.busy(), 12_000); b = await turn("CHARLIE");
  ok(its?.at === 4 && still === 0 && said(b).includes(LONG) && once(b, "ALPHA", "a short one", "DELTA", "CHARLIE"), "…also of a message that an update had cut off, given again after a switch: once", [its, still, said(b).map((x) => x.slice(-40))]);
  await W.stop();
}
{
  // (the first turn waits a little for a slow catalogue, and Stop ends the waiting)
  const D = startHost({ dir: join(home, "state2"), name: "slow", home, work: join(home, "work2"), port: 0, origins: [], site: "https://sagebrush.space/", given: {}, openModels: { openRouterBase: OR }, log: () => {} });
  let go; hold = new Promise((r) => (go = r));
  const m = D.models.add({ provider: "openrouter", model: "a/levels", key: KEY }).id, evs = (id) => D.chats.get(id).after(0, 1e9).map((e) => e.params.event ?? e.params).filter(Boolean);
  const start = () => { const c = D.chats.create("open", "t").id; D.chats.set(c, { model: m }); D.chats.send(c, { id: `s${++q}`, text: "hi" }); return c; };
  // (its 5 s count from the first turn's question, which the second one waits for too)
  const t0 = Date.now(), at = seen.length, c = start();
  await until(() => evs(c).some((e) => e.type === "turn_started"));
  await Bun.sleep(100); D.chats.interrupt(c);
  ok(await until(() => evs(c).some((e) => e.type === "turn_finished" && e.outcome === "interrupted"), 2000) && seen.length === at, "Stop while it waits for the catalogue: nothing is sent");
  const c2 = start();
  ok(await until(() => evs(c2).some((e) => e.type === "turn_finished"), 12_000) && Date.now() - t0 >= 4500 && !seen.at(-1).reasoning, "a catalogue that doesn't answer: the turn goes on without it after 5 s", { ms: Date.now() - t0, r: seen.at(-1).reasoning });
  // (the same question still open: a later turn doesn't wait for it again; and an endpoint of one's own never does)
  const t1 = Date.now(), c3 = start(); await until(() => evs(c3).some((e) => e.type === "turn_finished"), 12_000); const again = Date.now() - t1;
  ok(again < 2500, "the next turn doesn't wait for it again", again);
  // (the message whose turn was stopped in that wait is there for the next one, once)
  const n = seen.length; D.chats.send(c, { id: "later", text: "and now?" }); await until(() => evs(c).filter((e) => e.type === "turn_finished").length > 1, 12_000);
  const asked = (seen[n]?.messages ?? []).filter((x) => x.role === "user").map((x) => (typeof x.content === "string" ? x.content : x.content.map((p) => p.text).join(""))).join("\n");
  ok(asked.match(/\bhi\b|and now\?/g)?.join() === "hi,and now?", "a message stopped while the catalogue is waited for: the next turn has it, once", asked);
  go(); hold = null;
  const E = startHost({ dir: join(home, "state4"), name: "own", home, work: join(home, "work4"), port: 0, origins: [], site: "https://sagebrush.space/", given: {}, openModels: { openRouterBase: OR }, log: () => {} });
  E.models.add({ provider: "openrouter", model: "a/levels", key: KEY });
  const own = E.models.add({ provider: "endpoint", model: "a/levels", base: OR }).id, ec = E.chats.create("open", "t").id, lists0 = lists, ev = () => E.chats.get(ec).after(0, 1e9).map((e) => e.params.event ?? e.params).filter(Boolean);
  let go2; hold = new Promise((r) => (go2 = r)); E.chats.set(ec, { model: own });
  const t2 = Date.now(); E.chats.send(ec, { id: "e1", text: "hi" }); await until(() => ev().some((e) => e.type === "turn_finished"), 12_000);
  ok(Date.now() - t2 < 2500 && lists === lists0 && names.at(-1) === null && !seen.at(-1).reasoning, "an endpoint of one's own: the catalogue isn't asked for it, and it's given no name of the conversation", { ms: Date.now() - t2, asked: lists - lists0, name: names.at(-1) });
  go2(); hold = null; await E.stop?.();
  await D.stop?.();
}
// ---- what a turn cost when OpenRouter didn't say: by its list of that day, kept with the turn, whatever a later list says
{
  const { keepOpenPrices } = await import("../../web/workspace/agent-chat/prices.ts"), { openUsage } = await import("../../web/agents/usage/data.ts");
  const store = new Map(), day = () => new Date().toISOString().slice(0, 10);
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const used = (c) => events(c).findLast((e) => e.type === "turn_usage")?.models?.[0];
  const uses = (more) => () => ({ usage: { prompt_tokens: 10_000, completion_tokens: 1000, ...more } });
  // (the list is as one just read, then as one read again the next day)
  const relist = async (n) => { rate = n; H.models.save(H.models.all.map((m) => (m.facts ? { ...m, facts: { ...m.facts, at: m.facts.at - 2 * 86_400_000 } } : m))); await H.models.refreshFacts(); };
  await relist(1);
  const id = add("a/priced"), c = chat(id), said = chat(id), web = chat(id), nitro = chat(add("a/priced:nitro")), router = chat(add("a/router"));
  script = uses({}); await turn(c); await turn(nitro); await turn(router);
  script = uses({ cost: 0.5 }); await turn(said);
  script = uses({ server_tool_use_details: { web_search_requests: 2 } }); await turn(web);
  const m = used(c);
  ok(m?.est_usd === 0.014 && m.prices === day() && m.cost_usd === undefined, "a turn OpenRouter gave no cost of: an estimate by its list, and the list's day", m);
  ok(used(said)?.cost_usd === 0.5 && used(said).est_usd === undefined, "…none beside what it did say", used(said));
  ok(used(web)?.est_usd === 0.028 && used(web).searches === 2 && !used(web).missingSearchPrice, "…its searches at Exa's rate, not at the model's own", used(web));
  ok([nitro, router].every((x) => used(x)?.input_tokens === 10_000 && used(x).est_usd === undefined), "…never at the price of another variant, nor where the list has no fixed one", [used(nitro), used(router)]);
  // The list changes, on the host and in the browser, before Usage and its file are looked at for the first time.
  await relist(2); keepOpenPrices([["a/priced", { in: 2, out: 8, at: day() }]], day());
  const { client } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
  const U = openUsage({ hosts: () => [{ id: "lab", name: "lab" }], link: () => ({ client }), mine: () => [], changed: () => {} });
  const look = async () => { U.refresh(true); await until(() => { const p = U.places()[0]; return p.answer && !p.asking && !p.answer.reading; }); return U.places()[0].answer.chats.find((x) => x.chat === c); };
  const file = async () => (await U.rows(["lab"])).rows.find((x) => x.chat === c);
  const costs = (x) => [x?.usd, x?.spent, x?.guess, x?.none ?? 0].join();
  const shown = await look(), row = await file();
  ok(costs(shown) === "0.014,0.014,0.014,0" && costs(row) === "0.014,0.014,0.014,0", "after the list changed: Usage and its file still have the turn's cost by the list of its day", [shown, row]);
  script = uses({}); const later = chat(id); await turn(later);
  ok(used(later)?.est_usd === 0.028 && used(c).est_usd === 0.014, "…and a new turn is at the new prices", used(later));
  // (facts an older version kept have no price: the list is asked again, beside the turn, and its answer still counts)
  H.models.save(H.models.all.map((x) => { if (x.id !== id) return x; const { price: _, ...facts } = x.facts; return { ...x, facts }; }));
  const n0 = lists, old = chat(id); script = async () => { await until(() => H.models.get(id).facts.price); return uses({})(); }; await turn(old); script = () => null;
  const n1 = lists; await H.models.refreshFacts();
  ok(used(old)?.est_usd === 0.028 && n1 === n0 + 1 && lists === n1, "facts kept without a price: the list is asked once more, and that turn has its estimate", [used(old), n1 - n0, lists - n1]);
  U.stop(); client.close?.(); delete globalThis.localStorage;
}
await H.stop?.(); server.stop(true);
done();
