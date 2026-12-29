// ci: web-runner-sync.1 order=41 runner=bun chrome
// The next UI's open models with their file tools, in the Agents page (om/file-tools.ts, page/open-models.ts), against
// a stand-in for OpenRouter on this computer that calls the tools: a read by address (its row in the turn, the file's
// text back to the model); an edit with a stale revision refused, the file unchanged; a notebook written as Markdown
// (made the notebook's JSON in this browser) and checked; a file attached through the composer's + saved under its own
// name in the chat's folder, its address in the draft; a file the agent opens shown beside the chat. N2: the message
// ends with a note of the files open beside the chat; notebook_check runs the code cells (this browser's Python); a
// "draw a spiral" turn runs real Python (numpy, matplotlib) in the chat's working folder, browser:/Agents/<chat>/, the
// picture it saved kept there (a PNG), its row "Ran Python" with its code. The classic UI offers no file to an open
// model (it has none).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/om/test-om-files-page.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../../test-port.mjs";
import { plainBox } from "../plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const KEY = "sk-or-v1-" + "fedcba9876543210".repeat(4);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`);
};

// ---- the stand-in: OpenRouter's API, whose model calls tools by a script picked from the person's message
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, http-referer, x-title, x-stainless-arch, x-stainless-lang, x-stainless-os, x-stainless-package-version, x-stainless-retry-count, x-stainless-runtime, x-stainless-runtime-version, x-stainless-timeout", "access-control-allow-methods": "GET, POST, OPTIONS" };
const CATALOGUE = { data: [{ id: "tiny/agent-1b", name: "Tiny: Agent 1B", context_length: 32768, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1766000000 }] };
const NB_TEXT = "# Spiral\n\nThe curve $r = \\theta$.\n\n```{code-cell} python\nx = 1\n```\n";
const SPIRAL = 'import numpy as np\nimport matplotlib.pyplot as plt\nt = np.linspace(0, 6 * np.pi, 300)\nplt.plot(t * np.cos(t), t * np.sin(t))\nplt.axis("equal")\nplt.savefig("spiral.png")\nprint("points", len(t))';
const vBoard = (text) => JSON.stringify({ format: "sagebrush-board", version: 1, title: "V", nodes: [{ id: "n", text, x: 0, y: 0 }] });
const SCRIPTS = {
  READIT: [{ read: { path: "browser:/notes.md" } }],
  EDITSTALE: [{ edit: { path: "browser:/notes.md", old_string: "alpha", new_string: "OMEGA", expected_revision: "sha256:0000000000000000" } }],
  RAWEDIT: [{ read: { path: "browser:/raw.ipynb" } },
    { edit: { path: "browser:/raw.ipynb", expected_revision: "@REV@", old_string: "Intro\n\n+++ id=methods\n\nMethods", new_string: "Heading\n\n+++ id=methods\n\nAnalysis" } }],
  NOTEBOOK: [{ write: { path: "browser:/spiral.ipynb", content: NB_TEXT } }, { notebook_check: { path: "browser:/spiral.ipynb" } }],
  NBEDIT: [{ read: { path: "browser:/spiral.ipynb" } }, { edit: { path: "browser:/spiral.ipynb", old_string: "x = 1", new_string: "x = 2", expected_revision: "@REV@" } }],
  OPENIT: [{ open: { path: "browser:/notes.md" } }],
  READUP: [{ read: { path: "@UPLOAD@" } }],
  READNB: [{ read: { path: "@UPLOADNB@" } }],
  BOARDCLOSED: [{ write: { path: "browser:/b.board.json", content: JSON.stringify({ format: "sagebrush-board", version: 1, title: "B", nodes: [{ id: "a", code: "x = 6 * 7\nprint('a', x)", x: 0, y: 0 }, { id: "b", code: "print('b', x + 1)", x: 0, y: 300 }, { id: "n", text: "words", x: 400, y: 0 }] }) } }, { whiteboard_run: { path: "browser:/b.board.json" } }],
  BOARDOPEN: [{ open: { path: "browser:/b.board.json" } }, { whiteboard_run: { path: "browser:/b.board.json" } }],
  BOARDBAD: [{ write: { path: "browser:/bad.board.json", content: JSON.stringify({ format: "sagebrush-board", version: 1, nodes: [{ id: "a", code: "y = 5", x: 0, y: 0 }, { id: "b", code: "1 / 0", x: 0, y: 300 }] }) } }, { open: { path: "browser:/bad.board.json" } }, { whiteboard_run: { path: "browser:/bad.board.json", ids: ["b"] } }],
  BOARDNONE: [{ open: { path: "browser:/b.board.json" } }, { whiteboard_run: { path: "browser:/b.board.json", ids: ["n"] } }],
  BOARDLOOP: [{ write: { path: "browser:/loop.board.json", content: JSON.stringify({ format: "sagebrush-board", version: 1, nodes: [{ id: "w", code: "while True: pass", x: 0, y: 0 }] }) } }, { open: { path: "browser:/loop.board.json" } }, { whiteboard_run: { path: "browser:/loop.board.json" } }],
  RUNLOOP: [{ whiteboard_run: { path: "browser:/loop.board.json" } }],
  BOARDSLOW: [{ write: { path: "browser:/slow.board.json", content: JSON.stringify({ format: "sagebrush-board", version: 1, nodes: [{ id: "a", code: "x = 0", x: 0, y: 0 }, { id: "b", code: "import time\ntime.sleep(3)\n1 / x", x: 0, y: 300 }] }) } }, { open: { path: "browser:/slow.board.json" } }],
  RUNSLOW: [{ whiteboard_run: { path: "browser:/slow.board.json", ids: ["a"] } }],
  SLOWALL: [{ whiteboard_run: { path: "browser:/slow.board.json" } }],
  BOARDDEP: [{ write: { path: "browser:/dep.board.json", content: JSON.stringify({ format: "sagebrush-board", version: 1, nodes: [{ id: "a", code: "x = 0", x: 0, y: 0 }, { id: "b", code: "1 / x", x: 0, y: 300 }] }) } }, { open: { path: "browser:/dep.board.json" } }, { whiteboard_run: { path: "browser:/dep.board.json", ids: ["a"] } }],
  BOARDBEHIND: [{ open: { path: "browser:/notes.md" } }, { whiteboard_run: { path: "browser:/dep.board.json" } }],
  BOARDPAUSED: [{ open: { path: "browser:/dep.board.json" } }, { whiteboard_run: { path: "browser:/dep.board.json" } }],
  RUNV: [{ whiteboard_run: { path: "browser:/v.board.json" } }],
  RUNTYPED: [{ whiteboard_run: { path: "browser:/v.board.json" } }],
  VBSTALE: [{ write: { path: "browser:/v.board.json", content: vBoard("stale"), expected_revision: "sha256:0000000000000000" } }],
  VBNOTT: [{ read: { path: "browser:/v.board.json" } }, { write: { path: "browser:/v.board.json", content: vBoard("lost"), expected_revision: "@REV@" } }],
  VBCLOSED: [{ read: { path: "browser:/v.board.json" } }, { write: { path: "browser:/v.board.json", content: vBoard("second"), expected_revision: "@REV@" } }],
  VBOPEN: [{ open: { path: "browser:/v.board.json" } }],
  VBSHOWN: [{ read: { path: "browser:/v.board.json" } }, { write: { path: "browser:/v.board.json", content: vBoard("third"), expected_revision: "@REV@" } }],
  VBAGAIN: [{ read: { path: "browser:/v.board.json" } }, { write: { path: "browser:/v.board.json", content: vBoard("fourth"), expected_revision: "@REV@" } }],
  VBPIC: [{ read: { path: "browser:/dot.board.json" } }, { write: { path: "browser:/dot.board.json", content: vBoard("no picture"), expected_revision: "@REV@" } }],
  VBLATE: [{ read: { path: "browser:/w.board.json" } }, { write: { path: "browser:/w.board.json", content: vBoard("late"), expected_revision: "@REV@" } }],
  WBEDIT: [{ read: { path: "browser:/v.board.json" } }, { edit: { path: "browser:/v.board.json", old_string: '"title":"V"', new_string: '"title":"Vee"', expected_revision: "@REV@" } }],
  WBITEMS: [{ whiteboard_read: { path: "browser:/v.board.json" } }, { whiteboard_edit: { path: "browser:/v.board.json", expected_revision: "@REV@", items: [{ id: "n", text: "by item" }, { id: "c", code: "print(6 * 7)", below: "n" }] } }],
  WBBROKEN: [{ whiteboard_read: { path: "browser:/v.board.json" } }, { write: { path: "browser:/v.board.json", expected_revision: "@REV@", content: JSON.stringify({ format: "sagebrush-board", version: 1, nodes: [{ id: "n", text: "a", x: 0, y: 0 }, { id: "n", text: "b", x: 0, y: 200 }] }) } }],
  WBRUN: [{ whiteboard_read: { path: "browser:/v.board.json" } }, { whiteboard_edit: { path: "browser:/v.board.json", expected_revision: "@REV@", items: [{ id: "c", code: "print(6 * 8)" }] } }, { whiteboard_run: { path: "browser:/v.board.json" } }],
  OPENNB: [{ open: { path: "browser:/spiral.ipynb" } }],
  OPENLATE: [{ open: { path: "browser:/other.md" } }],
  SPIRAL: [{ run_python: { code: SPIRAL } }, { read: { path: "@FOLDER@spiral.png" } }],
  CLEARIT: [{ run_python: { code: 'import matplotlib.pyplot as plt\nfrom IPython.display import clear_output\nprint("first")\nclear_output()\nplt.plot([1, 2])\nplt.show()\nprint("  second  ")' } }, { run_python: { code: 'import os\nplt.figure()\nplt.savefig("blank.png")\nplt.close()\nplt.plot([1, 2])\nplt.savefig("name.png")\nplt.show()\nG = plot(x**2, (x, 0, 1))\nG.save("curve.png")\nprint([os.path.getsize(f) > 1.2 * os.path.getsize("blank.png") for f in ("name.png", "curve.png")])' } }],
  NBLINES: [{ write: { path: "browser:/lines.ipynb", content: '```{code-cell} python\nraise ValueError("a\\nb")\n```\n' } }, { notebook_check: { path: "browser:/lines.ipynb" } }],
  HOLDIT: [],
  KEEPIT: [{ write: { path: "@FOLDER@kept.txt", content: "kept\n" } }, { open: { path: "@FOLDER@kept.txt" } }],
  NBFAIL: [{ write: { path: "browser:/bad.ipynb", content: "```{code-cell} python\n1/0\n```\n" } }, { notebook_check: { path: "browser:/bad.ipynb" } }],
};
const asked = [];
const results = [];
const chunk = (delta, finish = null, extra = {}) => `data: ${JSON.stringify({ id: "sb", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
let upload = "", uploadNb = "", hold = null, release = () => {};
const stub = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    const url = req.url ?? "";
    if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
    if (url === "/api/v1/models") { res.writeHead(200, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify(CATALOGUE)); }
    if (url === "/api/v1/key") { res.writeHead(200, { ...CORS, "content-type": "application/json" }); return res.end(JSON.stringify({ data: { limit: 2, limit_remaining: 1.5, usage: 0.5 } })); }
    if (url !== "/api/v1/chat/completions") { res.writeHead(404, CORS); return res.end(); }
    const j = JSON.parse(body || "{}");
    const msgs = j.messages ?? [];
    const lastUser = msgs.map((m) => m.role).lastIndexOf("user");
    const userText = (() => { const m = msgs[lastUser]; return typeof m?.content === "string" ? m.content : (m?.content ?? []).map((c) => c.text ?? "").join(""); })();
    const tools = msgs.slice(lastUser + 1).filter((m) => m.role === "tool");
    for (const t of tools.slice(-1)) results.push(typeof t.content === "string" ? t.content : (t.content ?? []).map((c) => c.text ?? "").join(""));
    // (the new message alone: after a Stop it comes with the conversation before it, whose words may name another script)
    const now = userText.slice(userText.lastIndexOf("The person's new message:\n") + 1);
    const key = Object.keys(SCRIPTS).find((k) => now.includes(k));
    if (!tools.length) asked.push({ text: userText, system: String(msgs.find((m) => m.role === "system")?.content ?? "") });
    // (@FOLDER@: the chat's working folder, as the identity line names it)
    const folder = /Your working folder is (browser:\/Agents\/[^\n]*?\/):/.exec(asked.at(-1)?.system ?? "")?.[1] ?? "";
    const script = key ? SCRIPTS[key] : [];
    if (key === "HOLDIT" && !hold) await (hold = new Promise((r) => (release = r)));
    res.writeHead(200, { ...CORS, "content-type": "text/event-stream" });
    if (tools.length < script.length) {
      const [name, args] = Object.entries(script[tools.length])[0];
      // (@REV@: the revision the last tool's answer gave, as a model reads it back)
      const rev = /revision (sha256:[0-9a-f]+)/.exec(results.at(-1) ?? "")?.[1] ?? "";
      const a = JSON.parse(JSON.stringify(args).replace("@UPLOAD@", upload).replace("@UPLOADNB@", uploadNb).replace("@REV@", rev).replace("@FOLDER@", folder));
      res.write(chunk({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `call${tools.length}`, type: "function", function: { name, arguments: JSON.stringify(a) } }] }));
      res.write(chunk({}, "tool_calls", { usage: { prompt_tokens: 40, completion_tokens: 5 } }));
    } else {
      res.write(chunk({ role: "assistant", content: `done ${key ?? "chat"} after ${tools.length} tool calls` }));
      res.write(chunk({}, "stop", { usage: { prompt_tokens: 40, completion_tokens: 5 } }));
    }
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
const STUB = `http://127.0.0.1:${stub.address().port}`;

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-om-files-"));
const upDir = mkdtempSync(join(tmpdir(), "sb-om-up-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map();
  let exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  await send("Runtime.enable");
  await send("Page.enable"); await plainBox(send);
  await send("DOM.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

  const open = async (query, setup = "") => {
    // (the chat, not Home, which the next UI opens on (page/home.ts): ?chat, the current chat)
    const url = `${origin}/agents/?speed=20&chat${query}`;
    await send("Page.navigate", { url });
    await until(`location.origin === ${JSON.stringify(origin)} && document.readyState === 'complete'`);
    if (setup !== null) await ev(`(() => { localStorage.clear(); ${setup} })()`);
    exceptions = [];
    await send("Page.navigate", { url });
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(500);
  };
  /** A real click (trusted) at an element's middle. */
  const click = async (sel) => {
    const [x, y] = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  };
  /** The composer's field, focused. */
  const field = async () => {
    if (!(await ev(`!!document.querySelector('#editor textarea')`))) await click("#editor .mb-block");
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`document.querySelector('#editor textarea').focus()`);
  };
  const say = async (text, wait, ms = 30000) => {
    await field();
    await send("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
    if (wait) await until(wait, ms);
    await sleep(500);
  };
  // (an element's text as read, each address chip (page/addresses.ts, the next UI) read as its address, data-addr: the
  //  chips are hidden and their addresses put in their place for the read, then put back)
  const TEXT = "((el) => { if (!el) return ''; const cs = [...el.querySelectorAll('.sb-chip')]; const ts = cs.map((c) => { const t = document.createTextNode(c.dataset.addr ?? ''); c.before(t); c.style.display = 'none'; return t; }); try { return el.innerText; } finally { cs.forEach((c, i) => { ts[i].remove(); c.style.display = ''; }); } })";
  const logText = () => ev(`${TEXT}(document.getElementById('log'))`);
  // (this browser's location, from the page's one registry: what the Files section and the tools both use)
  const REG = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`;
  const fileText = (p) => ev(`${REG}.read(${JSON.stringify(p)}).then((r) => new TextDecoder().decode(r.bytes), () => null)`);
  const SETUP = `localStorage.setItem('sb-open-model-openrouter', ${JSON.stringify(`${STUB}/api/v1`)}); localStorage.setItem('sb-open-model-keys-v2', JSON.stringify({ '': { openrouter: ${JSON.stringify(KEY)} } }));`;

  await open("&ui=next", SETUP);
  await until(`!!${REG}`);
  // (a file in this browser to work on, made through the location, as the person's Files section would)
  await ev(`${REG}.create('/notes.md', new TextEncoder().encode('alpha\\nbeta\\n')).then(() => true)`);
  // (the chat's model: chosen from the header's popover)
  const useModel = async () => {
    await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-use').click(), true)`);
    await until(`!!document.querySelector('.om-dlg .om-item')`);
    await ev(`(document.querySelector('.om-dlg .om-item[data-id="tiny/agent-1b"]').click(), true)`);
    await until(`!document.querySelector('.om-dlg .om-use').disabled`);
    await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`);
    await until(`!document.querySelector('.om-dlg') && /Agent 1B/.test(document.getElementById('who').textContent)`);
  };
  await useModel();

  // ---- a read by address: its row in the turn; the file's text and revision back to the model
  await say("please READIT", `/done READIT after 1 tool calls/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`);
  ok("F-read-row", /Read[\s\S]{0,40}browser:\/notes\.md/.test(await logText()), "the read is a row in the turn, with the file's address", (await logText()).slice(-400));
  ok("F-read-result", /browser:\/notes\.md:1-2\n\s+1\talpha/.test(results.at(-1) ?? "") && /revision sha256:[0-9a-f]{16}/.test(results.at(-1) ?? ""), "the model gets the numbered text and the revision", results.at(-1));

  // ---- an edit with a stale revision: refused, the file as it was
  await say("now EDITSTALE", `/done EDITSTALE/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`);
  ok("F-edit-refused", /changed since you read it/.test(results.at(-1) ?? "") && (await fileText("/notes.md")) === "alpha\nbeta\n", "an edit on a revision that isn't the file's: refused, nothing written", { r: results.at(-1), now: await fileText("/notes.md") });

  // ---- a notebook written as Markdown, made the notebook's JSON in this browser, then checked
  await say("a NOTEBOOK please", `/done NOTEBOOK after 2 tool calls/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`, 180000);
  const nb = await fileText("/spiral.ipynb");
  // (this browser keeps a notebook as the page's own document: cells of { type, code })
  let cells = null; try { cells = JSON.parse(nb).cells; } catch {}
  ok("F-nb-json", Array.isArray(cells) && cells.length === 2 && cells[0].type === "markdown" && /\$r = \\theta\$/.test(cells[0].code) && !cells[1].type && cells[1].code === "x = 1", "a notebook written as Markdown is a notebook document in this browser (as the notebook page keeps one)", nb?.slice(0, 300));
  ok("F-nb-check", /2 cells \(1 Markdown, 1 code; code cells run on a copy: none failed\)/.test(results.at(-1) ?? "") && /no problems found/.test(results.at(-1) ?? ""), "notebook_check reports its cells, its code run on a copy in this browser's Python", results.at(-1));
  await say("an NBFAIL please", `/done NBFAIL after 2 tool calls/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`, 180000);
  ok("F-nb-check-fail", /code cells run on a copy: 1 failed/.test(results.at(-1) ?? "") && /code cell 1: ZeroDivisionError/.test(results.at(-1) ?? ""), "a notebook whose code fails: notebook_check says which cell, and its error", results.at(-1));

  // ---- S6: the agent edits the notebook: its TimeTravel keeps the state before (x = 1) and the result (x = 2), each
  // attributed to the chat's model, in this browser, for the person (here signed out: "you")
  await say("then NBEDIT", `/done NBEDIT after 2 tool calls/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`);
  const tt = await ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush-history"); r.onsuccess = () => { const db = r.result, q = db.transaction("history").objectStore("history").getAll(); q.onsuccess = () => { ok(q.result.filter((x) => x.env?.meta?.author).map((x) => ({ step: x.env.meta.step, label: x.env.meta.author.label, place: x.env.meta.author.place, actor: x.env.meta.author.actor }))); db.close(); }; }; r.onerror = () => ok(null); })`);
  ok("F-nb-history", /Edited browser:\/spiral\.ipynb/.test(results.at(-1) ?? "") && Array.isArray(tt) && tt.length === 2 && tt[0].step === "before" && tt[1].step === "after" && tt.every((v) => /Agent 1B/.test(v.label) && v.place === "this browser" && v.actor === "agent:tiny-agent-1b"),
    "the agent's edit of a notebook: its TimeTravel keeps the state before and the result, attributed to the chat's model in this browser", { r: results.at(-1), tt });

  // Exercise both conversions through the browser's actual file location.
  const blue = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC";
  const rawDoc = { name: "raw", mode: "python", cells: [
    { id: "intro", type: "markdown", code: "Intro" }, { id: "methods", type: "markdown", code: "Methods" },
    { id: "raw", type: "raw", code: "See image.png", metadata: { tags: ["keep"] }, attachments: { "image.png": { "image/png": blue } } },
  ] };
  await ev(`${REG}.create('/raw.ipynb', new TextEncoder().encode(${JSON.stringify(JSON.stringify(rawDoc))})).then(() => true)`);
  await say("RAWEDIT", `/done RAWEDIT after 2 tool calls/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  const rawCells = JSON.parse(await fileText("/raw.ipynb")).cells;
  const attributed = await ev(`${REG}.caps.history === true`);
  const expected = attributed
    ? rawCells[0].code === "Intro" && rawCells[1].code === "Methods" && /TimeTravel.*raw cell attachments/.test(results.at(-1))
    : rawCells[0].code === "Heading" && rawCells[1].code === "Analysis";
  ok("F-raw-bytes", expected && rawCells[2].id === "raw" &&
    rawCells[2].metadata?.tags?.[0] === "keep" && rawCells[2].attachments?.["image.png"]?.["image/png"] === blue,
    "a Markdown edit retains the raw cell's PNG in browser storage", { rawCells, result: results.at(-1) });

  // ---- open: shown beside the chat
  await say("OPENIT", `/done OPENIT/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`);
  ok("F-open", await ev(`[...document.querySelectorAll('#artifacts *')].some((e) => /notes\\.md/.test(e.textContent ?? ''))`), "a file the agent opens is shown beside the chat");
  ok("F-note-none", /\n\n\[Sagebrush: no file open beside this chat\.\]$/.test(asked.find((x) => /READIT/.test(x.text))?.text ?? ""), "the message ends with the context note: no file open yet", asked.find((x) => /READIT/.test(x.text))?.text);
  // (the next message: notes.md is open beside the chat, and shown)
  await say("SPIRAL time", `/done SPIRAL after 2 tool calls/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`, 180000);
  const spiralAsk = asked.find((x) => /SPIRAL/.test(x.text))?.text ?? "";
  ok("F-note-open", /\[Sagebrush: what the person is looking at[\s\S]*- shown \(you're looking at this\): browser:\/notes\.md \(Markdown\)\]$/.test(spiralAsk), "…then the file open beside the chat, shown, by its address", spiralAsk.slice(-300));
  const py = results.at(-2) ?? "", folder = /\[saved: (browser:\/Agents\/[^\]]+)\/spiral\.png\]/.exec(py)?.[1] ?? "";
  const png = folder ? await ev(`${REG}.read(${JSON.stringify(folder.slice("browser:".length) + "/spiral.png")}).then((r) => [...r.bytes.slice(0, 8)], () => null)`) : null;
  ok("F-spiral", /points 300/.test(py) && /^browser:\/Agents\/[^/]+$/.test(folder) && JSON.stringify(png) === JSON.stringify([137, 80, 78, 71, 13, 10, 26, 10]), "draw a spiral: real Python (numpy, matplotlib) in the chat's working folder, the PNG it saved kept there", { py, folder, png });
  ok("F-spiral-read", /spiral\.png: a picture \(PNG, \d+ × \d+ pixels, .*You can't see pictures here/.test(results.at(-1) ?? ""), "…and the file tools see it there: a picture, which this model can't see", results.at(-1));
  const pyRow = await ev(`(() => { const rows = ${TEXT}([...document.querySelectorAll('#log .turn')].at(-1)); return rows; })()`);
  ok("F-spiral-row", /Ran Python/.test(pyRow) && /import numpy|t = np\.linspace/.test(pyRow), "its row: Ran Python, with the code", pyRow.slice(0, 400));
  // (output cleared; a figure shown, then saved as its line says to; an error of two lines)
  await say("CLEARIT", `/done CLEARIT after 2 tool calls/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`, 60000);
  ok("F-py-cleared", /^\[figure 1: not kept\. To keep one, [^\n]*plt\.savefig\("name\.png"\) before plt\.show\(\)[^\n]*G\.save\("name\.png"\)\]\n {2}second {2}$/.test(results.at(-2) ?? ""), "real Python: output cleared isn't the model's to read, spaces are", results.at(-2));
  ok("F-py-figure-kept", /\[True, True\]/.test(results.at(-1) ?? "") && /name\.png/.test(results.at(-1)) && /curve\.png/.test(results.at(-1)) && !/Error/.test(results.at(-1)), "…a figure and a plot of Sage's, saved as the tool says: the picture, not a blank one", results.at(-1));
  await say("NBLINES", `/done NBLINES after 2 tool calls/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`, 60000);
  ok("F-nb-check-lines", /code cell 1: ValueError: a\n {2}b\n/.test((results.at(-1) ?? "") + "\n"), "an error whose message has two lines: notebook_check says both", results.at(-1));
  const tabs = () => ev(`[...document.querySelectorAll('#artifacts [data-tab]')].map((b) => b.dataset.tab)`);

  // ---- this browser's notebook, opened by the agent: the notebook itself, never its document's JSON (#21554 r1-26)
  await say("OPENNB", `/done OPENNB/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`);
  await sleep(500);
  {
    const t = await tabs(), body = await ev(`document.getElementById('artifacts').innerText`);
    ok("F-open-nb", t.includes("/spiral.ipynb") && !t.some((x) => x.startsWith("loc:")  && /spiral/.test(x)) && !/"cells"|"type":/.test(body), "a notebook the agent opens is shown as a notebook (the Files section's way), not as its JSON", { t, body: body.slice(0, 300) });
  }

  // ---- a file whose tab the person closed isn't open beside the chat any more: the note leaves it out
  await ev(`([...document.querySelectorAll('#artifacts [data-close]')].find((b) => /notes\\.md$/.test(b.dataset.close)).click(), true)`);
  await until(`![...document.querySelectorAll('#artifacts [data-tab]')].some((b) => /notes\\.md$/.test(b.dataset.tab))`);
  await say("again READIT", `/done READIT/.test([...document.querySelectorAll('#log .turn')].at(-1)?.innerText ?? '') && document.querySelector('#stop').hidden`);
  ok("F-note-closed", /again READIT\n\n\[Sagebrush: [\s\S]*- shown [^\n]*: browser:\/spiral\.ipynb \(notebook\)\]$/.test(asked.at(-1)?.text ?? "") && !/notes\.md/.test(asked.at(-1)?.text ?? ""), "a file whose tab was closed: not in the note", asked.at(-1)?.text);

  // ---- a whiteboard's code, run in the board open beside the chat (whiteboard_run), and nowhere else
  {
    const did = (k, n) => `/done ${k} after ${n} tool calls?/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`;
    await say("BOARDCLOSED", did("BOARDCLOSED", 2));
    ok("F-board-closed", /isn't open beside this chat/.test(results.at(-1) ?? ""), "not open: its code isn't run, and what to do is said", results.at(-1));
    await say("BOARDOPEN", did("BOARDOPEN", 2), 90000);
    ok("F-board-run", /^Ran in the open board browser:\/b\.board\.json:\n"a": ran\na 42\n"b": ran\nb 43$/.test(results.at(-1) ?? ""), "opened and run at once: each item's output", results.at(-1));
    await say("BOARDBAD", did("BOARDBAD", 3), 90000);
    ok("F-board-error", /^Ran in the open board browser:\/bad\.board\.json:\n"b": \w+\n[\s\S]*ZeroDivisionError/.test(results.at(-1) ?? "") && !/"a"/.test(results.at(-1)), "one item asked for: only it, with its error", results.at(-1));
    await say("BOARDNONE", did("BOARDNONE", 2), 60000);
    ok("F-board-none", /no code in "n"/.test(results.at(-1) ?? ""), "an item without code: said", results.at(-1));
    const frame = `[...document.querySelectorAll('iframe.board-frame')].at(-1).contentWindow.sagebrushBoard`;
    // (the runaway code runs until Stop: the tool has asked for its run and waits, seen in the turn's last row)
    await say("BOARDLOOP", `${frame}?.kernel() === 'running' && document.querySelectorAll('#artifacts [data-tab]').length > 0 && /loop/.test([...document.querySelectorAll('#artifacts [data-tab]')].map((b) => b.dataset.tab).join())`, 60000);
    await sleep(3000);
    const before = await ev(`({ kernel: ${frame}.kernel(), turn: !document.querySelector('#stop').hidden })`), t0 = Date.now();
    await ev(`(document.querySelector('#stop').click(), true)`);
    const over = await until(`document.querySelector('#stop').hidden && ${frame}.kernel() !== 'running'`, 30000).catch(() => false);
    ok("F-board-stop", before.kernel === "running" && before.turn && over, `Stop while its code runs: the turn ends and the board's code stops (${Date.now() - t0} ms)`, { before, over });
    // (the person's own run of it goes on while the agent's waits: Stop ends the first, and the second never begins)
    await ev(`(void [...document.querySelectorAll('iframe.board-frame')].at(-1).contentWindow.sagebrush.board.run(), true)`);
    await until(`${frame}.kernel() === 'running'`, 30000);
    await say("RUNLOOP", `!document.querySelector('#stop').hidden && [...document.querySelectorAll('#log .turn')].at(-1)?.innerText.includes('loop.board.json')`, 60000);
    await sleep(1500);
    await ev(`(document.querySelector('#stop').click(), true)`);
    const quiet = await until(`document.querySelector('#stop').hidden && ${frame}.kernel() !== 'running'`, 30000).catch(() => false), again = [];
    for (let i = 0; i < 30; i++) { again.push(await ev(`${frame}.kernel()`)); await sleep(100); }
    ok("F-board-stop-waiting", quiet && !again.includes("running"), "Stop while the run waits for one the person began: that one stops, and the agent's isn't run after it", { quiet, again: again.join() });
    // (the same, stopped in Activity: its Stop is the board's own)
    const loops = `[...document.querySelectorAll('iframe.board-frame')].at(-1).contentWindow.sagebrush.board`;
    await ev(`(void ${loops}.run(), true)`);
    await until(`${frame}.kernel() === 'running'`, 30000);
    await say("again RUNLOOP", `!document.querySelector('#stop').hidden && [...document.querySelectorAll('#log .turn')].at(-1)?.innerText.includes('loop.board.json')`, 60000);
    await sleep(1500);
    await ev(`(${frame}.stop(), true)`);
    const ended = await until(`document.querySelector('#stop').hidden && ${frame}.kernel() !== 'running'`, 30000).catch(() => false), after = [];
    for (let i = 0; i < 20; i++) { after.push(await ev(`${frame}.kernel()`)); await sleep(100); }
    ok("F-board-stop-activity", ended && !after.includes("running") && /the board's code was stopped: it wasn't run/.test(results.at(-1) ?? ""), "Activity's Stop while the run waits: the board's code stops, and the agent's isn't run after it, and it's told", { ended, after: after.join(), r: results.at(-1) });
    if (!ended) await ev(`(document.querySelector('#stop').click(), true)`);
    // (Stop before the open board has what the file has: what runs in it stops too)
    await ev(`(void ${loops}.run(), true)`);
    await until(`${frame}.kernel() === 'running'`, 30000);
    await ev(`(() => { const b = ${loops}, was = b.snapshot; b.snapshot = () => { const s = was(); return { ...s, doc: { ...s.doc, nodes: [] } }; }; globalThis.__shown = () => { b.snapshot = was; }; return true; })()`);
    await say("third RUNLOOP", `!document.querySelector('#stop').hidden && [...document.querySelectorAll('#log .turn')].at(-1)?.innerText.includes('loop.board.json')`, 60000);
    await sleep(1500);
    await ev(`(document.querySelector('#stop').click(), true)`);
    const early = await until(`document.querySelector('#stop').hidden && ${frame}.kernel() !== 'running'`, 30000).catch(() => false);
    await ev(`(globalThis.__shown(), true)`);
    ok("F-board-stop-behind", early, "Stop while the open board hasn't the file's code yet: what runs in it stops");
    // (what depends on the item run is taken off the board as it runs: its error isn't lost in "ran")
    await say("BOARDSLOW", did("BOARDSLOW", 2), 60000);
    await until(`!!${frame}?.runFor && !!${loops}.snapshot().doc`, 60000);
    await until(`${loops}.outputs().then((o) => o.length === 2 && o[1].state === "failed")`, 90000);
    await say("RUNSLOW", `${frame}.kernel() === 'running'`, 30000);
    await sleep(1000);
    await ev(`(${loops}.edit((d) => { d.nodes = d.nodes.filter((n) => n.id !== "b"); }), true)`);
    await until(did("RUNSLOW", 1), 30000);
    ok("F-board-gone", /"a": ran, no text output\n"b": ran, its result not known\n\(it was changed or taken off the board meanwhile\)$/.test(results.at(-1) ?? ""), "an item taken off the board as it ran: said, never that it ran well", results.at(-1));
    // (a run the person begins just after Stop is theirs)
    await ev(`(${loops}.edit((d) => { d.nodes = [{ id: "a", code: "import time\\ntime.sleep(2)\\nprint(42)", x: 0, y: 0 }]; }), true)`);
    await until(`${loops}.outputs().then((o) => /42/.test(o[0]?.output))`, 60000);
    await sleep(2500);
    await say("SLOWALL", `${frame}.kernel() === 'running'`, 30000);
    await sleep(300);
    await ev(`(document.querySelector('#stop').click(), true)`);
    await sleep(700);
    const own = await ev(`${loops}.run().then((o) => o[0])`);
    ok("F-board-stop-once", own?.state === "" && /42/.test(own.output), "a run of the person's just after Stop: not stopped", own);
    await say("BOARDDEP", did("BOARDDEP", 3), 90000);
    ok("F-board-dependents", /^Ran in the open board browser:\/dep\.board\.json:\n"a": ran, no text output\n"b": \w+\n[\s\S]*ZeroDivisionError/.test(results.at(-1) ?? ""), "one item run: what depends on it, with its error, too", results.at(-1));
    await say("BOARDBEHIND", did("BOARDBEHIND", 2), 60000);
    ok("F-board-behind", /isn't open beside this chat/.test(results.at(-1) ?? ""), "a board behind another tab: not run", results.at(-1));
    // (a board whose code was stopped opens paused, until the person runs it)
    await ev(`(() => { const f = [...document.querySelectorAll('iframe.board-frame')].find((f) => /dep\.board\.json/.test(f.title)); localStorage.setItem("sagebrush-board-stopped", JSON.stringify([new URL(f.src).searchParams.get("doc").slice(6)])); [...document.querySelectorAll('#artifacts [data-close]')].find((b) => /dep\\.board\\.json$/.test(b.dataset.close)).click(); return true; })()`);
    await until(`![...document.querySelectorAll('iframe.board-frame')].some((f) => /dep\.board\.json/.test(f.title))`);
    await say("BOARDPAUSED", did("BOARDPAUSED", 2), 90000);
    ok("F-board-paused", /waits for the person's approval, and wasn't run/.test(results.at(-1) ?? ""), "code that waits for the person's Run: not run, and said", results.at(-1));
  }

  // ---- an agent changes a board: its TimeTravel keeps the board before and the result, each with who made it, whether
  // the board is open or not; refused with nothing written where that can't be
  {
    const did = (k, n) => `/done ${k} after ${n} tool calls?/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`;
    const text = async () => JSON.parse(await fileText("/v.board.json")).nodes[0].text;
    const allKept = () => ev(`new Promise((ok, no) => { const r = indexedDB.open("sagebrush-board-history"); r.onerror = () => no(r.error); r.onsuccess = () => { const db = r.result; if (!db.objectStoreNames.contains("history")) { db.close(); return ok([]); } const q = db.transaction("history").objectStore("history").getAll(); q.onsuccess = () => { db.close(); ok(q.result.filter((x) => x.env?.patch !== undefined).map((x) => ({ nb: x.nb, step: x.env.meta?.step ?? null, label: x.env.meta?.author?.label ?? null, place: x.env.meta?.author?.place ?? null }))); }; }; })`);
    // (not those of the boards run above)
    const above = new Set((await allKept()).map((v) => v.nb)), kept = async () => (await allKept()).filter((v) => !above.has(v.nb));
    await ev(`${REG}.create('/v.board.json', new TextEncoder().encode(${JSON.stringify(vBoard("first"))})).then(() => true)`);
    await ev(`(() => { const open = IDBFactory.prototype.open; globalThis.__idbOpen = open; IDBFactory.prototype.open = function (name, ...a) { if (name === "sagebrush-board-history") throw new Error("no storage"); return open.call(this, name, ...a); }; return true; })()`);
    await say("VBNOTT", did("VBNOTT", 2));
    ok("F-boardtt-refused", /TimeTravel isn't available/.test(results.at(-1) ?? "") && /nothing was written/.test(results.at(-1)) && (await text()) === "first", "TimeTravel can't be opened: the change is refused, the board as it was", results.at(-1));
    await ev(`(IDBFactory.prototype.open = globalThis.__idbOpen, true)`);
    await say("VBSTALE", did("VBSTALE", 1));
    ok("F-boardtt-stale", (await text()) === "first" && (await kept()).length === 0, "a stale revision: refused, and no version kept", { r: results.at(-1), kept: await kept() });
    await say("VBCLOSED", did("VBCLOSED", 2));
    const one = await kept();
    ok("F-boardtt-closed", (await text()) === "second" && one.length === 2 && one[0].step === "before" && one[1].step === "after" && one.every((v) => /Agent 1B/.test(v.label ?? "") && v.place === "this browser" && /^board:local:[0-9a-f]{12}:[0-9a-f]{32}$/.test(v.nb)), "a board that isn't open: the board before and the result, each with the chat's model", { r: results.at(-1), one });
    // (a picture the board carries, which the version before keeps only by its name: stored for sure first, or nothing written)
    {
      const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", withPicture = JSON.stringify({ format: "sagebrush-board", version: 1, title: "P", images: { dot: { w: 1, h: 1, src: "data:image/png;base64," + PNG } }, nodes: [{ id: "n", text: "with a picture", image: "dot", x: 0, y: 0 }] });
      const stored = () => ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush-board-images"); r.onsuccess = () => { const db = r.result; if (!db.objectStoreNames.contains("blobs")) { db.close(); return ok([]); } const q = db.transaction("blobs").objectStore("blobs").getAllKeys(); q.onsuccess = () => { db.close(); ok(q.result); }; }; })`);
      await ev(`${REG}.create('/dot.board.json', new TextEncoder().encode(${JSON.stringify(withPicture)})).then(() => true)`);
      const versions = (await kept()).length;
      await ev(`(() => { const P = IDBObjectStore.prototype; globalThis.__idbPut = P.put; P.put = function (v, ...a) { const r = globalThis.__idbPut.call(this, v, ...a), t = this.transaction; if (t.db.name === "sagebrush-board-images") r.addEventListener("success", () => t.abort()); return r; }; return true; })()`);
      await say("VBPIC", did("VBPIC", 2));
      await ev(`(IDBObjectStore.prototype.put = globalThis.__idbPut, true)`);
      ok("F-boardtt-picture-lost", /a picture in it couldn't be kept/.test(results.at(-1) ?? "") && /nothing was written/.test(results.at(-1)) && (await fileText("/dot.board.json")).includes(PNG) && (await kept()).length === versions, "a picture in the board can't be stored: the change is refused, the board and its picture as they were", results.at(-1));
      await say("again VBPIC", `/again VBPIC/.test(${TEXT}(document.getElementById('log'))) && [...${TEXT}(document.getElementById('log')).matchAll(/done VBPIC after 2 tool calls?/g)].length > 1 && document.querySelector('#stop').hidden`);
      const names = await stored();
      ok("F-boardtt-picture", JSON.parse(await fileText("/dot.board.json")).nodes[0].text === "no picture" && names.length === 1 && (await kept()).length === versions + 2, "…and once it can: written, the picture in this browser's store, which the version before names", { r: results.at(-1), names });
    }
    const others = new Set((await kept()).map((v) => v.nb));
    // (the write made, its result's version not stored: the agent is told, and the board before is kept)
    await ev(`${REG}.create('/w.board.json', new TextEncoder().encode(${JSON.stringify(vBoard("early"))})).then(() => true)`);
    await ev(`(() => { const P = IDBObjectStore.prototype; globalThis.__idbPut = [P.put, P.add]; for (const k of ["put", "add"]) { const was = P[k]; P[k] = function (v, ...a) { if (this.transaction.db.name === "sagebrush-board-history" && v?.env?.meta?.step === "after") throw new DOMException("no room", "QuotaExceededError"); return was.call(this, v, ...a); }; } return true; })()`);
    await say("VBLATE", did("VBLATE", 2));
    await ev(`([IDBObjectStore.prototype.put, IDBObjectStore.prototype.add] = globalThis.__idbPut, true)`);
    const late = (await kept()).filter((v) => !others.has(v.nb));
    ok("F-boardtt-late", JSON.parse(await fileText("/w.board.json")).nodes[0].text === "late" && /^Wrote [\s\S]*Note: TimeTravel didn't keep this change as its own version/.test(results.at(-1) ?? "") && late.length === 1 && late[0].step === "before" && /The change to [^\n]*w\.board\.json[^\n]* was made, but TimeTravel didn't keep a version of its result; the state before it is there\.(?! The notebook)/.test(await logText()), "the result's version not stored: written, the agent and the person told, the board before kept", { r: results.at(-1), late });
    await say("VBOPEN", did("VBOPEN", 1));
    const frame = `[...document.querySelectorAll('iframe.board-frame')].at(-1).contentDocument`, bb = (n) => `${frame}.querySelector('[data-sbb="${n}"]')`;
    await until(`/second/.test(${frame}?.body?.innerText ?? '')`);
    await say("VBSHOWN", did("VBSHOWN", 2));
    await until(`/third/.test(${frame}.body.innerText)`);
    // (the open board's own version of it, if it made one, would be here by now)
    await sleep(2500);
    const two = (await kept()).filter((v) => v.nb === one[0].nb);
    ok("F-boardtt-open", two.length === 3 && two[2].step === "after" && /Agent 1B/.test(two[2].label ?? "") && new Set(two.map((v) => v.nb)).size === 1, "an open board: the result kept once, as the agent's, in the same history", { r: results.at(-1), two });
    await ev(`(${bb("timetravel")}.click(), true)`);
    await until(`!${bb("tt")}.hidden && /^Version 3 of 3/.test(${bb("ttwhen")}.textContent)`);
    const at = async (i, shown) => { await ev(`(() => { const s = ${bb("ttslider")}; s.value = "${i}"; s.dispatchEvent(new (${frame}.defaultView.Event)("input")); return true; })()`); await until(`/^Version ${i + 1} of 3/.test(${bb("ttwhen")}.textContent) && new RegExp("${shown}").test(${frame}.body.innerText)`); return ev(`${bb("ttwhen")}.textContent`); };
    const lines = [await at(0, "first"), await at(1, "second"), await at(2, "third")];
    ok("F-boardtt-said", lines.every((l) => /Agent 1B/.test(l)) && /before/.test(lines[0]), "TimeTravel shows each version, and says whose change it was", lines);
    // ---- the person's own change of it (back to version 2), then the agent's again: each once, each its maker's
    await ev(`(${bb("ttclose")}.click(), ${bb("edit")}.click(), true)`);
    await sleep(300);
    await ev(`(${bb("timetravel")}.click(), true)`);
    await until(`!${bb("tt")}.hidden && /^Version 3 of 3/.test(${bb("ttwhen")}.textContent)`);
    await at(1, "second");
    await ev(`(${bb("ttrevert")}.click(), true)`);
    for (let i = 0; i < 100 && (await text()) !== "second"; i++) await sleep(50);
    await say("VBAGAIN", did("VBAGAIN", 2));
    await until(`/fourth/.test(${frame}.body.innerText)`);
    await sleep(2500);
    const all = (await kept()).filter((v) => v.nb === one[0].nb);
    ok("F-boardtt-person", (await text()) === "fourth" && all.length === 5 && all[3].step === null && all[3].label === null && all[4].step === "after" && /Agent 1B/.test(all[4].label ?? ""), "the person's own change is a version without an agent, the agent's next one the agent's, nothing twice", { r: results.at(-1), all: all.map((v) => [v.step, v.label]) });
    // ---- the same open board by edit and by whiteboard_edit: written, shown, its versions the agent's; a broken one refused
    await say("WBEDIT", did("WBEDIT", 2));
    await say("WBITEMS", did("WBITEMS", 2));
    await until(`/by item/.test(${frame}.body.innerText)`);
    await sleep(2500);
    const now = JSON.parse(await fileText("/v.board.json")), wb = (await kept()).filter((v) => v.nb === one[0].nb);
    ok("F-board-edited", now.title === "Vee" && now.nodes.find((n) => n.id === "n")?.text === "by item" && now.nodes.find((n) => n.id === "c")?.code === "print(6 * 7)" && wb.length === 7 && wb.slice(5).every((v) => v.step === "after" && /Agent 1B/.test(v.label ?? "")), "a board that is there: changed by edit and item by item, shown where it is open, each a version of the agent's", { r: results.at(-1), now, wb: wb.map((v) => [v.step, v.label]) });
    // (changed and run at once: the code just written, never the one before it)
    await say("WBRUN", did("WBRUN", 3), 90000);
    ok("F-board-edit-run", /^Ran in the open board browser:\/v\.board\.json:\n"c": ran\n48$/.test(results.at(-1) ?? ""), "an item's code changed, then run at once: the new code's output", results.at(-1));
    await ev(`(${bb("timetravel")}.click(), true)`);
    await until(`!${bb("tt")}.hidden && /^Version/.test(${bb("ttwhen")}.textContent)`);
    await say("RUNV", did("RUNV", 1), 60000);
    ok("F-board-run-tt", /looking at its earlier versions \(TimeTravel\): its code wasn't run/.test(results.at(-1) ?? ""), "TimeTravel open in it: not run", results.at(-1));
    await ev(`(${bb("ttclose")}.click(), true)`);
    // (the person in its code, a change of theirs not kept yet)
    await ev(`(async () => { const b = ${frame}.defaultView.sagebrush.board; b.editing(true); b.focus(["c"]); return true; })()`);
    await sleep(1200);
    const p = await ev(`(() => { const f = [...document.querySelectorAll('iframe.board-frame')].at(-1), r = f.getBoundingClientRect(), c = f.contentWindow.board.clientRect("c"); return { x: r.left + c.left + Math.min(120, c.width / 2), y: r.top + c.top + Math.min(24, c.height / 3) }; })()`);
    for (const [type, clickCount] of [["mousePressed", 1], ["mouseReleased", 1], ["mousePressed", 2], ["mouseReleased", 2]]) await send("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: "left", clickCount });
    await until(`!!${frame}.querySelector('.board-editing .be-code')`, 8000);
    await ev(`(() => { const t = ${frame}.querySelector('.board-editing .be-code'); t.value += "\\n# more"; t.dispatchEvent(new (${frame}.defaultView.Event)("input", { bubbles: true })); return true; })()`);
    await say("RUNTYPED", did("RUNTYPED", 1), 60000);
    ok("F-board-run-typed", /person is writing code in it: its code wasn't run/.test(results.at(-1) ?? "") && await ev(`/# more$/.test(${frame}.querySelector('.board-editing .be-code')?.value ?? '')`), "the person's change of its code not kept yet: not run, and still being written", results.at(-1));
    await ev(`(() => { const t = ${frame}.querySelector('.board-editing .be-code'); t.value = t.value.replace(/\\n# more$/, ""); t.dispatchEvent(new (${frame}.defaultView.Event)("input", { bubbles: true })); return true; })()`);
    await sleep(500);
    const then = await fileText("/v.board.json"), versions = (await kept()).filter((v) => v.nb === one[0].nb).length;
    await say("WBBROKEN", did("WBBROKEN", 2));
    ok("F-board-broken", (await fileText("/v.board.json")) === then && !/^Wrote/.test(results.at(-1) ?? "") && (await kept()).filter((v) => v.nb === one[0].nb).length === versions, "two items of one id: refused, the board as it was, no version kept", results.at(-1));
    await ev(`([...document.querySelectorAll('#artifacts [data-close]')].find((b) => /v\\.board\\.json$/.test(b.dataset.close)).click(), true)`);
  }

  // ---- the board, its versions and its log stay in step whatever comes between: written directly, as the tools do, from
  // this page and from a second tab (its own modules, connections and queue)
  {
    // (as a click opens one)
    await send("Runtime.evaluate", { expression: `(globalThis.__second = window.open(location.href), 1)`, userGesture: true });
    await ev(`(async () => {
      const second = globalThis.__second; if (!second) throw new Error("no second tab");
      const T = globalThis.__t = { S: Symbol.for('sagebrush.file-locations.v1') };
      for (let i = 0; i < 400 && !second[T.S]?.registered.get('browser'); i++) await new Promise((r) => setTimeout(r, 50));
      T.one = globalThis[T.S].registered.get('browser'); T.two = second[T.S].registered.get('browser');
      T.board = (text, more) => JSON.stringify({ format: "sagebrush-board", version: 1, title: "K", nodes: [{ id: "n", text, x: 0, y: 0 }], ...more });
      T.enc = (t) => new TextEncoder().encode(t);
      T.by = (label) => ({ author: { kind: "agent", actor: "agent:test", label, place: "this browser", person: "Ada" } });
      T.sha = async (p) => (await T.one.read(p)).sha256;
      T.doc = async (p) => JSON.parse(new TextDecoder().decode((await T.one.read(p)).bytes));
      T.make = (p, text) => T.one.create(p, T.enc(T.board(text)));
      T.write = (l, p, text, sha, label) => l.writeIfUnchanged(p, T.enc(text), sha, T.by(label)).then((r) => r.ok ? "ok" : r.conflict ? "conflict" : r.missing ? "missing" : "?", (e) => e.code + ": " + e.message);
      const get = (db, store, how) => new Promise((ok, no) => { const r = indexedDB.open(db); r.onerror = () => no(r.error); r.onsuccess = () => { const d = r.result, q = how(d.transaction(store).objectStore(store)); q.onsuccess = () => { d.close(); ok(q.result); }; }; });
      // (a board's versions: its step, whose, and the texts in its patch)
      T.kept = async (ref) => (await get("sagebrush-board-history", "history", (st) => st.getAll())).filter((x) => x.env?.patch !== undefined && x.nb.startsWith("board:local:" + ref)).map((x) => [x.env.meta?.step ?? null, x.env.meta?.author?.label ?? null, JSON.stringify(x.env.patch)]);
      T.ref = async (p) => (await get("sagebrush-workspace", "entries", (st) => st.get(p))).ref;
      T.keys = (ref) => Object.keys(localStorage).filter((k) => k.includes(ref));
      // (what is asked for while this holds the workspace's lock waits for it, in order)
      T.hold = (f) => navigator.locks.request("sagebrush-workspace", f);
      // (while f runs, this page's shared asks for that lock, a version kept outside a write's own hold, come 800 ms late)
      T.late = async (f) => { const L = Object.getPrototypeOf(navigator.locks), was = L.request; L.request = function (name, o, ...a) { return name === "sagebrush-workspace" && o?.mode === "shared" ? new Promise((r) => setTimeout(r, 800)).then(() => was.call(this, name, o, ...a)) : was.call(this, name, o, ...a); }; try { return await f(); } finally { L.request = was; } };
      return true;
    })()`);
    const steps = (v) => v.map((x) => x[0] + ":" + x[1]).join(" ");

    // (two pages at once over one revision: one is written, the other refused, and only the first one's versions kept)
    const race = await ev(`(async () => { const T = __t, out = [];
      for (let i = 0; i < 4; i++) { const p = "/race" + i + ".board.json"; await T.make(p, "A"); const sha = await T.sha(p);
        const r = await T.late(() => Promise.all([T.write(T.one, p, T.board("B"), sha, "One"), T.write(T.two, p, T.board("C"), sha, "Two")]));
        out.push({ r, text: (await T.doc(p)).nodes[0].text, kept: await T.kept(await T.ref(p)) }); }
      return out; })()`);
    ok("F-boardkeep-race", race.every((x) => { const won = x.r.indexOf("ok"), who = ["One", "Two"][won]; return won >= 0 && x.r[1 - won] === "conflict" && x.text === "BC"[won] && steps(x.kept) === `before:${who} after:${who}`; }), "two pages at once over one revision: one written, the refused one leaves no version", race);

    // (one page's write, another's over it as soon as it is there: the history in the order they were made)
    const chain = await ev(`(async () => { const T = __t, out = [];
      for (let i = 0; i < 4; i++) { const p = "/chain" + i + ".board.json"; await T.make(p, "A"); const sha = await T.sha(p);
        const [first, second] = await T.late(async () => { const first = T.write(T.one, p, T.board("B"), sha, "One");
          while ((await T.doc(p)).nodes[0].text !== "B") await new Promise((r) => setTimeout(r, 1));
          const second = await T.write(T.two, p, T.board("C"), await T.sha(p), "Two"); return [await first, second]; });
        out.push({ r: [first, second], text: (await T.doc(p)).nodes[0].text, kept: await T.kept(await T.ref(p)) }); }
      return out; })()`);
    ok("F-boardkeep-order", chain.every((x) => x.r.join() === "ok,ok" && x.text === "C" && steps(x.kept) === "before:One after:One after:Two" && /"C"/.test(x.kept[2][2])), "two pages one after the other: the newest version is the board as it is", chain);

    // (moved, or in Trash, once the write has asked but before its turn: refused, no version)
    const moved = await ev(`(async () => { const T = __t, out = [];
      for (const how of ["move", "trash"]) { const p = "/" + how + ".board.json"; await T.make(p, "A"); const sha = await T.sha(p), ref = await T.ref(p);
        let w, m; await T.hold(async () => { w = T.write(T.one, p, T.board("B"), sha, "One"); await new Promise((r) => setTimeout(r, 300)); m = how === "move" ? T.two.rename(p, "/elsewhere.board.json") : T.two.trash(p); await new Promise((r) => setTimeout(r, 300)); });
        out.push({ how, r: await w, m: await m.then(() => "ok", (e) => String(e.message)), kept: await T.kept(ref) }); }
      return out; })()`);
    ok("F-boardkeep-moved", moved.every((x) => x.m === "ok" && (x.r === "ok" ? x.kept.length === 2 : x.kept.length === 0)), "moved or put in Trash while the write waits: written with both versions, or refused with none", moved);

    // (sync's journal begun while the write opens the board's TimeTravel: refused under the lock too, nothing written)
    const journal = await ev(`(async () => { const T = __t, p = "/journal.board.json"; await T.make(p, "A"); const sha = await T.sha(p), ref = await T.ref(p);
      const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush-workspace"); r.onsuccess = () => ok(r.result); }), P = IDBDatabase.prototype, was = P.transaction;
      let begun = false, before;
      const put = (v) => new Promise((ok, no) => { const tx = was.call(db, "meta", "readwrite"), st = tx.objectStore("meta"), g = st.get("journal"); g.onsuccess = () => { before ??= g.result; st.put(v ?? before, "journal"); }; tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error); });
      P.transaction = function (...a) { if (!begun && this.name === "sagebrush-board-history") { begun = true; put({ v: 1, active: true }); } return was.apply(this, a); };
      let r; try { r = await T.write(T.one, p, T.board("B"), sha, "One"); } finally { P.transaction = was; await put(null); db.close(); }
      return { r, begun, text: (await T.doc(p)).nodes[0].text, kept: await T.kept(ref) }; })()`);
    ok("F-boardkeep-journal", /^invalid: .*sync's journal/.test(journal.r) && journal.begun && journal.text === "A" && journal.kept.length === 0, "sync's journal begun while the write waits: refused, the board and its history as they were", journal);

    // (the log's entry can't be written: neither is the board)
    const log = await ev(`(async () => { const T = __t, p = "/log.board.json"; await T.make(p, "A"); const sha = await T.sha(p), P = IDBObjectStore.prototype, was = [P.put, P.add];
      for (const k of ["put", "add"]) { const f = P[k]; P[k] = function (...a) { if (this.name === "ops") throw new DOMException("no room", "QuotaExceededError"); return f.apply(this, a); }; }
      let r; try { r = await T.write(T.one, p, T.board("B"), sha, "One"); } finally { [P.put, P.add] = was; }
      return { r, text: (await T.doc(p)).nodes[0].text, again: await T.write(T.one, p, T.board("C"), sha, "One"), kept: await T.kept(await T.ref(p)) }; })()`);
    ok("F-boardkeep-log", log.r !== "ok" && log.r !== "conflict" && log.text === "A" && log.again === "ok" && steps(log.kept) === "before:One after:One", "a write that fails leaves the board as it was, and the next one is made", log);

    // (what the board's page couldn't open isn't written over a board it can)
    const unread = await ev(`(async () => { const T = __t, p = "/unread.board.json"; await T.make(p, "A"); const sha = await T.sha(p), out = [];
      for (const t of [T.board("B", { version: 2 }), T.board("B", { nodes: [{ id: "n", text: "x" }, { id: "n", text: "y" }] })]) out.push(await T.write(T.one, p, t, sha, "One"));
      return { out, text: (await T.doc(p)).nodes[0].text, kept: await T.kept(await T.ref(p)) }; })()`);
    ok("F-boardkeep-unread", /^invalid: .*later Sagebrush/.test(unread.out[0]) && /^invalid: .*two items/.test(unread.out[1]) && unread.text === "A" && unread.kept.length === 0, "a board of a later version, or with an id twice: refused, nothing written", unread);

    // (Trash emptied as soon as the write is made: nothing of the board is left, its history's name neither)
    const gone = await ev(`(async () => { const T = __t, p = "/gone.board.json"; await T.make(p, "A"); const sha = await T.sha(p), ref = await T.ref(p);
      const r = await T.late(async () => { const w = T.write(T.one, p, T.board("B"), sha, "One");
        while ((await T.doc(p)).nodes[0].text !== "B") await new Promise((r) => setTimeout(r, 1));
        const { path } = await T.two.trash(p); await T.two.unlink(path); return w; }); await new Promise((r) => setTimeout(r, 300));
      return { r, keys: T.keys(ref), kept: await T.kept(ref) }; })()`);
    ok("F-boardkeep-gone", gone.r === "ok" && gone.keys.length === 0 && gone.kept.length === 0, "Trash emptied right after the write: its history and its name in this browser are gone", gone);

    // (a picture carried in an open board's change: kept once, as the agent's)
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    // (the second tab closed: this one is in front again, and drawn)
    await ev(`(globalThis.__second.close(), true)`); await send("Page.bringToFront");
    await ev(`__t.make("/pic.board.json", "plain").then(() => true)`);
    await ev(`(() => { const f = document.createElement("iframe"); f.id = "picboard"; f.style.cssText = "position:fixed;left:0;top:0;z-index:99999;width:900px;height:600px"; return __t.ref("/pic.board.json").then((ref) => { f.src = "/board/?doc=local:" + ref; document.body.append(f); return true; }); })()`);
    const pb = `document.getElementById("picboard").contentWindow`;
    await until(`!!${pb}?.sagebrush?.board?.snapshot().items.length`, 60000);
    const pic = await ev(`(async () => { const T = __t, p = "/pic.board.json"; const r = await T.write(T.one, p, T.board("B", { images: { pic: { w: 1, h: 1, src: ${JSON.stringify(png)} } }, nodes: [{ id: "n", text: "shown", image: "pic", x: 0, y: 0 }] }), await T.sha(p), "One");
      for (let i = 0; i < 200 && !/shown/.test(JSON.stringify(${pb}.sagebrush.board.snapshot().doc)); i++) await new Promise((r) => setTimeout(r, 50));
      await ${pb}.sagebrush.board.versions(); await new Promise((r) => setTimeout(r, 2500));
      ${pb}.sagebrush.board.focus(["n"]); let shown = false; for (let i = 0; i < 100 && !shown; i++) { await new Promise((r) => setTimeout(r, 50)); shown = !!${pb}.document.querySelector("img[src^='blob:']"); }
      return { r, kept: await T.kept(await T.ref(p)), shown }; })()`);
    ok("F-boardkeep-picture", pic.r === "ok" && pic.shown && steps(pic.kept) === "before:One after:One" && !/data:image/.test(JSON.stringify(pic.kept)), "a picture in an open board's change: the board before and the result, once each", { ...pic, kept: pic.kept.map((x) => [x[0], x[1], x[2].slice(0, 200)]) });
    await ev(`(document.getElementById("picboard").remove(), true)`);
  }

  // ---- open answered after the person switched to another chat: the file goes to the chat whose agent asked (#21554 r1-25)
  await ev(`${REG}.create('/other.md', new TextEncoder().encode('other\\n')).then(() => true)`);
  await ev(`(() => { const L = ${REG}, v0 = L.versions.bind(L); globalThis.__gate = new Promise((r) => (globalThis.__release = r)); L.versions = async (ps) => { if (ps.includes('/other.md')) await globalThis.__gate; return v0(ps); }; return true; })()`);
  const chatA = await ev(`document.querySelector('#threads .thread.on')?.dataset.thread ?? ''`);
  await say("OPENLATE", `/Opening[\\s\\S]{0,80}other\\.md/.test(${TEXT}(document.getElementById('log')))`);
  await ev(`(document.getElementById('new').click(), true)`);
  await until(`(document.querySelector('#threads .thread.on')?.dataset.thread ?? '') !== ${JSON.stringify(chatA)}`);
  const chatB = await ev(`document.querySelector('#threads .thread.on').dataset.thread`);
  await ev(`(globalThis.__release(), true)`);
  for (let i = 0; i < 300 && !results.some((x) => /Shown beside the chat: browser:\/other\.md/.test(x)); i++) await sleep(50);
  await sleep(500);
  const inB = await tabs();
  await ev(`(document.querySelector('#threads .thread[data-thread=${JSON.stringify(chatA)}]').click(), true)`);
  await until(`document.querySelector('#threads .thread.on')?.dataset.thread === ${JSON.stringify(chatA)}`);
  await sleep(500);
  const inA = await tabs();
  ok("F-open-chat", chatA && chatB !== chatA && inA.some((x) => /other\.md$/.test(x)) && !inB.some((x) => /other\.md$/.test(x)), "an open that answers after the person switched chats: shown in the chat whose agent asked, never the one shown", { chatA, chatB, inA, inB });

  // ---- a file attached through the composer's +: its own name in the chat's folder, its address in the draft
  const chat = await ev(`new URL(location.href).searchParams.get('chat') ?? ''`);
  // (the composer opened, so its draft is the textarea's)
  {
    const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await until(`!!document.querySelector('#editor textarea')`);
  }
  const tex = join(upDir, "paper.tex");
  writeFileSync(tex, "\\documentclass{article}\n");
  await ev(`(document.getElementById('attach-add').click(), document.querySelector('#plus-menu [role=menuitem]').click(), true)`);
  const accept = await ev(`[...document.querySelectorAll('input[type=file]')].at(-1).accept`);
  ok("F-pick-any", accept === "", "the + takes any file for an open model's chat", accept);
  const doc = await send("DOM.getDocument", { depth: -1 });
  const q = await send("DOM.querySelectorAll", { nodeId: doc.root.nodeId, selector: "input[type=file]" });
  await send("DOM.setFileInputFiles", { files: [tex], nodeId: q.nodeIds.at(-1) });
  await ev(`([...document.querySelectorAll('input[type=file]')].at(-1).dispatchEvent(new Event('change')), true)`);
  // (the draft: the composer's text, shown as the editor's own text when it isn't being typed in)
  const DRAFT = `(document.querySelector('#editor textarea')?.value ?? '') + '\\n' + ${TEXT}(document.querySelector('#editor'))`;
  await until(`/File: \`?browser:\\/Attachments\\/[^\`\\s]+\\/paper\\.tex/.test(${DRAFT})`, 10000);
  const draft = await ev(DRAFT);
  upload = /(browser:\/Attachments\/[^`\s]+\/paper\.tex)/.exec(draft)?.[1] ?? "";
  ok("F-upload", /^browser:\/Attachments\/[A-Za-z0-9_-]+\/paper\.tex$/.test(upload) && (await fileText(upload.slice("browser:".length))) === "\\documentclass{article}\n", "the file is saved under its own name in the chat's folder, its address in the draft", { upload, chat });
  await ev(`(() => { const t = document.querySelector('#editor textarea'); if (t) { t.value = ''; t.dispatchEvent(new Event('input')); } return true; })()`);
  await say("READUP the attachment", `/done READUP after 1 tool calls/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`);
  ok("F-upload-read", /documentclass/.test(results.at(-1) ?? ""), "the agent reads the attached file by its address", results.at(-1));
  // (an attached .ipynb: saved as a notebook document, as the Files section's upload makes it, and read as Markdown)
  const nbFile = join(upDir, "nb.ipynb");
  writeFileSync(nbFile, JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ id: "a", cell_type: "code", metadata: {}, source: "print(42)", outputs: [], execution_count: null }] }));
  await ev(`(document.getElementById('attach-add').click(), document.querySelector('#plus-menu [role=menuitem]').click(), true)`);
  {
    const d2 = await send("DOM.getDocument", { depth: -1 });
    const q2 = await send("DOM.querySelectorAll", { nodeId: d2.root.nodeId, selector: "input[type=file]" });
    await send("DOM.setFileInputFiles", { files: [nbFile], nodeId: q2.nodeIds.at(-1) });
    await ev(`([...document.querySelectorAll('input[type=file]')].at(-1).dispatchEvent(new Event('change')), true)`);
  }
  await until(`/File: \`?browser:\\/Attachments\\/[^\`\\s]+\\/nb\\.ipynb/.test(${DRAFT})`, 10000);
  uploadNb = /(browser:\/Attachments\/[^`\s]+\/nb\.ipynb)/.exec(await ev(DRAFT))?.[1] ?? "";
  const stored = await fileText(uploadNb.slice("browser:".length));
  let sdoc = null;
  try { sdoc = JSON.parse(stored ?? ""); } catch { sdoc = null; }
  ok("F-upload-nb", Array.isArray(sdoc?.cells) && sdoc.cells[0]?.code === "print(42)" && !("0" in (sdoc ?? {})), "an attached .ipynb is saved as a notebook (its cells), never its bytes", (stored ?? "").slice(0, 200));
  await ev(`(() => { const t = document.querySelector('#editor textarea'); if (t) { t.value = ''; t.dispatchEvent(new Event('input')); } return true; })()`);
  await say("READNB the notebook", `/done READNB after 1 tool calls/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`);
  ok("F-upload-nb-read", /```\{code-cell\} python/.test(results.at(-1) ?? "") && /print\(42\)/.test(results.at(-1) ?? ""), "…and the agent reads it as Markdown with its code cell", results.at(-1));

  // ---- what it may do with files is the message box's + (test-agents-plus.mjs), not Model settings'
  await ev(`(document.querySelector('.om-line').click(), true)`);
  await until(`!!document.querySelector('dialog.om-set-dlg')`);
  ok("F-settings-no-files", await ev(`!/files/i.test(document.querySelector('dialog.om-set-dlg').textContent)`), "Model settings says nothing of files");
  await ev(`(document.querySelector('dialog.om-set-dlg').close(), true)`);

  // ---- a chat named by a note, its first turn failed before it had a working folder (no key), its context cleared, then
  //      Retry: nothing was sent since the clear, and the folder the model is told of isn't named by the note
  await open("&ui=next", null);
  await ev(`(document.getElementById('new').click(), true)`);
  await until(`!document.querySelector('#log .turn, #log .user')`);
  await useModel();
  await field();
  await send("Input.insertText", { text: "Garden party draft" });
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 2, windowsVirtualKeyCode: 13 });
  await until(`/Garden party draft/.test(document.getElementById('log').innerText)`);
  const KEYS = "sb-open-model-keys-v2", keys = await ev(`localStorage.getItem('${KEYS}')`);
  await ev(`(localStorage.removeItem('${KEYS}'), true)`);
  await say("List four colors", `!!document.querySelector('#log .turn button.retry')`);
  await ev(`(localStorage.setItem('${KEYS}', ${JSON.stringify(keys)}), true)`);
  await say("/clear", `!!document.querySelector('.cl-dlg .cl-clear-go')`);
  await click(".cl-dlg .cl-clear-go");
  await until(`/Context cleared/.test(document.getElementById('log').innerText)`);
  const before = asked.length;
  await click("#log .turn button.retry");
  await until(`/done chat after 0 tool calls/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  const retried = asked.slice(before), told = /Your working folder is [^\n]*?\/:/.exec(retried[0]?.system ?? "")?.[0] ?? "";
  ok("F-retry-note", retried.length === 1 && /List four colors/.test(retried[0].text) && /^Your working folder is browser:\/Agents\/chat [\w-]+\/:$/.test(told) && !/Garden/.test(JSON.stringify(retried)), "Retry after Clear context: the message again, the folder with a neutral name, nothing of the note", { told, text: retried[0]?.text });

  // ---- Clear context with a file of the working folder open: the line says where it stays, the next request has nothing
  //      of it (its folder's name, its tab), and the file is there; its tab clicked, the model is told of it
  await say("KEEPIT", `/done KEEPIT after 2/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  const oldDir = /browser:(\/Agents\/[^\n]*?)\/:/.exec(asked.at(-1).system)[1];
  await say("/clear", `!!document.querySelector('.cl-dlg .cl-clear-go')`);
  await click(".cl-dlg .cl-clear-go");
  await until(`/its files stay in/.test(document.getElementById('log').innerText)`);
  const said = await ev(`[...document.querySelectorAll('#log .marker')].at(-1).innerText`), keptTab = (await tabs()).find((x) => /kept\.txt$/.test(x));
  const n0 = asked.length;
  await say("Start over", `/done chat/.test([...document.querySelectorAll('#log .turn')].at(-1)?.innerText ?? '') && document.querySelector('#stop').hidden`);
  const after = asked.slice(n0);
  ok("F-clear-folder", said.includes(`its files stay in My files ▸ ${oldDir.slice(1).replace("/", " ▸ ")}`) && !!keptTab && after.length === 1 && !JSON.stringify(after).includes(oldDir) && !/kept\.txt/.test(JSON.stringify(after)) && /browser:\/Agents\/Start over /.test(after[0].system) && (await fileText(`${oldDir}/kept.txt`)) === "kept\n", "Clear context: a new working folder, the old one's file left where the line says, its open tab not said", { said, keptTab, after });
  await click(`[data-tab=${JSON.stringify(keptTab ?? "")}]`);
  await say("Look at it", `/Look at it/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  ok("F-clear-reopened", new RegExp(`shown [^\\n]*: browser:${oldDir.replace(/[.()]/g, "\\$&")}/kept\\.txt`).test(asked.at(-1).text), "…its tab clicked since: said, by its address", asked.at(-1).text);

  // ---- a message sent into the running turn, another file shown since: it says which
  await ev(`${REG}.create('/revised.md', new TextEncoder().encode('new\\n')).then(() => true)`);
  await say("HOLDIT, this file"); for (let i = 0; i < 200 && !hold; i++) await sleep(50);
  const revised = `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.querySelector('.ft-name')?.textContent === 'revised.md')`;
  await until(`!!${revised}`); await ev(`(${revised}.click(), true)`); await until(`/revised\\.md$/.test(document.querySelector('#artifacts .tab.on')?.dataset.tab ?? '')`);
  await say("Now this one instead"); release();
  await until(`document.querySelector('#stop').hidden`);
  const steered = asked.at(-1).text; ok("F-note-steer", /Now this one instead\n\n\[Sagebrush: [\s\S]*shown \(you're looking at this\): browser:\/revised\.md/.test(steered), "a message sent into the running turn, another file shown since: its note names that one", steered.slice(-500));

  // ---- the classic UI: images only, as before
  await open("&ui=classic", null);
  await ev(`(document.getElementById('attach-add').click(), true)`);
  ok("F-classic", (await ev(`[...document.querySelectorAll('input[type=file]')].at(-1).accept`)) === "image/*", "the classic UI's + takes images only");

  ok("F-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  stub.close();
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(upDir, { recursive: true, force: true });
}
process.exit(code);
