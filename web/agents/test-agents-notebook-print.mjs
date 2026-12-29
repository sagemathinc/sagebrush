// ci: web-artifacts-files.1 order=58 runner=bun chrome
// Print or save as PDF of a notebook beside a chat on the Agents page (web/notebook/print-alone.ts), in headless Chrome on
// the built page: the notebook alone, all of it, its name on top and as the PDF's; the version TimeTravel shows, when it
// does; the page as it was once it's over; and with no notebook shown the page is left alone.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-notebook-print.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname, J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, n = 0, server;
const ok = (id, c, msg, detail) => { n++; if (!c) failures++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + J(detail).slice(0, 900) : ""}`); };
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;
const B = await browser();
const PANE = `document.querySelector("#artifacts .pane-host:not([hidden])")`, ART = `${PANE}.querySelector(".file-body > .nb-artifact")`;
const REG = `globalThis[Symbol.for("sagebrush.file-locations.v1")]?.registered.get("browser")`;
const cell = (i) => ({ cell_type: "code", id: `c${i}`, metadata: {}, execution_count: i, outputs: [{ output_type: "stream", name: "stdout", text: [`output ${i}\n`] }], source: [`print("output", ${i})\n`, "x = 1\n".repeat(6)] });
const doc = J({ cells: [{ cell_type: "markdown", id: "m", metadata: {}, source: ["# A heading"] }, ...Array.from({ length: 40 }, (_, i) => cell(i + 1))], metadata: { kernelspec: { name: "sagemath", display_name: "SageMath", language: "sage" } }, nbformat: 4, nbformat_minor: 5 });

try {
  const P = await B.tab();
  await P.send("Page.navigate", { url: `${site}/agents/?ui=next&chat&speed=20&setup=0` });
  await P.until(`document.readyState === "complete" && !!document.querySelector("#editor textarea, #editor .mb-block") && !!${REG}`, 40000);
  // what the browser does as it prints: told, laid out as paper, told again
  const begin = async () => { await P.ev(`(dispatchEvent(new Event("beforeprint")), true)`); await P.send("Emulation.setEmulatedMedia", { media: "print" }); };
  const end = async () => { await P.send("Emulation.setEmulatedMedia", { media: "" }); await P.ev(`(dispatchEvent(new Event("afterprint")), true)`); };
  const pages = async () => (Buffer.from((await P.send("Page.printToPDF", { printBackground: true })).data, "base64").toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length;
  /** what is on the paper: every text drawn that isn't the notebook's or its heading's, and the heading */
  const paper = () => P.ev(`(() => {
    const root = document.querySelector(".sb-printed"), head = document.querySelector("#sb-printhead"), other = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t; (t = w.nextNode()); ) { const e = t.parentElement; if (t.data.trim() && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden" && !root?.contains(e) && !head?.contains(e)) other.push(t.data.trim().slice(0, 40)); }
    const r = root?.getBoundingClientRect();
    return { other, name: head?.querySelector("h1").textContent, line: head?.querySelector("p").textContent, title: document.title, left: r?.left, width: r?.width, page: innerWidth, height: r?.height, scroll: root?.scrollHeight,
      cut: root ? (() => { for (let e = root; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 2 && getComputedStyle(e).overflowY !== "visible") return e.className || e.tagName; return null; })() : null,
      runb: [...(root?.querySelectorAll(".runb, .head, .adder, textarea") ?? [])].filter((x) => x.getClientRects().length).length, text: root?.innerText.slice(0, 300) ?? "" };
  })()`);
  const now = () => P.ev(`(() => { const r = ${PANE} ? ${ART}.getBoundingClientRect() : null; return JSON.stringify({ title: document.title, html: document.documentElement.className, head: !!document.querySelector("#sb-printhead"), marks: document.querySelectorAll(".sb-printin, .sb-printed").length, r: r && [r.left, r.top, r.width, r.height].map(Math.round), side: document.querySelector("nav.side").getBoundingClientRect().width }); })()`);

  await begin();
  const none = await P.ev(`({ on: document.documentElement.classList.contains("sb-printing"), side: document.querySelector("nav.side").getClientRects().length })`);
  await end();
  ok("PR-none", !none.on && none.side > 0, "no notebook shown: the page is left as it is", none);

  await P.ev(`${REG}.createByPerson("/My work.ipynb", new TextEncoder().encode(${J(doc)})).then(() => true)`);
  const row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === "My work.ipynb")`;
  await P.until(`!!${row}`, 15000);
  await P.ev(`(${row}.click(), true)`);
  await P.until(`!!${PANE} && ${ART}?.querySelectorAll(".cell").length === 41 && ${PANE}.querySelector(".hnb-saved")?.textContent === "Saved"`, 20000);
  await sleep(600);
  let was = await now();
  await begin();
  const p = await paper();
  ok("PR-alone", !p.other.length && p.runb === 0, "printed: the notebook, and nothing of the app around it, nor its buttons", p);
  ok("PR-head", p.name === "My work" && /^Sage notebook · Sagebrush \(sagebrush\.space\) · /.test(p.line) && p.title === "My work", "its name on top, and as the PDF's", p);
  ok("PR-whole", p.cut === null && p.left < 2 && p.width > p.page - 24 && /A heading/.test(p.text), "over the whole width, nothing cut off", p);
  await end();
  const again = async () => { for (let i = 0; i < 40 && (await now()) !== was; i++) await sleep(50); return (await now()) === was; };
  ok("PR-back", await again(), "over: the page is as it was", [was, await now()]);
  // ---- the list of chats drawn anew while it prints, the chat shown renamed then
  await P.ev(`(document.querySelector("#threads .thread-more")?.click(), true)`);
  await P.ev(`([...document.querySelectorAll("button")].filter((b) => b.textContent === "Rename" && !b.closest("#threads")).at(-1)?.click(), true)`);
  const naming = await P.until(`!!document.querySelector("#threads input.trename")`, 5000).then(() => true, () => false);
  await begin();
  await P.ev(`((i) => { if (i) { i.value = "Renamed meanwhile"; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); } return true; })(document.querySelector("#threads input.trename"))`);
  const drawn1 = await P.ev(`({ rows: document.querySelector("#threads").textContent, title: document.title })`);
  await end();
  const after = await P.until(`document.title === "Renamed meanwhile · Sagebrush"`, 5000).then(() => true, () => false);
  ok("PR-title", naming && /Renamed meanwhile/.test(drawn1.rows) && drawn1.title === "My work", "the list of chats drawn anew while it prints: the PDF still has the notebook's name", { naming, drawn1 });
  ok("PR-title-back", after, "…and after it the tab has the chat's name as it is by then", await P.ev(`document.title`));
  // (once more: after the first the list is drawn anew by itself soon, which says the name too; after this one nothing does)
  await P.ev(`(document.querySelector("#threads .thread-more")?.click(), true)`);
  await P.ev(`([...document.querySelectorAll("button")].filter((b) => b.textContent === "Rename" && !b.closest("#threads")).at(-1)?.click(), true)`);
  await P.until(`!!document.querySelector("#threads input.trename")`, 5000).catch(() => {});
  await begin();
  await P.ev(`((i) => { if (i) { i.value = "Once more"; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); } return true; })(document.querySelector("#threads input.trename"))`);
  await end();
  ok("PR-title-again", await P.until(`document.title === "Once more · Sagebrush"`, 5000).then(() => true, () => false), "…by itself, not only when the list is next drawn", await P.ev(`document.title`));
  was = await now();
  const many = await pages();
  ok("PR-pages", many > 3, "a long one is on as many pages as it needs", many);
  ok("PR-back-pdf", await again(), "…and the page is as it was after a real one", [was, await now()]);

  // ---- File ▸ Print or save as PDF…
  await P.ev(`(window.__printed = 0, window.print = () => { window.__printed++; }, [...document.querySelectorAll('[data-f="print"]')].at(-1).click(), true)`);
  ok("PR-item", await P.until(`window.__printed === 1`, 5000).then(() => true, () => false), "File has Print or save as PDF, which prints");

  // ---- the version TimeTravel shows
  await P.ev(`([...document.querySelectorAll('[data-nb="timetravel"]')].at(-1).click(), true)`);
  const seen = await P.until(`/^Version \\d+ of /.test(${PANE}.querySelector(".hnb-tt:not([hidden]) .hnb-ttinfo")?.textContent ?? "") && !!${PANE}.querySelector(".hnb-tt .cell")`, 15000).then(() => true, () => false);
  await begin();
  const v = await paper();
  await end();
  ok("PR-version", seen && !v.other.length && / · Version 1 of 1 · /.test(v.line) && /A heading/.test(v.text), "TimeTravel open: the version it shows, which its heading says", { seen, v });
  await P.ev(`([...document.querySelectorAll('[data-nb="timetravel"]')].at(-1).click(), true)`);

  // ---- a table wider than the page, and one that isn't: whole on paper, up to the last column
  const table = (cols) => `<table><tr>${Array.from({ length: cols }, (_, i) => `<th style="white-space:nowrap">column ${i + 1}</th>`).join("")}</tr><tr>${Array.from({ length: cols }, (_, i) => `<td>${1000.5 + i}</td>`).join("")}</tr></table>`;
  const html = (cols, id) => ({ cell_type: "code", id, metadata: {}, execution_count: 1, outputs: [{ output_type: "display_data", metadata: {}, data: { "text/html": table(cols) } }], source: ["t"] });
  const wideDoc = J({ cells: [html(3, "a"), html(18, "b"), html(60, "c")], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 });
  await P.ev(`${REG}.createByPerson("/Wide.ipynb", new TextEncoder().encode(${J(wideDoc)})).then(() => true)`);
  const wrow = `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === "Wide.ipynb")`;
  await P.until(`!!${wrow}`, 15000);
  await P.ev(`(${wrow}.click(), true)`);
  await P.until(`!!${PANE} && ${ART}?.querySelectorAll(".html-out table").length === 3`, 20000);
  await sleep(400);
  const styles = `JSON.stringify([...${ART}.querySelectorAll(".html-out")].map((e) => [e.className, e.style.cssText]))`, drawn = await P.ev(styles);
  await begin();
  await P.send("Emulation.setDeviceMetricsOverride", { width: 703, height: 1000, deviceScaleFactor: 1, mobile: false }); // (A4 less the margins)
  const cols = await P.ev(`[...document.querySelectorAll(".sb-printed .html-out")].map((e) => { const c = [...e.querySelectorAll("td")].at(-1), r = c.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { right: r.right, page: document.documentElement.clientWidth, seen: hit === c || c.contains(hit), px: parseFloat(getComputedStyle(c).fontSize) * (parseFloat(getComputedStyle(e).zoom) || 1) }; })`);
  await P.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await end();
  ok("PR-wide", cols.length === 3 && cols.every((c) => c.right <= c.page + 1 && c.seen) && cols[0].px > cols[1].px, "a table wider than the page is there up to its last column, smaller; one that fits is as it was", cols);
  ok("PR-wide-back", (await P.ev(styles)) === drawn, "…and on the page it is as it was after", await P.ev(styles));

  // ---- long formulas, a long line of code in a text, a text's wide table, a text being written in, an empty one
  const last = "12345", sum = Array.from({ length: 35 }, (_, i) => `x_{${i + 1}}`).join(" + ") + `= ${last}`, long = Array.from({ length: 160 }, (_, i) => `y_{${i + 1}}`).join(" + ") + `= ${last}`;
  const mdc = (id, source) => ({ cell_type: "markdown", id, metadata: {}, source: [source] });
  const textDoc = J({ cells: [mdc("t1", `$$${sum}$$`), mdc("t2", `$$${long}$$`), mdc("t3", "```python\nprint(\"" + "7".repeat(140) + "CHECKEND\")\n```\n\nAfter it"), mdc("t4", "|" + Array.from({ length: 30 }, (_, i) => `column${i}`).join("|") + "|\n|" + "-|".repeat(30) + "\n|" + Array.from({ length: 30 }, (_, i) => 1000 + i).join("|") + "|"), mdc("t5", "Being written\n\n```python\nmodel = f(" + "n_estimators=200, ".repeat(12) + "random_state=42)\n```\n\nAfter that"), mdc("t6", ""),
    { cell_type: "code", id: "t7", metadata: {}, execution_count: 1, source: ["show(s)"], outputs: [{ output_type: "display_data", metadata: {}, data: { "text/latex": `$$${sum}$$`, "text/plain": "s" } }] }], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 });
  await P.ev(`${REG}.createByPerson("/Texts.ipynb", new TextEncoder().encode(${J(textDoc)})).then(() => true)`);
  const file = (name) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === ${J(name)})`;
  const open = async (name, drawn) => { await P.until(`!!${file(name)}`, 15000); await P.ev(`(${file(name)}.click(), true)`); await P.until(`!!${PANE} && !!(${drawn})`, 20000); await sleep(500); };
  await open("Texts.ipynb", `${ART}?.querySelectorAll(".katex-html").length >= 3 && ${ART}.querySelectorAll(".cell").length === 7`);
  await P.ev(`(${ART}.querySelectorAll(".cell")[4].querySelector(".mdout").dispatchEvent(new MouseEvent("dblclick", { bubbles: true })), true)`);
  await P.until(`!!${ART}.querySelector(".me-corner button")`, 8000);
  await P.ev(`(${ART}.querySelector(".me [contenteditable]")?.focus(), true)`);
  const before2 = await P.ev(`${ART}.querySelector(".mdout").outerHTML`);
  await begin();
  await P.send("Emulation.setDeviceMetricsOverride", { width: 703, height: 3000, deviceScaleFactor: 1, mobile: false });
  const t = await P.ev(`(() => {
    const root = document.querySelector(".sb-printed"), W = document.documentElement.clientWidth, cells = [...root.querySelectorAll(".cell")];
    // (on the paper: inside the page, and inside whatever cuts off what is over its edge)
    const on = (r, e) => { if (!r || !r.width || r.right > W + 1 || r.left < -1) return false; for (; e && e !== root; e = e.parentElement) { const b = e.getBoundingClientRect(); if (getComputedStyle(e).overflowX !== "visible" && (r.right > b.right + 1 || r.bottom > b.bottom + 1)) return false; } return true; };
    const words = (el, text) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); for (let x; (x = w.nextNode()); ) { const i = x.data.indexOf(text); if (i >= 0 && x.parentElement.getClientRects().length && !x.parentElement.closest(".katex-mathml, textarea")) { const g = document.createRange(); g.setStart(x, i); g.setEnd(x, i + text.length); return [...g.getClientRects()].every((r) => on(r, x.parentElement)) && g.getClientRects().length > 0; } } return null; };
    const all = (el) => [...el.querySelectorAll(".katex-html .mord")].filter((e) => !e.querySelector(".mord")).every((e) => !e.getClientRects().length || on(e.getBoundingClientRect(), e));
    const px = (el) => { const k = el.querySelector(".katex-html .mord"); let z = 1; for (let e = k; e; e = e.parentElement) z *= parseFloat(getComputedStyle(e).zoom) || 1; return parseFloat(getComputedStyle(k).fontSize) * z; };
    const box = (el, sel) => [...el.querySelectorAll(sel)].filter((e) => e.getClientRects().length);
    return { sum: words(cells[0], "12345") && all(cells[0]), long: words(cells[1], "12345") && all(cells[1]), longPx: px(cells[1]), code: words(cells[2], "CHECKEND"), after: words(cells[2], "After it"), table: words(cells[3], "1029"), out: words(cells[6], "12345") && all(cells[6]),
      written: words(cells[4], "Being written"), writtenCode: words(cells[4], "random_state=42)"), writtenAfter: words(cells[4], "After that"), tools: box(root, "button, select, .me-corner, .me-ch").filter((e) => getComputedStyle(e).visibility !== "hidden").map((e) => e.className + ":" + e.textContent), empty: cells[5].innerText.trim() };
  })()`);
  await P.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await end();
  ok("PR-math", t.sum === true && t.out === true, "a formula wider than the page: all its terms, in a text and in an output", t);
  ok("PR-math-long", t.long === true && t.longPx > 5, "a far longer one too, on several lines and still to be read", t);
  ok("PR-code", t.code === true && t.after === true && t.table === true, "a text's long line of code and its wide table: to their ends", t);
  ok("PR-editing-code", t.writtenCode === true && t.writtenAfter === true, "a long line of code in a text being written in: to its end too", t);
  ok("PR-editing", t.written === true && !t.tools.length && !/Empty|double-click/.test(t.empty), "a text being written in, and an empty one: no buttons and no hints", t);
  ok("PR-math-back", (await P.ev(`${ART}.querySelector(".mdout").outerHTML`)) === before2, "…and on the page they are as they were after");

  // ---- the margins are the notebook's: gone with it
  const margins = () => P.ev(`[...document.styleSheets].some((s) => { try { return [...s.cssRules].some(function has(r) { return r.type === CSSRule.PAGE_RULE || [...(r.cssRules ?? [])].some(has); }); } catch { return false; } })`);
  await begin();
  const during = await margins();
  await end();
  ok("PR-margins", during && !(await margins()), "its margins are there while it prints, and gone after", during);

  // ---- asked for, and left for another before its pictures are ready: that other one isn't printed
  const tabOfText = `[...document.querySelectorAll("#artifacts [data-tab]")].find((x) => /Texts/.test(x.textContent))`;
  await P.ev(`(${tabOfText}?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })), true)`);
  await sleep(300);
  await P.ev(`(() => { const s = document.createElement("sb-plotly-output"); s.prepareImage = () => new Promise((r) => { window.__ready = r; }); ${ART}.querySelector(".nb-root, .cell").append(s); window.__printed = 0; [...document.querySelectorAll('[data-f="print"]')].at(-1).click(); return true; })()`);
  await P.until(`!!window.__ready`, 5000);
  await open("My work.ipynb", `${ART}?.querySelectorAll(".cell").length === 41`);
  await P.ev(`(window.__ready(), true)`);
  await sleep(500);
  const left = await P.ev(`({ printed: window.__printed, first: !!${tabOfText} })`);
  ok("PR-left", left.first && left.printed === 0, "left for another notebook while its pictures were made: nothing is printed", left);
  await open("Wide.ipynb", `${ART}?.querySelectorAll(".html-out table").length === 3`);

  // ---- a version from before its language was changed says its own
  await P.ev(`(() => { window.confirm = () => true; const s = [...document.querySelectorAll('[data-nb="mode"]')].find((x) => x.offsetParent); s.value = "sage"; s.dispatchEvent(new Event("change")); return true; })()`);
  await P.until(`${PANE}.querySelector(".hnb-saved")?.textContent === "Saved"`, 10000); await sleep(1200);
  await P.ev(`([...document.querySelectorAll('[data-nb="timetravel"]')].at(-1).click(), true)`);
  await P.until(`/^Version \\d+ of /.test(${PANE}.querySelector(".hnb-tt:not([hidden]) .hnb-ttinfo")?.textContent ?? "") && !!${PANE}.querySelector(".hnb-tt .cell")`, 15000).catch(() => {});
  const range = `${PANE}.querySelector(".hnb-tt input[type=range]")`;
  await P.until(`+${range}.max >= 1`, 10000).catch(() => {});
  const at = async (v) => { await P.ev(`(() => { const s = ${range}; s.value = ${v}; s.dispatchEvent(new Event("input")); return true; })()`); await sleep(500); await begin(); const x = await P.ev(`document.querySelector("#sb-printhead p")?.textContent`); await end(); return x; };
  const first = await at(0), latest = await at(`s.max`);
  ok("PR-mode", /^Python notebook/.test(first ?? "") && /^Sage notebook/.test(latest ?? ""), "a version from before its language was changed says its own language", [first, latest]);
  // ---- its program not there yet: not the page around it
  const held = [];
  B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Fetch.requestPaused") held.push(m.params.requestId); });
  // (not from the browser's cache, which nothing here holds)
  await P.send("Network.enable");
  await P.send("Network.setCacheDisabled", { cacheDisabled: true });
  await P.send("Fetch.enable", { patterns: [{ urlPattern: "*sagebrush-notebook*" }] });
  await P.send("Page.navigate", { url: `${site}/agents/?ui=next&chat&speed=20&setup=0&again` });
  await P.until(`document.readyState === "complete" && !!${REG}`, 40000);
  await P.ev(`(window.__printed = 0, window.print = () => { window.__printed++; }, true)`);
  if (!(await P.ev(`!!document.querySelector('[data-f="print"]')`))) { await P.until(`!!${file("My work.ipynb")}`, 15000); await P.ev(`(${file("My work.ipynb")}.click(), true)`); }
  await P.until(`!!document.querySelector('[data-f="print"]')`, 15000);
  await P.ev(`([...document.querySelectorAll('[data-f="print"]')].at(-1).click(), true)`);
  await sleep(400);
  const early = await P.ev(`({ printed: window.__printed, said: document.body.innerText.includes("isn't loaded yet"), cells: document.querySelectorAll(".cell").length })`);
  for (const requestId of held.splice(0)) await P.send("Fetch.continueRequest", { requestId });
  await P.send("Fetch.disable");
  const then = await P.until(`!!${ART}?.querySelector(".cell") && ${PANE}.querySelector(".hnb-saved")?.textContent === "Saved"`, 20000).then(() => sleep(300)).then(() => P.ev(`([...document.querySelectorAll('[data-f="print"]')].at(-1).click(), true)`)).then(() => P.until(`window.__printed === 1`, 5000)).then(() => true, () => false);
  ok("PR-early", early.printed === 0 && early.said && !early.cells && then, "chosen before the notebook is there: not printed, it says; and printed once it is", { early, then });
  ok("PR-errors", !P.errors?.length, "no error in the page", P.errors);
} catch (e) {
  ok("PR-run", false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally { await B.close(); server?.kill(); }
console.log(failures ? `notebook-print: ${failures} of ${n} FAILED` : `notebook-print: all ${n} passed`);
process.exit(failures ? 1 : 0);
