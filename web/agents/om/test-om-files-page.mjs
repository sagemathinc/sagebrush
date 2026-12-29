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
const SCRIPTS = {
  READIT: [{ read: { path: "browser:/notes.md" } }],
  EDITSTALE: [{ edit: { path: "browser:/notes.md", old_string: "alpha", new_string: "OMEGA", expected_revision: "sha256:0000000000000000" } }],
  RAWEDIT: [{ read: { path: "browser:/raw.ipynb" } },
    { edit: { path: "browser:/raw.ipynb", expected_revision: "@REV@", old_string: "Intro\n\n+++ id=methods\n\nMethods", new_string: "Heading\n\n+++ id=methods\n\nAnalysis" } }],
  NOTEBOOK: [{ write: { path: "browser:/spiral.ipynb", content: NB_TEXT } }, { notebook_check: { path: "browser:/spiral.ipynb" } }],
  NBEDIT: [{ read: { path: "browser:/spiral.ipynb" } }, { edit: { path: "browser:/spiral.ipynb", old_string: "x = 1", new_string: "x = 2", expected_revision: "@REV@" } }],
  OPENIT: [{ open: { path: "browser:/notes.md" } }],
  RUNNB: [{ run_notebook: { path: "browser:/runs.ipynb" } }],
  RUNPY: [{ write: { path: "browser:/primes.py", content: "print([p for p in range(2, 10) if all(p % q for q in range(2, p))])\n" } }, { run_file: { path: "browser:/primes.py" } }],
  RUNOFF: [{ run_file: { path: "browser:/primes.py" } }],
  BUILDTEX: [{ write: { path: "browser:/talk.tex", content: "\\documentclass{article}\n\\begin{document}\nHello \\nosuchcommand{x}\n\\end{document}\n" } }, { latex_build: { path: "browser:/talk.tex" } }],
  READUP: [{ read: { path: "@UPLOAD@" } }],
  READNB: [{ read: { path: "@UPLOADNB@" } }],
  OPENNB: [{ open: { path: "browser:/spiral.ipynb" } }],
  OPENLATE: [{ open: { path: "browser:/other.md" } }],
  SPIRAL: [{ run_python: { code: SPIRAL } }, { read: { path: "@FOLDER@spiral.png" } }],
  CLEARIT: [{ run_python: { code: 'import matplotlib.pyplot as plt\nfrom IPython.display import clear_output\nprint("first")\nclear_output()\nplt.plot([1, 2])\nplt.show()\nprint("  second  ")' } }, { run_python: { code: 'import os\nplt.figure()\nplt.savefig("blank.png")\nplt.close()\nplt.plot([1, 2])\nplt.savefig("name.png")\nplt.show()\nG = plot(x**2, (x, 0, 1))\nG.save("curve.png")\nprint([os.path.getsize(f) > 1.2 * os.path.getsize("blank.png") for f in ("name.png", "curve.png")])' } }],
  LANGS: [{ run_python: { code: "v = 5" } }, { run_python: { language: "sage", code: "R.<x> = QQ[]\nprint(factor(x^2 - 1), 2^3)" } }, { run_python: { language: "magma", code: "// by hand\nFactorization(12);" } }, { run_python: { language: "matlab", code: "A = [1 2; 3 5];\ndisp(det(A))" } },
    { run_python: { language: "r", code: 'cat(sum(1:10), "\\n")' } }, { run_python: { code: "print(v**2, 7 / 2)\nfor i in range(3000): print('line', i)\nraise ValueError('at the end')" } }, { run_python: { code: "print(open('output-1.txt').read().count('line'))" } }],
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
    const key = Object.keys(SCRIPTS).find((k) => userText.includes(k));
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
  // (Sage, Magma, MATLAB and R by the same tool, Python's variables still there after them; a long output's end read,
  //  all of it in a file the next run opens)
  await say("LANGS", `/done LANGS after 7 tool calls/.test(${TEXT}(document.getElementById('log'))) && document.querySelector('#stop').hidden`, 180000);
  const langs = results.slice(-7);
  ok("F-py-languages", /^\(x - 1\) \* \(x \+ 1\) 8$/.test(langs[1]) && /<2, 2>, <3, 1>/.test(langs[2]) && /^\s*-1(\.0+)?\s*$/.test(langs[3]) && /^55\s*$/.test(langs[4]), "code in Sage, Magma, MATLAB and R runs in its language, on the real engine", langs.slice(0, 5));
  ok("F-py-long", /^Error: 25 3\.5\nline 0\n/.test(langs[5]) && /characters left out here; the whole output is in browser:\/Agents\/[^\n]*\/output-1\.txt …\]/.test(langs[5]) && /ValueError: at the end/.test(langs[5].slice(-200)) && langs[6] === "3001", "a long output: its beginning, its error at the end, and all of it in a file the next run reads", { head: langs[5]?.slice(0, 200), tail: langs[5]?.slice(-300), n: langs[6] });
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

  // ---- run_notebook, run_file, latex_build: as Claude and Codex in the browser have them. A notebook runs beside the chat,
  //      its outputs saved in it; a script's output comes back; a LaTeX document is built; My files off: nothing runs
  const doneRuns = (k) => `/done ${k} after/.test([...document.querySelectorAll('#log .turn')].at(-1)?.innerText ?? '') && document.querySelector('#stop').hidden`;
  await ev(`${REG}.create('/runs.ipynb', new TextEncoder().encode(${JSON.stringify(JSON.stringify({ name: "runs", mode: "python", cells: [{ id: "a", code: "x = 6\nprint(x * 7)" }, { id: "b", code: "print(1/0)" }, { id: "c", code: "print('never')" }] }))})).then(() => true)`);
  await say("RUNNB", doneRuns("RUNNB"), 180000);
  const ranNb = await fileText("/runs.ipynb");
  ok("F-run-nb", /Code cell 2 failed: browser:\/runs\.ipynb, 2 of 3 code cells/.test(results.at(-1) ?? "") && /\[1\] ok\n42/.test(results.at(-1) ?? "") && /ZeroDivisionError/.test(results.at(-1) ?? "") && /Not run: the 1 cell after it/.test(results.at(-1) ?? ""), "run_notebook: each cell's output, the one that failed, what wasn't run", results.at(-1));
  // (the person was looking at another file: it stays, the notebook run behind it, there at a press of its tab)
  const stayed = await ev(`document.querySelector('#artifacts .tab.on')?.dataset.tab ?? ''`);
  await click(`[data-tab="/runs.ipynb"]`);
  ok("F-run-nb-saved", /42\\n/.test(ranNb ?? "") && /outputs are saved in it/.test(results.at(-1) ?? "") && /revised\.md$/.test(stayed) && await until(`/42[^]*ZeroDivisionError/.test(document.getElementById('artifacts').innerText)`, 10000).catch(() => false), "…its outputs saved in it and shown beside the chat; another file the person looks at isn't taken away", { stayed, tabs: await tabs(), text: await ev(`document.getElementById('artifacts').innerText.slice(0, 400)`) });
  ok("F-run-row", /Ran[\s\S]{0,40}browser:\/runs\.ipynb/.test(await ev(`${TEXT}([...document.querySelectorAll('#log .turn')].at(-1))`)), "…a row in the turn");
  await say("RUNPY", doneRuns("RUNPY"), 180000);
  ok("F-run-file", /^Ran: browser:\/primes\.py, [\d.]+ s\n\[2, 3, 5, 7\]\n$/.test(results.at(-1) ?? ""), "run_file: a script written, then run: what it prints", results.at(-1));
  await say("BUILDTEX", doneRuns("BUILDTEX"), 180000);
  ok("F-build", /^Built: browser:\/talk\.tex, [\d.]+ s, \d+ (error|warning)/.test(results.at(-1) ?? "") && /line 3: .*nosuchcommand/.test(results.at(-1) ?? ""), "latex_build: a document written, then built: its problem by line", results.at(-1));
  // (the chat's + says My files is off for it: nothing runs)
  const place = `'sb-may-use:' + (document.querySelector('#threads .thread.on')?.dataset.thread ?? '')`, had = await ev(`localStorage.getItem(${place})`);
  await ev(`(localStorage.setItem(${place}, '{"all":"off"}'), true)`);
  await say("RUNOFF", doneRuns("RUNOFF"));
  ok("F-run-off", /My files is off for this chat/.test(results.at(-1) ?? "") && !/7/.test(results.at(-1) ?? ""), "My files off for the chat: nothing is run, and why", results.at(-1));
  await ev(`(${had === null ? `localStorage.removeItem(${place})` : `localStorage.setItem(${place}, ${JSON.stringify(had)})`}, true)`);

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
