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
// (texts compared whole: a zone said would add the person's local time to them)
process.env.TZ = "UTC";
// (this browser's storage, as the page has it: the keys, and OpenRouter's base pointed at a stand-in)
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
// (…with nothing in it, and the site's answer that nobody is signed in)
const fresh = () => { mem.clear(); mem.set("sagebrush-signed-in", ""); mem.set("sagebrush-signed-in-asked", String(Date.now())); };
fresh();
globalThis.__sbRetryMs = 1;
const { catalogue, earlierOf, endpointBase, filesMade, keyFor, localBudget, LOCAL_MAX_TOKENS, OM_SYSTEM_LEAN_TOOLS, openModels, ownTranscript, scrubKeys, setKey } = await import("./open-model.ts");
const { contextNote } = await import("./context-note.ts");
const { fitMsgs, NEW_MESSAGE, SUMMARY_END } = await import("./pi-harness.ts");
const { capsOf, levelFor, levelsOf, reasoningOf, scrubSecrets } = await import("./core-backends.ts");
const { piOpenAI, piOverBackend, runAgentPi, trimSession } = await import("./pi-harness.ts");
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
const runFor = async (spec, session, ms, onUse) => {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try { return await runAgentPi(spec, { async call() { return { text: "" }; } }, "again", { maxSteps: 50, maxTokens: 100, temperature: 0, signal: ac.signal, specs: [], system: "s", session, onUse }); }
  finally { clearTimeout(t); }
};

// ---- a model that thinks is asked to, high at first, and may answer at its own full length
{
  const row = (reasoning, max = 943718) => ({ id: "m", supported_parameters: ["reasoning", "tools"], reasoning, top_provider: { max_completion_tokens: max }, context_length: 1048576 });
  const asked = (c, want) => reasoningOf(c, levelFor(levelsOf(c), want));
  const glm = capsOf(row({ mandatory: true, supported_efforts: ["max", "high", "low"] })), ds = capsOf(row({ mandatory: false, supported_efforts: ["max", "high", "low", "none"] })), plain = capsOf(row({ mandatory: false })), any = capsOf(row({ mandatory: false, supported_efforts: null })), must = capsOf(row({ mandatory: true })), old = capsOf({ supported_parameters: ["tools"] });
  ok(levelsOf(glm).join() === "low,high,max" && levelsOf(ds).join() === "none,low,high,max" && levelsOf(plain).join() === "none,on" && levelsOf(any).join() === "none,minimal,low,medium,high,xhigh,max" && levelsOf(must).join() === "on" && !levelsOf(old).length, "the levels a model has, as the catalogue lists them: no \"Off\" for one that always thinks", [glm, ds, plain, any, must, old].map(levelsOf));
  ok(JSON.stringify([glm, ds, plain, must, old].map((c) => asked(c, "high") ?? null)) === JSON.stringify([{ effort: "high" }, { effort: "high" }, { enabled: true }, { enabled: true }, null]), "high, asked of each");
  ok(JSON.stringify([glm, ds, plain, must].map((c) => asked(c, "none"))) === JSON.stringify([{ effort: "low" }, { effort: "none" }, { enabled: false }, { enabled: true }]) && asked(glm, "medium").effort === "high", "off where it can be, else the least; a level it hasn't: the nearest", [glm, ds, plain, must].map((c) => asked(c, "none")));
  ok(glm.room === 943718 && glm.window === 1048576, "its longest reply and its context, from the catalogue", glm);
}
const sse = (...deltas) => ({ status: 200, sse: deltas.map((d) => `data: ${JSON.stringify({ id: "s", object: "chat.completion.chunk", model: "m", choices: [{ index: 0, delta: d.end ? {} : d, finish_reason: d.end ?? null }] })}\n\n`).join("") + "data: [DONE]\n\n" });
{
  // (the whole turn, as a chat sends it: OpenRouter's stand-in)
  const cat = { data: [{ id: "deep/think", name: "Deep: Think", context_length: 1048576, pricing: { prompt: "0.000001", completion: "0.000002" }, supported_parameters: ["tools", "reasoning"], reasoning: { mandatory: false, supported_efforts: ["max", "high", "low", "none"] }, top_provider: { max_completion_tokens: 200000 }, is_open_weight: true }] };
  let answer = () => sse({ role: "assistant", reasoning: "First, 23 is prime. " }, { reasoning: "So h = 3." }, { content: "The class number is 3." }, { end: "stop" });
  const chats = [], s = await stand((n, req, b) => (/models$/.test(req.url) ? { status: 200, body: cat } : /key$/.test(req.url) ? { status: 200, body: { data: {} } } : (chats.push(JSON.parse(b)), answer(chats.length))));
  fresh(); mem.set("sb-open-model-openrouter", s.base); setKey("openrouter", "sk-or-v1-fakefakefakefakefake", true);
  const [row] = await catalogue(s.base);
  const t = { id: "c", events: [], artifacts: [], turns: [], entries: [], messages: [], queue: [], openModel: { provider: "openrouter", model: row.id, name: "Think", caps: row.caps, tools: false } };
  const om = openModels({ thread: () => t, save() {} });
  const withFiles = openModels({ thread: () => t, save() {}, files: { locations: () => [] }, context: () => [] });
  const turn = async (text, by = om) => { const ev = [], h = by.turn(text, (d) => ev.push(d), "c"); await h.done; return ev; };
  const words = (ev, type) => ev.filter((e) => e.type === type).map((e) => e.text).join("");
  let ev = await turn("What is the class number of Q(sqrt(-23))?");
  ok(chats[0]?.reasoning?.effort === "high" && chats[0].max_tokens === 65536 && /^[0-9a-f]{32}$/.test(chats[0].session_id) && !("temperature" in chats[0]), "a chat that chose nothing: thinking high, a long reply, its own temperature, a name for the chat", { ...chats[0], messages: 0, tools: 0 });
  ok(words(ev, "thinking_delta") === "First, 23 is prime. So h = 3." && words(ev, "text_delta") === "The class number is 3." && ev.find((e) => e.type === "turn_info")?.effort === "high", "what it thinks is shown as that, beside its answer, and the level it ran with", ev.map((e) => [e.type, e.text]));
  ok(t.omSession?.messages.length === 2 && /prime/.test(JSON.stringify(t.omSession)) && /class number is 3/.test(JSON.stringify(t.omSession)), "the transcript kept for the next turn holds the answer and what it thought", t.omSession);
  t.openModel.think = "none"; await turn("again");
  ok(chats.at(-1).reasoning?.effort === "none" && chats.at(-1).temperature === 0, "switched off for the chat: asked for none", chats.at(-1).reasoning);
  // (a choice saved before models were let think)
  t.openModel = { provider: "openrouter", model: row.id, name: "Think", caps: { json: "none", stop: true, reasoning: { effort: "none" } }, tools: false };
  const { normalizeSaved } = await import("./label.ts");
  normalizeSaved(t.openModel); const guessed = levelsOf(t.openModel.caps).join(); await turn("again");
  ok(guessed === "none,on" && chats.at(-1).reasoning?.effort === "high" && chats.at(-1).max_tokens === 65536 && levelsOf(t.openModel.caps).join() === "none,low,high,max", "a chat whose model was kept from before: it thinks now too, at the levels the catalogue says it has", [guessed, chats.at(-1).reasoning, t.openModel.caps]);
  t.openModel = { provider: "openrouter", model: "gone/from-it", name: "Gone", caps: { json: "none", stop: true, reasoning: { enabled: false } }, tools: false }; normalizeSaved(t.openModel); await turn("again");
  ok(chats.at(-1).reasoning?.enabled === true && !chats.at(-1).reasoning.effort && t.openModel.caps.guess, "…one the catalogue doesn't have: asked to think, at no level it may not have", chats.at(-1).reasoning);
  // (what it thought goes with the next message, as it came; and in parts alone, as some providers say it)
  t.openModel = { provider: "openrouter", model: row.id, name: "Think", caps: row.caps, tools: false };
  t.omSession = { model: `openrouter||${row.id}`, clears: 0, turns: [], messages: [{ role: "user", content: [{ type: "text", text: "q1" }], timestamp: 1 }, { role: "assistant", content: [{ type: "thinking", thinking: "proofdraft", thinkingSignature: "reasoning" }, { type: "text", text: "answer1" }], api: "openai-completions", provider: "openrouter", model: row.id, usage: usage0, stopReason: "stop", timestamp: 2 }] };
  answer = () => sse({ role: "assistant", reasoning_details: [{ type: "reasoning.text", text: "in ", signature: null, id: "r1", index: 0 }] }, { reasoning_details: [{ type: "reasoning.summary", summary: "parts" }] }, { reasoning: "plain", reasoning_details: [{ type: "reasoning.text", text: "plain" }] }, { content: "ok" }, { end: "stop" });
  const parts = await turn("again"), kept = JSON.stringify(chats.at(-1).messages);
  ok(kept.includes("answer1") && kept.includes("proofdraft"), "a kept transcript: its answer goes with the next message, and what it thought", kept);
  ok(words(parts, "thinking_delta") === "in partsplain" && words(parts, "text_delta") === "ok", "what it thinks, said in parts alone, is shown, and once where it's said both ways", words(parts, "thinking_delta"));
  await turn("again"); ok(chats.at(-1).messages.filter((x) => x.role === "assistant" && JSON.stringify(x.reasoning_details ?? x.reasoning ?? "").length > 2).length === 2, "…and is sent again with the next message", chats.at(-1).messages);
  // ---- what was sent once is sent again unchanged: its provider has it in its cache then
  {
    const head = (b) => JSON.stringify([b.model, b.tools, b.reasoning, b.session_id]), begins = (b, a) => head(a) === head(b) && b.messages.length > a.messages.length && JSON.stringify(b.messages.slice(0, a.messages.length)) === JSON.stringify(a.messages);
    const think = (n) => ({ role: "assistant", reasoning: `thought${n}. `, reasoning_details: [{ type: "reasoning.text", text: `thought${n}. `, signature: `sig${n}`, index: 0 }] });
    const steps = (n) => (n % 2 ? sse(think(n), { content: `look${n}`, tool_calls: [{ index: 0, id: `call${n}`, type: "function", function: { name: "ls", arguments: "{}" } }] }, { end: "tool_calls" }) : sse(think(n), { content: `said${n}` }, { end: "stop" }));
    t.omSession = undefined; t.openModel = { provider: "openrouter", model: row.id, name: "Think", caps: row.caps };
    let from = chats.length; answer = (n) => steps(n - from);
    for (const q of ["one", "two", "three"]) await turn(q, withFiles);
    const its = chats.slice(from), last = JSON.stringify(its.at(-1).messages);
    ok(its.length === 6 && its.every((b, i) => !i || begins(b, its[i - 1])), "three messages, a tool used in each: every request begins with the very bytes of the one before", its.map((b, i) => (i ? begins(b, its[i - 1]) : b.messages.length)));
    ok([1, 2, 3, 4, 5].every((n) => last.includes(`thought${n}. `) && last.includes(`sig${n}`)), "…with all that the model thought, and what its provider signs it with", last.slice(0, 600));
    // (another model: what this one thought isn't given to it)
    withFiles.set(t, { provider: "openrouter", model: "other/model", name: "Other", caps: row.caps }); from = chats.length; answer = () => sse({ role: "assistant", content: "hello" }, { end: "stop" });
    await turn("four", withFiles); const next = JSON.stringify(chats.at(-1).messages);
    ok(chats.length === from + 1 && !/thought\d|sig\d|"reasoning/.test(next), "another model chosen in the chat: what the one before thought isn't given to it", next);
    // (nor is it given to a model of the same name at another address)
    t.omSession = undefined; t.openModel = { provider: "endpoint", base: s.base, model: "same", name: "Same", caps: row.caps }; from = chats.length; answer = (n) => steps(n - from); await turn("one", withFiles); await turn("more", withFiles);
    const here = JSON.stringify(chats.at(-1).messages); withFiles.set(t, { provider: "endpoint", base: `${s.base}/two`, model: "same", name: "Same", caps: row.caps }); await turn("two", withFiles); const there = JSON.stringify(chats.at(-1).messages);
    ok(/thought1/.test(here) && chats.length - from >= 5 && !/thought[1-4]\D|sig[1-4]\D/.test(there), "…nor to a model of the same name at another address", [here.slice(-300), there.slice(-300)]);
    // (a provider that refuses thoughts sent back, or the setting, in whatever words: each message is answered, no later one
    //  is refused for the same again, and nothing goes but what's refused)
    const before = (ms) => ms.slice(0, ms.findLastIndex((x) => x.role === "user")), thinks = (ms) => ms.some((x) => x.reasoning || x.reasoning_details);
    const KINDS = { "earlier thoughts": (b) => thinks(before(b.messages)), "any thoughts": (b) => thinks(b.messages), "the setting": (b) => !!b.reasoning, "the setting, where tool calls need what was thought": (b) => !!b.reasoning || b.messages.some((x) => x.tool_calls && !x.reasoning_details), both: (b) => !!b.reasoning || thinks(b.messages) };
    const of = (b, s, m) => (b.reasoning && !/thoughts$/.test(s) ? "reasoning" : m);
    const WORDS = {
      "raw words": (b, s) => ({ status: 400, body: { error: { code: 400, message: "Provider returned error", metadata: { raw: /thoughts$/.test(s) || !b.reasoning ? "messages.3.content.0: Invalid `signature` in `thinking` block" : "Reasoning is not supported" } } } }),
      "a field's place": (b, s) => ({ status: 422, body: { detail: [{ type: "extra_forbidden", loc: of(b, s, "") ? ["body", "reasoning"] : ["body", "messages", 2, "reasoning_details"], msg: "Extra inputs are not permitted", input: { reasoning_details: "messages" } }] } }),
      "a bare string": (b, s) => ({ status: 400, body: { error: `unknown field ${of(b, s, "reasoning_details")}` } }),
      "no JSON": (b, s) => ({ status: 415, sse: `unknown field ${of(b, s, "reasoning_content")}` }),
      "thinking": (b, s) => ({ status: 403, body: { error: { message: of(b, s, "") ? "thinking is not supported" : "thinking blocks are not supported" } } }),
    };
    for (const [kind, refuses] of Object.entries(KINDS)) for (const [way, says] of Object.entries(WORDS)) {
      t.entries = []; t.omSession = undefined; t.openModel = { provider: "openrouter", model: row.id, name: "Think", caps: row.caps };
      let n = 0, no = 0; const each = [], evs = [];
      answer = () => { const b = chats.at(-1); return refuses(b) ? (no++, says(b, kind)) : steps(++n); };
      for (const q of ["one", "two", "three", "four"]) { no = 0; evs.push(await turn(q, withFiles)); each.push(no); }
      const end = chats.at(-1), old = JSON.stringify(before(end.messages));
      ok(evs.every((e) => e.at(-1).outcome === "completed" && !e.some((x) => x.type === "turn_error")) && each[0] + each[1] >= 1 && each[0] + each[1] <= 4 && each[2] + each[3] === 0 && /look1/.test(old) && /said6/.test(old)
        && (/thoughts$/.test(kind) ? !!end.reasoning && !thinks(before(end.messages)) : !end.reasoning) && (!/^the setting/.test(kind) || /sig1/.test(old)), `refused, ${kind}, said by ${way}: every message answered, the same never refused in a later one, nothing else left out`, [each, evs.map((e) => e.at(-1)), end.reasoning, old.slice(0, 300)]);
    }
    // (a key, credit, a wait: as they are, whatever their words say)
    for (const status of [401, 402]) {
      t.omSession = undefined; t.openModel = { provider: "openrouter", model: row.id, name: "Think", caps: row.caps }; answer = (i) => steps(i - from + 1); from = chats.length; await turn("one", withFiles);
      from = chats.length; answer = () => ({ status, body: { error: { code: status, message: "no reasoning tokens for messages with this account" } } }); const e = await turn("two", withFiles);
      ok(chats.length === from + 1 && e.at(-1).outcome === "error" && !t.omSession?.refused, `a ${status} that speaks of reasoning isn't asked again for that`, [chats.length - from, e.at(-1)]);
    }
    // (longer than there's room for: what was thought goes, all at once, and nothing else where that's enough)
    const ofModel = { api: "openai-completions", provider: "openrouter", model: row.id, stopReason: "toolUse", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, timestamp: 1 }, out = (i) => `begin${i} ${"x".repeat(9000)}\nend${i}`;
    const many = [{ role: "user", content: [{ type: "text", text: "tables" }], timestamp: 1 }];
    for (let i = 0; i < 24; i++) many.push({ role: "assistant", content: [{ type: "thinking", thinking: "plan ".repeat(900), thinkingSignature: "reasoning" }, { type: "toolCall", id: `k${i}`, name: "run_python", arguments: { code: "print(1)" } }], ...ofModel }, { role: "toolResult", toolCallId: `k${i}`, toolName: "run_python", content: [{ type: "text", text: out(i) }], isError: false, timestamp: 1 });
    many.push({ role: "assistant", content: [{ type: "text", text: "all printed" }], ...ofModel, stopReason: "stop" });
    t.openModel = { provider: "openrouter", model: row.id, name: "Think", caps: { ...row.caps, window: 200_000 } }; t.omSession = { model: `openrouter||${row.id}`, clears: 0, turns: [], messages: many }; t.entries = [];
    answer = () => sse({ role: "assistant", content: "yes" }, { end: "stop" }); from = chats.length;
    for (const q of ["one", "two", "three"]) await turn(q, withFiles);
    const b2 = chats[from + 1], tools = b2.messages.filter((x) => x.role === "tool").map((x) => String(x.content));
    ok(JSON.stringify(many).length > 300_000 && tools.length === 24 && tools.every((x, i) => x === out(i)) && !/plan plan/.test(JSON.stringify(b2.messages)), "a chat longer than is kept: what the model thought goes, and its outputs stay whole", [JSON.stringify(many).length, tools.length]);
    ok(begins(chats[from + 2], b2), "…once: the next message goes with the very same bytes before it", chats[from + 2].messages.length);
  }
  // (how much one chat thinks is its own from its first turn on)
  t.openModel = { provider: "openrouter", model: row.id, name: "Think", caps: row.caps, tools: false }; mem.set("sb-open-model-think", "none");
  await turn("again"); mem.set("sb-open-model-think", "max"); await turn("again");
  ok(chats.at(-1).reasoning?.effort === "none", "another chat's later choice doesn't change this one's", chats.at(-1).reasoning); mem.delete("sb-open-model-think");
  ok(chats.at(-1).session_id === chats.at(-2).session_id && chats.at(-1).session_id !== chats[0].session_id, "one name for one chat's requests");
  { const name = chats.at(-1).session_id, { chatName: _n, ...again } = t.openModel; om.set(t, again); await turn("again"); const kept = chats.at(-1).session_id;
    om.set(t, { ...again, model: "other/model" }); await turn("again"); ok(kept === name && !!chats.at(-1).session_id && chats.at(-1).session_id !== name, "the same model chosen again keeps it; another has its own", [name, kept, chats.at(-1).session_id]); om.set(t, again); }
  // (credit held by other requests that still run: waited for, said, and what was done stays)
  {
    const busy = { status: 402, body: { error: { code: 402, message: "This request would exceed your available credits given your current in-flight requests. Retry after in-flight requests settle." } } }, was = process.env.SB_OPENMODEL_RETRY_MS;
    process.env.SB_OPENMODEL_RETRY_MS = "10"; t.omSession = undefined;
    let from = chats.length; answer = (n) => (n - from <= 2 ? busy : sse({ role: "assistant", content: "It is 7." }, { end: "stop" }));
    let ev = await turn("again"); const held = ev.findIndex((e) => e.type === "turn_speed" && e.phase === "credit");
    ok(chats.length - from === 3 && words(ev, "text_delta") === "It is 7." && held >= 0 && ev.slice(held).some((e) => e.type === "turn_speed" && e.phase === "waiting") && ev.at(-1).outcome === "completed", "credit held by requests that still run: waited for, which the turn says, then answered", [chats.length - from, ev.at(-1)]);
    t.omSession = undefined; from = chats.length;
    answer = (n) => (n - from === 1 ? sse({ role: "assistant", content: "WORK-DONE", tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "ls", arguments: "{}" } }] }, { end: "tool_calls" }) : busy);
    const t0 = Date.now(); ev = await turn("Prove it"); const e = ev.find((x) => x.type === "turn_error"), kept = JSON.stringify(t.omSession?.messages ?? []);
    ok(chats.length - from === 6 && Date.now() - t0 >= 640 && e?.code === "credit_busy" && /doesn't cover this request together with those still running/.test(e.message) && !/used up|out of credits/.test(e.message), "still held after about a minute (four waits: 5, 10, 20 and 30 seconds): the true reason", [chats.length - from, Date.now() - t0, e]);
    ok(/WORK-DONE/.test(kept) && !/"stopReason":"error"/.test(kept), "what it did till then stays with the chat", kept);
    answer = () => sse({ role: "assistant", content: "Proved." }, { end: "stop" }); await turn("Prove it"); ok(/WORK-DONE/.test(JSON.stringify(chats.at(-1).messages)) && chats.at(-1).messages.filter((m) => m.role === "tool").length === 1, "…and goes with the next try", chats.at(-1).messages);
    from = chats.length; answer = () => ({ ...busy, headers: { "retry-after": "1" } });
    const evs = [], h = om.turn("again", (d) => evs.push(d), "c"), t1 = Date.now(); while (!evs.some((x) => x.phase === "credit") && Date.now() - t1 < 5000) await new Promise((r) => setTimeout(r, 5)); const t2 = Date.now(); h.interrupt(); await h.done;
    ok(Date.now() - t2 < 500 && evs.at(-1).outcome === "interrupted" && chats.length - from === 1, "Stop ends the wait at once", [Date.now() - t2, evs.at(-1)]);
    from = chats.length; answer = () => ({ status: 402, body: { error: { code: 402, message: "Insufficient credits. Add more using https://openrouter.ai/settings/credits" } } });
    ev = await turn("again"); ok(chats.length - from === 1 && !ev.some((x) => x.phase === "credit") && ev.find((x) => x.type === "turn_error").code === "no_credits", "no credit at all: said at once, and that it's the account's", ev.find((x) => x.type === "turn_error"));
    // (said by its limit alone, whatever the status; and an endpoint of one's own that says as much isn't OpenRouter)
    process.env.SB_OPENMODEL_RETRY_MS = "10"; t.omSession = undefined;
    for (const status of [402, 403, 429]) {
      from = chats.length; answer = (n) => (n - from === 1 ? { status, body: { error: { code: status, message: "Provider budget", metadata: { limit_source: "openrouter_in_flight_budget" } } } } : sse({ role: "assistant", content: "It is 7." }, { end: "stop" }));
      ev = await turn("again"); ok(chats.length - from === 2 && ev.some((x) => x.phase === "credit") && words(ev, "text_delta") === "It is 7.", `credit held, said by HTTP ${status} and its limit: waited for`, [chats.length - from, ev.at(-1), ev.find((x) => x.type === "turn_error")]);
    }
    { const or = t.openModel; t.openModel = { provider: "endpoint", base: s.base, model: "m", name: "m", tools: false }; t.omSession = undefined;
      from = chats.length; answer = () => ({ status: 402, body: { error: { message: "Too many in-flight requests on your plan" } } });
      ev = await turn("again"); const e = ev.find((x) => x.type === "turn_error"); ok(chats.length - from === 1 && !ev.some((x) => x.phase === "credit") && e?.code !== "credit_busy" && /Too many in-flight requests on your plan/.test(e?.message) && !/OpenRouter/.test(e.message), "an endpoint of one's own: asked once, its own words, nothing of OpenRouter's credit", [chats.length - from, e]);
      from = chats.length; answer = () => ({ status: 402, body: { error: { message: "Insufficient credits on your plan" } } });
      ev = await turn("again"); const e2 = ev.find((x) => x.type === "turn_error"); ok(chats.length - from === 1 && e2?.code !== "credit_limit" && /Insufficient credits on your plan/.test(e2?.message) && !/OpenRouter/.test(e2.message), "…nor where it says its credits are used up", e2);
      for (const message of ["This request would exceed your available credits.", "Your account is out of credits: see https://openrouter.ai/settings/credits", "Key limit exceeded"]) {
        answer = () => ({ status: 402, body: { error: { message } } });
        ev = await turn("again"); const e3 = ev.find((x) => x.type === "turn_error"); ok(!/credit/.test(e3?.code) && e3?.message.includes(message), `…its error is none of OpenRouter's credit, whatever it says: ${message}`, e3); }
      t.openModel = or; t.omSession = undefined; }
    from = chats.length; answer = () => ({ status: 402, body: { error: { code: 402, message: "This request requires more credits, or fewer max_tokens. You requested up to 32000 tokens, but can only afford 12. To increase, visit https://openrouter.ai/settings/keys and raise the key's limit" } } });
    ev = await turn("again"); ok(/This key's credit limit is used up/.test(ev.find((x) => x.type === "turn_error")?.message) && ev.find((x) => x.type === "turn_error").code === "credit_limit", "the key's own limit, not the account's balance, where OpenRouter points to the keys", ev.find((x) => x.type === "turn_error"));
    // (which it is, only if OpenRouter says so: by its limit, its page, or in so many words. Else its own words)
    for (const [status, message, limit_source, code, raw, behind] of [[402, "Something", "openrouter_key_limit", "credit_limit"], [403, "Key limit exceeded (total limit)", "", "credit_limit"], [402, "Something", "openrouter_credits", "no_credits"],
      [402, "Insufficient credits", "", "credit"], [402, "Your account or API key has insufficient credits", "", "credit"], [402, "The credit limit is reached", "", "credit"], [402, "See https://openrouter.ai/settings/keys or https://openrouter.ai/settings/credits", "", "credit"],
      [402, "Provider returned error", "", "model", "Insufficient Balance"], [402, "Insufficient credits", "", "model", undefined, "P"], [403, "This model needs an account with credits", "", "model"],
      // (a key's limit that isn't money; the key's, said in so many words; one of the two, not which; a provider that says what we would)
      [403, "API key rate limit exceeded", "", "model"], [403, "API key token limit exceeded. See https://openrouter.ai/settings/keys", "", "model"], [402, "This API key has reached its credit limit.", "", "credit_limit"], [402, "Your account or API key credit limit was reached.", "", "credit"],
      [402, "Provider returned error", "", "model", "OpenRouter says: Please retry"], [402, "Provider returned error", "", "model", "This key's credit limit is used up: raise it on OpenRouter, or add a new key"],
      [403, "API key limit exceeded: 100 requests per minute", "", "model"], [403, "API key daily limit of 1000 tokens exceeded", "", "model"], [403, "API key daily limit exceeded: too many requests", "", "model"], [403, "Your account or API key credit limit was reached.", "", "credit"], [402, "Maximum in-flight requests exceeded", "", "model", undefined, "P"]]) {
      from = chats.length;
      answer = () => ({ status, body: { error: { code: status, message, metadata: { ...(limit_source ? { limit_source } : {}), ...(raw ? { raw, provider_name: "P" } : behind ? { provider_name: behind } : {}) } } } }); t.omSession = undefined;
      ev = await turn("again"); const e = ev.find((x) => x.type === "turn_error"); ok(e?.code === code && (code !== "credit" || e.message === `OpenRouter says: ${message}`) && (!raw || e.message.includes(raw)) && (behind !== "P" || chats.length - from === 1), `HTTP ${status} "${message}"${limit_source ? ` (${limit_source})` : ""}: ${code}`, e);
    }
    // (an error once the reply has begun, so inside HTTP 200: what had come stays, and it's told as before a reply)
    for (const [error, code] of [[{ code: 402, message: "Insufficient credits", metadata: { limit_source: "openrouter_credits" } }, "no_credits"], [{ code: 403, message: "Key limit exceeded (total limit). Manage it using https://openrouter.ai/settings/keys" }, "credit_limit"], [{ code: 402, message: "Insufficient credits for sk-or-v1-fakefakefakefakefake" }, "credit"],
      [{ code: 402, message: "This request would exceed your available credits given your current in-flight requests." }, "credit_busy"], [{ code: 502, message: "Provider disconnected" }, "model"], [{ code: 402, message: "Insufficient credits", metadata: { provider_name: "P" } }, "model"],
      [{ code: 402, message: "OpenRouter says: Please retry", metadata: { provider_name: "P" } }, "model"], [{ code: 402, message: "Maximum in-flight requests exceeded", metadata: { provider_name: "P" } }, "model"], [{ code: 403, message: "API key daily limit of 1000 tokens exceeded" }, "model"],
      [{ code: 403, message: "Your account or API key credit limit was reached." }, "credit"], [{ code: 401, message: "User not found." }, "key_refused"], [{ code: 401, message: "the key was refused (401)", metadata: { provider_name: "P" } }, "model"]]) {
      t.omSession = undefined; answer = () => { const x = sse({ role: "assistant", content: "Half of the" }); return { ...x, sse: x.sse.replace("data: [DONE]\n\n", `data: ${JSON.stringify({ id: "s", object: "chat.completion.chunk", model: "m", error, choices: [{ index: 0, delta: { content: "" }, finish_reason: "error" }] })}\n\n`) }; };
      ev = await turn("again"); const e = ev.find((x) => x.type === "turn_error"); ok(e?.code === code && words(ev, "text_delta") === "Half of the" && !/fakefake/.test(e.message), `in the middle of a reply, "${error.message.slice(0, 50)}": ${code}`, [e, words(ev, "text_delta")]);
    }
    t.omSession = undefined; answer = () => ({ status: 401, body: { error: { code: 401, message: "User not found." } } });
    ev = await turn("again"); ok(ev.find((x) => x.type === "turn_error")?.code === "key_refused", "a key that's refused has a code of its own", ev.find((x) => x.type === "turn_error"));
    // (told "in a moment" each time: the first time as it says, then no sooner than these)
    process.env.SB_OPENMODEL_RETRY_MS = "10"; t.omSession = undefined; from = chats.length; answer = () => ({ ...busy, headers: { "retry-after": "0.02" } });
    const t3 = Date.now(); ev = await turn("again"); ok(chats.length - from === 5 && Date.now() - t3 >= 600 && ev.some((x) => x.code === "credit_busy"), "told each time to try in a moment: the waits grow all the same", [chats.length - from, Date.now() - t3]);
    if (was === undefined) delete process.env.SB_OPENMODEL_RETRY_MS; else process.env.SB_OPENMODEL_RETRY_MS = was; t.omSession = undefined;
  }
  // (a model with a small context takes over a chat, or has talked long: it's given what it has room for. The stand-in counts
  //  tokens and keeps to them: a short word, a sign, or four letters of a longer one; and it says no more than max_tokens)
  {
    const { forgetLearned } = await import("./fit.ts");
    const was = t.entries.slice(), caps = t.openModel.caps, kept0 = t.omSession, pre0 = t.openModel.preamble;
    const count = (x) => (x.match(/[A-Za-z0-9]+|[^\sA-Za-z0-9]/g) ?? []).reduce((n, w) => n + Math.ceil(w.length / 4), 0);
    const inputOf = (b) => b.messages.reduce((n, m) => n + 4 + count(typeof m.content === "string" ? m.content : m.content.map((p) => p.text ?? "").join("")), 0) + count(JSON.stringify(b.tools ?? []));
    const small = (window, says = (n, max) => `This endpoint's maximum context length is ${window} tokens. However, you requested about ${n + max} tokens (${n} of text input, ${max} in the output).`) => () => {
      const b = chats.at(-1), n = inputOf(b);
      return n + (b.max_tokens ?? 0) > window ? { status: 400, body: { error: { code: 400, message: says(n, b.max_tokens) } } } : b.max_tokens < 1000 ? sse({ role: "assistant", content: "It" }, { end: "length" }) : sse({ role: "assistant", content: "It fits." }, { end: "stop" });
    };
    const talk = (q, a) => t.entries.push({ kind: "user", id: "uL", text: q, at: 1 }, { kind: "turn", turn_id: "TL", agent: "Claude", answers: "uL", state: "done", outcome: "completed", parts: [{ kind: "message", id: "mL", text: a, revision: 1 }], tools: {}, attention: {}, started: 1, finished: 2 });
    const mid = (n, w = "w ") => `QSTART ${w.repeat(n / 2 / w.length)} ALPHA ${w.repeat(n / 2 / w.length)} QEND`, answer1 = (n) => `ASTART ${"z ".repeat(n / 2)} ANSWEND`;
    const LONGER = /longer than this model has room for/, SMALL = /too small for this chat/;
    const ask = async (window, q, a, o = {}) => {
      forgetLearned(); t.omSession = undefined; t.openModel.caps = { ...caps, window: o.told ?? window }; if (o.preamble) t.openModel.preamble = o.preamble; else delete t.openModel.preamble;
      if (q) talk(q, a); answer = o.always ? () => ({ status: 400, body: { error: { code: 400, message: o.says() } } }) : small(window, o.says);
      const from = chats.length, e = await turn(o.text ?? "And now?", o.files ? withFiles : om), sent = JSON.stringify(chats.at(-1).messages), said = words(e, "text_delta");
      t.entries.splice(0, t.entries.length, ...was);
      return { fits: /It fits\./.test(said), sent, said, n: chats.length - from, max: chats.at(-1).max_tokens, error: e.find((x) => x.type === "turn_error")?.message, has: (...w) => w.every((x) => sent.includes(x)) };
    };
    const got = [];
    for (const [window, q, a] of [[8192, 60000, 400], [8192, 60000, 20000], [32768, 200000, 400], [131072, 200000, 400]]) {
      const r = await ask(window, mid(q), answer1(a));
      got.push([window, r.fits, r.max >= 1000, r.has("QSTART", "QEND", "ANSWEND", "And now?"), r.has("(its middle left out)"), LONGER.test(r.said)].join());
    }
    ok(got.join(" ") === "8192,true,true,true,true,true 8192,true,true,true,true,true 32768,true,true,true,true,true 131072,true,true,true,false,false", "a last question longer than the model has room for goes as how it begins and ends, which the chat says, with room for a real reply; whole where there's room", got);
    let x = await ask(16384, mid(30000, "word word "), answer1(5000));
    ok(x.fits && x.has("QSTART", "ALPHA", "QEND", "ANSWEND") && !LONGER.test(x.said), "a question there's room for keeps its middle: the answer after it is shortened first", [x.sent.length, x.said]);
    x = await ask(16384, mid(60000, "word word "), answer1(400), { preamble: `PRESTART ${"notes ".repeat(2500)} PREEND` });
    ok(x.fits && x.has("PRESTART", "PREEND", "QSTART", "QEND", "And now?") && x.max >= 1000, "a clone's summary counts: both have a part of the room", [x.sent.length, x.said, x.error]);
    { // (…and once it's in the model's own transcript, shortened too, it isn't given again)
      forgetLearned(); t.omSession = undefined; t.openModel.caps = { ...caps, window: 8192 }; t.openModel.preamble = `PRESTART ${"notes ".repeat(5000)} PREEND`; answer = small(8192);
      await turn("One"); const one = chats.at(-1).messages, e2 = await turn("Two"), two = JSON.stringify(chats.at(-1).messages);
      ok(JSON.stringify(one).includes("(its middle left out)") && JSON.stringify(one).includes("PREEND") && /It fits/.test(words(e2, "text_delta")) && two.split("PRESTART").length === 2 && two.includes("One") && two.includes("Two"), "a summary given shortened is given once", [JSON.stringify(one).length, two.length, two.split("PRESTART").length]);
    }
    { // (a clone's summary as the clone gets it: what was corrected in its last exchange is what the model must have. The first
      //  exchange: Monday, with a checklist of `n` items)
      const { clonePreamble } = await import("../chat-clone.ts");
      const line = (i) => `${i + 1}. Ask the person who brings item ${i + 1} whether it's ready, and write down what they say.\n`;
      const clone = (n, more = "") => clonePreamble({ entries: [["u1", "The meeting is on Monday. Make a checklist."], ["T1", `MONSTART\n${Array.from({ length: n }, (_, i) => line(i)).join("")}MONEND`], ["u2", "Correction, the meeting is now on Friday."], ["T2", `Noted: it's on Friday. ${more}FRIEND`]].map(([id, text], i) => (i % 2 ? { kind: "turn", turn_id: id, agent: "A", answers: `u${(i + 1) / 2}`, state: "done", outcome: "completed", parts: [{ kind: "message", id: `m${id}`, text, revision: 1 }], tools: {}, attention: {}, started: 1, finished: 2 } : { kind: "user", id, text, at: 1 })) }, 2);
      const text = "What day is the meeting? Reply with the day only.", LEFT = /Earlier messages were left out/, tools = t.openModel.tools;
      for (const [what, window, on, n, whole] of [["8,192 tokens, with tools", 8192, undefined, 70, true], ["4,096, without", 4096, false, 60, true], ["8,192, with tools, a longer checklist", 8192, undefined, 400, false], ["4,096, without, a longer one", 4096, false, 400, false]]) {
        t.openModel.tools = on;
        x = await ask(window, "", "", { preamble: clone(n), text, files: true });
        ok(x.fits && x.n <= 2 && (chats.at(-1).tools?.length ?? 0) > 5 === (on !== false) && x.has("You are a clone", "Correction, the meeting is now on Friday.", "FRIEND", text) && x.has("Monday", "MONSTART", "MONEND") === whole && x.has("(earlier parts left out)") === !whole && !x.has("Monday") === !whole && LEFT.test(x.said) === !whole && x.max >= 1000,
          `a clone of a chat that was corrected, ${what}: ${whole ? "all of it goes, as there's room" : "the newest exchange goes whole, the older one is left out, which the request and the chat say"}`, [x.n, x.sent.length, x.max, x.said, x.error, x.has("MONSTART"), x.has("Friday")]);
      }
      // (the newest alone has room only beside a short reply; and one longer than the context: how it begins and ends)
      t.openModel.tools = false;
      const longest = 3 * 3096;
      let edge;
      for (let n = 0; n < longest; n += 200) { const r = await ask(4096, "", "", { preamble: clone(5, "so ".repeat(Math.ceil(n / 3))), text }); if (r.has("Monday")) continue; edge = [r.fits, r.has("(its middle left out)"), r.has("now on Friday", "FRIEND"), r.max >= 1000]; if (edge.join() !== "true,false,true,true") break; if (r.max < 1200) break; }
      ok(edge?.join() === "true,false,true,true", "…its newest exchange goes whole while a reply of 1,000 tokens has room beside it", edge);
      x = await ask(4096, "", "", { preamble: clone(5, "so ".repeat(7000)), text });
      ok(x.fits && x.has("now on Friday", "(its middle left out)", "FRIEND") && !x.has("Monday") && LEFT.test(x.said) && x.max >= 1000, "…and one longer than the context as how it begins and how it ends", [x.sent.length, x.said, x.error]);
      t.openModel.tools = tools;
    }
    x = await ask(8192, mid(60000), answer1(400), { text: `NOWSTART ${"plain words here ".repeat(1200)} NOWEND` });
    ok(x.fits && x.has("NOWSTART", "NOWEND") && !x.has("QSTART") && /Earlier messages were left out/.test(x.said), "a long new message goes whole, and what was before it isn't sent, which the chat says", [x.sent.length, x.said, x.error]);
    x = await ask(4096, mid(20000), answer1(400), { told: 32768 });
    ok(x.fits && x.n <= 3 && x.has("QSTART", "QEND", "And now?") && x.max >= 1000, "a context smaller than the catalogue says: fitted to what the provider says", [x.n, x.max, x.said, x.error]);
    x = await ask(4096, mid(20000), answer1(400), { told: 32768, says: () => "maximum context length exceeded" });
    ok(x.fits && x.has("And now?") && x.max >= 1000, "…or, where it gives no figure, till it's taken", [x.n, x.max, x.said, x.error]);
    x = await ask(8192, "", "", { text: `NOW ${"w ".repeat(9000)}` });
    ok(!x.fits && x.error === "This model's context (8,192 tokens) is too small for this chat." && x.n <= 4, "a message alone too long for it: said plainly, after a few tries", [x.n, x.error, x.said]);
    // (a provider whose count of the same request grows each time: a few tries, no more)
    { let grows = 5000; x = await ask(8192, "", "", { text: "Hello", says: () => `This endpoint's maximum context length is 8192 tokens. However, you requested about 9000 tokens (${++grows} of text input, 4000 in the output).`, always: true });
      ok(!x.fits && x.n <= 8, "a provider that counts more each time: ended after a few tries", [x.n, x.error]); }
    // (what a step is said to have cost: by the pictures that went, not those there was no room for. The words "type":"image_url" in a message are words)
    {
      const usage = `data: ${JSON.stringify({ id: "s", object: "chat.completion.chunk", model: "m", choices: [], usage: { prompt_tokens: 50, completion_tokens: 2, total_tokens: 52 } })}\n\n`;
      answer = () => { const x = sse({ role: "assistant", content: "Seen." }, { end: "stop" }); return { ...x, sse: x.sse.replace("data: [DONE]", usage + "data: [DONE]") }; };
      const pic = (i, n) => [{ role: "user", content: [{ type: "text", text: `p${i} "type":"image_url" ${"x".repeat(n)}` }, { type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" }], timestamp: i }, { role: "assistant", content: [{ type: "text", text: `a${i}` }], api: "openai-completions", provider: "openrouter", model: "m", usage: usage0, stopReason: "stop", timestamp: i }];
      const got = [];
      for (const window of [8192, 1048576]) {
        const uses = [];
        await runFor(piOpenAI({ base: s.base, key: () => "k", model: "m", openrouter: true, sees: true, context: window, chat: `pics${window}` }), [...pic(1, 30000), ...pic(2, 100)], 5000, (u) => uses.push(u.pictures ?? 0));
        got.push([uses.join("+"), chats.at(-1).messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((c) => c.type === "image_url").length].join(" of "));
      }
      ok(got.join() === "1 of 1,2 of 2", "a step's pictures are counted as they were sent: not one that was left out", got);
    }
    // (its own transcript, longer than its context; and what is kept of a talk taken over is what was sent)
    const say1 = (i) => [{ role: "user", content: [{ type: "text", text: `q${i} ${"x".repeat(5000)}` }], timestamp: i }, { role: "assistant", content: [{ type: "text", text: `a${i}` }], api: "openai-completions", provider: "openrouter", model: row.id, usage: usage0, stopReason: "stop", timestamp: i }];
    delete t.openModel.preamble; forgetLearned(); t.openModel.caps = { ...caps, window: 8192 }; t.omSession = { model: `openrouter||${row.id}`, clears: 0, turns: [], messages: [1, 2, 3, 4, 5, 6, 7, 8].flatMap(say1) }; answer = small(8192);
    let e = await turn("And now?"), sent = JSON.stringify(chats.at(-1).messages);
    ok(/It fits\./.test(words(e, "text_delta")) && sent.includes("q8 ") && !sent.includes("q1 ") && chats.at(-1).max_tokens >= 1000 && t.omSession.messages.length >= 18, "a long talk with a model of a small context goes on: its oldest exchanges are left out of the request, not of the chat", [sent.length, words(e, "text_delta"), e.at(-1), t.omSession.messages.length]);
    t.omSession = undefined; talk(mid(60000), answer1(400)); await turn("And now?"); sent = JSON.stringify(t.omSession?.messages ?? "");
    ok(sent.includes("QSTART") && sent.length < 30000, "what's kept of a chat taken over is what was sent of it", sent.length);
    t.entries.splice(0, t.entries.length, ...was); t.openModel.caps = caps; t.omSession = kept0; if (pre0) t.openModel.preamble = pre0; forgetLearned();
  }
  // (credit for less than the longest reply)
  t.openModel = { provider: "openrouter", model: row.id, name: "Think", caps: row.caps, tools: false };
  let from = chats.length;
  answer = (n) => (n - from === 1 ? { status: 402, body: { error: { code: 402, message: "This request requires more credits, or fewer max_tokens. You requested up to 200000 tokens, but can only afford 61234. To increase, visit https://openrouter.ai/settings/credits" } } } : sse({ role: "assistant", content: "paid" }, { end: "stop" }));
  ev = await turn("again");
  ok(chats.slice(from).map((c) => c.max_tokens).join() === "65536,61234" && words(ev, "text_delta") === "paid", "credit for less than that: asked for what it pays for", chats.slice(from).map((c) => c.max_tokens));
  from = chats.length;
  answer = () => ({ status: 402, body: { error: { code: 402, message: "This request requires more credits, or fewer max_tokens. You requested up to 200000 tokens, but can only afford 12." } } });
  ev = await turn("again");
  ok(chats.length - from === 1 && ev.some((e) => e.code === "credit" && /^OpenRouter says: This request requires more credits.*can only afford 12\.$/.test(e.message)), "…for no reply at all: said at once, in its own words, for it doesn't say whose limit it is", ev.at(-2));
  // (a provider that takes less than the catalogue says; one that refuses whatever it's asked)
  from = chats.length;
  answer = () => (chats.at(-1).max_tokens > 20000 ? { status: 400, body: { error: { message: "max_tokens is too large: this model's maximum output is 16384" } } } : sse({ role: "assistant", content: "fits" }, { end: "stop" }));
  ev = await turn("again");
  ok(chats.slice(from).map((c) => c.max_tokens).join() === "65536,32000,16384" && words(ev, "text_delta") === "fits", "refused as too long: less, till it's taken", chats.slice(from).map((c) => c.max_tokens));
  // (the same, said inside "Provider returned error"; and credit and a short context one after the other, whichever first)
  const wrap = (text, status = 400) => ({ status, body: { error: { code: status, message: "Provider returned error", metadata: { provider_name: "P", raw: JSON.stringify({ error: { message: text } }) } } } });
  from = chats.length;
  answer = () => (chats.at(-1).max_tokens > 8192 ? wrap("max_tokens must be at most 8192") : sse({ role: "assistant", content: "fits" }, { end: "stop" }));
  ev = await turn("again");
  ok(chats.slice(from).map((c) => c.max_tokens).join() === "65536,32000,16384,8192" && words(ev, "text_delta") === "fits", "the provider's own words, inside OpenRouter's: read too", chats.slice(from).map((c) => c.max_tokens));
  const poor = (n) => ({ status: 402, body: { error: { code: 402, message: `This request requires more credits, or fewer max_tokens. You requested up to 1 tokens, but can only afford ${n}.` } } });
  from = chats.length;
  answer = () => (chats.at(-1).max_tokens > 50000 ? poor(50000) : chats.at(-1).max_tokens > 1500 ? { status: 400, body: { error: { message: "maximum context length exceeded" } } } : sse({ role: "assistant", content: "fits" }, { end: "stop" }));
  ev = await turn("again");
  ok(chats.slice(from).map((c) => c.max_tokens).join() === "65536,50000,32000,16384,8192,4096,2048,1024" && words(ev, "text_delta") === "fits", "credit for less, then a context for much less", chats.slice(from).map((c) => c.max_tokens));
  from = chats.length;
  answer = () => (chats.at(-1).max_tokens > 8192 ? wrap("max_tokens must be at most 8192") : chats.at(-1).max_tokens > 5000 ? poor(5000) : sse({ role: "assistant", content: "fits" }, { end: "stop" }));
  ev = await turn("again");
  ok(chats.at(-1).max_tokens === 5000 && words(ev, "text_delta") === "fits", "…and the other way round", chats.slice(from).map((c) => c.max_tokens));
  t.openModel.think = "none"; from = chats.length;
  answer = () => (chats.at(-1).max_tokens > 400 ? poor(400) : sse({ role: "assistant", content: "short" }, { end: "stop" }));
  ok(words(await turn("again"), "text_delta") === "short", "with no thinking, credit for a short reply is enough for one"); t.openModel.think = "high";
  from = chats.length;
  answer = () => ({ status: 400, body: { error: { message: "maximum context length exceeded" } } });
  ev = await turn("again");
  ok(chats.length - from <= 9 && ev.some((e) => e.type === "turn_error" && /context length/.test(e.message)), "refused whatever the length: a few tries, then its words", { n: chats.length - from, e: ev.at(-2) });
  // (a reply that ran out of room is said to have)
  answer = () => sse({ role: "assistant", content: "half a pro" }, { end: "length" });
  ok(/longest one reply may be/.test(words(await turn("again"), "text_delta")), "an answer that ended at its longest says so");
  answer = () => sse({ role: "assistant", reasoning: "on and on" }, { end: "length" });
  ok(/for thinking alone/.test(words(await turn("again"), "text_delta")), "…and one that was all thinking");
  from = chats.length;
  answer = () => (chats.length - from === 1 ? sse({ role: "assistant", reasoning: "on and on" }, { end: "length" }) : poor(12));
  ev = await turn("again");
  ok(chats.length - from === 1 && /for thinking alone/.test(words(ev, "text_delta")), "…with no second request, paid for, that would end the same way", chats.length - from);
  answer = () => sse({ role: "assistant", reasoning: "x".repeat(40000) }, { content: "done" }, { end: "stop" });
  ok(words(await turn("again"), "thinking_delta") === "x".repeat(40000), "all of it shown: nothing said of more");
  // (a very long answer that ended at its longest, and "go on": the question and the end of the answer go with it)
  t.entries = [{ kind: "user", id: "u1", text: "Prove it.", mode: "sent", time: 1 }, { kind: "turn", turn_id: "t1", state: "completed", outcome: "completed", here: true, answers: "u1", started: 1, tools: {}, attention: {}, parts: [{ kind: "message", id: "m", revision: 1, text: `${"Lemma. ".repeat(9145)}so finally QED-NEXT` }] }];
  delete t.omSession; answer = () => sse({ role: "assistant", content: "on it goes" }, { end: "stop" });
  await turn("go on");
  const went = JSON.stringify(chats.at(-1).messages); ok(/Prove it\./.test(went) && /QED-NEXT/.test(went) && went.length < 40000, "asked to go on after a very long answer: it has the question and how the answer ended", went.slice(0, 500));
  // (what fits goes whole: a pasted question of ordinary length, changed to another model; and what doesn't keeps how both begin and end)
  const lastWent = async (question, reply) => {
    t.entries = [{ kind: "user", id: "u1", text: question, mode: "sent", time: 1 }, { kind: "turn", turn_id: "t1", state: "completed", outcome: "completed", here: true, answers: "u1", started: 1, tools: {}, attention: {}, parts: [{ kind: "message", id: "m", revision: 1, text: reply }] }];
    delete t.omSession; answer = () => sse({ role: "assistant", content: "yes" }, { end: "stop" }); await turn("Are you sure?");
    return JSON.stringify(chats.at(-1).messages.filter((m) => m.role !== "system"));
  };
  const readings = Array.from({ length: 400 }, (_, i) => `r${i}=${(i * 37) % 1000}`), pasted = `Here are my readings:\n${readings.join(", ")}\nWhich of them is the largest, and use only the first 200.`;
  const whole = await lastWent(pasted, "It is r27."); ok(pasted.length > 3500 && readings.every((x) => whole.includes(x)) && /use only the first 200\./.test(whole) && /It is r27\./.test(whole) && !/left out/.test(whole), "another model gets a pasted question whole: every reading and its last sentence", [pasted.length, whole.slice(-300)]);
  const near = await lastWent(`BEGIN ${"q".repeat(7900)} ASKED-END`, `ANSWER-BEGIN ${"a".repeat(7900)} ANSWER-END`); ok(/BEGIN q/.test(near) && /ASKED-END/.test(near) && /ANSWER-BEGIN/.test(near) && /ANSWER-END/.test(near) && !/left out/.test(near), "a conversation just under the budget: whole", near.length);
  const past = await lastWent(`BEGIN ${"q".repeat(7900)} ASKED-END`, `ANSWER-BEGIN ${"a".repeat(8100)} ANSWER-END`); ok(past.includes(`BEGIN ${"q".repeat(7900)} ASKED-END`) && !/ANSWER-BEGIN/.test(past) && past.includes(`${"a".repeat(7800)} ANSWER-END`), "just over it: the question whole, the answer without its first words", past.length);
  const over = await lastWent(`BEGIN ${"q".repeat(20000)} use only the first 200.`, `ANSWER-BEGIN ${"\\alpha\n".repeat(5000)} QED-END`); ok(over.includes(`BEGIN ${"q".repeat(20000)} use only the first 200.`) && /QED-END/.test(over) && !/ANSWER-BEGIN/.test(over) && over.length < 40000, "the last question is never shortened, however long; its answer is", [over.length, over.slice(-300)]);
  {
    const talk = (asked, said, n = 4) => { t.entries = Array.from({ length: n }, (_, i) => [{ kind: "user", id: `u${i}`, text: `Q${i}-BEGIN ${"q".repeat(asked)} Q${i}-END`, mode: "sent", time: 1 }, { kind: "turn", turn_id: `t${i}`, state: "completed", outcome: "completed", here: true, answers: `u${i}`, started: 1, tools: {}, attention: {}, parts: [{ kind: "message", id: "m", revision: 1, text: `A${i}-BEGIN ${"a".repeat(said)} A${i}-END` }] }]).flat(); delete t.omSession; };
    const has = async () => { answer = () => sse({ role: "assistant", content: "yes" }, { end: "stop" }); await turn("Are you sure?"); const w = JSON.stringify(chats.at(-1).messages.filter((m) => m.role !== "system")); return Object.fromEntries(["Q", "A"].map((k) => [k, [0, 1, 2, 3].map((i) => (w.includes(`${k}${i}-BEGIN`) ? "b" : "") + (w.includes(`${k}${i}-END`) ? "e" : "")).join()])); };
    talk(1000, 2700); const under = await has(); talk(1000, 3200); const some = await has(); talk(3000, 3200); const most = await has();
    ok(JSON.stringify([under, some, most]) === JSON.stringify([{ Q: "be,be,be,be", A: "be,be,be,be" }, { Q: "be,be,be,be", A: "e,be,be,be" }, { Q: "be,be,be,be", A: "e,e,e,be" }]), "several exchanges: whole while they fit, then the oldest answers are shortened first", [under, some, most]);
    talk(4200, 3000); const asks = await has(), w = JSON.stringify(chats.at(-1).messages); ok(asks.Q === "be,be,be,be" && asks.A === "e,e,e,be" && /Q0-BEGIN q+\\n\(its middle left out\)\\nq+ Q0-END/.test(w) && w.includes(`Q3-BEGIN ${"q".repeat(4200)} Q3-END`), "…then the older questions; the last one is whole", [asks]);
  }
  const alone = await lastWent("Prove it for n = 7.", `${"\\alpha\n".repeat(5000)} QED-END`); ok(/Prove it for n = 7\./.test(alone) && /QED-END/.test(alone), "a short question with a very long answer: whole", alone.slice(0, 300)); t.entries = [];
  answer = () => sse({ role: "assistant", reasoning: "x".repeat(50000) }, { content: "done" }, { end: "stop" });
  const long = words(await turn("again"), "thinking_delta");
  ok(long.length < 40200 && /no more of it is shown/.test(long), "very long thinking is shown up to a bound", long.length);
  s.close(); fresh();
}

// ---- a JSON backend's charge survives the trip through Pi, including an explicit zero
for (const cost of [0.02, 0]) {
  const used = [];
  const backend = { label: "test", async chat() { return { content: JSON.stringify({ thought: "", tool: "final", args: { answer: "ok" } }), usage: { prompt_tokens: 10, completion_tokens: 1, cost } }; } };
  const r = await runFor(piOverBackend(backend, "m"), [], 3000, (u) => used.push(u));
  ok(r.answer === "ok" && r.cost === cost && r.steps[0]?.usage?.cost === cost && used[0]?.cost_usd === cost, `a backend's $${cost} charge reaches the run, the step and the meter`, { steps: r.steps, used });
}

// ---- a search belongs to the request that made it, even if the model needs another request to answer
{
  const used = [];
  const s = await stand((n) => {
    const chunk = (delta, finish_reason, usage) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason }], usage })}\n\n`;
    const usage = { prompt_tokens: 1000, completion_tokens: 100, ...(n === 1 ? { server_tool_use_details: { web_search_requests: 2 } } : { cost: 0.001 }) };
    return { status: 200, sse: chunk({ role: "assistant", content: n === 1 ? "" : "ok" }, null) + chunk({}, "stop", usage) + "data: [DONE]\n\n" };
  });
  const spec = piOpenAI({ base: s.base, key: () => "sk-test", model: "m", openrouter: true, web: () => true });
  const r = await runFor(spec, [], 3000, (u) => used.push(u));
  ok(r.answer === "ok" && used.length === 2 && used[0].searches === 2 && used[0].cost_usd === undefined && used[1].searches === undefined && used[1].cost_usd === 0.001, "two searches in the first request, none in the next", used);
  s.close();
}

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
  const { thinking } = await import("../../workspace/agent-chat/kept-chat.ts"), given = JSON.stringify({ model: "m-thinking", reasoning: { effort: "high" }, messages: [{ role: "user", content: "the word reasoning stays" }, { role: "assistant", content: "x", reasoning: "t", reasoning_content: "t", reasoning_details: [] }, { role: "user", content: "q" }, { role: "assistant", content: "y", reasoning: "u" }] });
  const known = {}, one = thinking(given, known, (m) => m.role === "user"), left = [], now = () => { const b = JSON.parse(one.body()); return [b.reasoning ? "S" : "-", ...b.messages.map((m) => ("reasoning" in m ? "T" : "-"))].join(""); };
  left.push(now()); for (let i = 0; i < 9 && one.refused(400, { error: "messages: reasoning_content" }); i++) left.push(now());
  ok(one.body() !== given && left.join(" ") === "S-T-T S---T S---- --T-T ----T -----", "refused again and again: earlier thoughts go, then all; then the setting, with the thoughts sent again; then those too, and no more", left);
  // (a provider that takes the setting, and refuses only what was thought, in words that could mean either)
  for (const [say, thinksOnly] of [["Unknown field 'reasoning' on assistant", 1], ["Unknown field 'reasoning'", 1], ["reasoning effort is not supported", 0]]) {
    const kept = {}, tries = [], turn = () => { const x = thinking(given, kept, (m) => m.role === "user"); let n = 0; for (;;) { const q = JSON.parse(x.body()); n++; if (!(thinksOnly ? q.messages.some((m) => "reasoning" in m) : q.reasoning)) { x.taken(); tries.push(n); return q; } if (n > 9 || !x.refused(400, { error: { message: say } })) return null; } };
    const got = [turn(), turn()];
    ok(got.every((q) => q && !!q.reasoning === !!thinksOnly && q.messages.some((m) => "reasoning" in m) === !thinksOnly) && tries[1] === 1, thinksOnly ? `"${say}", for what was thought alone: the setting the person chose is sent, now and in the next message` : `"${say}": the setting goes, what was thought stays`, [got, tries]);
  }
  ok(thinking(given, {}, () => false).body() === given && !thinking(given, {}, () => false).refused(400, { error: "m-thinking: bad schema", detail: [{ loc: ["tools"], msg: "bad", input: { reasoning: 1 } }] }) && ![401, 402, 408, 429, 500].some((x) => thinking(given, {}, () => false).refused(x, "reasoning")), "nothing goes for a model's name, for the request repeated in the answer, nor for a key, credit or a wait")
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

// ---- what goes of a transcript that's too long, in order
{
  const { sessionMax } = await import("./pi-harness.ts");
  ok([undefined, 8192, 40000].every((w) => sessionMax(w) === 60_000) && sessionMax(128_000) === 192_000 && sessionMax(2e6) === 400_000, "how much of a chat is kept for its next message goes by the model's context");
  const u = (x) => ({ role: "user", content: [{ type: "text", text: x }] }), th = (n) => ({ type: "thinking", thinking: `T${n} ${"t".repeat(400)}` }), call = (n, name = "run_python", args = {}) => ({ role: "assistant", content: [th(n), { type: "toolCall", id: `c${n}`, name, arguments: args }] }), res = (n, size = 4000) => ({ role: "toolResult", toolCallId: `c${n}`, content: [{ type: "text", text: `R${n} ${"r".repeat(size)} E${n}` }] }), say = (x) => ({ role: "assistant", content: [{ type: "text", text: x }] });
  const s = [u("Q1"), call(1), res(1), say("A1"), u("Q2"), call(2), res(2), say("A2"), u("Q3"), call(3), res(3), say("A3")], len = JSON.stringify(s).length;
  const at = (n) => { const r = trimSession(s, n), j = JSON.stringify(r); return [`Q${r.filter((m) => m.role === "user").length}`, `T${(j.match(/"thinking"/g) ?? []).length / 2}`, ...[1, 2, 3].map((i) => (!j.includes(`R${i} `) ? "-" : j.includes("r".repeat(4000) + ` E${i}`) ? "whole" : "short"))].join(" "); };
  const got = [len, len - 1, 11_000, 5_000].map(at);
  ok(trimSession(s, len) === s && got.join("|") === "Q3 T3 whole whole whole|Q3 T0 whole whole whole|Q2 T0 - whole whole|Q1 T0 - - whole", "what fits is kept as it is, the very same; else the thoughts go, all of them; then whole exchanges, the oldest first", got);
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
  fresh(); setKey("https://other.example.net/v1", OTHER, true); setKey(s.base, FAKE, false);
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
  fresh(); localStorage.setItem("sb-open-model-openrouter", s.base); setKey("openrouter", FAKE, true);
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
  fresh(); localStorage.setItem("sb-open-model-openrouter", s.base); setKey("openrouter", FAKE, true);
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
  fresh(); localStorage.setItem("sb-open-model-openrouter", s.base); setKey("openrouter", FAKE, true);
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
  // (an older version's: how many times it the newer one costs, of the prices shown beside it)
  const of = (v, i, o, think) => ({ id: `made/thing-${v}`, name: `Made: Thing ${v}`, context: 200000, inPerM: i, outPerM: o, tools: true, open: true, caps: capsOf({ supported_parameters: think ? ["tools", "reasoning"] : ["tools"], ...(think ? { reasoning: { mandatory: true, supported_efforts: ["high"] } } : {}) }), raw: { id: `made/thing-${v}`, name: `Made: Thing ${v}`, created: 1760000000 + Number(v) * 1e6, context_length: 200000, pricing: { prompt: String(i / 1e6), completion: String(o / 1e6) }, supported_parameters: ["tools"], is_open_weight: true, endpoints: ["/api/v1/chat/completions"], architecture: { output_modalities: ["text"] } } });
  const older = bestRows([of("1", 0.1, 1, true), of("2", 0.4, 4, false)]).flatMap((x) => [x, ...x.more]).find((x) => /× the price/.test(x.why))?.why ?? "";
  ok(/, 1\.6× the price/.test(older), "the newer one's price beside an older one's: of the figures shown", older);
  ok(row === "$0.011" && said.length > 0 && said.every((x) => x === row), "$1 per million tokens in and out: the row and its tooltip both say $0.011 a step", { row, why });
}

// ---- a kept key of any length is scrubbed (a short one as its exact text, never inside a longer word); a key under 8
//      characters is never kept, nor one planted in storage ever sent
{
  const said = scrubSecrets("refused: key k3y9Z (Authorization k3y9Z) — ak3y9Zb stays", ["k3y9Z"]);
  ok(!/(^|[^A-Za-z0-9])k3y9Z([^A-Za-z0-9]|$)/.test(said) && /ak3y9Zb/.test(said), "a 5-character key: scrubbed as its exact text", said);
  fresh();
  setKey("http://10.0.0.9/v1", "k3y9Z", false); setKey("http://10.0.0.8/v1", "k3y9Z", true);
  localStorage.setItem("sb-open-model-keys-v2", JSON.stringify({ "": { "http://10.0.0.7/v1": "abc12" } }));
  ok(keyFor("http://10.0.0.9/v1") === "" && keyFor("http://10.0.0.8/v1") === "" && keyFor("http://10.0.0.7/v1") === "", "a key under 8 characters: never kept (in the tab or the browser), and one planted in storage never used", [keyFor("http://10.0.0.9/v1"), keyFor("http://10.0.0.8/v1"), keyFor("http://10.0.0.7/v1")]);
}

// ---- your own endpoint: no key sends no Authorization header; a short placeholder key ("ollama") only for one on this
//      computer (localhost, 127.0.0.1, ::1), and then only for this tab, never remembered
{
  const sse = `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\ndata: [DONE]\n\n`;
  const s = await stand(() => ({ status: 200, sse }));
  fresh();
  const t = { id: "e", title: "x", entries: [], artifacts: [], applied_seq: 0, openModel: { provider: "endpoint", base: s.base, model: "m", name: "m" } };
  const om = openModels({ thread: (id) => (id === "e" ? t : undefined), save() {} });
  await om.turn("hi", () => {}, "e").done;
  ok(s.n >= 1 && s.auths.every((a) => a === ""), "your endpoint with no key: no Authorization header at all", s.auths);
  const n0 = s.n;
  const kept = setKey(s.base, "ollama", true);
  await om.turn("again", () => {}, "e").done;
  ok(kept && keyFor(s.base) === "ollama" && !(localStorage.getItem("sb-open-model-keys-v2") ?? "").includes("ollama") && s.auths.slice(n0).every((a) => a === "Bearer ollama"), "a short key for an endpoint on this computer: used, for this tab only (never remembered)", { kept, auths: s.auths.slice(n0), stored: localStorage.getItem("sb-open-model-keys-v2") });
  const far = ["https://api.example.com/v1", "http://10.0.0.6/v1", "openrouter"].map((slot) => [setKey(slot, "local", false), keyFor(slot)]);
  ok(far.every(([k, v]) => k === false && v === ""), "…and refused for any other endpoint, and for OpenRouter", far);
  for (const h of ["http://localhost:8080/v1", "http://[::1]:8080/v1"]) ok(setKey(h, "local", true) && keyFor(h) === "local" && !(localStorage.getItem("sb-open-model-keys-v2") ?? "").includes('"local"'), `a short key for ${h}: kept for this tab only`);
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
  fresh();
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
  fresh();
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
