// ci: web-artifacts.1 order=52 runner=bun chrome
// Quote beside text selected in an agent's answer, in headless Chrome: what comes into the message box, for each kind of
// formatting; that a draft stays; Chat and Turns; a phone; and what takes the button away.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-quote.mjs
//   SHOTS=<a folder that is there>: pictures
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname, js = JSON.stringify, STORE = "sagebrush-agents-preview-v1";
let failures = 0, checks = 0;
const ok = (c, msg, detail) => { checks++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + js(detail).slice(0, 1200) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`, url = `${origin}/agents/?ui=next&speed=20&chat`;
const B = await browser();
const ANSWER = [
  "First **bold words** and `code_1` with [a link](https://example.com/x), $e^{-x^2}$ inline.",
  "$$\\int_0^1 x\\,dx$$",
  "3. three *slanted*\n4. four\n   - deeper",
  "```python\nfor i in range(3):\n    print(i)\n```",
  "| a | b |\n| --- | --- |\n| 1 | 2 |",
  "Plain 2\\*3\\*4 words, last.",
].join("\n\n");
const turn = (id, text) => ({ kind: "turn", turn_id: id, state: "completed", outcome: "completed", parts: [{ kind: "message", id: `m${id}`, revision: 1, text, truncated: false }], tools: {} });
const kept = { current: "c1", threads: [{ id: "c1", title: "Quotes", applied_seq: 4, artifacts: [], entries: [{ kind: "user", id: "u1", text: "My own words", mode: "sent", time: 1 }, turn("T1", ANSWER), { kind: "user", id: "u2", text: "And more", mode: "sent", time: 2 }, turn("T2", "Another answer.")] }] };

try {
  const P = await B.tab();
  const start = async () => {
    await P.navigate(url);
    await P.ev(`(localStorage.clear(), localStorage.setItem(${js(STORE)}, ${js(js(kept))}), true)`);
    await P.navigate(url);
    await P.until(`document.querySelectorAll("#log .turn .msg").length >= 2 && !!document.querySelector("#log .katex")`, 20000);
  };
  const seen = async (x, ms = 5000) => { try { await P.until(x, ms); return true; } catch { return false; } };
  const shot = async (name) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const M = `document.querySelector("#log .turn .msg")`, Q = `document.querySelector("#quote-sel")`, shown = `!${Q}.hidden`;
  const draft = () => P.ev(`(() => { const t = JSON.parse(localStorage.getItem("sb-agent-drafts") ?? "null"); const box = document.querySelector("#editor textarea"); return box ? box.value : window.__draft?.() ?? t; })()`);
  const text = async () => { await P.ev(`(() => { const b = document.querySelector("#md-plain"); if (b && b.getAttribute("aria-pressed") !== "true") b.click(); return true; })()`); await seen(`!!document.querySelector("#editor textarea")`, 5000); return draft(); };
  const empty = () => P.ev(`(() => { const t = document.querySelector("#editor textarea"); if (t) { t.value = ""; t.dispatchEvent(new Event("input", { bubbles: true })); } return true; })()`);
  /** selected by script, `pick(m, s, $)` in the first answer (on a touch screen the page hears just this too) */
  const select = (pick) => P.ev(`(() => { const m = ${M}, s = getSelection(), $ = (q) => m.querySelector(q); s.removeAllRanges(); (${pick})(m, s, $); return true; })()`);
  const press = async () => { const p = await P.ev(`(() => { const r = ${Q}.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 }); };
  const quote = async (pick) => { await empty(); await select(pick); if (!(await seen(shown))) return "no button"; await press(); await sleep(150); return text(); };
  // ---- words selected while the page still starts, which puts the cursor in the message box as it ends
  await start(); await P.ev(`(() => { document.activeElement?.blur(); getSelection().selectAllChildren(${M}.querySelector("strong")); return true; })()`); await sleep(3000);
  ok(await P.ev(`String(getSelection()) === "bold words" && ${shown}`), "QT-start: words selected while the page starts stay selected, with the button", await P.ev(`[String(getSelection()), document.activeElement.tagName]`));
  await P.ev(`(getSelection().removeAllRanges(), true)`);
  await text(); // (the Markdown itself is what the box has, to be read here)

  // ---- a real drag with the mouse
  const [a, b] = await P.ev(`(() => { const t = ${M}.querySelector("strong").firstChild, r = document.createRange(); r.selectNodeContents(t); const q = r.getBoundingClientRect(); return [[q.left + 1, q.top + q.height / 2], [q.right - 1, q.top + q.height / 2]]; })()`);
  const mouse = (type, [x, y], buttons) => P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 });
  await mouse("mousePressed", a, 1); await mouse("mouseMoved", [(a[0] + b[0]) / 2, a[1]], 1); await mouse("mouseMoved", b, 1); await sleep(300);
  const while_ = await P.ev(shown); await mouse("mouseReleased", b, 0);
  ok(!while_ && await seen(shown), "QT-drag: the button comes once the mouse is let go, not before", while_); await shot("qt-drag");
  const near = await P.ev(`(() => { const s = getSelection().getRangeAt(0).getBoundingClientRect(), q = ${Q}.getBoundingClientRect(); return { below: q.top - s.bottom, side: q.left - s.left }; })()`);
  ok(near.below >= 0 && near.below < 8 && Math.abs(near.side) < 3, "…close under the selection, at its left edge", near);
  await press(); await sleep(200);
  ok((await text()) === "> **bold words**\n\n" && await P.ev(`!!document.activeElement?.closest("#editor") && document.activeElement.selectionStart === document.activeElement.value.length`), "…pressed: a quote in the message box, bold still, the caret after it", await text());
  ok(await P.ev(`${Q}.hidden && getSelection().isCollapsed && document.querySelectorAll("#log .user").length === 2`), "…the button goes, and nothing was sent");

  // ---- each kind of formatting
  const all = await quote(`(m, s) => s.selectAllChildren(m)`), want = ANSWER.split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n") + "\n\n";
  ok(all.replace(/\| --- \|/g, "| --- |") === want, "QT-all: a whole answer: bold, code, a link, formulas, a list, a program, a table", { all, want });
  const cases = [
    ["part of bold words", `(m, s, $) => { const t = $("strong").firstChild; s.setBaseAndExtent(t, 0, t, 4); }`, "> **bold**\n\n"],
    ["part of a program", `(m, s, $) => { const c = $("pre code"); const r = document.createRange(); r.selectNodeContents(c); s.addRange(r); }`, "> ```python\n> for i in range(3):\n>     print(i)\n> ```\n\n"],
    ["a formula of which a part is selected", `(m, s, $) => { const k = $(".math:not(.display) .katex-html"); s.setBaseAndExtent(k, 0, k, 1); }`, "> $e^{-x^2}$\n\n"],
    ["a list's second item on", `(m, s, $) => { const l = $("ol"), i = l.children[1]; const r = document.createRange(); r.setStart(l, [...l.childNodes].indexOf(i)); r.setEnd(l, l.childNodes.length); s.addRange(r); }`, /^> 4\. four\n> +- deeper\n\n$/],
    ["selected backwards", `(m, s) => { const t = [...m.querySelectorAll("p")].at(-1).firstChild; s.setBaseAndExtent(t, 5, t, 0); }`, "> Plain\n\n"],
  ];
  for (const [name, pick, is] of cases) { const got = await quote(pick); ok(typeof is === "string" ? got === is : is.test(got), `QT-kinds: ${name}`, got); }

  // ---- a draft stays, the quote at its end
  await empty(); await P.ev(`(() => { const t = document.querySelector("#editor textarea"); t.value = "half a tho"; t.dispatchEvent(new Event("input", { bubbles: true })); t.setSelectionRange(2, 2); return true; })()`);
  await select(cases[0][1]); await seen(shown); await press(); await sleep(150); await P.send("Input.insertText", { text: "why?" });
  ok((await text()) === "half a tho\n\n> **bold**\n\nwhy?", "QT-draft: a draft isn't replaced: the quote goes to its end, and typing goes on after it", await text());

  // ---- where there's none, and what takes it away
  await select(`(m, s) => s.selectAllChildren(document.querySelector("#log .user .bubble"))`); await sleep(400);
  ok(await P.ev(`${Q}.hidden`), "QT-own: none for the person's own message");
  await select(cases[0][1]); const came = await seen(shown);
  for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await sleep(300); ok(came && await P.ev(`${Q}.hidden`), "QT-away: Escape takes it away", came);
  await select(cases[0][1]); const again = await seen(shown); await mouse("mousePressed", [700, 5], 1); await mouse("mouseReleased", [700, 5], 0); await sleep(300);
  ok(again && await P.ev(`${Q}.hidden`), "…so does a press elsewhere", again);

  // ---- a picture that didn't load isn't asked for again, however often it's selected
  {
    let asked = 0;
    const S = createServer((q, a) => { if (/pic/.test(q.url)) asked++; a.writeHead(404, { "Cache-Control": "no-store" }); a.end(); }); await new Promise((f) => S.listen(0, "127.0.0.1", f));
    await P.ev(`(async () => { const p = ${M}.querySelector("p"), i = new Image(); await new Promise((f) => { i.onerror = f; i.src = "http://127.0.0.1:${S.address().port}/pic.png"; p.append(i); }); return true; })()`);
    const first = asked; await select(`(m, s) => s.selectAllChildren(m.querySelector("p"))`); const there = await seen(shown); await sleep(400);
    ok(first === 1 && there && asked === 1, "QT-picture: a picture that didn't load isn't asked for again by selecting across it", { first, there, asked });
    await P.ev(`(getSelection().removeAllRanges(), ${M}.querySelector("p img").remove(), true)`); S.close();
  }

  // ---- in Turns
  await P.ev(`(document.querySelector('button[data-view="turns"]')?.click(), true)`); await sleep(500);
  await seen(`document.body.classList.contains("reader-list")`); await P.ev(`([...document.querySelectorAll(".rl-row")].find((x) => /My own words/.test(x.textContent))?.click(), true)`); await seen(`document.body.classList.contains("reader-item")`);
  const inTurns = await seen(`[...document.querySelectorAll(".turn .msg")].some((x) => x.offsetParent && x.querySelector("strong"))`);
  await empty(); await P.ev(`(() => { const t = [...document.querySelectorAll(".turn .msg")].find((x) => x.offsetParent && x.querySelector("strong"))?.querySelector("strong").firstChild; if (t) getSelection().setBaseAndExtent(t, 0, t, 4); return true; })()`);
  const offered = await seen(shown); await shot("qt-turns"); if (offered) await press(); await sleep(150);
  ok(inTurns && offered && (await text()) === "> **bold**\n\n", "QT-turns: the same in Turns", [inTurns, offered, await text()]);
  await P.ev(`(document.querySelector('button[data-view="log"]')?.click(), true)`);

  // ---- on a phone: below the selection, clear of the system's own menu above it, large enough, and inside the window
  await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 780, deviceScaleFactor: 2, mobile: true }); await P.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await start();
  // (a person's own move first: till then the chat is held at its end, and goes back there as anything in it changes its height)
  await P.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 195, y: 300, deltaX: 0, deltaY: -40 });
  await P.ev(`(${M}.scrollIntoView({ block: "start" }), true)`); await sleep(300); await select(cases[0][1]);
  const there = await seen(shown), at = await P.ev(`(() => { const s = getSelection().getRangeAt(0).getBoundingClientRect(), q = ${Q}.getBoundingClientRect(), l = document.querySelector("#log").getBoundingClientRect(); return { gap: q.top - s.bottom, h: q.height, w: q.width, left: q.left, right: q.right, bottom: q.bottom, log: l.bottom }; })()`);
  ok(there && at.gap >= 24 && at.h >= 44 && at.w >= 44 && at.left >= 0 && at.right <= 390 && at.bottom <= at.log, "QT-phone: below the selection, 44 px or more, inside the window", at); await shot("qt-phone");
  const p = await P.ev(`(() => { const r = ${Q}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await P.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] }); await P.ev(`(getSelection().removeAllRanges(), true)`); await P.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  // (the caret is in the empty paragraph after it, where a box may have its field: the picture, then the Markdown of it all)
  await seen(`/bold/.test(document.querySelector("#editor").textContent)`); await sleep(300); await shot("qt-phone-after");
  const after = await P.ev(`(() => { const b = document.querySelector("#editor blockquote"); return b && { text: b.textContent.trim(), bold: b.querySelector("strong")?.textContent, editor: document.querySelector("#editor").textContent.trim() }; })()`);
  ok(after?.text === "bold" && after.bold === "bold", "…a tap quotes it, though the phone lets the selection go as it's tapped", after);
  ok(!P.errors.length, "no page errors", P.errors);
} catch (e) { ok(false, "the test ran to its end: " + (e?.stack ?? e)); } finally { await B.close(); server.kill(); }
console.log(`${checks - failures}/${checks} passed${failures ? "" : ", all passed"}`);
process.exit(failures ? 1 : 0);
