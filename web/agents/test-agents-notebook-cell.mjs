// ci: web-artifacts.1 order=52 runner=bun chrome
// A notebook beside a chat whose Markdown cell is written in the new Markdown editor, with the message box in that editor
// too (?ui=next&editor=new), whichever was opened first:
// - nothing moves as the cell is opened to be written in: each kind of block sits where it was shown, to half a pixel, and
//   the cell is as high (the box's styles and the cell's are the page's together).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-notebook-cell.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname, JS = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, n = 0, server;
const ok = (id, c, msg, detail) => { n++; if (!c) failures++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + JS(detail).slice(0, 900) : ""}`); };
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;
const B = await browser();
const MD = ["# Numbers and motion", "Every numeric widget, each wired to something you can watch change: moving a control reruns the cells that read it, so the cell below shows its value without an `observe`.", "- foo\n- bar with `code`\n  - inner", "1. one\n2. two", "## Second", "> quoted\n>\n> more of it", "### Third", "```python\nx = 1\nprint(x)\n```", "| a | b |\n|---|---|\n| c | d |", "$$x^2+1$$", "---", "- [ ] task\n- [x] done", "- loose\n\n- list", "#### Fourth", "last [link](https://a.b) and $x^2$ math **bold**"].join("\n\n");
const CELL = `document.querySelector("#artifacts .pane-host:not([hidden]) .nb-root .cell.markdown")`;
const until = async (P, x, ms = 15000) => { const t = Date.now(); for (;;) { if (await P.ev(x).catch(() => false)) return true; if (Date.now() - t > ms) return false; await sleep(40); } };
/** where each text begins in the cell, and the cell's height */
const lay = (P, root) => P.ev(`(() => {
  const c = ${CELL}, r0 = c.getBoundingClientRect(), at = {}, w = document.createTreeWalker(c.querySelector(${JS(root)}), NodeFilter.SHOW_TEXT);
  for (let t; (t = w.nextNode()); ) {
    if (!t.data.trim() || t.parentElement.closest(".me-ch, .me-more, .katex, button")) continue;
    const g = document.createRange(), i = t.data.search(/\\S/); g.setStart(t, i); g.setEnd(t, i + 1);
    const r = g.getBoundingClientRect(), k = t.data.trim().split(/\\s/)[0]; if (r.width && !(k in at)) at[k] = [r.left - r0.left, r.top - r0.top];
  }
  for (const [k, q] of [["(formula)", ".katex-display .katex-html"], ["(line)", "hr"]]) { const r = c.querySelector(root ?? "x")?.querySelector(q)?.getBoundingClientRect(); if (r) at[k] = [r.left - r0.left, r.top - r0.top]; }
  return { at, h: r0.height };
})()`.replace('c.querySelector(root ?? "x")', `c.querySelector(${JS(root)})`));
const write = (P) => P.ev(`(${CELL}.querySelector(".mdout").dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })), true)`);

try {
  const doc = JS({ cells: [{ cell_type: "markdown", id: "m1", metadata: {}, source: [MD] }, { cell_type: "code", execution_count: null, id: "c1", metadata: {}, outputs: [], source: ["z = 3"] }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
  const open = async (name, first) => {
    const P = await B.tab();
    await P.navigate(`${site}/agents/?ui=next&editor=new&speed=20&setup=0`);
    await until(P, `document.readyState === "complete" && !!document.querySelector("#editor textarea, #editor .mb-block")`);
    if (first) { await until(P, `(${"(() => { const e = document.querySelector('#editor textarea, #editor .mb-block'); for (const t of ['pointerdown', 'pointerup']) e?.dispatchEvent(new PointerEvent(t, { bubbles: true })); return !!document.querySelector('#editor .me'); })()"})`); }
    // (the browser's own files, there a moment after the page)
    await until(P, `!!globalThis[Symbol.for("sagebrush.file-locations.v1")]?.registered.get("browser")`);
    await P.ev(`(async () => { const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; await R.registered.get("browser").createByPerson(${JS("/" + name)}, new TextEncoder().encode(${JS(doc)})); return true; })()`);
    const row = `[...document.querySelectorAll("nav.side *")].find((e) => !e.children.length && e.textContent.trim() === ${JS(name)})`;
    await until(P, `!!${row}`);
    await P.ev(`(${row}.click(), true)`);
    await until(P, `!!${CELL}?.querySelector(".mdout .katex") && !!${CELL}.querySelector(".mdout table")`);
    await sleep(400);
    return P;
  };
  // ---- nothing moves, whichever editor came first
  for (const first of [true, false]) {
    const P = await open(first ? "Box.ipynb" : "Cell.ipynb", first);
    const a = await lay(P, ".mdout");
    await write(P);
    ok("NC-open", await until(P, `!!${CELL}.querySelector(".me .katex")`) && (await P.ev(`!!document.querySelector("#editor .me")`)) === first, `the cell is written in the new editor${first ? ", the message box's opened before it" : ", the first one in the page"}`);
    await sleep(300);
    const b = await lay(P, ".me"), off = Object.entries(a.at).filter(([k, [x, y]]) => !b.at[k] ? k !== "print" && k !== "1" && k !== "(x)" : Math.abs(b.at[k][0] - x) > 0.5 || Math.abs(b.at[k][1] - y) > 0.5).map(([k, p]) => [k, p, b.at[k]]);
    ok("NC-still", Object.keys(a.at).length > 20 && !off.length, `${Object.keys(a.at).length} places in it: none moves`, off);
    ok("NC-high", Math.abs(a.h - b.h) < 0.6, "the cell is as high as it was, so what's below stays too", [a.h, b.h]);
    ok("NC-menu", await P.ev(`getComputedStyle(${CELL}.querySelector(".me-more")).position === "absolute"`), "its small menu takes no room of its own");
    ok("NC-errors", !P.errors.length, "no error in the page", P.errors);
  }
} finally { await B.close(); server?.kill(); }
console.log(failures ? `notebook-cell: ${failures} of ${n} FAILED` : `notebook-cell: all ${n} passed`);
process.exit(failures ? 1 : 0);
