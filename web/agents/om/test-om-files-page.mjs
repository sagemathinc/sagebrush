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
const CATALOGUE = { data: [{ id: "tiny/agent-1b", name: "Tiny: Agent 1B", context_length: 32768, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1766000000 },
  { id: "deep/thinker-2", name: "Deep: Thinker 2", context_length: 1048576, top_provider: { max_completion_tokens: 131072 }, pricing: { prompt: "0.0000001", completion: "0.0000004", input_cache_read: "0.00000001" }, supported_parameters: ["tools", "reasoning"], reasoning: { mandatory: true, supported_efforts: ["max", "high", "low"], default_effort: "max" }, is_open_weight: true, created: 1766000001 }] };
const NB_TEXT = "# Spiral\n\nThe curve $r = \\theta$.\n\n```{code-cell} python\nx = 1\n```\n";
const SPIRAL = 'import numpy as np\nimport matplotlib.pyplot as plt\nt = np.linspace(0, 6 * np.pi, 300)\nplt.plot(t * np.cos(t), t * np.sin(t))\nplt.axis("equal")\nplt.savefig("spiral.png")\nprint("points", len(t))';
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
  OPENNB: [{ open: { path: "browser:/spiral.ipynb" } }],
  OPENLATE: [{ open: { path: "browser:/other.md" } }],
  SPIRAL: [{ run_python: { code: SPIRAL } }, { read: { path: "@FOLDER@spiral.png" } }],
  KEEPIT: [{ write: { path: "@FOLDER@kept.txt", content: "kept\n" } }, { open: { path: "@FOLDER@kept.txt" } }],
  // (A13: the first run of matplotlib since the page was opened, then a notebook whose cell draws; a Sage notebook)
  FIRSTPLOT: [{ write: { path: "browser:/first.ipynb", content: "# Wave\n\n```{code-cell} python\nimport matplotlib.pyplot as plt\nplt.plot([0, 1, 0, 1])\nplt.show()\n```\n" } }, { notebook_check: { path: "browser:/first.ipynb" } }],
  SAGEBOOK: [{ write: { path: "browser:/primes.ipynb", content: "# Primes\n\n```{code-cell} sage\nvar('x'); show(factor(x^2 - 1))\n```\n\n```{code-cell} sage\nR.<t> = QQ[]; (t^2 - 1).factor()\n```\n" } }, { notebook_check: { path: "browser:/primes.ipynb" } }, { open: { path: "browser:/primes.ipynb" } }],
  NOTEIT: [{ memory_write: { kind: "profile", description: "Likes short answers" } }, { board_post: { title: "Zeta plots are ready", text: "See browser:/zeta.md." } }, { board_search: { query: "zeta" } }, { memory_index: {} }],
  NBFAIL: [{ write: { path: "browser:/bad.ipynb", content: "```{code-cell} python\n1/0\n```\n" } }, { notebook_check: { path: "browser:/bad.ipynb" } }],
};
const asked = [];
const results = [];
const chunk = (delta, finish = null, extra = {}) => `data: ${JSON.stringify({ id: "sb", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
let upload = "", uploadNb = "";
const stub = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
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
    const key = Object.keys(SCRIPTS).find((k) => userText.includes(k));
    if (!tools.length) asked.push({ reasoning: j.reasoning, text: userText, system: String(msgs.find((m) => m.role === "system")?.content ?? "") });
    // (@FOLDER@: the chat's working folder, as the identity line names it)
    const folder = /Your working folder is (browser:\/Agents\/[^\n]*?\/):/.exec(asked.at(-1)?.system ?? "")?.[1] ?? "";
    const script = key ? SCRIPTS[key] : [];
    res.writeHead(200, { ...CORS, "content-type": "text/event-stream" });
    if (tools.length < script.length) {
      const [name, args] = Object.entries(script[tools.length])[0];
      // (@REV@: the revision the last tool's answer gave, as a model reads it back)
      const rev = /revision (sha256:[0-9a-f]+)/.exec(results.at(-1) ?? "")?.[1] ?? "";
      const a = JSON.parse(JSON.stringify(args).replace("@UPLOAD@", upload).replace("@UPLOADNB@", uploadNb).replace("@REV@", rev).replace("@FOLDER@", folder));
      res.write(chunk({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `call${tools.length}`, type: "function", function: { name, arguments: JSON.stringify(a) } }] }));
      res.write(chunk({}, "tool_calls", { usage: { prompt_tokens: 40, completion_tokens: 5 } }));
    } else {
      if (j.reasoning) for (const text of ["Which way round? ", "The short one."]) res.write(chunk({ role: "assistant", content: "", reasoning: text, reasoning_details: [{ type: "reasoning.text", text, index: 0 }] }));
      res.write(chunk({ role: "assistant", content: `done ${key ?? "chat"} after ${tools.length} tool calls` }));
      res.write(chunk({}, "stop", { usage: { prompt_tokens: 40, completion_tokens: 5, ...(j.reasoning ? { cost: 0.0123, completion_tokens_details: { reasoning_tokens: 3 } } : {}) } }));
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
  const SETUP = `localStorage.setItem('sb-open-model-openrouter', ${JSON.stringify(`${STUB}/api/v1`)}); localStorage.setItem('sb-open-model-keys-v1', JSON.stringify({ openrouter: ${JSON.stringify(KEY)} }));`;

  await open("&ui=next", SETUP);
  await until(`!!${REG}`);
  // (a file in this browser to work on, made through the location, as the person's Files section would)
  await ev(`${REG}.create('/notes.md', new TextEncoder().encode('alpha\\nbeta\\n')).then(() => true)`);
  // (the chat's model: chosen from the header's popover)
  const useModel = async (id = "tiny/agent-1b", name = /Agent 1B/) => {
    await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-use').click(), true)`);
    await until(`!!document.querySelector('.om-dlg .om-item')`);
    await ev(`(document.querySelector('.om-dlg .om-item[data-id="${id}"]').click(), true)`);
    await until(`!document.querySelector('.om-dlg .om-use').disabled`);
    await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`);
    await until(`!document.querySelector('.om-dlg') && ${name}.test(document.getElementById('who').textContent)`);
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

  // ---- the file shown is in a place this chat may not use: the note says there is one, not its name, nor that another is it
  {
    const id = await ev(`document.querySelector('#threads .thread.on')?.dataset.thread ?? ''`), key = JSON.stringify(`sb-may-use:${id}`), was = await ev(`localStorage.getItem(${key})`);
    await ev(`(localStorage.setItem(${key}, '{"at":{"browser":"off"}}'), true)`);
    await say("off READIT", `/done READIT/.test([...document.querySelectorAll('#log .turn')].at(-1)?.innerText ?? '') && document.querySelector('#stop').hidden`);
    ok("F-note-off", id && /off READIT\n\n\[Sagebrush: [\s\S]*- shown: a file you aren't given \(its place is off for this chat\. Ask the person to allow it[^\n]*none of the others\]$/.test(asked.at(-1)?.text ?? "") && !/spiral\.ipynb/.test(asked.at(-1)?.text?.split("off READIT").at(-1) ?? ""), "a file shown whose place is off for the chat: said, without its name", asked.at(-1)?.text);
    await ev(`(${JSON.stringify(was)} === null ? localStorage.removeItem(${key}) : localStorage.setItem(${key}, ${JSON.stringify(was)}), true)`);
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
  await ev(`(document.querySelector('.om-line').click(), document.querySelector('.om-menu [role=group]:last-of-type button').click(), true)`);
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
  const KEYS = "sb-open-model-keys-v1", keys = await ev(`localStorage.getItem('${KEYS}')`);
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

  // ---- A13: what the place has, for an open model too: a notebook that draws, checked right after the page was opened
  //      (matplotlib loading isn't a cell that hangs); a notebook written in Sage is a Sage notebook, checked as one; its
  //      notes and posts are the person's own memory and message board
  await open("&ui=next", null);
  await ev(`(document.getElementById('new').click(), true)`);
  await until(`!document.querySelector('#log .turn, #log .user')`);
  await useModel();
  const t0 = Date.now();
  await say("a FIRSTPLOT please", `/done FIRSTPLOT after 2 tool calls/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`, 320000);
  console.log(`     (the first plot, the page just opened: ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  ok("P-first-plot", /code cells run on a copy: none failed/.test(results.at(-1) ?? ""), "the first notebook that draws, the page just opened: checked, nothing hung", results.at(-1));
  {
    const r = await ev(`import("/agents/open-models.js").then((c) => c.runCells(["x = 1", "while True: pass", "print(x)"], undefined, "python", 3000))`);
    ok("P-limit-words", r[0].ok && r[1].error === "stopped after 3 s, the check's limit: the cell may be slow, not wrong" && r[2].ok, "a cell stopped by the check's limit: said as that, never as the code's own KeyboardInterrupt; the next still runs", r);
  }
  await say("a SAGEBOOK please", `/done SAGEBOOK after 3 tool calls/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`, 320000);
  ok("P-sage-mode", JSON.parse(await fileText("/primes.ipynb")).mode === "sage", "a notebook written with sage cells is a Sage notebook", (await fileText("/primes.ipynb"))?.slice(0, 200));
  ok("P-sage-check", /code cells run on a copy: none failed/.test(results.at(-2) ?? ""), "…and notebook_check runs it as Sage (^, var, R.<t>)", results.at(-2));
  await say("NOTEIT please", `/done NOTEIT after 4 tool calls/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`, 60000);
  ok("P-memory", /Likes short answers/.test(results.at(-1) ?? ""), "what it was asked to remember is in the person's memory", results.slice(-4));
  ok("P-board", /Zeta plots are ready/.test(results.at(-2) ?? ""), "…and its post is on the person's message board", results.slice(-4));
  ok("P-rows", /Kept a note/.test(await ev(`document.getElementById("log").textContent`)) && /Posted on the message board/.test(await ev(`document.getElementById("log").textContent`)), "…each a row in the turn", (await logText()).slice(-500));
  if (process.env.SHOT) for (const dark of [false, true]) {
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    await sleep(600);
    writeFileSync(`${process.env.SHOT}-place-${dark ? "dark" : "light"}.png`, Buffer.from((await send("Page.captureScreenshot", {})).data, "base64"));
  }

  // ---- A6: thinking levels, for a model that has them: the same control as Claude's and Codex's, read at each message
  const LEVEL = `document.querySelector('#agent-opts > .om-level')`;
  ok("T-none", await ev(`!${LEVEL} && !!document.querySelector('#agent-opts > .om-line')`), "a model with no levels: no control for them");
  await ev(`(document.getElementById('new').click(), true)`);
  await until(`!document.querySelector('#log .turn, #log .user')`);
  await useModel("deep/thinker-2", /Thinker 2/);
  await until(`!!${LEVEL}`);
  ok("T-levels", (await ev(`${LEVEL}.getAttribute('aria-label') + ': ' + [...${LEVEL}.options].map((o) => o.text).join() + ' / ' + ${LEVEL}.selectedOptions[0].text`)) === "Thinking level: Low (default),High,Max / Low (default)", "one that has them: its own, least first, the one it runs with named", await ev(`${LEVEL}?.outerHTML`));
  await say("first", `/done chat/.test(document.getElementById('log').innerText) && document.querySelector('#stop').hidden`);
  await ev(`(() => { const s = ${LEVEL}; s.focus(); s.value = "max"; s.dispatchEvent(new Event("change")); return true; })()`);
  await say("second", `(document.getElementById('log').innerText.match(/done chat/g) ?? []).length === 2 && document.querySelector('#stop').hidden`);
  ok("T-sent", JSON.stringify(asked.slice(-2).map((x) => x.reasoning)) === '[{"effort":"low"},{"effort":"max"}]' && (await ev(`${LEVEL}.value`)) === "max", "each message with the level chosen then", asked.slice(-2).map((x) => x.reasoning));
  const last2 = `[...document.querySelectorAll('#log .turn')].at(-1)`;
  ok("T-said", /thinking: low/.test(await ev(`document.querySelector('#log .turn .who-info').innerText`)) && /thinking: max/.test(await ev(`${last2}.querySelector('.who-info').innerText`)), "…said with each turn");
  await ev(`(${last2}.querySelector("details.thinking > summary").click(), ${last2}.querySelector("details[data-k='meta:tokens'] > summary").click(), true)`);
  ok("T-shown", /Which way round\? The short one\./.test(await ev(`${last2}.querySelector("details.thinking").innerText`)) && /Thinking level\s+max[\s\S]*Paid\s+\$0\.01\s/.test(await ev(`${last2}.querySelector(".use-box").innerText`)), "its thinking opens as the other agents' does; the box has the level, and what was paid", await ev(`${last2}.innerText`));
  await sleep(300);
  if (process.env.SHOT) writeFileSync(`${process.env.SHOT}-level.png`, Buffer.from((await send("Page.captureScreenshot", {})).data, "base64"));
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 2, mobile: true });
  await sleep(500);
  ok("T-phone", await ev(`(() => { const s = ${LEVEL}.getBoundingClientRect(), l = document.querySelector('#agent-opts > .om-line').getBoundingClientRect(); return s.width > 0 && s.left >= 0 && s.right <= l.left + 1 && l.right <= innerWidth && Math.abs(s.top + s.height / 2 - l.top - l.height / 2) < 6; })()`), "on a phone: beside the model's line, in one row", await ev(`[...document.querySelector('#agent-opts').children].map((x) => JSON.stringify(x.getBoundingClientRect()))`));
  if (process.env.SHOT) writeFileSync(`${process.env.SHOT}-level-phone.png`, Buffer.from((await send("Page.captureScreenshot", {})).data, "base64"));
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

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
