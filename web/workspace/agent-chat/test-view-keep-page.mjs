// ci: web-runner order=373 runner=bun chrome
// What the person opened in a turn stays open while the turn is drawn again (view.ts keepDetails, the Agents page's next
// UI: hooks.next), in Chrome. The page
// below draws a chat the way the Agents page does: the turn's node rebuilt whole and put in place of the old one at every
// event, and a chat switch drawing the other chat, then this one again, from scratch. William, Dec 20: "the moment
// another one appears or it updates, then the one I just opened closes". Also a Python row's line (its first line of
// code that says something, never an empty chip) and its opened body (the code, then the output). And without `next`
// (the classic page), the view as it always was.
//   CHROME=chromium bun web/workspace/agent-chat/test-view-keep-page.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const site = mkdtempSync(join(tmpdir(), "sb-view-keep-site-"));
writeFileSync(join(site, "entry.ts"), `
import { apply, codeLine, newThread } from ${JSON.stringify(join(here, "events.ts"))};
import { turnNode } from ${JSON.stringify(join(here, "view.ts"))};
let next = true;
const hooks = () => ({ answer() {}, openArtifact() {}, md: (s: string) => s.replace(/</g, "&lt;"), ...(next ? { next: true } : {}) });
const log = document.getElementById("log")!;
const chats: Record<string, any> = { a: newThread("a", "A"), b: newThread("b", "B") };
const seq: Record<string, number> = { a: 0, b: 0 };
let shown = "a";
const nodes = new Map<string, HTMLElement>();
// (as page.ts's renderThread: a changed turn's node made again and put in place of the old)
const draw = () => {
  const th = chats[shown];
  for (const e of th.entries) {
    if (e.kind !== "turn") continue;
    const n = turnNode(th, e, hooks());
    n.dataset.turn = e.turn_id;
    const old = nodes.get(e.turn_id);
    if (old && old.isConnected) old.replaceWith(n); else log.append(n);
    nodes.set(e.turn_id, n);
  }
};
const ev = (chat: string, turn: string, e: any) => { apply(chats[chat], { seq: ++seq[chat], turn_id: turn, ...e }, 1000); if (chat === shown) draw(); };
// (a chat switch: everything drawn again from nothing)
const show = (chat: string) => { shown = chat; log.innerHTML = ""; nodes.clear(); draw(); };
// (a row by its key; the classic view has none: its last row)
const row = (call: string) => next ? document.querySelector<HTMLDetailsElement>('details.tool[data-k="tool:' + call + '"]') : [...document.querySelectorAll<HTMLDetailsElement>("details.tool")].at(-1);
(window as any).t = { ev, show, row, codeLine, classic: () => { next = false; } };
(window as any).ready = true;
`);
const built = await Bun.build({ entrypoints: [join(site, "entry.ts")], outdir: site, naming: "vk.js", target: "browser", format: "esm" });
if (!built.success) {
  console.error(built.logs.join("\n"));
  process.exit(1);
}
writeFileSync(join(site, "index.html"), `<!doctype html><meta charset="utf-8"><title>view keep test</title><style>pre{max-height:60px;overflow:auto}</style><div id="log"></div><script type="module" src="/vk.js"></script>`);
// (the page's rules for a turn's status line)
const css = readFileSync(join(here, "..", "..", "agents", "index.html"), "utf8").split("\n").filter((l) => /^\s*\.status\b/.test(l)).join("\n");
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = new URL(req.url).pathname;
  if (p === "/vk.js") return new Response(Bun.file(join(site, "vk.js")), { headers: { "content-type": "text/javascript" } });
  if (p === "/") return new Response(Bun.file(join(site, "index.html")), { headers: { "content-type": "text/html" } });
  return new Response("not found", { status: 404 });
} });
const base = `http://127.0.0.1:${server.port}/`;

let port = Number(process.env.CDP_PORT) || 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-view-keep-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const fails = [];
let checks = 0;
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : `: ${JSON.stringify(detail).slice(0, 400)}`)); if (process.env.SHOW) console.log((ok ? "  ok   " : "  FAIL ") + what); };

let code = 1;
try {
  if (!port) port = await devtoolsPort(profile);
  for (let i = 0; i < 300; i++) { try { await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch {} await sleep(100); }
  const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?${base}`, { method: "PUT" })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const x = JSON.parse(m.data);
    if (x.id && waiting.has(x.id)) { waiting.get(x.id)(x.result ?? x.error); waiting.delete(x.id); }
    if (x.method === "Runtime.exceptionThrown") fails.push("page error: " + (x.params.exceptionDetails?.exception?.description ?? "").slice(0, 400));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1500)); return r.result?.value; };
  await send("Runtime.enable");
  for (let i = 0; i < 400 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(25);
  // (a frame and the toggle events' task: what the page does after each step)
  const settle = () => ev("new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)))");
  const E = (chat, turn, e) => ev(`t.ev(${JSON.stringify(chat)}, ${JSON.stringify(turn)}, ${JSON.stringify(e)}), true`);
  const open = (call) => ev(`!!t.row(${JSON.stringify(call)})?.open`);
  // (the person's click on a row's summary, as theirs is)
  const click = async (call) => { await ev(`t.row(${JSON.stringify(call)}).querySelector("summary").click(), true`); await settle(); };

  // ---- a Python row's line and body
  check(await ev(`t.codeLine("\\n\\nimport re\\nprint(1)") === "import re"`), "the row's line: the first line that isn't blank (DeepSeek's code starts with a newline)");
  check(await ev(`t.codeLine("# scan the file\\nimport re") === "import re" && t.codeLine("# only a comment") === "# only a comment" && t.codeLine("") === ""`), "the row's line: not a comment when there's code after it; a comment when that's all; none for none");
  const out = Array.from({ length: 60 }, (_, i) => `line ${i}`).join("\n");
  await E("a", "u1", { type: "turn_started" });
  await E("a", "u1", { type: "tool_call_started", call: "c1", tool: "run_python", name: "Ran Python", summary: "import re", input: "\n\nimport re\nprint(1)" });
  await E("a", "u1", { type: "tool_call_finished", call: "c1", status: "ok", duration_ms: 600, body: out });
  await E("a", "u1", { type: "tool_call_started", call: "c2", tool: "run_python", name: "Ran Python", summary: "x = 2", input: "x = 2\nprint(x)" });
  await E("a", "u1", { type: "tool_call_finished", call: "c2", status: "ok", duration_ms: 700, body: "2" });
  await E("a", "u1", { type: "tool_call_started", call: "c0", tool: "run_python", name: "Ran Python", summary: "" });
  await E("a", "u1", { type: "tool_call_finished", call: "c0", status: "ok", duration_ms: 10, body: "" });
  await settle();
  const line = await ev(`t.row("c1").querySelector("summary").textContent`);
  check(/Ran Python\s*import re/.test(line), "a Python row shows its line of code", line);
  check(await ev(`!t.row("c0").querySelector("summary code")`), "a row with no line draws no empty code chip (it read as a dash)");
  const body = await ev(`(() => { const d = t.row("c1"); return { input: d.querySelector("pre.in")?.textContent, out: d.querySelector("pre.out")?.textContent?.slice(0, 6), order: [...d.querySelectorAll("pre")].map((p) => p.className) }; })()`);
  check(body.input === "import re\nprint(1)" && body.out === "line 0" && body.order.join() === "in,out", "an opened Python row: the code (its leading blank lines dropped), then the output", body);
  check(!(await open("c1")) && !(await open("c2")), "finished rows start closed");

  // ---- opened rows stay open as the turn goes on
  await click("c1");
  await click("c2");
  check((await open("c1")) && (await open("c2")), "the person opens two rows");
  // (scrolled into c1's output, as the person would)
  const set = await ev(`(async () => { const p = t.row("c1").querySelector("pre.out"); p.scrollTop = 120; await new Promise((r) => setTimeout(r, 50)); return p.scrollTop; })()`);
  check(set === 120, "the person scrolls into the opened output", set);
  await E("a", "u1", { type: "tool_call_started", call: "c3", tool: "run_python", name: "Ran Python", summary: "y = 3", input: "y = 3" });
  await settle();
  check((await open("c1")) && (await open("c2")) && (await open("c3")), "a new step appears: both stay open, and the running one is open", [await open("c1"), await open("c2"), await open("c3")]);
  for (let i = 0; i < 5; i++) await E("a", "u1", { type: "tool_output", call: "c3", text: `out ${i}\n` });
  await settle();
  check((await open("c1")) && (await open("c2")), "output streams into the new step: both stay open");
  await E("a", "u1", { type: "tool_call_finished", call: "c3", status: "ok", duration_ms: 900, body: "done" });
  await E("a", "u1", { type: "thinking_delta", text: "thinking about it" });
  await E("a", "u1", { type: "tool_call_started", call: "c4", tool: "run_python", name: "Ran Python", summary: "z = 4", input: "z = 4" });
  await settle();
  // (the person closes a running row: theirs is kept once it finishes too)
  await click("c4");
  await E("a", "u1", { type: "tool_call_finished", call: "c4", status: "ok", duration_ms: 100, body: "4" });
  await E("a", "u1", { type: "turn_usage", usage: { input_tokens: 10, output_tokens: 5 } });
  await E("a", "u1", { type: "turn_finished", outcome: "completed" });
  await settle();
  check((await open("c1")) && (await open("c2")), "the turn ends: both still open");
  check(!(await open("c3")), "a row nobody touched closes once it's done (open only while it ran)");
  check(!(await open("c4")), "a running row the person closed stays closed when it finishes");
  const top = await ev(`t.row("c1").querySelector("pre.out").scrollTop`);
  check(top === 120, "the opened output keeps where the person scrolled it", top);
  // (a thinking block opened, then more of the turn: kept too)
  await ev(`document.querySelector('details.thinking').querySelector("summary").click(), true`);
  await settle();
  await E("a", "u1", { type: "turn_state", state: "done" });
  await settle();
  check(await ev(`!!document.querySelector('details.thinking')?.open`), "an opened thinking block stays open as the turn is drawn again");

  // ---- a chat switch and back
  await ev(`t.show("b"), true`);
  await E("b", "v1", { type: "turn_started" });
  await E("b", "v1", { type: "tool_call_started", call: "c1", tool: "run_python", name: "Ran Python", summary: "other", input: "other" });
  await E("b", "v1", { type: "tool_call_finished", call: "c1", status: "ok", duration_ms: 5, body: "b" });
  await settle();
  check(!(await open("c1")), "another chat's row with the same call id isn't opened by this one's choice (keyed by chat and turn)");
  await ev(`t.show("a"), true`);
  await settle();
  check((await open("c1")) && (await open("c2")) && !(await open("c3")) && !(await open("c4")), "back to the chat: the rows are as the person left them", [await open("c1"), await open("c2"), await open("c3"), await open("c4")]);
  check(await ev(`t.row("c1").querySelector("pre.out").scrollTop`) === 120, "and the output's scroll too");
  // (the person closes one: closed from then on)
  await click("c2");
  await E("a", "u1", { type: "turn_state", state: "done again" });
  await settle();
  check((await open("c1")) && !(await open("c2")), "a row the person closes stays closed as the turn is drawn again");
  // (drawn again at once after the press, before the browser says it's open)
  await ev(`(t.row("c2").querySelector("summary").click(), t.ev("a", "u1", { type: "turn_state", state: "done once more" }), true)`);
  await settle();
  check(await open("c2"), "a row pressed just before its turn is drawn again opens");
  await click("c2");

  // ---- scrolled into an output while Thinking streams: its place holds at every frame (a review, Dec 22)
  await click("c1");
  await click("c1");
  await ev(`(async () => { t.row("c1").querySelector("pre.out").scrollTop = 120; await new Promise((r) => setTimeout(r, 50)); })()`);
  await E("a", "u3", { type: "turn_started" });
  const tops = await ev(`(async () => { const tops = []; for (let i = 0; i < 10; i++) await new Promise((r) => requestAnimationFrame(() => { t.ev("a", "u3", { type: "thinking_delta", text: "more " }); queueMicrotask(() => { tops.push(t.row("c1").querySelector("pre.out").scrollTop); r(); }); })); return tops; })()`);
  check(tops.length === 10 && tops.every((y) => y === 120), "Thinking streams at every frame: the opened output keeps its scroll in each", tops);

  // ---- the footer's speeds in a 320 px chat, with the page's own styles: whole, wrapped, not cut off (a review, Dec 22)
  await E("a", "u3", { type: "turn_usage", usage: { input_tokens: 128481, output_tokens: 11988, prefill_tps: 1210, decode_tps: 91.1 } });
  await E("a", "u3", { type: "turn_finished", outcome: "completed" });
  const foot = await ev(`(() => { const st = document.createElement("style"); st.textContent = ${JSON.stringify(css)}; document.head.append(st); const f = [...document.querySelectorAll(".status.done")].at(-1).cloneNode(true); const box = document.createElement("div"); box.style.cssText = "position:absolute;left:0;top:0;width:320px"; box.append(f); document.body.append(box); const r = { width: f.scrollWidth, speeds: [...f.querySelectorAll(".speed")].map((x) => x.getBoundingClientRect().right) }; box.remove(); st.remove(); return r; })()`);
  check(foot.speeds.length === 2 && foot.width <= 320 && foot.speeds.every((x) => x <= 320), "the footer's speeds fit a 320 px chat", foot);

  // ---- finished calls one after the other: one line of steps (its state kept as they are)
  const steps = () => ev(`[...document.querySelectorAll('[data-turn="s1"] > details')].map((d) => (d.className === "steps" ? d.firstElementChild.textContent + (d.open ? " open" : "") : d.dataset.k))`);
  const call = async (id, status, over = {}) => { await E("a", "s1", { type: "tool_call_started", call: id, tool: "Ran command", name: "Ran command", summary: id }); if (status) await E("a", "s1", { type: "tool_call_finished", call: id, status, duration_ms: 400, body: "out of " + id, ...over }); await settle(); };
  await E("a", "s1", { type: "turn_started" });
  await call("s1", "ok");
  await click("s1");
  check((await steps()).join() === "tool:s1" && (await open("s1")), "one finished call: its own row, which the person opens", await steps());
  await call("s2");
  check((await steps()).join() === "tool:s1,tool:s2" && (await open("s2")), "one that runs: a row of its own, open", await steps());
  await E("a", "s1", { type: "tool_call_finished", call: "s2", status: "error", duration_ms: 500, body: "no" });
  await settle();
  check((await steps()).join() === "2 steps, 1 failed · 0.9 s open" && (await open("s1")) && !(await open("s2")), "it's over: both in one line, open as a row the person had opened is in it", await steps());
  await ev(`document.querySelector('[data-turn="s1"] > details.steps > summary').click(), true`);
  await settle();
  await E("a", "s1", { type: "thinking_delta", text: "hm" });
  await call("s3", "ok", { duration_ms: 65_000 });
  check((await steps()).join() === "3 steps, 1 failed · 1 min 6 s" && (await ev(`!!document.querySelector('[data-turn="s1"] > details.steps details.thinking')`)), "the person closes the line: closed as it grows, the thinking between two calls in it", await steps());
  await call("s4", "ok", { diff: { path: "a.py", before: "a", after: "b" } });
  await call("s5", "ok");
  await call("s6", "unknown");
  check((await steps()).join("|") === "3 steps, 1 failed · 1 min 6 s|tool:s4|2 steps, 1 unknown · 0.8 s", "a file changed keeps its row, and the calls after it their own line", await steps());

  // ---- scrolled into an output while Thinking streams: its place holds at every frame (a review, Dec 22)
  await click("c1");
  await click("c1");
  await ev(`(async () => { t.row("c1").querySelector("pre.out").scrollTop = 120; await new Promise((r) => setTimeout(r, 50)); })()`);
  await E("a", "u3", { type: "turn_started" });
  const tops = await ev(`(async () => { const tops = []; for (let i = 0; i < 10; i++) await new Promise((r) => requestAnimationFrame(() => { t.ev("a", "u3", { type: "thinking_delta", text: "more " }); queueMicrotask(() => { tops.push(t.row("c1").querySelector("pre.out").scrollTop); r(); }); })); return tops; })()`);
  check(tops.length === 10 && tops.every((y) => y === 120), "Thinking streams at every frame: the opened output keeps its scroll in each", tops);

  // ---- the footer's speeds in a 320 px chat, with the page's own styles: whole, wrapped, not cut off (a review, Dec 22)
  await E("a", "u3", { type: "turn_usage", usage: { input_tokens: 128481, output_tokens: 11988, prefill_tps: 1210, decode_tps: 91.1 } });
  await E("a", "u3", { type: "turn_finished", outcome: "completed" });
  const foot = await ev(`(() => { const st = document.createElement("style"); st.textContent = ${JSON.stringify(css)}; document.head.append(st); const f = [...document.querySelectorAll(".status.done")].at(-1).cloneNode(true); const box = document.createElement("div"); box.style.cssText = "position:absolute;left:0;top:0;width:320px"; box.append(f); document.body.append(box); const r = { width: f.scrollWidth, speeds: [...f.querySelectorAll(".speed")].map((x) => x.getBoundingClientRect().right) }; box.remove(); st.remove(); return r; })()`);
  check(foot.speeds.length === 2 && foot.width <= 320 && foot.speeds.every((x) => x <= 320), "the footer's speeds fit a 320 px chat", foot);

  // ---- finished calls one after the other: one line of steps (its state kept as they are)
  const steps = () => ev(`[...document.querySelectorAll('[data-turn="s1"] > details')].map((d) => (d.className === "steps" ? d.firstElementChild.textContent + (d.open ? " open" : "") : d.dataset.k))`);
  const call = async (id, status, over = {}) => { await E("a", "s1", { type: "tool_call_started", call: id, tool: "Ran command", name: "Ran command", summary: id }); if (status) await E("a", "s1", { type: "tool_call_finished", call: id, status, duration_ms: 400, body: "out of " + id, ...over }); await settle(); };
  await E("a", "s1", { type: "turn_started" });
  await call("s1", "ok");
  await click("s1");
  check((await steps()).join() === "tool:s1" && (await open("s1")), "one finished call: its own row, which the person opens", await steps());
  await call("s2");
  check((await steps()).join() === "tool:s1,tool:s2" && (await open("s2")), "one that runs: a row of its own, open", await steps());
  await E("a", "s1", { type: "tool_call_finished", call: "s2", status: "error", duration_ms: 500, body: "no" });
  await settle();
  check((await steps()).join() === "2 steps, 1 failed · 0.9 s open" && (await open("s1")) && !(await open("s2")), "it's over: both in one line, open as a row the person had opened is in it", await steps());
  await ev(`document.querySelector('[data-turn="s1"] > details.steps > summary').click(), true`);
  await settle();
  await E("a", "s1", { type: "thinking_delta", text: "hm" });
  await call("s3", "ok", { duration_ms: 65_000 });
  check((await steps()).join() === "3 steps, 1 failed · 1 min 6 s" && (await ev(`!!document.querySelector('[data-turn="s1"] > details.steps details.thinking')`)), "the person closes the line: closed as it grows, the thinking between two calls in it", await steps());
  await call("s4", "ok", { diff: { path: "a.py", before: "a", after: "b" } });
  await call("s5", "ok");
  await call("s6", "unknown");
  check((await steps()).join("|") === "3 steps, 1 failed · 1 min 6 s|tool:s4|2 steps, 1 unknown · 0.8 s", "a file changed keeps its row, and the calls after it their own line", await steps());

  // ---- the classic page (no next): as before, a redraw draws each row as its default, and an empty chip is drawn
  await ev(`t.classic(), true`);
  await E("a", "u2", { type: "turn_started" });
  await E("a", "u2", { type: "tool_call_started", call: "k1", tool: "run_python", name: "Ran Python", summary: "" });
  await E("a", "u2", { type: "tool_call_finished", call: "k1", status: "ok", duration_ms: 5, body: "x" });
  await settle();
  await click("k1");
  check(await open("k1"), "classic: the person opens a row");
  await E("a", "u2", { type: "turn_state", state: "more" });
  await settle();
  check(!(await open("k1")), "classic: the turn drawn again draws the row closed, as it always did");
  check(await ev(`!!t.row("k1").querySelector("summary code")`), "classic: the code chip is drawn as before");

  try { ws.close(); } catch {}
  if (fails.length) console.error(`FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  "));
  else { console.log(`ok: opened rows kept as a turn is drawn again, in Chrome, ${checks} checks`); code = 0; }
} finally {
  chrome.kill();
  server.stop(true);
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(site, { recursive: true, force: true });
}
process.exit(code);
