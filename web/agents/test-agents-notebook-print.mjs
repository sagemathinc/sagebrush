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
  const was = await now();
  await begin();
  const p = await paper();
  ok("PR-alone", !p.other.length && p.runb === 0, "printed: the notebook, and nothing of the app around it, nor its buttons", p);
  ok("PR-head", p.name === "My work" && /^Sage notebook · Sagebrush \(sagebrush\.space\) · /.test(p.line) && p.title === "My work", "its name on top, and as the PDF's", p);
  ok("PR-whole", p.cut === null && p.left < 2 && p.width > p.page - 24 && /A heading/.test(p.text), "over the whole width, nothing cut off", p);
  await end();
  const again = async () => { for (let i = 0; i < 40 && (await now()) !== was; i++) await sleep(50); return (await now()) === was; };
  ok("PR-back", await again(), "over: the page is as it was", [was, await now()]);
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
  ok("PR-errors", !P.errors?.length, "no error in the page", P.errors);
} catch (e) {
  ok("PR-run", false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally { await B.close(); server?.kill(); }
console.log(failures ? `notebook-print: ${failures} of ${n} FAILED` : `notebook-print: all ${n} passed`);
process.exit(failures ? 1 : 0);
