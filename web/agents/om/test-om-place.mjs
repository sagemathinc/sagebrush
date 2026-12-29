// ci: web-runner order=616 runner=bun
// OpenRouter turn prices through the browser's model and event reducer, with a loopback catalogue and streamed answers.
//   bun web/agents/om/test-om-place.mjs
import { createServer } from "node:http";

const kept = new Map([["sagebrush-signed-in", ""], ["sagebrush-signed-in-asked", String(Date.now())]]);
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
const { openModels, setKey } = await import("./open-model.ts");
const { apply } = await import("../../workspace/agent-chat/events.ts");

let fails = 0, n = 0;
const ok = (cond, msg, detail) => { n++; if (!cond) { fails++; console.log(`FAIL ${msg}  ${JSON.stringify(detail)?.slice(0, 1500)}`); } else console.log(`ok   ${msg}`); };

let release, slowReads = 0;
const CATALOGUE = { data: [{ id: "maker/thinks", pricing: { prompt: "0.0000001", completion: "0.0000004", web_search: "0.01" } }, { id: "maker/plain", pricing: { prompt: "0.0000001", completion: "0.0000004" } }] };
const sse = (delta, finish = null, extra = {}) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "m", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
let calls = 0, script = [], bodies = [];
const srv = createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c));
  req.on("end", () => {
    if (req.url.endsWith("/models")) { if (req.url.includes("/slow/")) { slowReads++; release = () => res.end(JSON.stringify(CATALOGUE)); return; } res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(CATALOGUE)); }
    bodies.push(JSON.parse(b));
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(script.shift() + "data: [DONE]\n\n");
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
kept.set("sb-open-model-openrouter", `http://127.0.0.1:${srv.address().port}/api/v1`);
setKey("openrouter", "sk-or-v1-" + "0123456789abcdef".repeat(4), false);

function chat(web = false, model = "maker/thinks") {
  const t = { id: "c1", title: "A chat", applied_seq: 0, entries: [], artifacts: [], omFolder: "/Agents/A chat c1", openModel: { provider: "openrouter", model, name: "Thinks", tools: true, web } };
  const L = { id: "browser", kind: "browser", label: "This browser", list: async () => [] };
  const om = openModels({ thread: () => t, save() {}, files: { locations: () => [L], person: () => "Pat" }, context: () => [] });
  return { t, async say(text, ...answers) {
    script = answers; bodies = [];
    let seq = 0;
    t.entries.push({ kind: "user", id: "u1", text, mode: "sent", time: 1 });
    await om.turn(text, (d) => apply(t, { ...d, seq: ++seq, turn_id: "t1", answers: "u1" }), t.id).done;
    return { turn: t.entries.findLast((e) => e.kind === "turn") };
  } };
}

// ---- what a turn cost: what OpenRouter said it charged, request by request; else an estimate by its prices, kept with it
{
  const today = new Date().toISOString().slice(0, 10), charged = (cost, more = {}) => ({ usage: { prompt_tokens: 1000, completion_tokens: 100, prompt_tokens_details: { cached_tokens: 400 }, ...(cost === undefined ? {} : { cost }), ...more } });
  const call = (cost, more) => sse({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `c${++calls}`, type: "function", function: { name: "ls", arguments: '{"path":"browser:/"}' } }] }) + sse({}, "tool_calls", charged(cost, more));
  const word = (cost, more) => sse({ role: "assistant", content: "Done." }) + sse({}, "stop", charged(cost, more));
  const said = await chat().say("Look", call(0.001), word(0.002, { is_byok: false })), m = said.turn.models;
  ok(m.length === 1 && m[0].cost_usd === 0.003 && m[0].est_usd === undefined && m[0].from === "openrouter", "what OpenRouter says it charged is the turn's cost, though it doesn't say whose key it was", m);
  const own = await chat().say("Look", word(0.001, { is_byok: true, cost_details: { upstream_inference_cost: 0.02 } }));
  ok(own.turn.models[0].cost_usd === 0.021, "…on a provider's key of the person's own: that provider's part too", own.turn.models);
  const free = await chat().say("Look", word(0));
  ok(free.turn.models[0].cost_usd === 0, "…nothing charged: 0, never an estimate", free.turn.models);
  const c = chat(), none = await c.say("Look", call(0.001), word());
  // (2 times 600 new at $0.10, 400 from the cache (no price of its own: as new) and 100 out at $0.40 a million)
  ok(none.turn.models[0].cost_usd === undefined && none.turn.models[0].est_usd === 0.00028 && none.turn.models[0].prices === today, "one request it says nothing of: the whole turn an estimate, with the day of the prices, never half a sum", none.turn.models);
  ok(bodies.length === 2 && bodies.every((b) => b.max_tokens > 100) && none.turn.models[0].output_tokens === 200, "the estimate counts output used, below both requests' limits", bodies.map((b) => b.max_tokens));
  ok(c.t.openModel.price?.in === 0.1 && c.t.openModel.price.out === 0.4, "…by the list its picker shows, read for a model chosen before it was kept", c.t.openModel.price);
  const saved = kept.get("sb-open-model-prices-v1");
  ok(saved && !/sk-or|Look/.test(JSON.stringify([none.turn.models, saved])) && JSON.parse(saved).of["maker/thinks"][0] === 0.1, "no key and no words in what's kept of it");
  const web = await chat(true).say("Look", word(undefined, { server_tool_use_details: { web_search_requests: 2 } }));
  ok(web.turn.models[0].searches === 2 && web.turn.models[0].est_usd === 0.01414, "both searches at Exa's rate, the engine asked for, and not at the model's own", web.turn.models);
  const plain = await chat(true, "maker/plain").say("Look", word(undefined, { server_tool_use_details: { web_search_requests: 2 } }));
  ok(bodies[0].tools.some((t) => t.parameters?.engine === "exa") && plain.turn.models[0].est_usd === 0.01414 && !plain.turn.models[0].missingSearchPrice, "…of a model whose row has no search rate too", plain.turn.models);
  kept.delete("sb-open-model-prices-v1");
  kept.set("sb-open-model-openrouter", `http://127.0.0.1:${srv.address().port}/slow/v1`);
  // Only the price is unknown. A model with unknown picture support has to wait for that answer before it can use tools.
  const delayed = chat();
  delayed.t.openModel.caps = { json: "json_schema", stop: true, sees: false };
  const slow = await delayed.say("Look", word());
  for (let i = 0; !release && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
  const pending = slowReads === 1 && slow.turn.models[0].est_usd === undefined;
  release?.();
  for (let i = 0; !kept.get("sb-open-model-prices-v1") && i < 100; i++) await new Promise((r) => setTimeout(r, 10));
  const { keepOpenPrices, costOf } = await import("../../workspace/agent-chat/prices.ts");
  keepOpenPrices([["maker/thinks", { in: 10, out: 40, at: today }]], today);
  const late = slow.turn.models[0];
  ok(pending && !!release && late.est_usd === 0.00014 && late.prices === today && costOf(late) === 0.00014, "a list that arrives after the answer fixes its estimate before the next list", late);
}
srv.close();
console.log(fails ? `${fails} of ${n} failed` : `ok: open model turn prices, ${n} checks`);
process.exit(fails ? 1 : 0);
