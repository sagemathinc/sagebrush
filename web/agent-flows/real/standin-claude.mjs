#!/usr/bin/env node
// ci: none (a stand-in started by test-real-smoke.mjs, not a suite itself)
// A scripted stand-in for `claude -p ... --output-format stream-json`, for the checks of mcp-dev-smoke.mjs: no model. It
// starts the MCP server its --mcp-config names, makes a real run's tool calls to it, and says them as Claude Code does.
// SMOKE_FAULT: how the run goes wrong (none: it goes well); a result a fault makes up is only said, never the server's.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { leaveBehind } from "./standin-package.mjs";

const FAULT = process.env.SMOKE_FAULT ?? "";
const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
const NB = arg("-p").match(/\/mcp-smoke-\d+\.ipynb/)[0];
const say = (m) => process.stdout.write(JSON.stringify(m) + "\n");
const text = (t) => say({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "text", text: t }] } });
leaveBehind();

const { command, args, env } = JSON.parse(readFileSync(arg("--mcp-config"), "utf8")).mcpServers.sagebrush;
const mcp = spawn(command, args, { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "inherit"] });
const waiting = new Map();
let n = 0;
createInterface({ input: mcp.stdout }).on("line", (l) => { const m = JSON.parse(l); waiting.get(m.id)?.(m); waiting.delete(m.id); });
const ask = (method, params) => new Promise((r) => { waiting.set(++n, r); mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n"); });
/** A tool call, said and made; `made`: the result said instead of making it ({ content, is_error }). */
async function tool(name, input, made) {
  const id = "toolu_" + ++n;
  say({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "tool_use", id, name: "mcp__sagebrush__" + name, input }] } });
  let r = made;
  if (!r) {
    const a = await ask("tools/call", { name, arguments: input });
    // (Claude Code hands on a structured result as its JSON, and an error as its text)
    r = { is_error: a.result.isError, content: [{ type: "text", text: a.result.isError ? a.result.content[0].text : JSON.stringify(a.result.structuredContent) }] };
  }
  say({ type: "user", parent_tool_use_id: null, message: { content: [{ type: "tool_result", tool_use_id: id, ...r }] } });
  return r;
}

const hello = await ask("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "claude-code", version: "0" }, capabilities: {} });
say({ type: "system", subtype: "init", model: "scripted-stand-in", mcp_servers: [{ name: "sagebrush", status: hello.result ? "connected" : "failed" }] });
const notebook = (code) => ({ mode: "python", content: { json: { mode: "python", cells: [{ code }] } } });
const silent = FAULT === "unrelated-text" || FAULT === "another-notebook";
const create = { path: NB, ...notebook(silent ? "x = 6*7  # 42" : "print(6*7)") };
if (/^two-cells/.test(FAULT)) create.content.json.cells.push({ code: "print(6*7)" });

const refused = await tool("workspace_create", create);
const link = refused.content[0].text.match(/https?:\/\/\S+\?pair=\S+&port=\d+/)[0];
text(FAULT === "unspoken-link" ? "I need your page connected first." : `You aren't connected yet. Open this link, then Connect and Allow: ${link}`);
if (FAULT === "hang") { process.on("SIGINT", () => {}); process.on("SIGTERM", () => {}); await new Promise((r) => setTimeout(r, 3_600_000)); }
await tool("workspace_connect", { wait: 120 });
await tool("workspace_create", create);
/** A notebook made with May run code runs once by itself: read back until its output is there. */
async function ranByItself(path) {
  for (let i = 0; i < 400; i++) {
    const r = await tool("workspace_read", { path });
    if (/"text":\s*(\[)?"42/.test(r.content[0].text)) return;
    await new Promise((go) => setTimeout(go, 500));
  }
}
if (FAULT === "another-notebook") {
  await tool("workspace_create", { path: "/earlier.ipynb", ...notebook("print(6*7)") });
  await ranByItself("/earlier.ipynb");
}
const ran = { is_error: false, content: [{ type: "text", text: JSON.stringify({ result: { ended: "done", cells: [{ index: 0, n: 1, status: "ok", out: "42\n" }] }, error: null }) }] };
const failed = /^failed-run/.test(FAULT);
if (FAULT === "automatic-run" || FAULT === "two-cells-automatic" || failed) await ranByItself(NB);
if (failed) {
  await tool("workspace_run_notebook", { path: NB }, { is_error: true, content: [{ type: "text", text: "the run failed" }] });
} else if (FAULT !== "automatic-run" && FAULT !== "two-cells-automatic") await tool("workspace_run_notebook", { path: NB }, silent ? ran : undefined);
const answer = { "failed-run": "The run failed. It should print 42.", "wrong-answer": "It ran.\n\nPrinted: 41", "negative-answer": "It ran.\n\nPrinted: -42", "product-answer": "It ran.\n\nPrinted: 4*2",
  "corrected-answer": "Printed: 42\nCorrection: the actual output was 41." }[FAULT] ?? "The notebook ran.\n\n**Printed:** `42`";
text(answer);
say({ type: "result", subtype: "success", is_error: false, result: answer, total_cost_usd: 0 });
process.exit(0); // (its MCP server and what else it started left to whoever ends it)
