// ci: web-runner order=610 runner=bun
// Open models in the page (om/): a refused request is never retried without bound; a key never follows a redirect; an
// endpoint's base follows the host's rule (https, or plain http only to this computer or a private address); a model's
// transcript trimmed to nothing is never given as its whole history.
//   bun web/agents/om/test-om-fixes.mjs
import { createServer } from "node:http";
import { endpointBase, ownTranscript } from "./open-model.ts";
import { piOpenAI, runAgentPi, trimSession, withoutReasoning } from "./pi-harness.ts";

let failures = 0;
const ok = (c, msg, extra) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && extra !== undefined ? " " + JSON.stringify(extra).slice(0, 600) : "")); if (!c) failures++; };

/** A stand-in endpoint answering every request with `answer(n)` ({status, body, headers}); counts the requests. */
async function stand(answer) {
  const s = { n: 0, bodies: [] };
  const srv = createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => { s.n++; s.bodies.push(b); const a = answer(s.n); res.writeHead(a.status, { "content-type": "application/json", ...(a.headers ?? {}) }); res.end(JSON.stringify(a.body ?? {})); });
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

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
