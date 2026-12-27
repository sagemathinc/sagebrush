// ci: web-hosts.1 order=61 runner=bun chrome
// What an agent in the browser posts is on the person's Board like any other (agents/global/board.ts, board/view.ts), in
// headless Chrome with two assembled hosts paired and somebody signed in. An open model (a stand-in for OpenRouter) does
// what one did for a person: board_search, board_post, board_read, board_reply, board_claim, board_done, in one turn. The
// person then looks at the Board: with it open all the while, opened afterwards, after a reload, in a second tab, in
// another browser of theirs, and on both hosts.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-browser-board.mjs
//   SHOTS=<a folder that is there>: pictures of the Board
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/src/main.ts";
import { check, tempHome, until } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { ok, done } = check("agents-browser-board");
const KEY = "sk-or-v1-" + "fedcba9876543210".repeat(4), TITLE = "Agent environment test: board post";

// ---- the model: its tool calls, by a word of the person's message; @T@ is the thread its post made
const POST = { board_post: { title: TITLE, text: "Trying out the message board from the browser." } };
const SCRIPTS = {
  TRYBOARD: [{ board_search: { query: "environment test" } }, POST, { board_read: {} }, { board_reply: { thread: "@T@", text: "A reply to my own thread." } }, { board_claim: { thread: "@T@" } }, { board_done: { thread: "@T@", result: "It all works." } }],
  STARTONE: [{ board_post: { title: "Which plots are wanted?", text: "Zeta or gamma?", kind: "question" } }],
};
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, content-type, http-referer, x-title", "access-control-allow-methods": "GET, POST, OPTIONS" };
const results = [];
const words = (m) => (typeof m?.content === "string" ? m.content : (m?.content ?? []).map((c) => c.text ?? "").join(""));
const chunk = (delta, finish = null) => `data: ${JSON.stringify({ id: "sb", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta, finish_reason: finish }], ...(finish ? { usage: { prompt_tokens: 40, completion_tokens: 5 } } : {}) })}\n\n`;
const model = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
  const url = new URL(r.url), json = (x) => Response.json(x, { headers: CORS });
  if (r.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...CORS, "access-control-allow-headers": r.headers.get("access-control-request-headers") ?? "*" } });
  if (url.pathname === "/api/v1/models") return json({ data: [{ id: "tiny/agent-1b", name: "Tiny: Agent 1B", context_length: 32768, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1766000000 }] });
  if (url.pathname === "/api/v1/key") return json({ data: { limit: 2, limit_remaining: 1.5, usage: 0.5 } });
  if (url.pathname !== "/api/v1/chat/completions") return new Response("", { status: 404, headers: CORS });
  const msgs = (await r.json()).messages ?? [], last = msgs.map((m) => m.role).lastIndexOf("user"), had = msgs.slice(last + 1).filter((m) => m.role === "tool").map(words);
  if (had.length) results.push(had.at(-1));
  const key = Object.keys(SCRIPTS).find((k) => words(msgs[last]).includes(k)), next = (SCRIPTS[key] ?? [])[had.length], thread = had.map((t) => /Posted as (t[0-9a-f]{10})/.exec(t)?.[1]).find(Boolean) ?? "";
  const out = next
    ? chunk({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `call${had.length}`, type: "function", function: { name: Object.keys(next)[0], arguments: JSON.stringify(Object.values(next)[0]).replace("@T@", thread) } }] }) + chunk({}, "tool_calls")
    : chunk({ role: "assistant", content: `finished ${key} after ${had.length} calls` }) + chunk({}, "stop");
  return new Response(`${out}data: [DONE]\n\n`, { headers: { ...CORS, "content-type": "text/event-stream" } });
} });

// ---- the site, somebody signed in, and two hosts
let dist;
const port = await startServe(() => (dist = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/api/share/me") return Response.json({ account_id: "acct-1", name: "Ada", email: "ada@example.com", usage: 0, limits: null });
  const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
  for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
  return new Response(a.body, { status: a.status, headers });
} });
const origin = `http://127.0.0.1:${site.port}`, home = tempHome("sb-agents-browser-board-");
const mk = (name) => startHost({ dir: join(home, name), name, home, work: join(home, `${name}-w`), port: 0, origins: [origin], site: origin, given: { claude: null, codex: null }, log: () => {} });
const H = [mk("lite"), mk("dev")], S = new Set(["global", "host"]);

const B = await browser({ plain: true }), B2 = await browser({ plain: true });
const BOARD = "#board-page", SETUP = `(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), localStorage.setItem("sb-open-model-openrouter", ${JSON.stringify(`http://127.0.0.1:${model.port}/api/v1`)}), localStorage.setItem("sb-open-model-keys-v1", ${JSON.stringify(JSON.stringify({ openrouter: KEY }))}), true)`;
const text = (P, q = BOARD) => P.ev(`(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`);
const seen = async (P, expr, ms = 15_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
const click = async (P, find) => {
  await P.until(`!!${find}`);
  const [x, y] = await P.ev(`(() => { const e = ${find}; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
};
const shot = async (P, name) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
const on = `document.querySelectorAll("#threads .thost .conn.on").length === 2`;
const openPage = async (P, q = "&chat") => { await P.navigate(`${origin}/agents/?speed=20&ui=next&n=${Math.random()}${q}`); await P.until(on, 20_000); };
const setUp = async (P) => {
  B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
  await P.navigate(`${origin}/agents/?speed=20&setup=1`);
  await P.ev(SETUP);
  for (const h of H) {
    await P.navigate(`${origin}/agents/?speed=20&n=${Math.random()}#${h.transport.pairing().query}`);
    await P.until(`!!document.querySelector("dialog[open] .sb-yes")`);
    await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
    await P.until(`!!document.querySelector('#threads .thost[data-key="host:${h.transport.keys.id}"] .conn.on')`, 20_000);
  }
};
const say = async (P, word) => {
  await P.draft(`please ${word}`); await P.key("Enter", { modifiers: 8 });
  return seen(P, `document.querySelector("#log").innerText.includes("finished ${word}") && document.querySelector("#stop").hidden`, 40_000);
};
const board = (P) => click(P, `document.querySelector("#side-board")`);
const LOOK = async (name, P) => { console.log(`--- ${name}\n${(await text(P)).replace(/^/gm, "    ")}`); await shot(P, name); };

try {
  const P = await B.tab(), Q = await B2.tab();
  await setUp(P); await setUp(Q);
  await openPage(P);
  await P.ev(`(document.getElementById("who").click(), document.querySelector("#who-info .om-who-use").click(), true)`);
  await P.until(`!!document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]')`);
  await P.ev(`(document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]').click(), true)`);
  await P.until(`!document.querySelector(".om-dlg .om-use").disabled`);
  await P.ev(`(document.querySelector(".om-dlg .om-use").click(), true)`);
  await P.until(`!document.querySelector(".om-dlg")`);
  // (the Board, open in a second tab all the while)
  const T = await B.tab(); await openPage(T, "&board"); await sleep(1500);
  await LOOK("before-second-tab", T);
  ok(await say(P, "TRYBOARD"), "BB-turn: an open model in the browser goes through the board's tools", results);
  console.log(results.join("\n~~\n"));
  await sleep(2000);
  await LOOK("second-tab-open-all-the-while", T);
  await board(P); await sleep(2500); await LOOK("same-tab", P);
  await openPage(P, "&board"); await sleep(2500); await LOOK("after-reload", P);
  await openPage(Q, "&board"); await sleep(2500); await LOOK("another-browser", Q);
  await click(P, `[...document.querySelectorAll("#board-page .b-chip")].find((b) => b.textContent.startsWith("Done"))`); await sleep(2000); await LOOK("done-chip", P);
  for (const h of H) console.log("host", h.board.list(S, ["open", "claimed", "done", "quiet"]).map((t) => h.board.head(t)));
  await openPage(P); await say(P, "STARTONE"); await sleep(1500); await board(P); await sleep(1500); await LOOK("one-open", P);
  await openPage(Q, "&board"); await sleep(2500); await LOOK("one-open-another-browser", Q);
  console.log("errors", P.errors, Q.errors);
} catch (e) { ok(false, `it ran to its end: ${e.stack}`); }
await B.close(); await B2.close(); for (const h of H) await h.stop(); model.stop(true); site.stop(true); dist.kill();
done();
