// ci: web-runner order=611 runner=bun
// A long turn of an open model in the page (open-model.ts, pi-harness.ts), against a stand-in provider on this computer: no
// step limit unless one is chosen (on this browser's GPU there is one), a line at each full dollar it has cost, and the same
// calls over and over, one or a few going round, asked about.
//   bun web/agents/om/test-om-long.mjs
import { createServer } from "node:http";

const kept = new Map();
globalThis.localStorage ??= { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
// (nobody is signed in, by the site's answer)
localStorage.setItem("sagebrush-signed-in", ""); localStorage.setItem("sagebrush-signed-in-asked", String(Date.now()));
const { openModels, setKey, stepCap, stepsWords } = await import("./open-model.ts");
const { piOverBackend, runAgentPi } = await import("./pi-harness.ts");
const { apply } = await import("../../workspace/agent-chat/events.ts");
const { dollarsOf, isDollars } = await import("../../workspace/agent-chat/turn-cost.ts");

let fails = 0, n = 0;
const ok = (cond, msg, detail) => { n++; if (!cond) { fails++; console.log(`FAIL ${msg}  ${JSON.stringify(detail)?.slice(0, 900)}`); } else console.log(`ok   ${msg}`); };

// ---- the limit of a chat, and the words for it
const at = (provider, maxSteps) => { const m = { provider, ...(maxSteps === undefined ? {} : { maxSteps }) }; return `${stepCap(m)} ${stepsWords(m)}`; };
ok(at("openrouter") === "Infinity ∞ steps" && at("endpoint") === "Infinity ∞ steps" && at("webllm") === "50 50 steps", "none chosen: no limit; on this browser's GPU, 50", [at("openrouter"), at("endpoint"), at("webllm")]);
ok(at("openrouter", 12) === "12 12 steps" && at("webllm", 0) === "Infinity ∞ steps" && at("openrouter", 0) === "Infinity ∞ steps", "one chosen, or Unlimited: as chosen");

// ---- the dollar line by itself
{ const d = dollarsOf(), said = (x) => d(x)?.id ?? "-";
  ok([0, 0.99, NaN, 1, 1.5, 3.2, 3.9, 1234.5, Infinity].map(said).join() === "-,-,-,cost-1,-,cost-3,-,cost-1234,-", "a line once at each full dollar, one for several at once");
  ok(dollarsOf()(3.1, true)?.text === "_This turn has cost at least $3 so far._", "…and at least that much, where some of it isn't known");
  const e = dollarsOf(); let sum = 0; for (let i = 0; i < 10; i++) sum += 0.1;
  ok(sum < 1 && e(sum)?.text === "_This turn has cost $1 so far._", "ten times ten cents is a dollar");
  ok(isDollars("cost-1") && isDollars("cost-12-ab") && !isDollars("m1") && !isDollars("p1-1") && !isDollars("cost-x"), "its id, and no other message's"); }

// ---- a turn: `script(i)`, the i-th request (from 0), says what the model does, a call ([tool, args]) or its answer; `cost`, of each
const turnOf = async (script, { more = {}, cost = 0, answer = () => {} } = {}) => {
  const files = new Map(); let i = 0;
  const loc = { id: "browser", label: "This browser", kind: "browser", caps: {}, place: { name: "browser" }, writable: () => true, status: () => "online", onChange: () => () => {},
    async list() { return []; }, async versions(ps) { return ps.map((path) => (path.startsWith("/n") ? { path, version: "1" } : { path, missing: true })); },
    // (a file that says how often it was read: another result each time)
    async read(p) { if (!p.startsWith("/n")) throw Object.assign(new Error("missing"), { code: "missing" }); files.set(p, (files.get(p) ?? 0) + 1); const bytes = new TextEncoder().encode(`read ${p.startsWith("/new") ? files.get(p) : "again"}`); return { bytes, version: "1", sha256: "0" }; } };
  const line = (delta, finish_reason = null, extra = {}) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "m", choices: [{ index: 0, delta, finish_reason }], ...extra })}\n\n`;
  const srv = createServer((req, res) => { req.resume(); req.on("end", () => {
    if (!/chat\/completions/.test(req.url)) { res.writeHead(200, { "content-type": "application/json" }); return res.end(`{"data":[]}`); }
    const x = script(i++), text = typeof x === "string";
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write(line(text ? { role: "assistant", content: x } : { role: "assistant", content: null, tool_calls: [{ index: 0, id: `c${i}`, type: "function", function: { name: x[0], arguments: JSON.stringify(x[1]) } }] }));
    res.end(line({}, text ? "stop" : "tool_calls", { usage: { prompt_tokens: 9, completion_tokens: 2, ...(typeof cost === "function" ? cost(i - 1) : cost ? { cost } : {}) } }) + "data: [DONE]\n\n"); }); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}/v1`;
  localStorage.setItem("sb-open-model-openrouter", base); setKey("openrouter", "sk-or-v1-fakefakefakefakefake", true);
  const t = { id: "t1", title: "Long", entries: [{ kind: "user", id: "m1", text: "Read", mode: "sent", time: 1 }], artifacts: [], applied_seq: 0, openModel: { provider: "openrouter", model: "stand/in-1b", name: "Stand-in 1B", tools: true, web: false, temperature: 0, ...more } };
  let seq = 0; const cards = [], order = [];
  const run = openModels({ thread: (x) => (x === "t1" ? t : undefined), save() {}, files: { locations: () => [loc], person: () => "Pat" } }).turn("Read", (d) => {
    apply(t, { seq: ++seq, turn_id: "u1", ...d });
    if (d.type === "text_delta") order.push(d.text); else if (d.type === "tool_call_started") order.push("call");
    if (d.type === "attention" && d.state === "open") { cards.push({ title: d.title, summary: d.summary, at: i }); setTimeout(() => run.answer(d.id, answer(cards.length) === "go"), 0); }
  }, "t1");
  await run.done; srv.close(); srv.closeAllConnections?.();
  const turn = t.entries.find((e) => e.kind === "turn");
  return { turn, cards, order, asked: i, calls: Object.keys(turn.tools).length, messages: turn.parts.filter((p) => p.kind === "message") };
};
const read = (name) => ["read", { path: `browser:/${name}.txt` }];

{ const x = await turnOf((i) => (i < 120 ? read(`new${i}`) : "All read."));
  ok(x.asked === 121 && x.calls === 120 && x.turn.outcome === "completed" && x.order.at(-1) === "All read." && !x.cards.length, "120 steps in a chat that chose no limit: to its answer, nothing asked", { asked: x.asked, calls: x.calls, outcome: x.turn.outcome, cards: x.cards, last: x.order.at(-1) }); }
{ const x = await turnOf((i) => read(`new${i}`), { more: { maxSteps: 12 } });
  ok(x.asked === 12 && /^_I stopped after 12 steps without an answer/.test(x.messages.at(-1)?.text), "a limit of 12 chosen: it ends there, and says so", { asked: x.asked, messages: x.messages }); }

// ---- what it costs: $0.40 a request
{ const x = await turnOf((i) => (i < 6 ? read(`new${i}`) : "Done."), { cost: 0.4 }), c = (k) => Array(k).fill("call");
  ok(JSON.stringify(x.order) === JSON.stringify([...c(2), "_This turn has cost $1 so far._", ...c(2), "_This turn has cost $2 so far._", ...c(2), "Done."]), "a line at each full dollar, before the next call, and its answer last", x.order);
  ok(x.messages.filter((p) => isDollars(p.id)).length === 2 && Math.abs(x.turn.usage.cost_usd - 2.8) < 1e-9, "…as messages of the turn, whose whole cost is as before", x.turn.usage);
  const y = await turnOf((i) => (i < 6 ? read(`new${i}`) : "Done.")); ok(!y.messages.some((p) => isDollars(p.id)), "no cost said by the provider: no line");
  const z = await turnOf((i) => (i < 12 ? read(`new${i}`) : "Done."), { cost: (i) => (i === 3 ? {} : { cost: 0.5 }) });
  ok(z.messages.filter((p) => isDollars(p.id)).map((p) => p.text.replace(/^_This turn has cost (.*) so far\._$/, "$1")).join() === "$1,at least $2,at least $3,at least $4,at least $5", "one of the requests without its cost: the lines go on, and say at least", z.order); }

// ---- the same calls over and over, each with the same result
{ const x = await turnOf((i) => (i < 99 ? read("nil") : "Done.")), y = await turnOf((i) => (i < 99 ? read(`n${i % 3}`) : "Done."));
  ok(x.cards.length === 1 && /stuck repeating read/.test(x.cards[0].title) && x.calls === 5, "one call again and again: asked at the fifth, and Stop ends it", [x.cards, x.calls]);
  ok(y.cards.length === 1 && y.cards[0].title === "The agent seems to go in circles" && /the same 3 calls \(read\) 10 times over/.test(y.cards[0].summary) && y.calls === 31 && y.turn.outcome === "interrupted", "three calls going round: asked once they'd begin an eleventh time, and Stop ends it", [y.cards, y.calls, y.turn.outcome]); }
{ const x = await turnOf((i) => (i < 50 ? read(`n${i % 2}`) : "Done."), { answer: () => "go" });
  ok(x.cards.map((c) => c.at).join() === "21,41" && x.turn.outcome === "completed" && x.calls === 50, "two calls going round, and Continue: it goes on, counted afresh", [x.cards, x.calls, x.turn.outcome]); }
{ const x = await turnOf((i) => (i < 60 ? read(i % 2 ? "new" : "n0") : "Done."));
  ok(!x.cards.length && x.calls === 60, "calls going round of which one's result is another each time: nothing asked", [x.cards, x.calls]);
  // (a tool whose words are the same, its picture another each time; then the same one)
  for (const fresh of [true, false]) {
    let i = 0, asked = 0;
    const b = { label: "test", async chat() { return { content: JSON.stringify(i < 60 ? { thought: "", tool: `look${i++ % 2}`, args: {} } : { thought: "", tool: "final", args: { answer: "ok" } }), usage: { prompt_tokens: 1, completion_tokens: 1 } }; } };
    const r = await runAgentPi(piOverBackend(b, "x"), { call: async () => ({ text: "drawn", images: [`data:image/png;base64,${fresh ? i : ""}AAAA`] }) }, "look", { maxSteps: Infinity, maxTokens: 50, temperature: 0, signal: new AbortController().signal, system: "s", specs: [0, 1].map((k) => ({ name: `look${k}`, args: {}, required: [], doc: "look" })), onCircle: async () => (asked++, true) });
    ok(r.answer === "ok" && (fresh ? !asked : asked > 0), fresh ? "the same words with another picture each time: nothing asked" : "…with the same picture: asked", { asked, answer: r.answer, errors: r.errors });
  }
  const y = await turnOf((i) => (i < 40 ? read(`n${i % 2}`) : "Done."), { more: { maxSteps: 41 } });
  ok(!y.cards.length && y.calls === 40, "with a limit chosen: nothing asked, as before", [y.cards, y.calls]); }

console.log(fails ? `${fails} of ${n} checks failed` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
