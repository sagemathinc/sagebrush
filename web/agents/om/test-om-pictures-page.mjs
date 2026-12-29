// ci: web-runner-sync.1 order=42 runner=bun chrome
// Pictures for the open models in the Agents page (om/pictures.ts, page/open-models.ts), in a real browser against a
// stand-in for OpenRouter on this computer that keeps every request: the picker says which models see pictures; a picture
// pasted for one that can't: said by the message box before it's sent, and the draft kept through a change of model; one
// that sees is sent it, made smaller; this browser's own Python's plots, a matplotlib one and one of Sage's (an SVG),
// drawn and sent; after a reload the chat reads as it did, its stored form has no picture's bytes, and the next request
// has the picture again; a person's own endpoint, ticked as one that sees. No key but a made-up one, no network.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/om/test-om-pictures-page.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../../test-port.mjs";
import { plainBox } from "../plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const KEY = "sk-or-v1-" + "0f1e2d3c4b5a6978".repeat(4);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`);
};

// ---- the stand-in: OpenRouter's API; a message "RUN <code as JSON>" is a call of run_python, anything else is answered
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, http-referer, x-title, x-stainless-arch, x-stainless-lang, x-stainless-os, x-stainless-package-version, x-stainless-retry-count, x-stainless-runtime, x-stainless-runtime-version, x-stainless-timeout", "access-control-allow-methods": "GET, POST, OPTIONS" };
const row = (id, inputs, more = {}) => ({ id, name: id, context_length: 65536, pricing: { prompt: "0.000001", completion: "0.000002", ...more }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1766000000, architecture: { input_modalities: inputs, output_modalities: ["text"] } });
const CATALOGUE = { data: [row("sharp/eye-9b", ["text", "image"], { image: "0.002" }), row("plain/words-9b", ["text"])] };
const asked = [];
const chunk = (delta, finish = null, extra = {}) => `data: ${JSON.stringify({ id: "sb", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
const words = (m) => (typeof m?.content === "string" ? m.content : (m?.content ?? []).map((c) => c.text ?? "").join("\n"));
const pics = (j) => j.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((c) => c.type === "image_url").map((c) => c.image_url.url);
const stub = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const url = req.url ?? "", json = (x) => { res.writeHead(200, { ...CORS, "content-type": "application/json" }); res.end(JSON.stringify(x)); };
    if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
    if (url === "/api/v1/models") return json(CATALOGUE);
    if (url === "/api/v1/key") return json({ data: { limit: 2, limit_remaining: 1.5, usage: 0.5 } });
    if (!url.endsWith("/chat/completions")) { res.writeHead(404, CORS); return res.end(); }
    const j = JSON.parse(body || "{}"); asked.push(j);
    const code = /RUN (".*")/.exec(words(j.messages.filter((m) => m.role === "user" && /RUN|ASK/.test(words(m))).at(-1)))?.[1], done = j.messages.at(-1).role === "tool" || /^Attached image/.test(words(j.messages.at(-1)));
    res.writeHead(200, { ...CORS, "content-type": "text/event-stream" });
    if (code && !done) {
      res.write(chunk({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `call${asked.length}`, type: "function", function: { name: "run_python", arguments: JSON.stringify({ code: JSON.parse(code) }) } }] }));
      res.write(chunk({}, "tool_calls"));
    } else { res.write(chunk({ role: "assistant", content: `reply ${asked.length} end` })); res.write(chunk({}, "stop", { usage: { prompt_tokens: 900, completion_tokens: 5, cost: 0.0123 } })); }
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
const STUB = `http://127.0.0.1:${stub.address().port}`;

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-om-pics-"));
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
  const typed = async (text) => { await field(); await send("Input.insertText", { text }); };
  /** What's in the message box sent, its answer waited for; the requests it made. */
  const go = async (ms = 60000) => {
    const from = asked.length;
    await field();
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
    for (const t = Date.now(); asked.length === from; await sleep(50)) if (Date.now() - t > ms) throw new Error("no request");
    await until(`/reply \\d+ end/.test([...document.querySelectorAll('#log .turn, #log .agent, #log > *')].at(-1)?.innerText ?? '') && document.querySelector('#stop').hidden`, ms);
    await sleep(500); // (the chats' save, 300 ms after the last change)
    return asked.slice(from);
  };
  const log = () => ev(`document.getElementById('log').innerText`);
  const draft = () => ev(`(document.querySelector('#editor textarea')?.value ?? '') + document.getElementById('editor').innerText + document.getElementById('editor').innerHTML`);
  const stored = () => ev(`(async () => { await window.__sbChatStore.flush(); return JSON.stringify((await window.__sbChatStore.read()).threads); })()`);
  /** A picture pasted into the message box: `w` across, a colour on white. */
  const paste = async (w, h, colour, name = "image.png") => {
    await field();
    await ev(`(async () => { const c = new OffscreenCanvas(${w}, ${h}), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, ${w}, ${h}); g.fillStyle = ${JSON.stringify("COLOUR")}.replace('COLOUR', '${colour}'); g.fillRect(0, 0, ${w} / 2, ${h}); const d = new DataTransfer(); d.items.add(new File([await c.convertToBlob({ type: 'image/png' })], ${JSON.stringify(name)}, { type: 'image/png' })); document.querySelector('#editor textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
    await until(`/Attachments/.test((document.querySelector('#editor textarea')?.value ?? '') + document.getElementById('editor').innerHTML)`);
    await sleep(name === "image.png" ? 300 : 800);
  };
  /** A sent picture as a browser reads it: its size, the pixel a quarter in, and how many of its pixels aren't white. */
  const look = (url) => ev(`(async () => { const b = await createImageBitmap(await (await fetch(${JSON.stringify(url)})).blob()), c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d'); g.drawImage(b, 0, 0); const d = g.getImageData(0, 0, b.width, b.height).data; let ink = 0, clear = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] + d[i + 1] + d[i + 2] < 700) ink++; if (d[i + 3] < 255) clear++; } return { w: b.width, h: b.height, at: [...g.getImageData(b.width >> 2, b.height >> 1, 1, 1).data].slice(0, 3), ink, clear }; })()`);
  const pick = async (id) => {
    await until(`!!document.querySelector('.om-dlg .om-item')`);
    await ev(`(document.querySelector('.om-dlg .om-item[data-id="${id}"]').click(), true)`);
    await until(`!document.querySelector('.om-dlg .om-use').disabled`);
    await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`);
    await until(`!document.querySelector('.om-dlg')`);
    await sleep(300);
  };
  const SETUP = `localStorage.setItem('sb-open-model-openrouter', ${JSON.stringify(`${STUB}/api/v1`)}); localStorage.setItem('sb-open-model-keys-v2', JSON.stringify({ '': { openrouter: ${JSON.stringify(KEY)} } }));`;
  const blind = () => ev(`document.getElementById('om-blind')?.innerText ?? ''`);

  await open("&ui=next", SETUP);
  await until(`!!globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`);
  await ev(`(document.getElementById('who').click(), document.querySelector('#who-info .om-who-use').click(), true)`);
  await until(`!!document.querySelector('.om-dlg .om-item')`);
  const rows = await ev(`Object.fromEntries([...document.querySelectorAll('.om-dlg .om-item')].map((d) => [d.dataset.id, d.innerText + ' ' + [...d.querySelectorAll('[title]')].map((x) => x.title).join(' ')]))`);
  ok("P-picker", /sees pictures/.test(rows["sharp/eye-9b"]) && /\$0\.002 a picture/.test(rows["sharp/eye-9b"]) && !/pictures?/.test(rows["plain/words-9b"]), "the picker says which models see pictures, and what one costs", rows);
  await pick("plain/words-9b");

  // ---- a model that can't see: said before the message goes; the draft outlives a change of model
  await typed("ASK what is this? ");
  ok("P-quiet", (await blind()) === "", "no picture in the message: nothing said");
  // (said as the picture comes, before a quick Send could go by it)
  await ev(`(() => { window.__late = null; let at = 0; const see = () => { const t = performance.now(); if (!at && /Attachments/.test((document.querySelector('#editor textarea')?.value ?? '') + document.getElementById('editor').innerHTML)) at = t; if (at && document.getElementById('om-blind')) window.__late = t - at; else requestAnimationFrame(see); }; see(); })()`);
  await paste(3000, 1500, "#c00000");
  await until(`!!document.getElementById('om-blind')`);
  const late = await ev(`window.__late`);
  ok("P-at-once", late !== null && late < 100, "a picture pasted for it: said with the picture, not a while after", late);
  ok("P-before", /words-9b can't see pictures: it will be told only that one is there\. Change the model…/.test(await blind()), "a picture pasted for a model that can't see: said by the message box before it's sent", await blind());
  // (read again a moment after the last key, not at each; at Send at once)
  await field(); await ev(`document.getElementById('om-blind').remove()`);
  const during = [];
  for (const k of "abcdef") { await send("Input.insertText", { text: k }); await sleep(40); during.push(await blind()); }
  await until(`!!document.getElementById('om-blind')`, 3000).catch(() => {});
  ok("P-pause", during.join("") === "" && /can't see pictures/.test(await blind()), "typed on, a picture in the message: looked at once the keys pause, not at each", [during, await blind()]);
  await send("Input.insertText", { text: " last" });
  const b1 = await go();
  ok("P-blind", b1.length === 1 && /last/.test(words(b1[0].messages.at(-1))) && !/image_url/.test(JSON.stringify(b1)) && /can't see pictures: it was told only that a picture is there/.test(await log()) && (await blind()) === "", "sent all the same: no picture goes, the turn says so", [b1.length, (await log()).slice(-500)]);
  await typed("ASK and this one? ");
  await paste(3000, 1500, "#0000c0");
  await until(`!!document.getElementById('om-blind')`);
  await ev(`(document.querySelector('#om-blind button').click(), true)`);
  await pick("sharp/eye-9b");
  ok("P-change", (await blind()) === "" && /and this one/.test(await draft()) && /Attachments/.test(await draft()), "changed from there to one that sees: the line gone, the message and its picture still in the box", [await blind(), (await draft()).slice(0, 300)]);

  // ---- one that sees
  const s1 = await go(), p1 = await Promise.all(pics(s1[0]).map(look));
  ok("P-sent", p1.length === 2 && p1.every((p) => p.w === 1568 && p.h === 784) && p1[0].at.join() === "192,0,0" && p1[1].at.join() === "0,0,192", "it's sent the picture, made smaller, after the one asked about before", p1);

  // ---- this browser's Python: a matplotlib plot shown, and one of Sage's
  await typed(`RUN ${JSON.stringify("import matplotlib.pyplot as plt\nplt.plot([1, 4, 9], linewidth=5)\nplt.show()")}`);
  const m1 = await go(180000), mp = pics(m1.at(-1)), plot = mp.length === 3 ? await look(mp[2]) : null;
  ok("P-matplotlib", m1.length === 2 && plot && plot.w > 200 && plot.h > 150 && plot.ink > 500 && plot.clear === 0, "a matplotlib plot its Python shows: drawn, and before the model at its next step", [mp.length, plot, words(m1.at(-1).messages.findLast((m) => m.role === "tool")).slice(0, 400)]);
  await typed(`RUN ${JSON.stringify("show(plot(sin(x), (x, 0, 6)))")}`);
  const g1 = await go(180000), gp = pics(g1.at(-1)), sage = gp.length === 4 ? await look(gp[3]) : null;
  ok("P-sage", sage && sage.w > 200 && sage.ink > 500 && sage.clear === 0, "one of Sage's own plots too", [gp.length, sage, words(g1.at(-1).messages.findLast((m) => m.role === "tool")).slice(0, 400)]);

  // ---- kept, and after a reload
  const kept = await stored();
  ok("P-kept", !/iVBORw0KGgo|\/9j\//.test(kept) && /"omPictures":\["\/Attachments\//.test(kept), "the chat as stored: which pictures, none of their bytes", kept.length);
  const said = await log();
  await open("&ui=next", null);
  await until(`/reply \\d+ end/.test(document.getElementById('log').innerText)`);
  const again = await log(), replies = (x) => (x.match(/reply \d+ end/g) ?? []).join();
  ok("P-reload", replies(again) === replies(said) && /can't see pictures: it was told/.test(again), "after a reload the chat reads as it did", [replies(said), replies(again)]);
  await typed("ASK after a reload");
  const r1 = await go(), rp = await Promise.all(pics(r1[0]).map(look));
  ok("P-again", rp.length === 1 && rp[0].at.join() === "0,0,192" && /a picture you were shown here isn't sent again/.test(r1[0].messages.map(words).join("\n")), "…its next question goes with the picture of three turns ago again, an older one and the plots in words", rp);

  // ---- what its Python saves: an SVG and a picture, there again after a reload; a % in a name
  await typed(`RUN ${JSON.stringify("import matplotlib.pyplot as plt\nplt.plot([3, 2, 1], linewidth=5)\nplt.savefig('blue.svg')\nplt.savefig('blue.png')\nplt.close()")}`);
  const v1 = await go(180000), vw = words(v1.at(-1).messages.findLast((m) => m.role === "tool")), vp = pics(v1.at(-1)), vs = await Promise.all(vp.slice(-2).map(look));
  ok("P-svg", /pictures after this, in this order: [^\]]*blue\.svg, [^\]]*blue\.png/.test(vw) && vs.every((p) => p.w > 200 && p.ink > 500 && p.clear === 0), "an SVG its Python saves is drawn and sent, as a PNG is", [vw.slice(-400), vs]);
  await sleep(500); await open("&ui=next", null);
  await until(`/reply \\d+ end/.test(document.getElementById('log').innerText)`);
  await paste(60, 30, "#00c000", "95% CI.png"); await paste(60, 30, "#c000c0", "score%20plot.png"); await paste(60, 30, "#c0c000", "score plot.png");
  await typed("ASK the saved ones? ");
  const v2 = await go(), v2p = await Promise.all(pics(v2[0]).map(look));
  ok("P-saved", pics(v2[0]).slice(-5, -3).join() === vp.slice(-2).join(), "…and after a reload both go again, read from their files", v2p.map((p) => [p.w, p.h]));
  ok("P-percent", v2p.slice(-3).map((p) => p.at.join()).join("|") === "0,192,0|192,0,192|192,192,0", "pictures with a % in their names: each its own file", [v2p.slice(-3), (await log()).slice(-300)]);

  // ---- an older chat, whose model was chosen before it was kept whether it sees: said before it's sent
  await click("#agent-opts .om-line"); await until(`!!document.querySelector('.om-set-dlg')`);
  ok("P-settings", /It sees pictures/.test(await ev(`document.querySelector('.om-set-model').innerText`)), "the model's settings say that it sees", await ev(`document.querySelector('.om-set-model')?.innerText`));
  await ev(`(document.querySelector('.om-set-dlg .om-change').click(), true)`); await pick("plain/words-9b");
  await sleep(500); await stored();
  await send("Page.navigate", { url: `${origin}/robots.txt` }); await until(`location.pathname === '/robots.txt' && document.readyState === 'complete'`);
  const older = await ev(`(async () => {
    let n = 0; const got = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    for (const { name } of await indexedDB.databases()) {
      const db = await got(indexedDB.open(name));
      for (const s of db.objectStoreNames) {
        const st = db.transaction(s, 'readwrite').objectStore(s), keys = await got(st.getAllKeys()), all = await got(st.getAll());
        for (const [i, x] of all.entries()) if (typeof x?.json === 'string' && /"sees":false/.test(x.json)) { n++; x.json = x.json.replace(/,"sees":false|"sees":false,/g, ''); await got(st.keyPath === null ? st.put(x, keys[i]) : st.put(x)); }
      }
      db.close();
    }
    return n;
  })()`);
  await open("&ui=next", null);
  await until(`/words-9b/.test(document.getElementById('who').innerText)`);
  const older2 = /"sees":false/.test(await stored());
  await typed("ASK older? "); await paste(60, 30, "#c00000");
  await until(`!!document.getElementById('om-blind')`, 10000).catch(() => {});
  ok("P-older", older === 1 && !older2 && /words-9b can't see pictures: .*Change the model…/.test(await blind()), "an older chat, whose model was chosen before it was kept whether it sees: looked up, and said before it's sent", [older, older2, await blind()]);
  await go();

  // ---- a person's own endpoint: ticked as one that sees
  await ev(`(document.querySelector('#agent-opts .om-line').click(), true)`);
  await until(`!!document.querySelector('.om-set-dlg')`);
  await ev(`(document.querySelector('.om-set-dlg .om-change').click(), true)`);
  await until(`!!document.querySelector('.om-dlg')`);
  await ev(`([...document.querySelectorAll('.om-dlg button, .om-dlg [role=tab]')].find((b) => /Your endpoint/.test(b.textContent)).click(), true)`);
  await until(`!!document.querySelector('.om-dlg .om-sees')`);
  await ev(`(() => { const set = (s, v) => { const e = document.querySelector('.om-dlg ' + s); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }; set('.om-url', ${JSON.stringify(`${STUB}/mine/v1`)}); set('.om-model', 'my-eyes'); })()`);
  await until(`!document.querySelector('.om-dlg .om-use').disabled`);
  await ev(`(document.querySelector('.om-dlg .om-use').click(), true)`);
  await until(`!document.querySelector('.om-dlg')`);
  await typed("ASK mine? "); await paste(400, 200, "#00c000");
  await until(`!!document.getElementById('om-blind')`);
  ok("P-own-before", /my-eyes isn't set to see pictures: .* If it sees them, say so in its settings…/.test(await blind()), "an endpoint nobody said sees: the box says so, and where to say it", await blind());
  await ev(`(document.querySelector('#om-blind button').click(), true)`);
  await until(`!!document.querySelector('.om-set-dlg .om-sees, .om-set-dlg input.om-sees, .om-set-dlg .om-set-model input')`);
  await ev(`(document.querySelector('.om-set-dlg .om-set-model input').click(), true)`);
  ok("P-own-quiet", (await blind()) === "" && /Attachments/.test(await draft()), "…ticked there: the line goes at once, the draft still there");
  await ev(`(document.querySelector('.om-set-dlg .om-set-x').click(), true)`);
  const e1 = await go(), ep = await Promise.all(pics(e1[0]).map(look));
  ok("P-own", e1[0].model === "my-eyes" && ep.at(-1)?.w === 400 && ep.at(-1).at.join() === "0,192,0", "…and it's sent the picture", ep);
  ok("P-clean", exceptions.length === 0, "no exception in the page", exceptions);
  code = fails ? 1 : 0;
  console.log(fails ? `${fails} of ${checks} failed` : `all ${checks} passed`);
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  stub.close();
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(code);
