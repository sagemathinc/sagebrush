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

const CATALOGUE = { data: [{ id: "maker/thinks", pricing: { prompt: "0.0000001", completion: "0.0000004" } }] };
const sse = (delta, finish = null, extra = {}) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "m", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
let calls = 0, script = [], bodies = [];
const srv = createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c));
  req.on("end", () => {
    if (req.url.endsWith("/models")) { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(CATALOGUE)); }
    bodies.push(JSON.parse(b));
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(script.shift() + "data: [DONE]\n\n");
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
kept.set("sb-open-model-openrouter", `http://127.0.0.1:${srv.address().port}/api/v1`);
setKey("openrouter", "sk-or-v1-" + "0123456789abcdef".repeat(4), false);

function chat() {
  const t = { id: "c1", title: "A chat", applied_seq: 0, entries: [], artifacts: [], omFolder: "/Agents/A chat c1", openModel: { provider: "openrouter", model: "maker/thinks", name: "Thinks", tools: true, web: false } };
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
}
srv.close();
console.log(fails ? `${fails} of ${n} failed` : `ok: open model turn prices, ${n} checks`);
process.exit(fails ? 1 : 0);
