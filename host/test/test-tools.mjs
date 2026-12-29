// The agents' tools (host/src/tools/): the tool table, the loopback endpoint where a conversation's token alone says
// which conversation a call is from, the MCP server the agents start (stdio, relaying only), and how each agent program
// is told about it with the token never on a command line. Then ask_person end to end: the MCP config Claude Code's
// driver wrote, its server started as Claude Code would, a call, and the conversation marked as waiting for the person.
//   bun host/test/test-tools.mjs
// ci: checks.1 order=56 runner=bun
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Chats } from "../src/chats/chats.ts";
import { claudeMcpConfig, claudeQuiet, codexMcpEnv, codexMcpOverrides, codexQuiet, defaultServer, ENV_TOKEN, ENV_URL } from "../src/tools/agent-config.ts";
import { registerChatTools } from "../src/tools/chat-tools.ts";
import { startToolEndpoint } from "../src/tools/endpoint.ts";
import { SERVER_NAME } from "../src/tools/server.ts";
import { MAX_RESULT, ToolTable } from "../src/tools/table.ts";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done } = check("tools");
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
const STUB_LOG = join(home, "stub.log");
process.env.STUB_LOG = STUB_LOG;
const stubRuns = () => (existsSync(STUB_LOG) ? readFileSync(STUB_LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.argv) : []);
const throws = (f, re, what) => { let e = null; try { f(); } catch (x) { e = x; } ok(e && re.test(e.message), what, e?.message); };

// ================= the table
const logged = [];
const T = new ToolTable((s) => logged.push(s));
T.register({ name: "echo", description: "says which conversation called", inputSchema: { type: "object" }, handler: (chat, a) => `${chat}:${a.x ?? ""}` });
T.register({ name: "boom", description: "fails", inputSchema: { type: "object" }, handler: () => { throw new Error("disk on fire\nat line 2"); } });
T.register({ name: "big", description: "a long result", inputSchema: { type: "object" }, handler: () => ({ text: "x".repeat(MAX_RESULT + 10) }) });
throws(() => T.register({ name: "echo", description: "", inputSchema: {}, handler: () => "" }), /twice/, "a tool registered twice: refused");
throws(() => T.register({ name: "Bad-Name", description: "", inputSchema: {}, handler: () => "" }), /tool name/, "a tool name outside [a-z0-9_]: refused");
ok(JSON.stringify(T.list().map((t) => t.name).slice(0, 3)) === '["echo","boom","big"]' && T.list().every((t) => !("handler" in t)), "the list: names, descriptions and schemas only");
ok((await T.call("c1", "echo", { x: "1" })).text === "c1:1", "a call runs for the conversation it's given");
const unk = await T.call("c1", "nope", {});
ok(unk.isError && /no tool nope/.test(unk.text), "an unknown tool: an error the agent reads, not a throw", unk);
ok((await T.call("c1", "echo", [1])).isError && (await T.call("c1", "echo", "str")).isError && (await T.call("c1", 42, {})).isError, "arguments that aren't an object, or a name that isn't a string: errors");
const bm = await T.call("c1", "boom", {});
ok(bm.isError && bm.text === "boom failed: disk on fire" && logged.some((l) => /line 2/.test(l)), "a handler's failure: one line to the agent, the whole of it in the log", bm);
const bg = await T.call("c1", "big", {});
ok(bg.text.length <= MAX_RESULT && /\[cut/.test(bg.text), "a result past the cap: cut to at most the cap, its note included, and says so", bg.text.length);
// (review round 1: arguments checked against the tool's schema; anything thrown answered in one line)
T.register({ name: "strict", description: "a schema", inputSchema: { type: "object", properties: { question: { type: "string" }, n: { type: "integer" } }, required: ["question"], additionalProperties: false }, handler: (c, a) => `ok:${a.question}` });
T.register({ name: "odd", description: "throws an object with no string form", inputSchema: { type: "object" }, handler: () => { throw Object.create(null); } });
T.register({ name: "edge", description: "exactly the cap, then one more", inputSchema: { type: "object", properties: { n: { type: "integer" } } }, handler: (c, a) => ({ text: "y".repeat(a.n) }) });
ok((await T.call("c1", "echo", null)).isError && /must be an object/.test((await T.call("c1", "echo", null)).text), "arguments null: refused, as not an object");
ok((await T.call("c1", "echo", undefined)).text === "c1:", "no arguments at all: an empty object");
const st = await T.call("c1", "strict", { question: "continue?", tag: "demo" });
ok(st.isError && /no argument tag, and nothing was done; it takes [a-z_]+(, [a-z_]+)*\.$/.test(st.text), "an argument the schema doesn't list (additionalProperties false): refused, with those there are", st);
ok((await T.call("c1", "strict", {})).isError && (await T.call("c1", "strict", { question: 5 })).isError && (await T.call("c1", "strict", { question: "q", n: 1.5 })).isError, "a required argument missing, or one of the wrong type: refused");
const mis = await T.call("c1", "strict", { q: "continue?" });
ok(mis.isError && /no argument q, and nothing was done; it takes question, /.test(mis.text), "a required argument by a wrong name: that name is refused, with those there are", mis);
ok((await T.call("c1", "strict", { question: "q", n: 2 })).text === "ok:q", "…and arguments that fit: the handler runs");
const od = await T.call("c1", "odd", {});
ok(od.isError && /^odd failed: /.test(od.text) && !/\n/.test(od.text), "a handler throwing something with no string form: still one line, never a throw", od);
ok((await T.call("c1", "edge", { n: MAX_RESULT })).text.length === MAX_RESULT && (await T.call("c1", "edge", { n: MAX_RESULT + 1 })).text.length <= MAX_RESULT, "a result of exactly the cap: whole; one character more: cut within the cap");

// ================= the endpoint
const live = new Set(["chat-a", "chat-b"]);
const E = startToolEndpoint({ tools: T, known: (c) => live.has(c) });
const ta = E.tokenFor("chat-a"), tb = E.tokenFor("chat-b");
ok(/^[A-Za-z0-9_-]{43}$/.test(ta) && ta !== tb && E.tokenFor("chat-a") === ta, "each conversation its own token (stable while the host runs)");
const post = (path, body, token, headers = {}) => fetch(`${E.url}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: JSON.stringify(body) });
const call = async (token, name, args) => { const r = await post("/tools/call", { name, arguments: args }, token); return r.ok ? r.json() : { status: r.status }; };
ok((await call(ta, "echo", { x: "y" })).text === "chat-a:y" && (await call(tb, "echo", {})).text === "chat-b:", "a call is for the token's conversation");
ok((await call(ta, "echo", { chat: "chat-b", conversation: "chat-b" })).text === "chat-a:", "…whatever the call's own arguments claim");
ok((await (await post("/tools/list", {}, ta)).json()).tools.length === T.names().length, "tools/list with a token: the tools");
ok((await call(undefined, "echo", {})).status === 403 && (await call("A".repeat(43), "echo", {})).status === 403 && (await call(ta + "x", "echo", {})).status === 403, "no token, a token this host didn't give, a malformed one: 403");
live.delete("chat-b");
ok((await call(tb, "echo", {})).status === 403, "a conversation that's gone: its token is refused");
E.forget("chat-a");
ok((await call(ta, "echo", {})).status === 403, "forget(): the token stops at once");
const tc = (live.add("chat-c"), E.tokenFor("chat-c"));
ok((await fetch(`${E.url}/tools/list`, { headers: { authorization: `Bearer ${tc}` } })).status === 405, "anything but POST: 405");
ok((await post("/tools/list", {}, tc, { host: "evil.example:1234" })).status === 421, "a Host that isn't this loopback address: refused (a name a web page could resolve here)");
ok((await (await post("/tools/call", "not an object", tc)).status) === 400 && (await post("/tools/other", {}, tc)).status === 404, "a body that isn't an object: 400; another path: 404");
ok(E.url.startsWith("http://127.0.0.1:"), "the endpoint is on loopback only");

// ================= the MCP server the agent starts
function mcp(env) {
  const p = spawnTracked(process.execPath, [defaultServer().args[0]], { env: { PATH: process.env.PATH, ...env }, stdio: ["pipe", "pipe", "pipe"] });
  let buf = ""; const got = new Map();
  p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); got.set(m.id, m); } });
  let n = 0;
  return {
    p,
    req: async (method, params) => { const id = ++n; p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); await until(() => got.has(id), 10_000); return got.get(id); },
    raw: (line) => p.stdin.write(line + "\n"),
    got: (id) => got.get(id),
    stop: () => { try { p.kill(); } catch {} },
  };
}
{
  const S = mcp({ [ENV_URL]: E.url, [ENV_TOKEN]: tc });
  const init = await S.req("initialize", { protocolVersion: "2025-06-18" });
  ok(init.result?.serverInfo?.name === "sagebrush_host" && init.result.capabilities?.tools, "initialize: the server and its tools capability", init);
  // (an entry of the person's with the host's name is mixed with it by Codex, or stops it; Claude Code drops it)
  const told = ["../../web/agents/connect.md", "../../engine/py-mcp/README.md"].flatMap((f) => { const t = readFileSync(new URL(f, import.meta.url), "utf8"); return [...t.matchAll(/claude mcp add (?:--scope \w+ )?(\S+) --|"mcpServers": \{ "([^"]+)"/g)].map((m) => m[1] ?? m[2]); });
  ok(told.length > 3 && !told.includes(SERVER_NAME) && claudeQuiet.every((t) => t.startsWith(`mcp__${SERVER_NAME}__`)) && codexQuiet.every((t) => t === "-c" || t.startsWith(`mcp_servers.${SERVER_NAME}.tools.`)), "the host's server has a name that no server people are told to add has, and what's never asked about is under it alone", told);
  const tl = await S.req("tools/list", {});
  ok(tl.result?.tools?.map((t) => t.name).slice(0, 3).join() === "echo,boom,big", "tools/list: the host's tools, relayed");
  const r = await S.req("tools/call", { name: "echo", arguments: { x: "z" } });
  ok(r.result?.content?.[0]?.text === "chat-c:z" && !r.result.isError, "tools/call: relayed, for the token's conversation");
  const e = await S.req("tools/call", { name: "boom", arguments: {} });
  ok(e.result?.isError === true && /boom failed/.test(e.result.content[0].text), "a tool's error comes back as isError");
  ok((await S.req("ping", {})).result && (await S.req("resources/list", {})).error?.code === -32601, "ping answers; other methods: -32601");
  S.raw("{not json");
  ok((await S.req("ping", {})).result, "a line that isn't JSON doesn't stop it");
  // (review round 1: MCP's version negotiation, and JSON-RPC requests checked)
  const v = await S.req("initialize", { protocolVersion: "2099-01-01" });
  ok(v.result?.protocolVersion === "2025-06-18", "initialize with a version it doesn't speak: answered with its newest (2025-06-18)", v.result);
  ok((await S.req("initialize", { protocolVersion: "2025-03-26" })).result?.protocolVersion === "2025-03-26", "…one it speaks: that one");
  S.raw(JSON.stringify({ id: 9005, method: "ping" }));
  await until(() => S.got(9005), 5000);
  ok(S.got(9005)?.error?.code === -32600, "a request without jsonrpc 2.0: -32600, not answered as a ping", S.got(9005));
  S.raw(JSON.stringify({ jsonrpc: "2.0", id: 9006, method: "ping", params: 3 }));
  await until(() => S.got(9006), 5000);
  ok(S.got(9006)?.error?.code === -32600, "params that aren't an object or list: -32600");
  S.stop();
  const bad = mcp({ [ENV_URL]: "http://evil.example:80", [ENV_TOKEN]: tc });
  const br = await bad.req("tools/call", { name: "echo", arguments: {} });
  ok(br.result?.isError && /isn't connected to a host/.test(br.result.content[0].text), "a host URL that isn't loopback: refused, the token never sent there");
  bad.stop();
}

// ================= how each agent is told: the token never on a command line
{
  const srv = defaultServer();
  const cfg = JSON.parse(claudeMcpConfig(srv, E.url, tc));
  ok(cfg.mcpServers.sagebrush_host.env[ENV_TOKEN] === tc && cfg.mcpServers.sagebrush_host.env[ENV_URL] === E.url && !cfg.mcpServers.sagebrush_host.args.some((a) => a.includes(tc)), "Claude Code's MCP config: the token in the server's env (the file is private), not in its args");
  const ov = codexMcpOverrides(srv);
  ok(ov.every((a) => !a.includes(tc)) && ov.some((a) => a.includes(`env_vars=["${ENV_URL}","${ENV_TOKEN}"]`)), "Codex's -c overrides: the server, and the variables it gets by NAME only");
  ok(JSON.stringify(codexMcpEnv(E.url, tc)) === JSON.stringify({ [ENV_URL]: E.url, [ENV_TOKEN]: tc }), "…their values go in Codex's environment");
}

// ================= ask_person, end to end through each driver's real configuration
{
  const tools = new ToolTable();
  let C = null;
  const EP = startToolEndpoint({ tools, known: (c) => !!C?.get(c) });
  const srv = defaultServer();
  C = new Chats({
    dir: join(home, "chats"),
    claude: { cwd: join(home, "work"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: (chat) => claudeMcpConfig(srv, EP.url, EP.tokenFor(chat)), system: "x" },
    codex: { cwd: join(home, "work"), bin: () => join(STUBS, "codex"), overrides: codexMcpOverrides(srv), env: (chat) => codexMcpEnv(EP.url, EP.tokenFor(chat)) },
    account: () => ({ id: "default", configDir: join(home, "codex-home") }),
  });
  registerChatTools(tools, C);
  const m = C.create("claude", "asks");
  C.send(m.id, { id: "m1", text: "hello" });
  const L = C.get(m.id);
  ok(await until(() => L.after(0).some((e) => e.params.event?.type === "turn_finished"), 15_000), "a Claude Code turn ran (the stub)");
  const run = stubRuns().find((r) => r.argv.includes("--mcp-config"));
  const cfgFile = run?.argv[run.argv.indexOf("--mcp-config") + 1];
  const cfgText = cfgFile && existsSync(cfgFile) ? readFileSync(cfgFile, "utf8") : "";
  const token = EP.tokenFor(m.id);
  ok(cfgText.includes(token) && (statSync(cfgFile).mode & 0o777) === 0o600, "the driver wrote the MCP config with this conversation's token, to a 0600 file");
  ok(!run.argv.some((a) => a.includes(token)), "Claude Code's argv: no token");
  // (start the server exactly as Claude Code would, from that config)
  const conf = JSON.parse(cfgText).mcpServers.sagebrush_host;
  const p = spawnTracked(conf.command, conf.args, { env: { PATH: process.env.PATH, ...conf.env }, stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  p.stdout.on("data", (d) => { out += d; });
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "ask_person", arguments: { question: "Which dataset should I use?" } } }) + "\n");
  ok(await until(() => out.includes('"id":1'), 10_000) && /Asked \(q1\)/.test(out) && /go on with everything/.test(out), "ask_person through the agent's MCP server: answered at once (never waits), told to go on", out);
  try { p.kill(); } catch {}
  const asked = L.after(0).find((e) => e.method === "chat.ask");
  // (a proxy in the environment, as many offices have: the calls still go straight to the host on this computer)
  {
    const seen = [], proxy = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => { seen.push(r.url); return new Response("no", { status: 502 }); } });
    const via = `http://127.0.0.1:${proxy.port}`;
    const q = spawnTracked(conf.command, conf.args, { env: { PATH: process.env.PATH, HTTP_PROXY: via, http_proxy: via, ALL_PROXY: via, ...conf.env }, stdio: ["pipe", "pipe", "pipe"] });
    let got = "";
    q.stdout.on("data", (d) => { got += d; });
    q.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list" }) + "\n");
    ok(await until(() => got.includes('"id":7'), 10_000) && got.includes('"ask_person"') && seen.length === 0, "with HTTP_PROXY set, the agent's tool calls go to this computer's host and nowhere else", { got: got.slice(0, 200), seen });
    try { q.kill(); } catch {}
    proxy.stop(true);
  }
  ok(asked?.params.text === "Which dataset should I use?" && asked.params.id === "q1" && C.list().find((c) => c.id === m.id).questions?.[0]?.id === "q1", "…the question is in the conversation (chat.ask), and in the list as waiting for the person");
  // (what's asked is checked, and never cut: test-questions.mjs has the rest)
  for (const [why, a] of [["empty", { question: "   " }], ["missing", {}], ["too long", { question: "q".repeat(4001) }], ["no questions", { questions: [] }], ["four", { questions: ["a", "b", "c", "d"].map((question) => ({ question })) }], ["both forms", { question: "a", questions: [{ question: "b" }] }], ["a stray field", { questions: [{ question: "a", header: "b" }] }]])
    ok((await tools.call(m.id, "ask_person", a)).isError && C.openQuestions(m.id).length === 1, `ask_person, ${why}: an error, and nothing asked`);
  // (Codex: the token in its environment, never its argv)
  const k = C.create("codex", "codex");
  C.send(k.id, { id: "k1", text: "hello" });
  ok(await until(() => C.get(k.id).after(0).some((e) => e.params.event?.type === "turn_finished"), 15_000), "a Codex turn ran (the stub)");
  const ktoken = EP.tokenFor(k.id);
  const crun = stubRuns().find((r) => r.argv.at(-1) === "app-server");
  ok(crun && crun.argv.every((a) => !a.includes(ktoken)) && crun.argv.some((a) => a.startsWith("mcp_servers.sagebrush_host.env_vars=")), "Codex's argv: the MCP server and its variables' names, no token", crun?.argv);
  ok(crun.sbNames?.includes(ENV_TOKEN) && crun.sbNames.includes(ENV_URL), "…the token is in Codex's environment (for its MCP server to inherit)", crun?.sbNames);
  C.stopAll(); EP.stop();
}
E.stop();
done();
