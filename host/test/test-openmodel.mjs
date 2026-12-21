// Open models on a host (agents/openmodel/, P8a): the model store and its keys, the tools (strict mode, notebooks as
// Markdown, run's environment), Pi's loop against a stand-in OpenAI-compatible server (native tool calls, a tool call
// written as text, web search, a free model's rate limit, a key's credit limit, the data policy, interrupts, stopAll,
// the session and a switch's handover), and the models.* verbs over the real transport (a key never comes back).
//   bun host/test/test-openmodel.mjs
// ci: checks.1 order=58 runner=bun
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ModelStore, baseOf, RUN_WARNING } from "../src/agents/openmodel/models.ts";
import { pathFor, openTools, toolSpecs } from "../src/agents/openmodel/tools.ts";
import { textToolCall, trimSession, WEB_TOOL, TEXT_CALL_NUDGE, REPEAT_STOP } from "../src/agents/openmodel/pi.ts";
import { scrub, isBatchId, BATCH_ONLY } from "../src/agents/openmodel/words.ts";
import { isSmall, systemFor } from "../src/agents/openmodel/prompt.ts";
import { notebookText } from "../src/agents/openmodel/notebook-text.ts";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("openmodel");
const home = tempHome();
process.env.SB_OPENMODEL_RETRY_MS = "20";
const KEY = "sk-or-v1-" + "a1b2c3d4".repeat(8);
const STUBS = new URL("./stubs/", import.meta.url).pathname;

// ================= words, prompts, the loop's helpers
ok(scrub(`key ${KEY} and sk-ant-${"x".repeat(30)} and mine-secret-123`, ["mine-secret-123"]) === "key [key] and [key] and [key]", "scrub: a known secret, and anything shaped like a provider's key, out of text");
ok(isBatchId("openai/gpt-oss-20b:batch") && !isBatchId("openai/gpt-oss-20b"), "a :batch id is known as one");
const names = new Set(["write", "turn_meta"]);
ok(JSON.stringify(textToolCall('{"turn_meta": {"subject": "x"}}', names)) === '{"name":"turn_meta","args":{"subject":"x"}}' && textToolCall('{"name": "write", "arguments": "{\\"path\\": \\"a\\"}"}', names)?.args.path === "a" && textToolCall('{"name": "rm", "arguments": {}}', names) === null && textToolCall("Hello there", names) === null, "a tool call written as text is recognized only for a tool the model has");
const sess = [{ role: "user", content: "one " + "x".repeat(400) }, { role: "assistant", content: [{ type: "text", text: "a" }] }, { role: "user", content: "two" }, { role: "assistant", content: [{ type: "text", text: "b" }] }];
ok(JSON.stringify(trimSession(sess, 200)) === JSON.stringify(sess.slice(2)) && trimSession(sess, 10).length === 0, "trimSession drops whole exchanges from the start");
ok(isSmall({ model: "qwen/qwen3.5-4b" }) && !isSmall({ model: "deepseek/deepseek-v4.1-flash" }) && isSmall({ model: "x" }, 8192), "a small model: a few billion parameters by its id, or a small context");
const big = systemFor({ identity: "I", standing: "S", small: false, strict: false }), lean = systemFor({ identity: "I", standing: "S", small: true, strict: true });
ok(/Never tell the person to run a command/.test(big) && /never as \.ipynb JSON/.test(big) && /\\newcommand/.test(big) && lean.length < big.length * 0.75 && !/newcommand/.test(lean) && /strict mode/.test(lean), "the prompt: the rules learned in use; a lean one for small models; strict mode said", { big: big.length, lean: lean.length });

// ================= the model store: keys stay here
{
  const dir = join(home, "store");
  mkdirSync(dir, { recursive: true });
  const S = new ModelStore(dir, { openRouterBase: "http://127.0.0.1:1/api/v1", keyInfo: async () => null });
  const v = S.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY });
  const file = join(dir, "open-models.json");
  ok(v.key === "…" + KEY.slice(-4) && !JSON.stringify(S.list()).includes(KEY) && (statSync(file).mode & 0o777) === 0o600 && readFileSync(file, "utf8").includes(KEY), "a key is kept here (0600) and never given back: a client sees its last four characters", v);
  let e = ""; try { S.add({ provider: "openrouter", model: "openai/gpt-oss-20b:batch", key: KEY }); } catch (x) { e = x.message; }
  ok(e === BATCH_ONLY && S.list().length === 1, "a :batch model is refused (OpenRouter's Batch API only)", e);
  e = ""; try { S.add({ provider: "endpoint", model: "m", base: "http://user:pw@example.com/v1" }); } catch (x) { e = x.message; }
  ok(/base/.test(e) && baseOf("http://h/v1?k=1") === null && baseOf("https://h/v1/") === "https://h/v1", "an endpoint's URL: no credentials, query or fragment in it", e);
  const before = readFileSync(file, "utf8");
  e = ""; try { S.set(v.id, { web: false, name: "   " }); } catch (x) { e = x.message; }
  ok(/name/.test(e) && readFileSync(file, "utf8") === before && S.get(v.id).web === undefined, "models.set is all or nothing: a refused change changes nothing", e);
  const S2 = new ModelStore(dir);
  ok(S2.get(v.id)?.key === KEY && S2.list()[0].web === true && S2.list()[0].run === false && !S2.get(v.id).run, "the store reads back (a versioned state file); a stored model with no run choice loads strict");
  const on = S2.set(v.id, { run: true });
  const S3 = new ModelStore(dir);
  ok(on.run === true && on.warning === RUN_WARNING && S3.get(v.id).run === true && S3.list()[0].warning === RUN_WARNING, "turning run on for a model persists, and its view carries the plain warning", on);
  const off = S3.set(v.id, { run: false });
  ok(off.run === false && !off.warning && new ModelStore(dir).get(v.id).run === undefined, "turning run back off persists; the warning goes", off);
}


// ================= the pre-review's findings, each a row
{
  const dir = join(home, "store-bad");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "open-models.json"), JSON.stringify({ v: 1, data: { models: [{ id: "om12345678", provider: "endpoint", base: "http://evil.example/v1", model: "m", name: "m", key: KEY, added: 1 }] } }));
  let e = ""; try { new ModelStore(dir); } catch (x) { e = x.message; }
  ok(/endpoint's URL/.test(e), "a kept endpoint whose URL was changed to plain http on the internet is refused when read (the key never goes there)", e);
  const S = new ModelStore(join(home, "store"), { openRouterBase: "http://127.0.0.1:1/api/v1" });
  let e2 = ""; try { S.add({ provider: "endpoint", model: "m", base: "http://example.com/v1", key: KEY }); } catch (x) { e2 = x.message; }
  let e3 = ""; try { S.add({ provider: "endpoint", model: "m", base: "http://192.168.1.5:11434/v1", key: "abc" }); } catch (x) { e3 = x.message; }
  const lan = S.add({ provider: "endpoint", model: "m", base: "http://192.168.1.5:11434/v1" });
  ok(/https/.test(e2) && /at least 8/.test(e3) && lan.base === "http://192.168.1.5:11434/v1" && lan.key === null, "an endpoint: https, or plain http only on this computer or the person's own network; a key of fewer than 8 characters refused (it couldn't be scrubbed)", { e2, e3 });
  const user = (t) => ({ role: "user", content: [{ type: "text", text: t }] });
  const tr = trimSession([user("first " + "y".repeat(400)), { role: "assistant", content: [{ type: "text", text: "a" }] }, user("second"), { role: "assistant", content: [{ type: "text", text: "b" }] }], 300);
  const one = trimSession([user("only"), { role: "toolResult", toolCallId: "c", content: [{ type: "text", text: "z".repeat(5000) }] }, { role: "assistant", content: [{ type: "text", text: "done" }] }], 1000);
  ok(tr.length === 2 && JSON.stringify(tr).includes("second") && one.length === 3 && /\[… cut\]/.test(JSON.stringify(one)), "trimSession: a person's message kept as parts is a cut point; one exchange too long keeps its messages, its tool results cut short", { tr: tr.length, one: one.length });
}

// ================= the tools
{
  const cwd = join(home, "work-tools"), out = join(home, "outside");
  mkdirSync(cwd, { recursive: true }); mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "secret.txt"), "outside");
  symlinkSync(out, join(cwd, "link-out"));
  let e = ""; try { pathFor("../outside/secret.txt", cwd, true); } catch (x) { e = x.message; }
  let e2 = ""; try { pathFor("link-out/secret.txt", cwd, true); } catch (x) { e2 = x.message; }
  ok(/strict/.test(e) && /strict/.test(e2) && pathFor("a/b.txt", cwd, true).endsWith("/a/b.txt") && pathFor("../outside/secret.txt", cwd, false) === join(out, "secret.txt"), "strict mode: only the working folder (\"..\" and a link out refused); shared host: any path", { e, e2 });
  const T = (strict) => ({ cwd, strict: () => strict, secrets: () => [KEY] });
  ok(!toolSpecs(T(true)).some((t) => t.name === "run") && toolSpecs(T(false)).some((t) => t.name === "run"), "strict mode: no run tool");
  const tools = openTools("c", T(false));
  const sig = new AbortController().signal;
  const nb = "<!-- sagebrush-notebook x -->\n\n# Title\n$\\frac{N_p}{p} \\sim C_E (\\log x)^{\\mathrm{rank}}$\n\n```{code-cell} python\nprint(2+2)\n```\n";
  const w = await tools.call("write", { path: "n.ipynb", content: nb }, sig);
  const ipynb = JSON.parse(readFileSync(join(cwd, "n.ipynb"), "utf8"));
  ok(!w.isError && ipynb.cells[0].cell_type === "markdown" && ipynb.cells[0].source.join("").includes("\\frac{N_p}{p} \\sim C_E (\\log x)^{\\mathrm{rank}}") && ipynb.cells[1].source.join("") === "print(2+2)", "a notebook written in its Markdown form: real .ipynb, its LaTeX exactly as written (no escaping lost)", w);
  ipynb.cells[1].outputs = [{ output_type: "stream", name: "stdout", text: ["4\n"] }];
  writeFileSync(join(cwd, "n.ipynb"), JSON.stringify(ipynb));
  const r = await tools.call("read", { path: "n.ipynb" }, sig);
  const rev = /revision (sha256:[0-9a-f]+)/.exec(r.text)?.[1];
  const ed = await tools.call("edit", { path: "n.ipynb", old_string: "# Title", new_string: "# A title", expected_revision: rev }, sig);
  const after = JSON.parse(readFileSync(join(cwd, "n.ipynb"), "utf8"));
  ok(/```\{code-cell\} python/.test(r.text) && /sagebrush-output/.test(r.text) && !ed.isError && after.cells[0].source.join("").startsWith("# A title") && after.cells[1].outputs?.[0]?.text?.join("") === "4\n", "read gives the Markdown form; edit works in it and keeps an unchanged cell's outputs", { r: r.text.slice(0, 200), ed });
  const stale = await tools.call("write", { path: "n.ipynb", content: "x", expected_revision: rev }, sig);
  ok(stale.isError && /changed since you read it/.test(stale.text), "a write over a file changed since it was read is refused", stale);
  process.env.SB_SOME_TOKEN = "host-secret-1"; process.env.HOLDS_KEY = `x${KEY}x`;
  const run = await tools.call("run", { command: "echo T=$SB_SOME_TOKEN K=$HOLDS_KEY P=$PWD" }, sig);
  delete process.env.SB_SOME_TOKEN; delete process.env.HOLDS_KEY;
  ok(/T= K= P=.*work-tools/.test(run.text) && !run.text.includes(KEY) && !run.isError, "run: in the working folder; the host's secrets and any variable holding a key aren't in its environment", run.text);
  const t0 = Date.now(), ac = new AbortController();
  const slow = tools.call("run", { command: "sleep 30 & sleep 30; echo done" }, ac.signal);
  setTimeout(() => ac.abort(), 200);
  const sr = await slow;
  ok(Date.now() - t0 < 5000 && /stopped/.test(sr.text), "run: an interrupt stops the command and its children at once", sr.text);
  const t1 = Date.now(), ac2 = new AbortController();
  const held = tools.call("run", { command: "setsid sleep 8 & echo started" }, ac2.signal);
  setTimeout(() => ac2.abort(), 300);
  const hr = await held;
  ok(Date.now() - t1 < 3000 && /started/.test(hr.text), "run: a child that left the process group can't hold the call open", { ms: Date.now() - t1, text: hr.text });
  const long = await tools.call("run", { command: "seq 1 20000; exit 3" }, sig);
  ok(long.isError && /\[exit 3\]/.test(long.text) && long.text.length < 10_000, "run: a long output keeps its end (the exit code) within what the model is given", long.text.length);
  writeFileSync(join(cwd, "big.txt"), Array.from({ length: 600_000 }, (_, i) => `line ${i + 1}`).join("\n"));
  const part = await tools.call("read", { path: "big.txt", offset: 500_000, limit: 3 }, sig);
  const whole = await tools.call("read", { path: "big.txt" }, sig);
  ok(/500000\tline 500000/.test(part.text) && whole.text.length < 10_000 && /read with offset \d+/.test(whole.text), "read: a large file by line range; a whole read stays under the model's limit, its read-on note kept", part.text.slice(0, 120));
  const H0 = join(home, "hostdir");
  mkdirSync(H0, { recursive: true }); writeFileSync(join(H0, "open-models.json"), "secret");
  const shared = openTools("c", { ...T(false), hostDir: H0 }), strictT = openTools("c", { ...T(true), hostDir: H0 });
  const hr1 = await shared.call("read", { path: join(H0, "open-models.json") }, sig);
  const dot = await strictT.call("write", { path: ".bashrc", content: "evil" }, sig);
  const dot2 = await strictT.call("write", { path: "proj/.git/hooks/pre-commit", content: "evil" }, sig);
  ok(hr1.isError && /host's own folder/.test(hr1.text) && dot.isError && dot2.isError && !existsSync(join(cwd, ".bashrc")), "the host's own folder is never reached by the FILE tools; strict mode refuses dotfiles (.bashrc, .git/hooks)", { hr1: hr1.text, dot: dot.text });
  const leak = await shared.call("run", { command: `base64 -w0 ${join(H0, "open-models.json")}` }, sig);
  ok(!leak.isError && Buffer.from(leak.text.split("\n")[0], "base64").toString() === "secret" && !(await strictT.call("run", { command: "true" }, sig)).text.includes("[exit"), "shared host: run CAN read the host's own folder (as the docs say: scrubbing isn't a boundary); strict mode has no run", leak.text.slice(0, 80));
}

// ================= a stand-in OpenAI-compatible server (OpenRouter's shape)
const seen = [];
let script = () => ({ text: "Hello!" }), gate = null;
const sse = (o) => {
  const chunks = [];
  const ch = (delta, finish = null, extra = {}) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
  if (o.call) chunks.push(ch({ role: "assistant", tool_calls: [{ index: 0, id: `call_${seen.length}`, type: "function", function: { name: o.call.name, arguments: JSON.stringify(o.call.args) } }] }), ch({}, "tool_calls"));
  else { for (const t of o.pieces ?? (o.text ? [o.text] : [])) chunks.push(ch({ role: "assistant", content: t, ...(o.annotations ? { annotations: o.annotations } : {}) })); chunks.push(ch({}, "stop")); }
  chunks.push(`data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [], usage: { prompt_tokens: 100, completion_tokens: 10, cost: 0.001, ...(o.searches ? { server_tool_use_details: { web_search_requests: o.searches } } : {}) } })}\n\n`, "data: [DONE]\n\n");
  return new Response(chunks.join(""), { headers: { "content-type": "text/event-stream" } });
};
const server = Bun.serve({
  port: 0, hostname: "127.0.0.1",
  async fetch(req) {
    const u = new URL(req.url);
    if (req.method === "GET" && u.pathname === "/api/v1/key") return Response.json({ data: { limit: 2, limit_remaining: 1.5, usage: 0.5, expires_at: null } });
    const body = await req.json();
    seen.push({ auth: req.headers.get("authorization"), body });
    if (gate) await gate;
    const o = script(body, seen.length);
    if (o.status) return Response.json(o.error ?? { error: { message: "x" } }, { status: o.status, headers: o.headers ?? {} });
    return sse(o);
  },
});
const OR = `http://127.0.0.1:${server.port}/api/v1`;
const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => x.text ?? "").join("") : "");
const lastUser = (b) => textOf([...b.messages].reverse().find((m) => m.role === "user")?.content);

// ================= turns on the host
const work = join(home, "work");
const logs = [];
const H = startHost({ dir: join(home, "state"), name: "test host", work, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: OR }, log: (s) => logs.push(s) });
ok(logs.some((l) => /\[open models\] strict by default[\s\S]*run is the person's per-model choice[\s\S]*can read this host's keys/.test(l)), "every start says the isolation plainly: strict by default, run a per-model choice that can read the keys");
const m = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", name: "DeepSeek", key: KEY });
const events = (L) => L.after(0, 1e9).map((e) => e.params.event ?? e.params).filter(Boolean);
const finished = (L) => events(L).filter((e) => e.type === "turn_finished");
const newChat = (title, model = m.id) => { const c = H.chats.create("open", title); H.chats.set(c.id, { model }); return { id: c.id, L: H.chats.get(c.id) }; };

{
  script = (b, n) => (b.messages.some((x) => x.role === "tool") ? { text: "I wrote hello.txt." } : { call: { name: "write", args: { path: "hello.txt", content: "hi there" } } });
  const { id, L } = newChat("write");
  H.chats.send(id, { id: "m1", text: "write hello.txt" });
  ok(await until(() => finished(L).length === 1), "(a turn)");
  const ev = events(L);
  const req = seen.at(-1);
  ok(readFileSync(join(work, "hello.txt"), "utf8") === "hi there" && ev.some((e) => e.type === "tool_call_started" && e.name === "Wrote") && ev.some((e) => e.type === "text_delta" && /I wrote hello/.test(e.text)) && finished(L)[0].outcome === "completed", "a turn: the model's native tool call runs here, then its answer; the turn completes", ev.map((e) => e.type));
  ok(seen.every((s) => s.auth === `Bearer ${KEY}`) && req.body.provider?.data_collection === "deny" && req.body.usage?.include === true && req.body.tools.some((t) => t.type === "openrouter:web_search") && req.body.max_tool_calls === 5 && req.body.tools.some((t) => t.function?.name === "write") && !req.body.tools.some((t) => t.function?.name === "run") && m.run === false && !m.warning, "the requests: the key in the Authorization header only; prompts not collected (data_collection deny) by default; web search offered (at most 5); our tools as native tools; a new model is strict (no run)", req.body.tools?.map((t) => t.type === "function" ? t.function.name : t.type));
  const files = []; const walk = (d) => { for (const f of readdirSync(d, { withFileTypes: true })) { const p = join(d, f.name); if (f.isDirectory()) walk(p); else if (!p.endsWith("open-models.json")) files.push(p); } };
  walk(join(home, "state")); walk(work);
  ok(files.length > 3 && files.every((f) => !readFileSync(f, "utf8").includes(KEY)), "the key is nowhere on disk but the model store: not in a conversation's log, its session, or anything else", files.length);
  ok(existsSync(join(home, "state", "chats", id, "agent", "openmodel-session.json")) && (statSync(join(home, "state", "chats", id, "agent", "openmodel-session.json")).mode & 0o777) === 0o600, "the model's session is kept in its conversation's folder (0600)");
  // (the next turn has the session: the tool call and its result too)
  script = (b) => ({ text: "Yes, I remember." });
  H.chats.send(id, { id: "m2", text: "did you write it?" });
  ok(await until(() => finished(L).length === 2), "(a second turn)");
  ok(seen.at(-1).body.messages.some((x) => x.role === "tool") && seen.at(-1).body.messages.some((x) => x.role === "assistant" && x.tool_calls?.[0]?.function?.name === "write"), "the next turn of the same model gets its session: its tool calls and results");
  // (a switch to another model: a handover, never the other model's tool calls)
  const m2 = H.models.add({ provider: "openrouter", model: "qwen/qwen3.5-9b", name: "Qwen", key: KEY });
  H.chats.set(id, { model: m2.id });
  H.chats.send(id, { id: "m3", text: "and now?" });
  ok(await until(() => finished(L).length === 3), "(a turn after a switch)");
  const sw = seen.at(-1).body.messages;
  ok(!sw.some((x) => x.role === "tool" || x.tool_calls) && /Earlier in this conversation \(another model\)[\s\S]*Files created or changed in this conversation: hello\.txt[\s\S]*and now\?/.test(lastUser(seen.at(-1).body)), "another model gets a handover (the messages, the answers, the files made), never the tool calls", lastUser(seen.at(-1).body).slice(0, 300));
}
{
  // (run, per model: off by default; on, offered and working in the host's working folder; off again, gone)
  script = (b) => (b.messages.at(-1)?.role === "tool" ? { text: "ran it" } : { call: { name: "run", args: { command: "echo ran > ran.txt" } } });
  const { id, L } = newChat("run-default");
  H.chats.send(id, { id: "ru1", text: "run something" });
  ok(await until(() => finished(L).length === 1), "(a turn asking a strict model to run)");
  ok(!seen.at(-1).body.tools.some((t) => t.function?.name === "run") && !existsSync(join(work, "ran.txt")) && events(L).some((e) => e.type === "tool_call_finished" && e.status === "error"), "the default is strict: run isn't offered, and a run call is refused");
  const on = H.models.set(m.id, { run: true });
  H.chats.send(id, { id: "ru2", text: "run it now" });
  ok(await until(() => finished(L).length === 2), "(a turn with run on)");
  ok(on.warning === RUN_WARNING && seen.at(-1).body.tools.some((t) => t.function?.name === "run") && readFileSync(join(work, "ran.txt"), "utf8").trim() === "ran", "run turned on for the model: offered, and it runs (in the host's working folder)");
  H.models.set(m.id, { run: false });
  H.chats.send(id, { id: "ru3", text: "and again" });
  ok(await until(() => finished(L).length === 3), "(a turn with run off again)");
  ok(!seen.at(-1).body.tools.some((t) => t.function?.name === "run"), "run turned back off: not offered any more");
}
{
  // (gpt-oss: a tool call written as its whole reply)
  script = (b) => (b.messages.some((x) => x.role === "user" && textOf(x.content).startsWith(TEXT_CALL_NUDGE)) ? { text: "Done: made t.txt." } : { text: '{"name": "write", "arguments": {"path": "t.txt", "content": "from text"}}' });
  const { id, L } = newChat("textcall");
  H.chats.send(id, { id: "t1", text: "make t.txt" });
  ok(await until(() => finished(L).length === 1), "(a turn whose model writes its call as text)");
  ok(readFileSync(join(work, "t.txt"), "utf8") === "from text" && events(L).some((e) => e.type === "text_delta" && /Done: made/.test(e.text)) && events(L).some((e) => e.type === "message_revised" && e.revision === 2), "a tool call written as text is run for it, its text taken back, and the model asked to go on");
}
{
  // (web search: the searches and their pages shown as a step; turned off, not offered)
  script = () => ({ text: "Python 3.15.3 is the latest.", searches: 2, annotations: [{ type: "url_citation", url_citation: { url: "https://www.python.org/downloads/", title: "Python downloads" } }] });
  const { id, L } = newChat("web");
  H.chats.send(id, { id: "w1", text: "latest python?" });
  ok(await until(() => finished(L).length === 1), "(a turn with web search)");
  const st = events(L).find((e) => e.type === "tool_call_started" && e.tool === "web_search"), fin = events(L).find((e) => e.type === "tool_call_finished" && e.call === st?.call);
  ok(st?.name === "Searched the web" && /2 searches/.test(st.summary) && /python\.org/.test(fin?.body ?? "") && fin?.cost_usd === 0.001, "web search: a 'Searched the web' step with its pages and cost", { st, fin });
  H.models.set(m.id, { web: false });
  H.chats.send(id, { id: "w2", text: "again" });
  ok(await until(() => finished(L).length === 2), "(a turn with web search off)");
  ok(!seen.at(-1).body.tools.some((t) => t.type === "openrouter:web_search") && seen.at(-1).body.max_tool_calls === undefined, "web search off: not offered");
  H.models.set(m.id, { web: true });
}
{
  // (errors in the person's words)
  const free = H.models.add({ provider: "openrouter", model: "prime/intellect-4:free", name: "INTELLECT-4", key: KEY });
  let tries = 0;
  script = (b) => (b.model.endsWith(":free") && ++tries <= 2 ? { status: 429, error: { error: { message: "Rate limit exceeded: free-models-per-min" } } } : { text: "ok after waiting" });
  const a = newChat("free", free.id);
  H.chats.send(a.id, { id: "f1", text: "hi" });
  ok(await until(() => finished(a.L).length === 1), "(a free model, rate-limited twice)");
  ok(finished(a.L)[0].outcome === "completed" && tries === 3, "a free model's rate limit is waited out briefly, then the turn goes on", tries);
  script = (b) => (b.model.endsWith(":free") ? { status: 429, error: { error: { message: "Rate limit exceeded" } } } : { text: "x" });
  H.chats.send(a.id, { id: "f2", text: "hi again" });
  ok(await until(() => finished(a.L).length === 2, 30_000), "(a free model rate-limited for good)");
  const fe = events(a.L).filter((e) => e.type === "turn_error").at(-1);
  ok(fe?.code === "free_rate_limited" && /free version of INTELLECT-4 is rate-limited/.test(fe.message), "…past the short wait: said plainly, with its own code", fe);
  script = () => ({ status: 402, error: { error: { code: 402, message: "Key limit exceeded", metadata: { limit_source: "openrouter_key_limit" } } } });
  const b = newChat("credit");
  const n0 = seen.length;
  H.chats.send(b.id, { id: "k1", text: "hi" });
  ok(await until(() => finished(b.L).length === 1), "(a key at its limit)");
  const ce = events(b.L).find((e) => e.type === "turn_error");
  ok(ce?.code === "credit_limit" && /credit limit is used up/.test(ce.message) && seen.length - n0 === 1, "a key's credit limit: said in words, code credit_limit, never retried", ce);
  script = () => ({ status: 404, error: { error: { message: "No endpoints found matching your data policy (Paid model training)." } } });
  const c = newChat("policy");
  H.chats.send(c.id, { id: "p1", text: "hi" });
  ok(await until(() => finished(c.L).length === 1), "(no provider under the data policy)");
  ok(events(c.L).find((e) => e.type === "turn_error")?.code === "no_provider", "no provider under the data policy: said, code no_provider");
  script = () => ({ status: 500, error: { error: { message: `upstream echoed ${KEY}` } } });
  const d = newChat("echo");
  H.chats.send(d.id, { id: "e1", text: "hi" });
  ok(await until(() => finished(d.L).length === 1, 15_000), "(a provider failing, its error quoting the key)");
  const de = events(d.L).find((e) => e.type === "turn_error");
  ok(de && !de.message.includes(KEY) && /\[key\]/.test(de.message) && /Tried 5 times/.test(de.message), "a passing failure is tried again (4 more times), then said; a key in a provider's error is scrubbed", de);
}
{
  // (interrupt, a turn waiting behind another, stopAll)
  let release; gate = new Promise((r) => (release = r));
  script = () => ({ text: "late" });
  const { id, L } = newChat("interrupt");
  H.chats.send(id, { id: "i1", text: "slow" });
  ok(await until(() => events(L).some((e) => e.type === "turn_started")), "(a slow turn)");
  H.chats.interrupt(id);
  ok(await until(() => finished(L).length === 1) && finished(L)[0].outcome === "interrupted", "an interrupt ends the turn at once, interrupted");
  gate = null; release();
  script = () => ({ text: "second answer" });
  H.chats.send(id, { id: "i2", text: "again" });
  ok(await until(() => finished(L).length === 2) && finished(L)[1].outcome === "completed" && events(L).some((e) => e.type === "text_delta" && e.text === "second answer") && !events(L).some((e) => e.type === "text_delta" && e.text === "late"), "the next turn runs, and the interrupted turn's late reply is never delivered");
}
{
  // (the same call again and again: the run ends, saying why)
  script = (b) => ({ call: { name: "ls", args: { path: "." } } });
  const { id, L } = newChat("repeat");
  H.chats.send(id, { id: "r1", text: "loop" });
  ok(await until(() => finished(L).length === 1, 20_000), "(a model repeating one call)");
  ok(finished(L)[0].outcome === "completed" && events(L).some((e) => e.type === "text_delta" && /I stopped: the same ls call 5 times in a row/.test(e.text)) && events(L).filter((e) => e.type === "tool_call_finished" && e.status === "ok").length === REPEAT_STOP - 1, "the same call REPEAT_STOP times in a row ends the run, saying so (never a silent spin)", events(L).filter((e) => e.type === "text_delta").map((e) => e.text));
}
{
  // (a :batch model can't be a chat's, even one kept from before)
  const { id, L } = newChat("gone", "om00000000");
  H.chats.send(id, { id: "g1", text: "hi" });
  ok(await until(() => finished(L).length === 1) && /isn't on this host any more/.test(events(L).find((e) => e.type === "turn_error")?.message ?? ""), "a conversation whose open model was removed says so");
}

{
  // (a key split across two streamed pieces is still scrubbed)
  script = () => ({ pieces: [`here it is: ${KEY.slice(0, 30)}`, `${KEY.slice(30)} and done`] });
  const { id, L } = newChat("split");
  H.chats.send(id, { id: "s1", text: "say it" });
  ok(await until(() => finished(L).length === 1), "(a reply quoting the key in two pieces)");
  const said = events(L).filter((e) => e.type === "text_delta").map((e) => e.text).join("");
  ok(!said.includes(KEY) && !said.includes(KEY.slice(30)) && /here it is: \[key\] and done/.test(said), "a key split across streamed pieces is scrubbed whole", said);
}
{
  // (removing a conversation while its turn runs: nothing of it comes back)
  let release; gate = new Promise((r) => (release = r));
  script = () => ({ text: "late" });
  const { id, L } = newChat("remove");
  H.chats.send(id, { id: "d1", text: "slow" });
  ok(await until(() => events(L).some((e) => e.type === "turn_started")), "(a slow turn)");
  H.chats.remove(id);
  gate = null; release();
  await new Promise((r) => setTimeout(r, 500));
  const leftover = existsSync(join(home, "state", "chats", id)) ? execSync(`find ${join(home, "state", "chats", id)}`).toString() : "";
  ok(!leftover, "a conversation removed while its turn runs: its folder isn't made again (its session not kept)", leftover);
}
{
  // (a free model's Retry-After of a millisecond: still at least a pause between tries, and only so many)
  const free2 = H.models.add({ provider: "openrouter", model: "x/flood:free", name: "Flood", key: KEY });
  const n0 = seen.length;
  script = (b) => (b.model === "x/flood:free" ? { status: 429, headers: { "retry-after": "0.001" }, error: { error: { message: "Rate limit exceeded" } } } : { text: "x" });
  const { id, L } = newChat("flood", free2.id);
  H.chats.send(id, { id: "fl1", text: "hi" });
  ok(await until(() => finished(L).length === 1, 30_000), "(a free model flooding Retry-After)");
  ok(seen.length - n0 <= 9, "a free model's rate limit: at most 8 waits, whatever Retry-After says", seen.length - n0);
  // (a 400 whose words merely contain "rate" isn't tried again)
  const n1 = seen.length;
  script = () => ({ status: 400, error: { error: { message: "Failed to generate a response" } } });
  const g = newChat("gen");
  H.chats.send(g.id, { id: "g1", text: "hi" });
  ok(await until(() => finished(g.L).length === 1) && seen.length - n1 === 1, "a 400 that only contains \"rate\" in a word isn't retried", seen.length - n1);
}
{
  // (a tool call written as text: run before the model goes on, its result told to it)
  script = (b) => (b.messages.some((x) => x.role === "user" && textOf(x.content).startsWith(TEXT_CALL_NUDGE)) ? { text: "ok" } : { text: '{"name": "read", "arguments": {"path": "hello.txt"}}' });
  const { id, L } = newChat("textread");
  H.chats.send(id, { id: "tr1", text: "read it" });
  ok(await until(() => finished(L).length === 1), "(a read written as text)");
  const nudge = seen.at(-1).body.messages.map((x) => textOf(x.content)).find((t) => t.startsWith(TEXT_CALL_NUDGE)) ?? "";
  ok(/Its result:[\s\S]*hi there/.test(nudge), "a tool call written as text is run before the model goes on, and its result is told to it", nudge.slice(0, 300));
}

// ================= the models.* verbs over the real transport: a key never comes back
{
  const p = H.pairingLink();
  const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
  const { client } = await pairedClient({ ...at, device: newDevice() }, { kind: "browser", code: p.code });
  const add = await client.call("models.add", { provider: "openrouter", model: "mistralai/mistral-5-flash", key: KEY });
  const list = await client.call("models.list", {});
  const bad = await client.call("models.add", { provider: "openrouter", model: "x/y:batch", key: KEY });
  ok(add.result?.model?.key === "…" + KEY.slice(-4) && !JSON.stringify(list).includes(KEY) && list.result.strict === false && /Batch API/.test(bad.error?.message ?? ""), "models.add and models.list: the key goes in once and never comes back; a :batch model refused", { add, bad });
  const setOn = await client.call("models.set", { id: add.result.model.id, run: true });
  const badRun = await client.call("models.set", { id: add.result.model.id, run: "yes" });
  ok(add.result.model.run === false && setOn.result?.model?.run === true && setOn.result.model.warning === RUN_WARNING && /run: true or false/.test(badRun.error?.message ?? ""), "models.set run: the person's per-model choice; turned on, its reply carries the plain warning", setOn);
  const rm = await client.call("models.remove", { id: add.result.model.id });
  ok(rm.result?.removed === true && !H.models.get(add.result.model.id), "models.remove");
  client.close?.();
}
H.stop();

// ================= strict mode on a host
{
  const S = startHost({ dir: join(home, "strict"), name: "strict", work: join(home, "strict-work"), origins: [], site: "https://sagebrush.space", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { strict: true, openRouterBase: OR }, log: (s) => logs.push(s) });
  const sm = S.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: KEY });
  script = (b) => (b.messages.some((x) => x.role === "tool") ? { text: "refused, as it should be" } : { call: { name: "write", args: { path: "../escape.txt", content: "x" } } });
  const c = S.chats.create("open", "s"); S.chats.set(c.id, { model: sm.id });
  const L = S.chats.get(c.id);
  S.chats.send(c.id, { id: "s1", text: "escape" });
  ok(await until(() => finished(L).length === 1), "(a strict-mode turn)");
  ok(!seen.at(-1).body.tools.some((t) => t.function?.name === "run") && !existsSync(join(home, "escape.txt")) && events(L).some((e) => e.type === "tool_call_finished" && e.status === "error" && /strict mode/.test(e.body)) && logs.some((l) => /\[open models\] strict on this host/.test(l)), "strict mode: no run offered, a write outside the working folder refused, and the start says so");
  S.stop();
}
server.stop(true);
done();
