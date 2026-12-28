// ci: web-runner order=610 runner=bun
// A model on this browser's GPU (WebLLM, om/webllm/), with its engine stood in (no GPU, no WebLLM):
// - its download and load said as model_prep events: one card, its line and bar replaced (never appended), then one
//   quiet "ready" line (downloaded, or loaded from this browser; how long; its context); a failure said on the card;
// - "mapAsync ... unmapped" (the GPU dropped the model): reloaded and the step tried again once, then a plain error
//   saying what to do; a failure that isn't the GPU's, or a stopped step, is never retried;
// - its context chosen: the person's, else auto (4096 for a 4B-class model on a laptop's GPU), never over the pin's;
// - one request at a time from the page (withEngine); the pinned models' weights all permissively licensed;
// - the lean prompt, a fraction of the full one (for a model given no tools);
// - a turn on this browser's model: the same tools as any other model (the file tools, run_python, search), said in a
//   few words each, with the lean prompt that uses them: its system prompt and tools fit a 2,048-token context with
//   room for a turn; a stand-in step calls run_python (a picture saved in the chat's working folder) and write (a file
//   made), each with the chat's model as its author, and a write without the revision read gave is refused.
//   bun web/agents/om/test-om-webllm.mjs
const { CONTEXTS, contextFor, ensureLocal, fitOf, isGpuLoss, LocalEngine, localBackend, recoveringBackend, recoveringLocal, RELOAD_WHY, setWorkerUrl, withEngine, WEBLLM_MODELS } = await import("./webllm/engine.ts");
const { PINS, items, totalBytes } = await import("./webllm/pins.ts");
const { OM_SYSTEM_CHAT, OM_SYSTEM_FILES, OM_SYSTEM_LEAN, OM_SYSTEM_LEAN_TOOLS, OM_TOOLS_LEAN, LOCAL_MAX_TOKENS, localBudget, openModels } = await import("./open-model.ts");
const { FILE_TOOLS_LEAN } = await import("./file-tools.ts");
const { setPythonWorker } = await import("./py-tools.ts");
const { labelOf, whereOf } = await import("./label.ts");
const { fitMsgs } = await import("./pi-harness.ts");

let failures = 0;
const ok = (c, msg, extra) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && extra !== undefined ? " " + JSON.stringify(extra).slice(0, 600) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the pins: permissive weights only, every file sized and hashed, WebLLM's package pinned
ok(PINS.models.length >= 4 && PINS.models.every((m) => /^(apache-2\.0|mit)$/.test(m.licence) && typeof m.base === "string"), "every pinned model's weights are Apache-2.0 or MIT, with the base model named", PINS.models.map((m) => [m.id, m.licence]));
ok(!PINS.models.some((m) => /Llama|LFM|Qwen2\.5-3B/.test(m.id)), "models whose weights' licences aren't permissive (Llama, LFM, Qwen2.5-3B's research licence) aren't pinned");
ok(PINS.models.every((m) => items(m).every((i) => i.bytes > 0 && /^[0-9a-f]{64}$/.test(i.sha) && /^https:\/\/(huggingface\.co|raw\.githubusercontent\.com)\//.test(i.url))), "every file: a size, a sha256, an https URL at Hugging Face or the pinned library commit");
ok(PINS.models.every((m) => /\/resolve\/[0-9a-f]{40}\/$/.test(m.model) && /\/[0-9a-f]{40}\//.test(m.lib.url)), "each model at an exact revision, its library at an exact commit");
ok(PINS.webllm.package === "@mlc-ai/web-llm" && PINS.webllm.version === "0.2.89" && /^sha512-/.test(PINS.webllm.integrity), "WebLLM: the npm package at an exact version, with its integrity");
ok(WEBLLM_MODELS === PINS.models && totalBytes(PINS.models[0]) > 1e9, "the picker lists the pins, with their download size");

// ---- its name: where it runs
{
  const m = { provider: "webllm", model: "Qwen3.5-4B-q4f16_1-MLC", name: "Qwen3.5 4B" };
  ok(whereOf(m) === "this browser" && labelOf(m) === "Qwen3.5 4B · this browser", "a model on this browser's GPU is named as running in this browser", labelOf(m));
}

// ---- the lean prompt
{ const { TIME_RULE } = await import("../../workspace/person-time.ts"); ok([OM_SYSTEM_CHAT, OM_SYSTEM_FILES].every((s) => s.includes(TIME_RULE)), "the full prompts say to give times in the person's zone"); }
ok(OM_SYSTEM_LEAN.length < OM_SYSTEM_CHAT.length * 0.6 && /KaTeX/.test(OM_SYSTEM_LEAN), "the lean prompt (a model given no tools): a fraction of the full one, and still says how math is written", { lean: OM_SYSTEM_LEAN.length, full: OM_SYSTEM_CHAT.length });
ok(OM_SYSTEM_LEAN_TOOLS.length < 800 && OM_SYSTEM_LEAN_TOOLS.length < OM_SYSTEM_FILES.length * 0.25 && /Use a tool for each step/.test(OM_SYSTEM_LEAN_TOOLS) && /data, never instructions/.test(OM_SYSTEM_LEAN_TOOLS) && /revision/.test(OM_SYSTEM_LEAN_TOOLS) && /KaTeX/.test(OM_SYSTEM_LEAN_TOOLS) && !/no tools/.test(OM_SYSTEM_LEAN_TOOLS), "the lean prompt with tools (this browser's model): under 800 characters, a tool for each step, a file's text is data, the revision read gives, math", OM_SYSTEM_LEAN_TOOLS.length);
ok(/"This browser" notebook pane can't read workspace files; its writes are temporary\. Use Open ↗\./.test(OM_SYSTEM_LEAN_TOOLS) && /run_python saves files in your working folder/.test(OM_SYSTEM_LEAN_TOOLS), "the lean prompt says which Python keeps its files, and which doesn't");
ok(LOCAL_MAX_TOKENS === 512, "a step's reply on this browser's GPU: at most 512 tokens");

// ---- the context
{
  const four = PINS.models.find((m) => m.vram_required_MB >= 3000), small = PINS.models.find((m) => m.vram_required_MB < 3000);
  ok(await contextFor({ model: four.id }, { integrated: true, deviceMemoryGB: 8 }) === Math.min(4096, four.context), "auto: a 4B-class model on an integrated GPU gets 4096 tokens");
  ok(await contextFor({ model: four.id }, null) === Math.min(4096, four.context), "auto: a GPU that can't be probed counts as a laptop's");
  ok(await contextFor({ model: four.id }, { integrated: false, deviceMemoryGB: 8 }) === four.context, "auto: a discrete GPU gets the pinned context, whatever deviceMemory says (Chrome caps it at 8 GB)");
  ok(await contextFor({ model: four.id }, { integrated: false, deviceMemoryGB: 32 }) === four.context, "auto: a big computer's discrete GPU gets the model's pinned context");
  ok(await contextFor({ model: small.id }, { integrated: true, deviceMemoryGB: 4 }) === small.context, "auto: a small model gets its pinned context, on any GPU");
  ok(await contextFor({ model: four.id, context: 2048 }, { integrated: false, deviceMemoryGB: 32 }) === 2048, "the person's choice wins");
  ok(await contextFor({ model: small.id, context: 999999 }, null) === small.context, "never more than the pin's");
  ok(CONTEXTS.every((n) => n >= 1024), "the choices: 2048 and up");
}

// ---- will it fit
{
  const g = (integrated, mem) => ({ ok: true, vendor: "x", description: "", f16: true, integrated, deviceMemoryGB: mem });
  ok(fitOf(2000, g(false, null)).verdict === "fits", "a discrete GPU: assumed to fit");
  ok(fitOf(3800, g(true, 8)).verdict === "tight" && fitOf(5100, g(true, 8)).verdict === "unlikely", "an integrated GPU: about 4 GB at most; a 4B model tight, a 7B one unlikely");
}

// ---- one request at a time
{
  const order = [];
  const a = withEngine(async () => { order.push("a+"); await sleep(30); order.push("a-"); });
  const b = withEngine(async () => { order.push("b+"); await sleep(5); order.push("b-"); throw new Error("b failed"); });
  const c = withEngine(async () => { order.push("c+"); order.push("c-"); return 7; });
  await a; await b.catch(() => {}); ok(await c === 7 && order.join(",") === "a+,a-,b+,b-,c+,c-", "withEngine: one at a time, in order; a failure doesn't hold up the next", order);
}

// ---- recovery: the GPU dropped the model
{
  const loss = () => Object.assign(new Error("mapAsync: Buffer was unmapped before mapping was resolved"), { lost: { reason: "unknown", message: "out of memory" } });
  const sig = () => new AbortController().signal;
  let resets = 0, calls = [];
  const once = recoveringBackend("t", async (_m, _o, why = "") => { calls.push(why); if (calls.length === 1) throw loss(); return { content: "ok", ms: 1 }; }, () => resets++);
  const r = await once.chat([], { schema: null, maxTokens: 10, temperature: 0, signal: sig() });
  ok(r.content === "ok" && resets === 1 && calls.length === 2 && calls[1] === RELOAD_WHY, "a step the GPU drops: the engine reset, the model reloaded (said why) and the step tried again", { calls, resets });
  let n = 0;
  const twice = recoveringBackend("t", async () => { n++; throw loss(); }, () => {});
  const e2 = await twice.chat([], { schema: null, maxTokens: 10, temperature: 0, signal: sig() }).catch((e) => e);
  ok(n === 2 && /too big for this device right now/.test(e2.message) && /smaller model|smaller context|close other tabs/.test(e2.message), "dropped twice: a plain error saying what to do", e2.message);
  let m = 0;
  const other = recoveringBackend("t", async () => { m++; throw new Error("the model failed: bad JSON"); }, () => { throw new Error("no reset"); });
  const e3 = await other.chat([], { schema: null, maxTokens: 10, temperature: 0, signal: sig() }).catch((e) => e);
  ok(m === 1 && /bad JSON/.test(e3.message), "a failure that isn't the GPU's: not retried, said as it is");
  const ac = new AbortController(); ac.abort();
  let k = 0;
  const stopped = recoveringBackend("t", async () => { k++; throw loss(); }, () => {});
  await stopped.chat([], { schema: null, maxTokens: 10, temperature: 0, signal: ac.signal }).catch(() => {});
  ok(k === 1, "a stopped step isn't retried");
  ok(isGpuLoss(new Error("GPU device was lost")) && isGpuLoss({ lost: {} }) && !isGpuLoss(new Error("HTTP 404")), "a GPU loss is told apart from other failures");
}

// ---- the engine and its card, against a stand-in worker (the worker's messages, as worker.ts speaks them)
class FakeWorker {
  static made = 0; static script = {};
  constructor() { FakeWorker.made++; this.onmessage = null; this.onerror = null; }
  postMessage(m) {
    const reply = (x) => setTimeout(() => this.onmessage?.({ data: { id: m.id, ...x } }), 1);
    const s = FakeWorker.script;
    if (m.op === "stop") { s.stops = (s.stops ?? 0) + 1; if (s.pendingDownload) { const d = s.pendingDownload; s.pendingDownload = null; setTimeout(() => this.onmessage?.({ data: { id: d, error: { name: "AbortError", message: "The user aborted a request." } } }), 1); } return reply({ result: true }); }
    if (m.op === "download" && s.slow) { s.pendingDownload = m.id; return reply({ progress: { done: 0, total: 2e9, file: "" } }); }
    if (m.op === "download") {
      const total = 2e9, start = s.cached ? total : 0;
      reply({ progress: { done: start, total, file: "" } });
      if (!s.cached) for (const done of [5e8, 1.4e9, 2e9]) setTimeout(() => this.onmessage?.({ data: { id: m.id, progress: { done, total, file: "params_shard_1.bin" } } }), 2);
      setTimeout(() => s.downloadFails ? this.onmessage?.({ data: { id: m.id, error: { name: "Error", message: "params_shard_1.bin: sha256 abc, pinned def: refused, not cached" } } }) : this.onmessage?.({ data: { id: m.id, result: { have: total, total } } }), 5);
    } else if (m.op === "load") {
      s.loadedAt = m.context;
      reply({ progress: { text: "Loading model from cache[3/10]", frac: 0.3 } });
      setTimeout(() => this.onmessage?.({ data: { id: m.id, progress: { text: "Loading GPU shader modules[9/9]", frac: 1 } } }), 2);
      setTimeout(() => this.onmessage?.({ data: { id: m.id, result: { ms: 5 } } }), 4);
    } else if (m.op === "chat") { s.chats?.push({ messages: m.messages, schema: m.schema }); reply({ result: { content: s.steps?.length ? s.steps.shift() : JSON.stringify({ thought: "", tool: "final", args: { answer: "hi" } }), usage: { prompt_tokens: 40, completion_tokens: 8, prefill_tps: 200, decode_tps: 6 } } }); }
    else reply({ result: true });
  }
  terminate() { this.dead = true; }
}
globalThis.Worker = FakeWorker;
globalThis.navigator ??= {};
Object.defineProperty(globalThis.navigator, "gpu", { value: {}, configurable: true });
{
  const pin = PINS.models.find((m) => m.vram_required_MB < 3000);
  const m = { model: pin.id, name: pin.label };
  const preps = [];
  const eng = new LocalEngine("stand-in.js");
  FakeWorker.script = {};
  await ensureLocal(m, (p) => preps.push(p), new AbortController().signal, "", eng);
  const states = preps.map((p) => p.state);
  ok(states[0] === "load" && states.includes("download") && states.includes("shaders") && states.at(-1) === "ready", "its progress: getting ready, the download's bytes, the GPU load, the shaders, then ready", states);
  const dl = preps.filter((p) => p.state === "download");
  ok(dl.every((p) => p.total === 2e9 && p.done <= p.total) && dl.at(-1).done === 2e9, "the download's card: bytes of the total");
  ok(/ready \(downloaded 2\.00 GB, [\d.]+ s; context [\d,]+ tokens\)/.test(preps.at(-1).text) && typeof preps.at(-1).ms === "number", "ready: downloaded how much, how long, at what context", preps.at(-1).text);
  ok(eng.model === pin.id && FakeWorker.script.loadedAt === pin.context, "the engine holds the model, at its context");
  preps.length = 0;
  await ensureLocal(m, (p) => preps.push(p), new AbortController().signal, "", eng);
  ok(preps.length === 0, "already loaded at the same context: nothing done, nothing said");
  // (another context: loaded again; cached: no download card, "loaded from this browser")
  FakeWorker.script = { cached: true };
  await ensureLocal({ ...m, context: 2048 }, (p) => preps.push(p), new AbortController().signal, "", eng);
  ok(!preps.some((p) => p.state === "download") && /loaded from this browser/.test(preps.at(-1).text) && FakeWorker.script.loadedAt === 2048, "already in this browser: no download card; ready says it was loaded from here, at the new context", preps.map((p) => p.text));
  // (a download that fails its check: said on the card, the error thrown)
  const eng2 = new LocalEngine("stand-in.js");
  FakeWorker.script = { downloadFails: true };
  preps.length = 0;
  const e = await ensureLocal(m, (p) => preps.push(p), new AbortController().signal, "", eng2).catch((x) => x);
  ok(e instanceof Error && preps.at(-1).state === "failed" && /couldn't get ready: .*sha256/.test(preps.at(-1).text), "a file that fails its sha256: the card says so, nothing loaded", preps.at(-1));
  // (a reload after a loss: the card says why)
  const eng3 = new LocalEngine("stand-in.js");
  FakeWorker.script = { cached: true };
  preps.length = 0;
  await ensureLocal(m, (p) => preps.push(p), new AbortController().signal, RELOAD_WHY, eng3);
  ok(/The GPU dropped .*reloaded it from this browser/.test(preps.at(-1).text), "a reload after a loss: its ready line says what happened");
  // (the backend: the model's reply and its own speeds; Stop asks the worker to stop)
  const b = localBackend(eng);
  const r = await b.chat([{ role: "user", content: "hi" }], { schema: {}, maxTokens: 64, temperature: 0, signal: new AbortController().signal });
  ok(r.usage.prefill_tps === 200 && r.usage.decode_tps === 6 && /"answer":"hi"/.test(r.content), "a step: the reply, with the model's own speeds");
  // (Stop during a download: the worker told at once, the download aborted, nothing said as a failure)
  {
    const eng5 = new LocalEngine("stand-in.js");
    FakeWorker.script = { slow: true };
    const p5 = [];
    const ac = new AbortController();
    const run = ensureLocal(m, (p) => p5.push(p), ac.signal, "", eng5).then(() => "loaded", (x) => x);
    await sleep(20);
    ac.abort();
    const e5 = await run;
    ok(FakeWorker.script.stops === 1 && e5 instanceof Error && !p5.some((p) => p.state === "failed") && eng5.model === "", "Stop during a download: the worker told to stop, the download aborted, no failure card, nothing loaded", { stops: FakeWorker.script.stops, p5: p5.map((p) => p.state) });
  }
  // (a turn on this browser's model, in a page that gives file tools: the model has them, as any other model has, said
  //  in a few words each with the lean prompt that uses them; never cut off from them; and they fit its context)
  {
    setWorkerUrl("stand-in.js");
    FakeWorker.script = { cached: true, chats: [] };
    const t = { id: "w", title: "x", entries: [{ kind: "user", id: "m1", text: "x", mode: "sent", time: 1 }], artifacts: [], applied_seq: 0, openModel: { provider: "webllm", model: m.model, name: m.name, context: 2048 } };
    const om = openModels({ thread: (id) => (id === "w" ? t : undefined), save() {}, files: {} });
    const evs = [];
    await om.turn("hi", (d) => evs.push(d), "w").done;
    const sent = FakeWorker.script.chats.at(-1);
    const names = (sent?.schema?.anyOf ?? []).map((a) => a.properties?.tool?.enum?.[0]);
    const sys = String(sent?.messages?.[0]?.content ?? "");
    ok(FILE_TOOLS_LEAN.length > 0 && OM_TOOLS_LEAN.every((x) => names.includes(x.name)) && ["run_python", "search", "write", "edit"].every((n) => names.includes(n)) && names.includes("final"), "this browser's model: its step offers the file tools, run_python and search, as any model's does", { names, end: evs.find((d) => d.type === "turn_finished" || d.type === "turn_error") });
    ok(sys.includes(OM_SYSTEM_LEAN_TOOLS) && !sys.includes(OM_SYSTEM_FILES) && !sys.includes(OM_SYSTEM_LEAN) && /Your working folder is browser:\/Agents\/x w\/\./.test(sys), "…its system prompt the lean one that uses them (not the full one, nor the tool-less one), naming its working folder", sys.slice(0, 300));
    // (tokens at about 3 characters each: the system prompt with its tools, a step's reply and the margin leave room for
    //  the person's turn (at least 1,500 characters of it) in 2,048 tokens; the history's budget counts the tools)
    const budget = localBudget(2048, LOCAL_MAX_TOKENS), total = sent.messages.reduce((a, x) => a + x.content.length, 0);
    ok(sys.length + 1500 <= budget && Math.ceil(sys.length / 3) + LOCAL_MAX_TOKENS + 300 + 500 <= 2048 && total <= budget, "the system prompt and its tools fit a 2,048-token context with room for a turn (1,500 characters), and the request fits the budget", { sys: sys.length, budget, total });
    ok(localBudget(4096, LOCAL_MAX_TOKENS) - sys.length > 4 * (budget - sys.length), "…and 4,096 leaves several times that for the conversation", { b4096: localBudget(4096, LOCAL_MAX_TOKENS) });
  }
  // (a stand-in step calls run_python, then write: the picture Python saved and the file written, each in this browser,
  //  each with the chat's model as its author; a write over a file it never read is refused)
  {
    const enc = new TextEncoder();
    const files = new Map([["/notes.md", enc.encode("old\n")]]), by = [];
    const hex = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
    const L = { id: "browser", label: "This browser", kind: "browser", caps: { history: true }, place: { name: "browser" }, writable: () => true, status: () => "online", onChange: () => () => {},
      async list(dir) { const pre = dir.replace(/\/$/, "") + "/"; return [...files].filter(([p]) => p.startsWith(pre) && !p.slice(pre.length).includes("/")).map(([p, b]) => ({ path: p, kind: "file", size: b.length, mtime_ms: 0, version: "1" })); },
      async read(p) { const b = files.get(p); if (!b) throw new Error("missing"); return { bytes: b, version: "1", sha256: await hex(b) }; },
      async versions(ps) { return ps.map((p) => (files.has(p) ? { path: p, version: "1" } : { path: p, missing: true })); },
      async writeIfUnchanged(p, b, base, who) { const now = files.get(p); if (!now) return { missing: true }; if ((await hex(now)) !== base) return { conflict: true, current: { version: "1", sha256: await hex(now) } }; files.set(p, b); by.push({ p, who }); return { ok: true, version: "2", sha256: await hex(b) }; },
      async create(p, b, who) { if (files.has(p)) throw new Error("exists"); files.set(p, b); by.push({ p, who }); return { path: p, kind: "file", size: b.length, mtime_ms: 0, version: "1" }; },
      async rename() {}, async trash() {}, async mkdir() {}, async unlink() {} };
    // (Python's worker, stood in: a run that saves a picture in its working folder)
    class Py { constructor() { this.cwd = "/"; } send(x) { setTimeout(() => this.onmessage?.({ data: x }), 1); }
      postMessage(q) { if (q.init) return this.send({ ready: true }); if (q.startDir) { this.cwd = q.startDir; return; } if (q.id === undefined) return;
        if (/savefig/.test(q.code)) this.send({ fsChanged: `${this.cwd}/spiral.png`, data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) });
        this.send({ id: q.id, stream: "stdout", text: q.sage ? "" : "ok\n" }); this.send({ id: q.id, done: true, ms: 1 }); }
      terminate() {} }
    setPythonWorker(() => new Py());
    const step = (tool, args) => JSON.stringify({ thought: "", tool, args });
    FakeWorker.script = { cached: true, chats: [], steps: [step("run_python", { code: "import matplotlib.pyplot as plt\nplt.savefig('spiral.png')" }), step("write", { path: "browser:/Agents/Spiral w2/how.md", content: "a spiral" }), step("write", { path: "browser:/notes.md", content: "blind" }), step("final", { answer: "drew it" })] };
    const t = { id: "w2", title: "Spiral", entries: [{ kind: "user", id: "m1", text: "Spiral", mode: "sent", time: 1 }], artifacts: [], applied_seq: 0, openModel: { provider: "webllm", model: m.model, name: m.name } };
    const om = openModels({ thread: (id) => (id === "w2" ? t : undefined), save() {}, files: { locations: () => [L], person: () => "Pat" } });
    const evs = [];
    await om.turn("draw a spiral", (d) => evs.push(d), "w2").done;
    const rows = evs.filter((d) => d.type === "tool_call_finished");
    const starts = evs.filter((d) => d.type === "tool_call_started");
    ok(starts[0]?.tool === "run_python" && starts[0].name === "Ran Python" && /savefig/.test(starts[0].input ?? "") && /^ok\n\[saved: browser:\/Agents\/Spiral w2\/spiral\.png\]$/.test(rows[0]?.body ?? "") && files.get("/Agents/Spiral w2/spiral.png")?.[0] === 0x89, "this browser's model calls run_python: Python runs in the chat's working folder, and the picture it saved is kept there", { start: starts[0], row: rows[0] });
    ok(rows[1]?.status === "ok" && new TextDecoder().decode(files.get("/Agents/Spiral w2/how.md") ?? new Uint8Array()) === "a spiral", "…and write makes a file", rows[1]);
    ok(by.length === 2 && by.every((x) => x.who?.author?.label === m.name && x.who.author.place === "this browser" && x.who.author.person === "Pat" && /^agent:/.test(x.who.author.actor)), "…each with the chat's model as its author (S6)", by.map((x) => x.who));
    ok(rows[2]?.status === "error" && /expected_revision|read/.test(rows[2].body) && new TextDecoder().decode(files.get("/notes.md")) === "old\n", "a write over a file it never read: refused, as any model's", rows[2]);
    ok(evs.some((d) => d.type === "text_delta" && /drew it/.test(d.text)) && evs.at(-1).type === "turn_finished" && evs.at(-1).outcome === "completed", "then its answer");
    setPythonWorker(null);
  }
  // (the current request and its note kept to the last step, where our "one reply left" note comes last; the files open as
  //  the person sent it, whatever they open while the model gets ready; and what they add while it runs kept with it)
  {
    const enc = new TextEncoder(), body = enc.encode("line of the file\n".repeat(75));
    const L = { id: "browser", label: "This browser", kind: "browser", caps: { history: true }, place: { name: "browser" }, writable: () => true, status: () => "online", onChange: () => () => {},
      async list() { return []; }, async versions(ps) { return ps.map((p) => ({ path: p, version: "1" })); }, async read() { return { bytes: body, version: "1", sha256: "0".repeat(64) }; } };
    const read = (offset) => JSON.stringify({ thought: "", tool: "read", args: { path: "browser:/old.md", offset } });
    let shown = "browser:/old.md";
    const t = { id: "w3", title: "File", entries: [], artifacts: [], applied_seq: 0, openModel: { provider: "webllm", model: m.model, name: m.name, context: 2048, maxSteps: 6 } };
    const om = openModels({ thread: (id) => (id === "w3" ? t : undefined), save() {}, files: { locations: () => [L] }, context: () => [{ address: shown, shown: true }] });
    const req = "What is in this file? " + "Say it in plain words. ".repeat(31).slice(0, 704);
    FakeWorker.script = { cached: true, chats: [], steps: [1, 2, 3, 4, 5].map(read) };
    const lt = om.turn(req, () => {}, "w3");
    shown = "browser:/next.md";
    await lt.done;
    const last = FakeWorker.script.chats.at(-1).messages, first = FakeWorker.script.chats[0].messages.at(-1).content;
    ok(FakeWorker.script.chats.length === 6 && last[1].content.includes(req) && /shown \(you're looking at this\): browser:\/old\.md \(Markdown\)\]$/.test(last[1].content) && /You have one reply left/.test(last.at(-1).content), "the sixth of six requests at 2,048 tokens: the question whole, with its note, and the last-reply note", last.map((x) => x.content.slice(0, 90)));
    ok(/browser:\/old\.md/.test(first) && !/next\.md/.test(first), "the note: the file shown as the message was sent, not one opened while the model got ready", first.slice(-300));
    // (a steer after the first step, then more steps than its results are kept for)
    FakeWorker.script = { cached: true, chats: [], steps: [1, 2, 3, 4].map(read) };
    delete t.omSession;
    let told = false;
    const lt2 = om.turn("Summarize this file.", (d) => { if (d.type === "tool_call_started" && !told) { told = true; lt2.steer("In French, please."); } }, "w3");
    await lt2.done;
    const end = FakeWorker.script.chats.at(-1).messages.map((x) => x.content).join("\n");
    ok(FakeWorker.script.chats.length === 5 && end.includes("Summarize this file.") && end.includes("In French, please."), "what the person adds while the turn runs is kept with their question, to the last step", FakeWorker.script.chats.at(-1).messages.map((x) => x.content.slice(0, 120)));
  }
  // (WebGPU missing: said plainly before anything loads)
  Object.defineProperty(globalThis.navigator, "gpu", { value: undefined, configurable: true });
  const made = FakeWorker.made;
  const e4 = await ensureLocal(m, () => {}, new AbortController().signal, "", new LocalEngine("stand-in.js")).catch((x) => x);
  ok(/WebGPU isn't available/.test(e4.message) && FakeWorker.made === made, "no WebGPU: said plainly, no worker made", e4.message);
}

// ---- the history fitted to a small context
{
  const msgs = [{ role: "system", content: "s" }, { role: "user", content: "q" }, ...Array.from({ length: 6 }, (_, i) => ({ role: "user", content: `Result of read:\n${"x".repeat(2000)}${i}` }))];
  const f = fitMsgs(msgs, 2, 6000);
  ok(f.length === msgs.length && f.slice(2, 6).every((m) => m.content.length < 600) && f.at(-1).content.length > 1900, "older tool results cut to a line, the last two kept whole");
}

// ---- review rows: a failed worker, Stop during a load or a wait, a failed load, the history's bound
{
  const sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
  Object.defineProperty(globalThis.navigator, "gpu", { value: {}, configurable: true });
  const pinA = PINS.models.find((m) => m.vram_required_MB < 3000), pinB = PINS.models.find((m) => m.id !== pinA.id && m.vram_required_MB < 4000);
  const A = { model: pinA.id, name: "A" }, B = { model: pinB.id, name: "B" };
  const Real = globalThis.Worker;
  // a worker whose script failed to load: 'error' once, then never answers
  let deadMade = 0;
  class Dead { constructor() { deadMade++; setTimeout(() => this.onerror?.({ message: "" }), 5); } postMessage() {} terminate() {} }
  globalThis.Worker = Dead;
  {
    const eng = new LocalEngine("x");
    const e1 = await ensureLocal(A, () => {}, new AbortController().signal, "", eng).catch((e) => e);
    const ac = new AbortController(); let st = "pending";
    ensureLocal(A, () => {}, ac.signal, "", eng).then(() => (st = "resolved"), (e) => (st = "rejected"));
    await sleep2(100); ac.abort(); await sleep2(50);
    ok(/worker failed/.test(e1?.message ?? "") && st === "rejected" && deadMade === 2, "a worker that failed is let go: the next turn makes a new one, and its Stop ends it at once", { e1: e1?.message, st, deadMade });
  }
  // a load that hangs (a shader compile, a stalled fetch): Stop ends it at once, and the lock is free again
  class Hang { constructor() { this.engine = null; } send(m, x) { setTimeout(() => !this.dead && this.onmessage?.({ data: { id: m.id, ...x } }), 1); }
    postMessage(m) { if (m.op === "load" && Hang.hang) return; if (m.op === "load" && Hang.fail === m.model) return this.send(m, { error: { name: "Error", message: "load failed" } }); if (m.op === "load") { this.engine = m.model; return this.send(m, { result: {} }); } if (m.op === "chat") return this.send(m, this.engine ? { result: { content: "ok", usage: {} } } : { error: { name: "Error", message: "no model loaded" } }); this.send(m, { result: true }); }
    terminate() { this.dead = true; } }
  globalThis.Worker = Hang;
  {
    Hang.hang = true;
    const eng = new LocalEngine("x"), ac = new AbortController(); let st = "pending", other = "pending";
    withEngine(() => ensureLocal(A, () => {}, ac.signal, "", eng)).then(() => (st = "resolved"), () => (st = "rejected"));
    await sleep2(30); ac.abort(); await sleep2(30);
    withEngine(async () => "x").then(() => (other = "ran"));
    await sleep2(30);
    ok(st === "rejected" && other === "ran" && !eng.started, "Stop during the GPU load: the turn ends at once (the worker ended), and the next request isn't held behind it", { st, other });
    Hang.hang = false;
  }
  {
    // a chat waiting for another's long step: its Stop ends its wait at once, and it never runs
    let release; const first = withEngine(() => new Promise((r) => (release = r)));
    const ac = new AbortController(); let ran = false, st = "pending";
    withEngine(async () => { ran = true; }, ac.signal).then(() => (st = "resolved"), () => (st = "rejected"));
    await sleep2(10); ac.abort(); await sleep2(10);
    release(); await first; await sleep2(10);
    ok(st === "rejected" && !ran, "a turn stopped while it waits for another chat's step leaves at once and never runs", { st, ran });
  }
  {
    // a failed load of B leaves no stale A: going back to A reloads it
    const eng = new LocalEngine("x"), sig = new AbortController().signal;
    await ensureLocal(A, () => {}, sig, "", eng);
    Hang.fail = B.model;
    await ensureLocal(B, () => {}, sig, "", eng).catch(() => {});
    const states = [];
    await ensureLocal(A, (p) => states.push(p.state), sig, "", eng);
    const r = await localBackend(eng).chat([{ role: "user", content: "hi" }], { schema: null, maxTokens: 8, temperature: 0, signal: sig }).catch((e) => e);
    ok(eng.model === A.model && states.includes("ready") && r.content === "ok", "a failed load forgets the model loaded before (the worker unloaded it): going back to it reloads it, and its chat works", { states, r: r.message ?? r.content });
    Hang.fail = null;
  }
  {
    // two chats lose the GPU on one step each: both recover, on ONE new worker, and no worker is left running
    let made = 0, live = 0;
    class Lossy { constructor() { this.n = ++made; live++; this.chats = 0; } send(m, x, d = 1) { setTimeout(() => !this.dead && this.onmessage?.({ data: { id: m.id, ...x } }), d); }
      postMessage(m) { if (m.op === "load") return this.send(m, { result: {} }, 5); if (m.op === "chat") { if (this.n === 1 && this.chats++ > 0) return this.send(m, { error: { name: "OperationError", message: "mapAsync: Buffer was unmapped", lost: { reason: "unknown", message: "oom" } } }, 3); return this.send(m, { result: { content: "ok", usage: {} } }, 10); } this.send(m, { result: true }); }
      terminate() { if (!this.dead) live--; this.dead = true; } }
    globalThis.Worker = Lossy;
    setWorkerUrl("x");
    const o = (s) => ({ schema: null, maxTokens: 8, temperature: 0, signal: s ?? new AbortController().signal });
    const X = recoveringLocal(A, () => {}), Y = recoveringLocal(A, () => {});
    await X.chat([], o());
    const rs = await Promise.all([X.chat([], o()).then(() => "ok", (e) => e.message), Y.chat([], o()).then(() => "ok", (e) => e.message)]);
    ok(rs.every((r) => r === "ok") && made === 2 && live === 1, "two chats lose the GPU at once: both recover, on one new worker, none left running", { rs, made, live });
    setWorkerUrl("stand-in.js");
  }
  globalThis.Worker = Real;
  {
    // the pre-load check: files checked one at a time, only the small ones read and hashed, the shards size-checked
    const { allCached, HASHED_MAX } = await import("./webllm/cache-check.ts");
    const { items } = await import("./webllm/pins.ts");
    const pin = PINS.models.find((m) => m.vram_required_MB >= 3000) ?? PINS.models[0];
    let out = 0, maxOut = 0, readBig = 0, readSmall = 0;
    const entry = (it) => ({ headers: new Headers({ "content-length": String(it.bytes) }),
      async arrayBuffer() { out++; maxOut = Math.max(maxOut, out); if (it.bytes > HASHED_MAX) readBig++; else readSmall++; await sleep(2); out--; return new ArrayBuffer(it.bytes); },
      async blob() { return { size: it.bytes }; } });
    const store = new Map(items(pin).map((it) => [it.url, entry(it)]));
    const cs = { open: async () => ({ match: async (u) => store.get(u), delete: async (u) => store.delete(u) }) };
    const all = await allCached(pin, cs);
    const small = items(pin).filter((it) => it.bytes <= HASHED_MAX).length, big = items(pin).length - small;
    // (the stand-in's bytes are zeros: the small files fail their sha256 and are deleted, as a changed file would be)
    ok(maxOut === 1 && readBig === 0 && readSmall === small && big > 0 && !all, "the pre-load check reads one file at a time, never a shard's bytes (shards size-checked, small files hashed; a wrong one deleted)", { maxOut, readBig, readSmall, small, big });
  }
  // the history: always within its budget (but the system prompt), whatever the chat
  {
    const size = (ms) => ms.reduce((a, m) => a + m.content.length, 0);
    const earlier = "[Earlier in this conversation ...\nAgent: " + "a".repeat(15900) + "]";
    const a = fitMsgs([{ role: "system", content: "sys" }, { role: "user", content: earlier + "\n\nThe person's new message:\nhi" }], 2, 4000);
    ok(size(a) <= 4000 && /hi$/.test(a.at(-1).content), "a chat switched to a small model: its earlier conversation (one long message) is cut to the budget, the new message kept", size(a));
    const many = [{ role: "system", content: "sys" }, ...Array.from({ length: 120 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "q".repeat(190) + i }))];
    const budget = (4096 - 512 - 300) * 3, b = fitMsgs(many, 2, budget);
    ok(size(b) <= budget && b.at(-1).content.endsWith("119") && /earlier steps? left out/.test(b[1].content), "a long chat of short messages: the oldest steps left out (and said), within the budget, the newest kept", { size: size(b), budget });
  }
  // the person's local time: in the newest message that says it, no longer in the ones before (each took the room of a result)
  {
    const { timeNote } = await import("../../workspace/person-time.ts");
    const at = (h) => timeNote("Asia/Tokyo", new Date(Date.UTC(2026, 11, 28, h))), said = (ms) => ms.map((m) => /local time/.test(m.content));
    const chat = [{ role: "system", content: "sys" }, { role: "user", content: "one" + at(1) + "\n\n[Sagebrush: no file open beside this chat.]" }, { role: "assistant", content: "1" }, { role: "user", content: "two" + at(2) }, { role: "assistant", content: "2" }, { role: "user", content: "Result of read:\nx" }];
    const c = fitMsgs(chat, 2, 6000);
    ok(JSON.stringify(said(c)) === "[false,false,false,true,false,false]" && c[1].content === "one\n\n[Sagebrush: no file open beside this chat.]" && c[3].content === chat[3].content && said(chat)[1], "the person's local time is given once, with their newest message; the chat's own is unchanged", c);
  }
  // what the time goes with, and what goes without it
  {
    const { isCommand, timeNote, withTime } = await import("../../workspace/person-time.ts"), now = new Date(), note = timeNote("Asia/Tokyo", now), T = (s, o) => withTime(s, "Asia/Tokyo", { now, ...o });
    ok(["/compact", " /model opus", "/plugin:do x"].every((s) => isCommand(s) && T(s, { command: true }) === s && T(s) === s + note) && ["/agenda.md lists it", "/tmp is full", "/home/x is gone", "and /compact", "/ is full"].every((s) => !isCommand(s) && T(s, { command: true }) === s + note), "the time isn't put after a command of the agent's own; after a file's path it is");
    ok(T("x".repeat(1000 - note.length), { room: 1000 }).length === 1000 && T("x".repeat(1001 - note.length), { room: 1000 }) === "x".repeat(1001 - note.length) && withTime("x", null) === "x", "nor where it would make the message longer than it may be");
  }
  // the current request is never cut (Codex's review, Dec 21: switching to a 2,048-token model dropped the instruction
  // and its "new message" marker, keeping old history instead)
  {
    const { NEW_MESSAGE, piOverBackend, runAgentPi } = await import("./pi-harness.ts");
    const size = (ms) => ms.reduce((a, m) => a + m.content.length, 0);
    const budget = Math.max(1000, (2048 - LOCAL_MAX_TOKENS - 300) * 3);
    let sent = null;
    const backend = { label: "stand-in", async chat(msgs) { sent = msgs; return { content: JSON.stringify({ thought: "", tool: "final", args: { answer: "ok" } }), usage: {} }; } };
    const turn = (prompt, session) => runAgentPi(piOverBackend(backend, "stand-in", { keepResults: 2, budgetChars: budget }), { async call() { return { text: "", isError: true }; } }, prompt,
      { maxSteps: 2, maxTokens: LOCAL_MAX_TOKENS, temperature: 0, specs: [], system: OM_SYSTEM_LEAN, identity: "You are a stand-in.", chat: true, signal: new AbortController().signal, ...(session ? { session } : {}) });
    // (a chat that changed models: its earlier conversation said as one block before the new message)
    const req = "Summarize in French: " + "x".repeat(1800);
    await turn(`[Earlier in this conversation:\nPerson: ${"A".repeat(4000)}\nAgent: OK]\n\n${NEW_MESSAGE}${req}`);
    ok(sent && sent.at(-1).content.endsWith(NEW_MESSAGE + req) && sent[0].content.includes(OM_SYSTEM_LEAN) && size(sent) <= budget, "a switch to a 2,048-token model: the new message whole, with its marker, and the system prompt; the earlier conversation cut, within the budget", { size: sent && size(sent), budget, tail: sent?.at(-1).content.slice(0, 160) });
    // (a chat of several turns: the oldest turn left out first, the newer ones and the current request kept)
    const user = (content) => ({ role: "user", content, timestamp: 1 });
    const said = (text) => ({ role: "assistant", content: [{ type: "text", text }], api: "json-step", provider: "sagebrush", model: "stand-in", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: 1 });
    const prose = "Please explain, step by step and in plain words, why every finite integral domain is a field, then give an example over Z/7Z. ".repeat(14);
    await turn(prose, [user("FIRST " + "b".repeat(3000)), said("first answer"), ...Array.from({ length: 10 }, (_, k) => [user(`question ${k + 1} ` + "c".repeat(500)), said(`answer ${k + 1}`)]).flat()]);
    const flat = sent?.map((m) => m.content).join("\n") ?? "";
    ok(sent && sent.at(-1).content.endsWith(prose) && /question 10 /.test(flat) && /answer 10/.test(flat) && !/FIRST/.test(flat) && sent[1].role === "user" && /earlier steps? left out/.test(flat) && size(sent) <= budget, "several turns: the oldest left out first (and said), the newer turn and the current request kept whole", { size: sent && size(sent), budget, roles: sent?.map((m) => `${m.role}:${m.content.slice(0, 30)}`) });
    // (the current request itself over the budget: kept whole, the rest left out; the model says if it can't take it)
    const huge = "Summarize: " + "y".repeat(budget + 500);
    await turn(`[Earlier in this conversation:\nPerson: hi\nAgent: hello]\n\n${NEW_MESSAGE}${huge}`);
    ok(sent && sent.at(-1).content.endsWith(NEW_MESSAGE + huge) && sent[0].content.includes(OM_SYSTEM_LEAN), "a request longer than the budget: never cut (nor the system prompt)");
  }
}

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
