// ci: web-runner order=610 runner=bun
// Open models in the page (om/): a refused request is never retried without bound; a key never follows a redirect; an
// endpoint's base follows the host's rule (https, or plain http only to this computer or a private address); a model's
// transcript trimmed to nothing is never given as its whole history, and a long one keeps its newest exchanges; a
// provider's error never carries a key; a chat's zero retention outlives a change of its model; Stop during the paid
// version's lookup stops at once; an entry served by the Batch API only isn't listed; a row's cost a step is the one its
// tooltip says. With the tools (N2): a model taking over a chat is told the files its agents made; a turn that ends
// without an answer names the call that kept failing; a tool's answer never carries a kept key; the context note, at the
// end of the current request, is never cut to fit a small context. Fake keys only, and stand-ins on this computer.
//   bun web/agents/om/test-om-fixes.mjs
import { createServer } from "node:http";
// (this browser's storage, as the page has it: the keys, and OpenRouter's base pointed at a stand-in)
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
globalThis.__sbRetryMs = 1;
const { catalogue, earlierOf, endpointBase, filesMade, keyFor, localBudget, LOCAL_MAX_TOKENS, OM_SYSTEM_LEAN_TOOLS, openModels, ownTranscript, scrubKeys, setKey } = await import("./open-model.ts");
const { contextNote } = await import("./context-note.ts");
const { fitMsgs, NEW_MESSAGE, SUMMARY_END } = await import("./pi-harness.ts");
const { scrubSecrets } = await import("./core-backends.ts");
const { piOpenAI, runAgentPi, trimSession, withoutReasoning } = await import("./pi-harness.ts");
const { bestRows, stepCost, stepWords } = await import("./picker.ts");

let failures = 0;
const ok = (c, msg, extra) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && extra !== undefined ? " " + JSON.stringify(extra).slice(0, 600) : "")); if (!c) failures++; };

/** A stand-in endpoint answering every request with `answer(n)` ({status, body, headers}); counts the requests. */
async function stand(answer) {
  const s = { n: 0, bodies: [], urls: [], auths: [] };
  const srv = createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", async () => {
      s.n++; s.bodies.push(b); s.urls.push(req.url); s.auths.push(req.headers.authorization ?? "");
      const a = await answer(s.n, req, b);
      if (res.destroyed) return;
      res.writeHead(a.status, { "content-type": a.sse ? "text/event-stream" : "application/json", ...(a.headers ?? {}) });
      res.end(a.sse ?? JSON.stringify(a.body ?? {}));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  s.base = `http://127.0.0.1:${srv.address().port}/v1`;
  s.close = () => srv.close();
  return s;
}
const usage0 = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const runFor = async (spec, session, ms) => {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try { return await runAgentPi(spec, { async call() { return { text: "" }; } }, "again", { maxSteps: 50, maxTokens: 100, temperature: 0, signal: ac.signal, specs: [], system: "s", session }); }
  finally { clearTimeout(t); }
};

// ---- a refused request naming "reasoning": asked once more without any reasoning field, then its error stands
{
  const s = await stand(() => ({ status: 400, body: { error: { message: "messages.1: unknown field reasoning" } } }));
  const session = [
    { role: "user", content: "hi", timestamp: 1 },
    { role: "assistant", content: [{ type: "thinking", thinking: "let me think", thinkingSignature: "reasoning" }, { type: "text", text: "hello" }], api: "openai-completions", provider: "endpoint", model: "m", usage: usage0, stopReason: "stop", timestamp: 2 },
  ];
  const r = await runFor(piOpenAI({ base: s.base, key: () => "sk-test", model: "m" }), session, 3000);
  ok(s.n === 2, "a refusal naming reasoning: retried once, never in a loop", { requests: s.n, stop: r.stop });
  ok(s.n >= 2 && !/"reasoning/.test(s.bodies[1]), "the retry carries no reasoning field, nested ones included", s.bodies[1]?.slice(0, 300));
  ok(r.stop === "error", "then the endpoint's error stands", r.stop);
  s.close();
}
{
  const b = withoutReasoning(JSON.stringify({ reasoning: { effort: "high" }, messages: [{ role: "assistant", content: "x", reasoning: "t", reasoning_content: "t", reasoning_details: [] }, { role: "user", content: "the word reasoning stays" }] }));
  ok(!/"reasoning(_content|_details)?":/.test(b) && /the word reasoning stays/.test(b), "withoutReasoning: every reasoning field gone, message text kept", b);
}

// ---- a refusal whose words only contain "rate" (generate, moderate): not retried as if rate-limited
{
  const s = await stand(() => ({ status: 400, body: { error: { message: "could not generate: invalid moderate content" } } }));
  const t0 = Date.now();
  const r = await runFor(piOpenAI({ base: s.base, key: () => "sk-test", model: "m" }), [], 4000);
  ok(s.n === 1 && Date.now() - t0 < 3000, "a 400 that says 'generate' or 'moderate': no retries, its error at once", { requests: s.n, ms: Date.now() - t0, stop: r.stop });
  s.close();
}

// ---- a key never follows a redirect
{
  const elsewhere = await stand(() => ({ status: 200, body: {} }));
  const s = await stand(() => ({ status: 307, headers: { location: elsewhere.base.replace(/\/v1$/, "") + "/v1/chat/completions" } }));
  await runFor(piOpenAI({ base: s.base, key: () => "sk-test", model: "m" }), [], 3000);
  ok(s.n >= 1 && elsewhere.n === 0, "a redirect is never followed with the key", { first: s.n, elsewhere: elsewhere.n });
  s.close(); elsewhere.close();
}

// ---- an endpoint's base: the host's rule
for (const [raw, want, why] of [
  ["https://api.example.com/v1/", "https://api.example.com/v1", "https anywhere"],
  ["http://localhost:11434/v1", "http://localhost:11434/v1", "plain http to this computer"],
  ["http://192.168.1.20:8000/v1", "http://192.168.1.20:8000/v1", "plain http to a private address"],
  ["http://gpu.local/v1", "http://gpu.local/v1", "plain http to a .local name"],
  ["http://api.example.com/v1", null, "plain http to a public address: refused"],
  ["https://user:pw@api.example.com/v1", null, "a user or password in the URL: refused"],
  ["https://api.example.com/v1?key=x", null, "a query: refused"],
  ["ftp://api.example.com/v1", null, "another scheme: refused"],
  ["openrouter", null, "not a URL: refused"],
]) ok(endpointBase(raw) === want, `endpointBase: ${why}`, { raw, got: endpointBase(raw) });

// ---- a transcript trimmed to nothing is never the model's whole history (its plain history is given instead)
{
  const long = [{ role: "user", content: "x".repeat(70_000), timestamp: 1 }, { role: "assistant", content: [{ type: "text", text: "summary" }], timestamp: 2 }];
  const trimmed = trimSession(long);
  ok(trimmed.length === 0, "one exchange over the cap trims to nothing", trimmed.length);
  ok(ownTranscript({ model: "k", clears: 0, messages: trimmed }, "k", 0) === undefined, "an empty kept transcript: not used, so the chat's own history is given");
  ok(ownTranscript({ model: "k", clears: 0, messages: long }, "k", 0)?.length === 2, "a kept transcript of this model: used");
  ok(ownTranscript({ model: "k", clears: 0, messages: long }, "other", 0) === undefined && ownTranscript({ model: "k", clears: 0, messages: long }, "k", 1) === undefined, "another model's, or one from before a Context cleared: not used");
}

// ---- a message from before a Context cleared, tried again after it: not given a second time, as something said earlier
{
  const turn = (id, outcome, text = "") => ({ kind: "turn", turn_id: id, answers: "u1", state: outcome ?? "running", ...(outcome ? { outcome } : {}), parts: text ? [{ kind: "message", id: `m${id}`, revision: 1, text }] : [], tools: {}, attention: {}, started: 1 });
  const entries = [{ kind: "user", id: "u1", text: "List four colors", mode: "sent", time: 1 }, turn("T1", "error"), { kind: "user", id: "c", text: "Context cleared", mode: "note", marker: "context-cleared", time: 2 }, turn("T2", "error")];
  const now = earlierOf({ id: "x", entries: [...entries, turn("T3")] }), next = earlierOf({ id: "x", entries: [...entries, turn("T3", "completed", "Red."), { kind: "user", id: "u2", text: "And one more", mode: "sent", time: 3 }, { ...turn("T4"), answers: "u2" }] });
  ok(now === "" && /\nPerson: List four colors\n\nAgent: Red\.\]$/.test(next), "a message of before the clear, retried since: nothing earlier in its own request, once with its answer in the next", { now, next });
}

// ---- a long transcript: its newest whole exchanges kept, as Pi records them (a prompt's content is a list of parts)
{
  const part = "y".repeat(4800);
  const s = [];
  for (let i = 1; i <= 7; i++) s.push({ role: "user", content: [{ type: "text", text: `q${i} ${part}` }], timestamp: i }, { role: "assistant", content: [{ type: "text", text: `a${i} ${part}` }], timestamp: i });
  const per = JSON.stringify(s.slice(0, 2)).length;
  const t = trimSession(s);
  ok(per > 9000 && per < 10500 && t.length === 12 && /q2 /.test(JSON.stringify(t[0])) && /a7 /.test(JSON.stringify(t.at(-1))), "seven exchanges of ~9.7k characters: the newest six kept, never none", { per, kept: t.length });
  const steer = [{ role: "user", content: [{ type: "text", text: "go " + part }], timestamp: 1 }, { role: "user", content: "The person adds, while you work: " + part, timestamp: 2 }, { role: "assistant", content: [{ type: "text", text: "a" }], timestamp: 3 }];
  const t2 = trimSession(steer, 6000);
  ok(t2.length === 0 || t2[0].role === "user" && !String(t2[0].content).startsWith("The person adds"), "a steer is never where a kept transcript starts", t2.map((m) => m.role));
}

// ---- the same few calls over and over with no one to ask: the run ends there. With someone, only once they go round again
{
  let turns = Infinity;
  const call = (n) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: `c${n}`, type: "function", function: { name: "look", arguments: JSON.stringify({ at: n > turns ? 9 : n % 3 }) } }] }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\ndata: [DONE]\n\n`;
  const say = `data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: "assistant", content: "Done." }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`;
  const go = async (most, o = {}) => {
    const s = await stand((n) => ({ status: 200, sse: n > most ? say : call(n) })), at = [];
    const r = await runAgentPi(piOpenAI({ base: s.base, key: () => "sk-test", model: "m" }), { async call(_n, a) { return { text: `there: ${a.at}` }; } }, "look around", { maxSteps: Infinity, maxTokens: 100, temperature: 0, signal: AbortSignal.timeout(20_000), specs: [{ name: "look", args: { at: { type: "integer" } }, required: ["at"], doc: "look" }], system: "s", ...o, ...(o.onCircle ? { onCircle: async (...x) => { at.push([s.n, ...x]); return o.onCircle(); } } : {}) });
    s.close(); return { r, n: s.n, at };
  };
  const alone = await go(200), over = await go(30, { onCircle: async () => true }), on = await go(65, { onCircle: async () => true });
  turns = 30; const other = await go(33, { onCircle: async () => true });
  ok(alone.r.stop === "stuck" && alone.n === 31 && /the same 3 calls over and over/.test(alone.r.errors.at(-1)), "three calls ten times over, nobody to ask: the run ends, and says why", { n: alone.n, stop: alone.r.stop, e: alone.r.errors });
  ok([over, other].every((x) => x.r.answer === "Done." && !x.at.length), "…an answer after the tenth time, or another call: nothing is asked", [over.at, other.at]);
  ok(on.r.answer === "Done." && JSON.stringify(on.at) === JSON.stringify([[31, ["look"], 3], [61, ["look"], 3]]), "…told to go on: counted afresh", on.at);
}

// ---- a provider's error that repeats the key: the key in none of the run's errors, nor in the chat's error
const FAKE = "sk-fake-" + "0a1b2c3d4e5f".repeat(4);
{
  const s = await stand((_n, req) => ({ status: 400, body: { error: { message: `bad request: Authorization: ${req.headers.authorization}; key=${FAKE}; also Bearer abcDEF0123456789abcDEF0123456789` } } }));
  const r = await runFor(piOpenAI({ base: s.base, key: () => FAKE, model: "m" }), [], 3000);
  const all = JSON.stringify([r.errors, r.steps]);
  ok(r.stop === "error" && !all.includes(FAKE.slice(8)) && !all.includes("abcDEF0123456789abcDEF"), "the run's errors: no key, nothing shaped like a bearer token", all.slice(0, 400));
  s.close();
}
{
  const OTHER = "sk-fake-other-" + "9z8y7x6w5v4u".repeat(3);
  const s = await stand((_n, req) => ({ status: 400, body: { error: { message: `bad request: ${req.headers.authorization} (other: ${OTHER})` } } }));
  mem.clear(); setKey("https://other.example.net/v1", OTHER, true); setKey(s.base, FAKE, false);
  const t = { id: "c1", title: "x", entries: [], artifacts: [], applied_seq: 0, openModel: { provider: "endpoint", base: s.base, model: "m", name: "m" } };
  const om = openModels({ thread: (id) => (id === "c1" ? t : undefined), save() {} });
  const evs = [];
  await om.turn("hi", (d) => evs.push(d), "c1").done;
  const err = evs.find((d) => d.type === "turn_error");
  ok(!!err && /HTTP 400/.test(err.message) && !JSON.stringify(evs).includes(FAKE.slice(8)) && !JSON.stringify(evs).includes(OTHER.slice(14)), "the chat's error: said, with no key of this browser's in it", err);
  s.close();
}

// ---- zero retention: kept when the chat's model is chosen again (a new key, the same model), and in its next request
{
  const sse = `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\ndata: [DONE]\n\n`;
  const s = await stand(() => ({ status: 200, sse }));
  mem.clear(); localStorage.setItem("sb-open-model-openrouter", s.base); setKey("openrouter", FAKE, true);
  const t = { id: "z", title: "x", entries: [], artifacts: [], applied_seq: 0, openModel: { provider: "openrouter", model: "a/b", name: "B", zdr: true, web: false, temperature: 0.3 } };
  const om = openModels({ thread: (id) => (id === "z" ? t : undefined), save() {} });
  om.set(t, { provider: "openrouter", model: "a/b", name: "B" });
  await om.turn("hi", () => {}, "z").done;
  const body = s.bodies.find((b) => b.includes('"messages"')) ?? "";
  ok(t.openModel.zdr === true && /"zdr":true/.test(body) && t.openModel.temperature === 0.3, "zero retention, then the same model chosen again: kept, and the next request asks for it", { zdr: t.openModel.zdr, provider: body.match(/"provider":\{[^}]*\}/)?.[0] });
  s.close();
}

// ---- Stop while the paid version is looked up: the turn stops at once, interrupted
{
  let modelsAsked = 0;
  const s = await stand(async (_n, req) => {
    if (req.url.endsWith("/models")) { modelsAsked++; await new Promise((r) => setTimeout(r, 1500)); return { status: 200, body: { data: [{ id: "a/b", name: "A: B", pricing: { prompt: "0.000001", completion: "0.000001" }, supported_parameters: ["tools"] }] } }; }
    return { status: 429, headers: { "retry-after": "60" }, body: { error: { code: 429, message: "rate limited" } } };
  });
  mem.clear(); localStorage.setItem("sb-open-model-openrouter", s.base); setKey("openrouter", FAKE, true);
  const t = { id: "f", title: "x", entries: [], artifacts: [], applied_seq: 0, openModel: { provider: "openrouter", model: "a/b:free", name: "B", web: false } };
  const om = openModels({ thread: (id) => (id === "f" ? t : undefined), save() {} });
  const evs = [];
  const lt = om.turn("hi", (d) => evs.push(d), "f");
  for (let i = 0; i < 200 && !modelsAsked; i++) await new Promise((r) => setTimeout(r, 10));
  const t0 = Date.now();
  lt.interrupt();
  await lt.done;
  const ms = Date.now() - t0, end = evs.find((d) => d.type === "turn_finished");
  ok(modelsAsked === 1 && ms < 500 && end?.outcome === "interrupted", "Stop during the paid version's lookup: stopped at once, interrupted", { modelsAsked, ms, end });
  s.close();
}

// ---- the paid version offered: a permission (Allow and Deny, as its words say), never the repeat pause's Continue and Stop
{
  const s = await stand((_n, req) => (req.url.endsWith("/models")
    ? { status: 200, body: { data: [{ id: "a/b", name: "A: B", pricing: { prompt: "0.000001", completion: "0.000001" }, supported_parameters: ["tools"] }] } }
    : { status: 429, headers: { "retry-after": "60" }, body: { error: { code: 429, message: "rate limited" } } }));
  mem.clear(); localStorage.setItem("sb-open-model-openrouter", s.base); setKey("openrouter", FAKE, true);
  const t = { id: "p", title: "x", entries: [], artifacts: [], applied_seq: 0, openModel: { provider: "openrouter", model: "a/b:free", name: "B", web: false } };
  const om = openModels({ thread: (id) => (id === "p" ? t : undefined), save() {} });
  const evs = [];
  const lt = om.turn("hi", (d) => evs.push(d), "p");
  const card = (state) => evs.find((d) => d.type === "attention" && d.state === state);
  for (let i = 0; i < 500 && !card("open"); i++) await new Promise((r) => setTimeout(r, 10));
  lt.answer(card("open")?.id, false);
  await lt.done;
  const own = [card("open"), card("denied")].map((c) => c && [c.buttons, c.allow, c.deny, c.allowed, c.denied].filter(Boolean).join());
  ok(/Allow: use it/.test(card("open")?.summary ?? "") && own[0] === "" && own[1] === "", "the paid version's card: Allow and Deny, as it says, not Continue and Stop", { own, card: card("open") });
  s.close();
}

// ---- OpenRouter's list: an entry served only by the Batch API (its endpoints have no chat) isn't listed
{
  const CHAT = ["/api/v1/chat/completions"];
  const s = await stand(() => ({ status: 200, body: { data: [
    { id: "a/chat-1", name: "A: Chat 1", pricing: { prompt: "0.000001", completion: "0.000001" }, endpoints: CHAT },
    { id: "a/batch-only", name: "A: Batch only", pricing: { prompt: "0.000001", completion: "0.000001" }, endpoints: ["/api/v1/batches"] },
    { id: "a/batch-1:batch", name: "A: Batch 1", pricing: { prompt: "0.000001", completion: "0.000001" } },
    { id: "a/no-list", name: "A: No list", pricing: { prompt: "0.000001", completion: "0.000001" } },
  ] } }));
  const ids = (await catalogue(s.base)).map((m) => m.id);
  ok(ids.join() === "a/chat-1,a/no-list", "an entry the Batch API alone serves (no chat in its endpoints, or :batch) isn't listed", ids);
  s.close();
}

// ---- a row's cost a step and its tooltip's: the same estimate (10k tokens in, 1k out, at the model's prices)
{
  const m = { id: "qwen/qwen3-8b", name: "Qwen: Qwen3 8B", context: 32768, inPerM: 1, outPerM: 1, caps: { json: "none", stop: true }, tools: true, open: true,
    raw: { id: "qwen/qwen3-8b", name: "Qwen: Qwen3 8B", context_length: 32768, pricing: { prompt: "0.000001", completion: "0.000001" }, supported_parameters: ["tools"], is_open_weight: true, endpoints: ["/api/v1/chat/completions"], architecture: { output_modalities: ["text"] } } };
  const row = stepWords(stepCost(m)), why = bestRows([m])[0]?.why ?? "";
  const said = [...why.matchAll(/≈(\$[\d.]+|<\$[\d.]+|free)/g)].map((x) => x[1]);
  ok(row === "$0.011" && said.length > 0 && said.every((x) => x === row), "$1 per million tokens in and out: the row and its tooltip both say $0.011 a step", { row, why });
}

// ---- a kept key of any length is scrubbed (a short one as its exact text, never inside a longer word); a key under 8
//      characters is never kept, nor one planted in storage ever sent
{
  const said = scrubSecrets("refused: key k3y9Z (Authorization k3y9Z) — ak3y9Zb stays", ["k3y9Z"]);
  ok(!/(^|[^A-Za-z0-9])k3y9Z([^A-Za-z0-9]|$)/.test(said) && /ak3y9Zb/.test(said), "a 5-character key: scrubbed as its exact text", said);
  mem.clear();
  setKey("http://10.0.0.9/v1", "k3y9Z", false); setKey("http://10.0.0.8/v1", "k3y9Z", true);
  localStorage.setItem("sb-open-model-keys-v1", JSON.stringify({ ...JSON.parse(localStorage.getItem("sb-open-model-keys-v1") ?? "{}"), "http://10.0.0.7/v1": "abc12" }));
  ok(keyFor("http://10.0.0.9/v1") === "" && keyFor("http://10.0.0.8/v1") === "" && keyFor("http://10.0.0.7/v1") === "", "a key under 8 characters: never kept (in the tab or the browser), and one planted in storage never used", [keyFor("http://10.0.0.9/v1"), keyFor("http://10.0.0.8/v1"), keyFor("http://10.0.0.7/v1")]);
}

// ---- your own endpoint: no key sends no Authorization header; a short placeholder key ("ollama") only for one on this
//      computer (localhost, 127.0.0.1, ::1), and then only for this tab, never remembered
{
  const sse = `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\ndata: [DONE]\n\n`;
  const s = await stand(() => ({ status: 200, sse }));
  mem.clear();
  const t = { id: "e", title: "x", entries: [], artifacts: [], applied_seq: 0, openModel: { provider: "endpoint", base: s.base, model: "m", name: "m" } };
  const om = openModels({ thread: (id) => (id === "e" ? t : undefined), save() {} });
  await om.turn("hi", () => {}, "e").done;
  ok(s.n >= 1 && s.auths.every((a) => a === ""), "your endpoint with no key: no Authorization header at all", s.auths);
  const n0 = s.n;
  const kept = setKey(s.base, "ollama", true);
  await om.turn("again", () => {}, "e").done;
  ok(kept && keyFor(s.base) === "ollama" && !(localStorage.getItem("sb-open-model-keys-v1") ?? "").includes("ollama") && s.auths.slice(n0).every((a) => a === "Bearer ollama"), "a short key for an endpoint on this computer: used, for this tab only (never remembered)", { kept, auths: s.auths.slice(n0), stored: localStorage.getItem("sb-open-model-keys-v1") });
  const far = ["https://api.example.com/v1", "http://10.0.0.6/v1", "openrouter"].map((slot) => [setKey(slot, "local", false), keyFor(slot)]);
  ok(far.every(([k, v]) => k === false && v === ""), "…and refused for any other endpoint, and for OpenRouter", far);
  for (const h of ["http://localhost:8080/v1", "http://[::1]:8080/v1"]) ok(setKey(h, "local", true) && keyFor(h) === "local" && !(localStorage.getItem("sb-open-model-keys-v1") ?? "").includes('"local"'), `a short key for ${h}: kept for this tab only`);
  s.close();
}

// ---- N2: what a model taking over is told of the files made; the failing call named; keys out of tool answers; the
//      context note never cut
{
  const turn = (tools) => ({ kind: "turn", turn_id: "u", state: "completed", outcome: "completed", parts: [], attention: {}, started: 1, tools });
  const t = { id: "h", entries: [
    { kind: "user", id: "a", text: "x", mode: "sent", time: 1 },
    turn({ c1: { call: "c1", tool: "write", summary: "browser:/a.md", status: "ok", output: "Made browser:/a.md" }, c2: { call: "c2", tool: "edit", summary: "browser:/b.md", status: "error", output: "refused" },
      c3: { call: "c3", tool: "run_python", summary: "plot", status: "ok", output: "ok\n[saved: browser:/Agents/x 1/p.png, browser:/Agents/x 1/q.csv]" } }),
    { kind: "user", id: "m", text: "", mode: "note", time: 2, marker: "context-cleared" },
    turn({ c4: { call: "c4", tool: "write", summary: "browser:/after.md", status: "ok", output: "Made" } }),
  ] };
  ok(filesMade(t).join() === "browser:/after.md", "the files made since the last Context cleared, only", filesMade(t));
  t.entries.splice(2, 1);
  ok(filesMade(t).join() === "browser:/a.md,browser:/Agents/x 1/p.png,browser:/Agents/x 1/q.csv,browser:/after.md", "…a write that worked and what run_python saved, never a refused edit", filesMade(t));
  // (a model taking over the chat: its first request says them, before the new message)
  const sse = `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\ndata: [DONE]\n\n`;
  const s = await stand(() => ({ status: 200, sse }));
  mem.clear();
  const th = { id: "h2", title: "x", entries: t.entries, artifacts: [], applied_seq: 0, openModel: { provider: "endpoint", base: s.base, model: "m", name: "m" } };
  const om = openModels({ thread: (id) => (id === "h2" ? th : undefined), save() {}, files: { locations: () => [] }, context: () => [] });
  await om.turn("go on", () => {}, "h2").done;
  const body = JSON.parse(s.bodies.find((b) => b.includes('"messages"')) ?? "{}");
  const u = body.messages?.filter((m) => m.role === "user").at(-1);
  const text = typeof u?.content === "string" ? u.content : (u?.content ?? []).map((c) => c.text ?? "").join("");
  ok(/\[Files created or changed in this chat so far, by its agents' tools: browser:\/a\.md, browser:\/Agents\/x 1\/p\.png, browser:\/Agents\/x 1\/q\.csv, browser:\/after\.md\]/.test(text) && text.includes(`${NEW_MESSAGE}go on\n\n[Sagebrush: no file open beside this chat.]`), "a model taking over: told the files its chat's agents made, then the new message with its context note", text.slice(-400));
  s.close();
}
{
  // (the same read failing until the guard stops the run: the turn's last words name it and its error)
  let n = 0;
  const call = (i) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", content: null, tool_calls: [{ index: 0, id: `c${i}`, type: "function", function: { name: "read", arguments: JSON.stringify({ path: "browser:/missing.md" }) } }] }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\ndata: [DONE]\n\n`;
  const s = await stand(() => ({ status: 200, sse: call(++n) }));
  mem.clear();
  const L = { id: "browser", label: "This browser", kind: "browser", caps: { history: true }, place: { name: "browser" }, writable: () => true, status: () => "online", onChange: () => () => {}, async versions(ps) { return ps.map((p) => ({ path: p, missing: true })); }, async list() { return []; } };
  const th = { id: "s", title: "x", entries: [], artifacts: [], applied_seq: 0, openModel: { provider: "endpoint", base: s.base, model: "m", name: "m" } };
  const om = openModels({ thread: (id) => (id === "s" ? th : undefined), save() {}, files: { locations: () => [L] } });
  const evs = [];
  await om.turn("read it", (d) => evs.push(d), "s").done;
  const said = evs.filter((d) => d.type === "text_delta").map((d) => d.text).join("");
  ok(/_Stopped: read browser:\/missing\.md failed 3 times: browser:\/missing\.md isn't there/.test(said), "a turn the guard stopped: its last words name the failing call, how often, and its error", said);
  s.close();
}
{
  setKey("openrouter", FAKE, false);
  const r = scrubKeys(`a ${FAKE} b sk-ant-${"x".repeat(24)} c`);
  ok(!r.includes(FAKE) && !/sk-ant-x/.test(r) && /^a \[key\] b \[key\] c$/.test(r), "a tool's answer: kept keys and key-shaped text out of it", r);
  const budget = localBudget(2048, LOCAL_MAX_TOKENS), sys = { role: "system", content: OM_SYSTEM_LEAN_TOOLS + "\n" + "t".repeat(1300) };
  const req = `draw a spiral${"!".repeat(900)}\n\n${contextNote([{ address: "browser:/paper.tex", shown: true }, { address: "browser:/x.md" }])}`;
  const f = fitMsgs([sys, { role: "user", content: `[Earlier:\n${"e".repeat(5000)}]\n\n${NEW_MESSAGE}${req}` }, { role: "assistant", content: "{}" }, { role: "user", content: "Result of ls:\n" + "r".repeat(3000) }], 2, budget, 1);
  ok(f[1].content.endsWith(NEW_MESSAGE + req) && f[0].content === sys.content, "the current request with its context note, at 2,048 tokens with the lean tools: never cut (nor the system prompt)", f.map((m) => m.content.length));
  // (a clone that changed models: its summary, then what it said since, then the new message; the middle is what's cut)
  const summary = `You are a clone.\n\n---\n\n${"SUMMARYQ ".repeat(20)}`, mid = `[Earlier:\n${"e".repeat(6000)}LAST]\n\n`;
  for (const [what, sum, whole] of [["a short summary", summary, true], ["one too long for the context", summary + "s".repeat(5000), false]]) {
    const g = fitMsgs([sys, { role: "user", content: `${sum}${SUMMARY_END}${mid}${NEW_MESSAGE}${req}` }], 2, budget)[1].content;
    ok(g.includes(sum + SUMMARY_END) === whole && g.endsWith(NEW_MESSAGE + req) && (!whole || g.includes("LAST]")) && sys.content.length + g.length <= budget, `${what}, before a long conversation: ${whole ? "kept whole, the conversation cut" : "cut with it, still within the budget"}`, [g.length + sys.content.length, budget, g.slice(0, 300)]);
  }
}

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
