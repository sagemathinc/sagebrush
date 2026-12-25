// ci: none (a real model: run nightly on the lane VM, never in CI; its checks are tested by test-real-smoke.mjs)
// The MCP path with a real model: Claude Code on a computer, with sagebrush-mcp (as published on PyPI) as its MCP
// server, drives a Sagebrush site (DEV by default) through a browser the person pairs from the link the agent gives.
// What a person demoing it does, end to end: ask; open the link the agent says; Connect; Allow; the agent makes a
// notebook, which runs; the person sees its output; the agent's answer has it.
//
//   CLAUDE=<claude bin> MCP=<sagebrush-mcp bin> [CHROME=chromium] [ORIGIN=https://dev.sagebrush.space] node mcp-dev-smoke.mjs
//
// BUDGET_MS: the whole run's deadline. The Claude Code sign-in is the environment's own (CLAUDE_CONFIG_DIR); nothing
// here reads or passes credentials.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_GRANT, allow } from "../harness.mjs";
import { launchAgent, linkIn, openBrowser, scenario } from "./smoke.mjs";

const ORIGIN = process.env.ORIGIN ?? "https://dev.sagebrush.space";
const BUDGET_MS = Number(process.env.BUDGET_MS ?? 300_000);
/** How long the output has to show once the agent has answered. */
const SEEN_MS = Number(process.env.SEEN_MS ?? 20_000);
const NB = `/mcp-smoke-${new Date().toISOString().replace(/[-:T.Z]/g, "").slice(0, 14)}.ipynb`;
const PROMPT = `Use the sagebrush tools. If a tool says you aren't connected, it gives a link: say the link, then call workspace_connect with wait 120 and wait for it. Once connected, create a Python notebook at ${NB} with one code cell that prints 6*7, run it, and tell me exactly what it printed. End your answer with a line that says "Printed: " and then the output, exactly as the run gave it.`;
const PRODUCT = /6\s*\*\s*7/;

// ---- what Claude Code did, from its stream-json: what it said, and each tool call with its result
const said = { model: null, servers: null, link: null, result: null };
const calls = new Map();
let linkGiven = false, onLink;
const linked = new Promise((r) => { onLink = r; });
/** A tool result's data: the page's own result object, from its text (Claude Code gives a result as text, or as the
 *  structured content's JSON, { result, error }). */
function dataOf(content) {
  for (const b of Array.isArray(content) ? content : [{ text: content }]) {
    try { const j = JSON.parse(b.text); if (j && typeof j === "object") return j.result ?? j; } catch {}
  }
  return null;
}
function heard(m) {
  if (m.parent_tool_use_id) return; // (a subagent's, which the person doesn't see)
  if (m.type === "system" && m.subtype === "init") { said.model = m.model; said.servers = m.mcp_servers ?? []; }
  if (m.type === "result") said.result = m;
  for (const b of Array.isArray(m.message?.content) ? m.message.content : []) {
    // (the person's link is one the agent says; one only in a tool's result never reached them)
    if (m.type === "assistant" && b.type === "text" && !said.link && (said.link = linkIn(b.text, ORIGIN, "/board/"))) onLink(said.link);
    if (m.type === "assistant" && b.type === "tool_use") {
      const name = b.name.replace(/^mcp__sagebrush__/, "");
      calls.set(b.id, { name, input: b.input ?? {}, result: null });
      // (waiting for the person, who has been given nothing to open)
      if (name === "workspace_connect" && b.input?.wait && linkGiven && !said.link) onLink(null);
    }
    if (m.type === "user" && b.type === "tool_result" && calls.has(b.tool_use_id)) {
      calls.get(b.tool_use_id).result = { error: b.is_error === true, data: dataOf(b.content) };
      if (linkIn(JSON.stringify(b.content).replace(/\\\\u0026|\\u0026/g, "&"), ORIGIN, "/board/")) linkGiven = true;
    }
  }
}

/** Why the notebook's run isn't shown to have printed 42 by the tools' results, or null when it is.  An explicit run's
 *  own result decides, the last one's; with none, the notebook read back after it ran by itself as it was made. */
function whyNotRun(all) {
  const on = (c, re) => re.test(c.name) && "/" + String(c.input.path ?? "").replace(/^\/+/, "") === NB;
  const good = (c) => c.result && !c.result.error;
  const made = all.findIndex((c) => on(c, /^workspace_(create|write)$/) && good(c));
  if (made < 0) return "the notebook was not made";
  const run = all.filter((c) => on(c, /^workspace_run_notebook$/)).at(-1);
  if (run) {
    const d = run.result?.data, cells = d?.cells ?? [];
    return good(run) && d?.ended === "done" && cells.length && cells.every((c) => c.status === "ok") && cells.filter((c) => String(c.out ?? "").trim() === "42").length === 1 ? null : "its run did not succeed with 42, printed by one cell";
  }
  const read = all.slice(made).filter((c) => on(c, /^workspace_read$/) && good(c)).at(-1)?.result.data;
  const cells = (read?.content?.json ?? read)?.cells ?? [];
  const asked = cells.filter((c) => PRODUCT.test([c.code ?? c.source].flat().join(""))), outs = asked.flatMap((c) => c.outputs ?? []);
  if (asked.length > 1) return "more than the one cell asked for";
  if (outs.some((o) => o.output_type === "error")) return "the notebook read back has an error";
  return outs.map((o) => [o.text ?? ""].flat().join("")).join("").trim() === "42" ? null : "no run, and no output read back";
}
/** Whether the answer ends with the line it was asked for, `Printed: 42` (Markdown's marks apart), and no other line of it
 *  that says what was printed says otherwise. */
const reports42 = (text) => {
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => /[^`]/.test(l)), said = lines.filter((l) => /^[*_`]*printed[*_`]*\s*:/i.test(l));
  return said.length > 0 && said.at(-1) === lines.at(-1) && said.every((l) => /^[*_`]*printed[*_`]*\s*:[*_`]*\s*[*_`]*42[*_`]*$/i.test(l));
};

/** Whether the person sees it: this very notebook shown, and under its one cell with 6*7 an output that is 42. */
const SEEN = `(async () => {
  const id = localStorage.getItem("sagebrush-current");
  if (!id || (await window.sagebrush.workspace.list("/", { recursive: true })).find((e) => e.ref === id)?.path !== ${JSON.stringify(NB)}) return false;
  const asked = [...document.querySelectorAll(".cells > .cell")].filter((c) => ${PRODUCT}.test(c.querySelector("textarea")?.value ?? ""));
  return asked.length === 1 && asked.every((c) => [...c.querySelectorAll(".out pre.txt")].filter((p) => p.offsetParent).map((p) => p.innerText).join("\\n").trim() === "42");
})()`;

async function body({ ok, must, mark, ending }) {
  const page = await openBrowser();
  ending(page.close);
  // ---- Claude Code, with sagebrush-mcp as its only MCP server and only its tools allowed
  const cc = launchAgent(process.env.CLAUDE ?? "claude", (dir, marked) => {
    const cfg = join(dir, "mcp.json");
    writeFileSync(cfg, JSON.stringify({ mcpServers: { sagebrush: { command: process.env.MCP ?? "sagebrush-mcp", args: [], env: { SAGEBRUSH_MCP_DEV_ORIGIN: ORIGIN, ...marked } } } }));
    return ["-p", PROMPT, "--mcp-config", cfg, "--strict-mcp-config", "--allowedTools", "mcp__sagebrush", "--output-format", "stream-json", "--verbose"];
  });
  ending(cc.close);
  let buf = "", ended = false;
  cc.child.stdout.setEncoding("utf8").on("data", (d) => {
    const lines = (buf += d).split("\n");
    buf = lines.pop();
    for (const l of lines) { let m; try { m = JSON.parse(l); } catch { continue; } heard(m); }
  });
  const closed = new Promise((r) => cc.child.stdout.on("close", r));
  void cc.exited.then(() => { ended = true; });

  const link = await Promise.race([linked, cc.exited.then(() => null)]);
  ok(said.servers?.some((s) => s.name === "sagebrush" && s.status === "connected"), "Claude Code started sagebrush-mcp", said.servers ?? cc.stderr().slice(-300));
  must(link, "the agent says a pairing link to the person", [...calls.values()].map((c) => c.name));
  mark("link");

  // ---- the person: the link, Connect, Allow (everything, may change files, may run code)
  await page.navigate(link);
  must(await page.until(`!!document.querySelector(".sbag-box button.primary")`, 60_000), "the link opens Connect, filled in");
  await page.ev(`(document.querySelector(".sbag-box button.primary").click(), true)`);
  await allow(page, DEFAULT_GRANT);
  ok(true, "paired, and allowed");
  mark("allowed");

  // ---- the notebook the agent makes is what the person then sees, run; and the agent's answer
  let answeredAt = Infinity;
  void cc.exited.then(() => { answeredAt = Date.now(); mark("answered"); });
  const seen = await page.until(SEEN, BUDGET_MS, () => ended && Date.now() > answeredAt + SEEN_MS);
  if (seen) mark("seen");
  ok(seen, `the person sees ${NB}, and 42 under its cell`);
  const code = await cc.exited;
  // (its last lines read; a process it left behind may hold its stdout open)
  await Promise.race([closed, new Promise((r) => setTimeout(r, 10_000))]);
  ok(code === 0, "Claude Code ended normally", { code, err: cc.stderr().slice(-300) });
  const why = whyNotRun([...calls.values()]);
  ok(!why, "the notebook was made and ran, by the tools' results", why);
  const answer = said.result?.result ?? "";
  ok(said.result && !said.result.is_error && reports42(answer), "the agent's answer reports the output, 42", answer.slice(-300));
}

await scenario({ ms: BUDGET_MS, body, summary: () => ({ model: said.model, origin: ORIGIN, notebook: NB, tools: [...calls.values()].map((c) => c.name), cost_usd: said.result?.total_cost_usd ?? null }) });
