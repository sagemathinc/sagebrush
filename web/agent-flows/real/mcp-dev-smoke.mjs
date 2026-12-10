// ci: none (a real model: run nightly on the lane VM, never in CI)
// The MCP path with a real model: Claude Code on a computer, with sagebrush-mcp (as published on PyPI) as its MCP
// server, drives a Sagebrush site (DEV by default) through a browser the person pairs from the link the agent gives.
// What a person demoing it does, end to end: ask; open the link; Connect; Allow; the agent makes a notebook and runs
// it; its answer has the result. Also timed: the link, the grant, and the run's answer after the grant.
//
//   CLAUDE=<claude bin> MCP=<sagebrush-mcp bin> CDP=9333 [ORIGIN=https://dev.sagebrush.space] node mcp-dev-smoke.mjs
//
// CDP: a Chrome already running with --remote-debugging-port (the person's browser). The Claude Code sign-in is the
// environment's own (CLAUDE_CONFIG_DIR); nothing here reads or passes credentials.
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ORIGIN = process.env.ORIGIN ?? "https://dev.sagebrush.space";
const CDP = Number(process.env.CDP ?? 9333);
const BUDGET_MS = Number(process.env.BUDGET_MS ?? 300_000);
const stamp = new Date().toISOString().replace(/[-:T.Z]/g, "").slice(0, 14);
const NB = `/mcp-smoke-${stamp}.ipynb`;
const LINK = /https:\/\/[^\s"'\\]+\/board\/\?pair=[A-Z0-9]+&port=\d+/;
const PROMPT = `Use the sagebrush tools. If a tool says you aren't connected, it gives a link: say the link, then call workspace_connect with wait 180 and wait for it. Once connected, create a Python notebook at ${NB} with one code cell that prints 6*7, run it, and tell me exactly what it printed.`;

const t0 = Date.now(), at = {};
const mark = (k) => { at[k] ??= Date.now() - t0; };
const results = [];
const ok = (c, msg, extra) => { results.push(!!c); console.log((c ? "ok   " : "FAIL ") + msg + (!c && extra !== undefined ? " " + JSON.stringify(extra).slice(0, 400) : "")); };

// ---- the browser: a new tab on the link, then Connect and Allow (Everything, may change files, may run code)
async function cdpTab(url) {
  // (a blank tab, then navigated: /json/new?<url> cuts the url at its first "&", and a link without its port is ignored)
  const t = await (await fetch(`http://127.0.0.1:${CDP}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let n = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const ev = async (expression) => {
    const id = ++n;
    const m = await new Promise((r) => { pend.set(id, r); ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } })); });
    return m.result?.result?.value;
  };
  { const id = ++n; await new Promise((r) => { pend.set(id, r); ws.send(JSON.stringify({ id, method: "Page.navigate", params: { url } })); }); }
  const until = async (js, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(js).catch(() => false)) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };
  return { ev, until, close: async () => { ws.close(); await fetch(`http://127.0.0.1:${CDP}/json/close/${t.id}`).catch(() => {}); } };
}
// (the tab stays open until Claude Code has ended: the agent's page is the person's, open while it works)
const tabs = [];
async function pairIn(link) {
  const tab = await cdpTab(link);
  tabs.push(tab);
  {
    const opened = await tab.until(`!!document.querySelector(".sbag-box button.primary")`, 60_000);
    ok(opened, "the link opens Connect, filled in", opened ? undefined : await tab.ev(`location.href + " | " + document.title + " | " + document.body.innerText.slice(0, 600)`));
    if (!opened) return;
    await tab.ev(`(document.querySelector(".sbag-box button.primary").click(), true)`);
    ok(await tab.until(`[...document.querySelectorAll(".sbag-box h2")].some((x) => x.textContent === "Allow this agent?")`, 30_000), "paired: Allow this agent?");
    await tab.ev(`(() => { const b = [...document.querySelectorAll(".sbag-box")].at(-1), by = (re) => [...b.querySelectorAll("label")].find((l) => re.test(l.textContent))?.querySelector("input[type=checkbox]"); for (const c of [b.querySelector(".folders input"), by(/may change files/), by(/^May run code/)]) if (c && !c.checked) c.click(); [...b.querySelectorAll("button.primary")].pop().click(); return true; })()`);
    mark("allowed");
    // (the notebook the agent makes is what the person then sees, run)
    ok(await tab.until(`document.body.innerText.includes("42")`, BUDGET_MS), "the person sees the notebook's output (42) in the page");
    mark("seen");
  }
}

// ---- Claude Code, with sagebrush-mcp as its only MCP server and only its tools allowed
const dir = mkdtempSync(join(tmpdir(), "sb-mcp-smoke-"));
const cfg = join(dir, "mcp.json");
writeFileSync(cfg, JSON.stringify({ mcpServers: { sagebrush: { command: process.env.MCP ?? "sagebrush-mcp", args: [], env: { SAGEBRUSH_MCP_DEV_ORIGIN: ORIGIN } } } }));
const env = { ...process.env };
delete env.ANTHROPIC_BASE_URL; delete env.ANTHROPIC_API_KEY;
const cc = spawn(process.env.CLAUDE ?? "claude", ["-p", PROMPT, "--mcp-config", cfg, "--strict-mcp-config", "--allowedTools", "mcp__sagebrush", "--output-format", "stream-json", "--verbose"], { env, cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
let buf = "", result = null, model = null, paired = null, tools = [];
cc.stdout.on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\n")) >= 0;) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    let m; try { m = JSON.parse(line); } catch { continue; }
    if (m.type === "system" && m.subtype === "init") { model = m.model; ok(m.mcp_servers?.some((s) => s.name === "sagebrush" && s.status === "connected"), "Claude Code started sagebrush-mcp", m.mcp_servers); }
    if (m.type === "assistant") for (const b of m.message?.content ?? []) if (b.type === "tool_use") { tools.push(b.name); mark("firstTool"); }
    if (m.type === "result") result = m;
    const link = !paired && line.match(LINK)?.[0];
    if (link) { mark("link"); paired = pairIn(link.replace(/\\u0026/g, "&")); }
  }
});
let err = ""; cc.stderr.on("data", (d) => { err += d; });
const code = await Promise.race([new Promise((r) => cc.on("exit", r)), new Promise((r) => setTimeout(() => r("timeout"), BUDGET_MS))]);
if (code === "timeout") cc.kill("SIGTERM");
mark("answered");
await paired?.catch((e) => ok(false, "the browser side", String(e)));
for (const t of tabs) await t.close();

ok(code === 0, "Claude Code ended normally", { code, err: err.slice(-300) });
ok(!!paired, "the agent gave a pairing link");
ok(tools.some((t) => /workspace_create/.test(t)) && tools.some((t) => /run/.test(t)), "the agent made the notebook and ran it", tools);
ok(result && !result.is_error && /\b42\b/.test(result.result ?? ""), "the agent's answer has the run's result (42)", result?.result?.slice(0, 300));
console.log(JSON.stringify({ model, origin: ORIGIN, notebook: NB, ms: at, tools, cost_usd: result?.total_cost_usd ?? null }));
rmSync(dir, { recursive: true, force: true });
const failed = results.filter((x) => !x).length;
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
